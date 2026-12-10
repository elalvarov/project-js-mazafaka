package ru.tutorcrm;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.ServletContextInitializer;
import org.springframework.context.annotation.Bean;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.Semaphore;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 20)
public final class LoginGate extends OncePerRequestFilter {
    record Account(String login, int iterations, String salt, String hash) {}
    private final String origin, login, template;
    private final byte[] salt, hash;
    private final int iterations;
    private final Deque<Long> attempts = new ArrayDeque<>();
    private final Semaphore checks = new Semaphore(2);
    private static final String SIGNED_IN = "crm.signed-in-at";
    private static final long MAX_SESSION_MS = Duration.ofHours(12).toMillis();

    LoginGate(@Value("${crm.auth-file}") String file, @Value("${crm.origin}") String origin) throws Exception {
        URI u = URI.create(origin);
        if (u.getHost() == null || u.getRawUserInfo() != null || u.getRawQuery() != null ||
            u.getRawFragment() != null || !u.getRawPath().isEmpty() ||
            !("https".equals(u.getScheme()) || ("http".equals(u.getScheme()) &&
               Set.of("127.0.0.1", "localhost", "[::1]").contains(u.getHost()))))
            throw new IllegalArgumentException("CRM_ORIGIN: укажите https://домен без пути и завершающего /");
        this.origin = origin;
        Path p = Path.of(file);
        if (!Files.isRegularFile(p)) throw new IllegalStateException("Не настроен вход. Создайте файл доступа: python3 deploy/account.py — см. VPS-GUIDE.md");
        Account account = new ObjectMapper().readValue(p.toFile(), Account.class);
        login = account.login(); iterations = account.iterations();
        salt = Base64.getDecoder().decode(account.salt()); hash = Base64.getDecoder().decode(account.hash());
        if (login == null || login.isBlank() || login.length()>64 || salt.length!=16 || hash.length!=32 || iterations!=600000)
            throw new IllegalStateException("Некорректный формат файла доступа");
        try(var in=Objects.requireNonNull(LoginGate.class.getResourceAsStream("/login-template.html"))) {
            template = new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
    @Bean ServletContextInitializer cookieSecurity() {
        return ctx -> {
            var c=ctx.getSessionCookieConfig();
            c.setHttpOnly(true); c.setSecure(origin.startsWith("https://")); c.setPath("/");
            ctx.setSessionTrackingModes(Set.of(SessionTrackingMode.COOKIE));
        };
    }
    private synchronized boolean reserve() {
        long now = System.nanoTime();
        while (!attempts.isEmpty() && now - attempts.peekFirst() >= Duration.ofMinutes(1).toNanos()) attempts.removeFirst();
        if (attempts.size() >= 12) return false;
        attempts.addLast(now); return true;
    }
    private boolean matches(String user, String password) throws ServletException {
        PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, iterations, 256);
        try {
            byte[] computed = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
            try { return MessageDigest.isEqual(hash, computed) & login.equals(user); }
            finally { Arrays.fill(computed, (byte)0); }
        } catch(java.security.GeneralSecurityException e) {throw new ServletException(e);}
        finally {spec.clearPassword();}
    }
    private void form(HttpServletResponse r, int code, String msg) throws IOException {
        r.setStatus(code); r.setContentType("text/html;charset=UTF-8");
        r.getWriter().write(template.replace("<!--MESSAGE-->", msg.isEmpty()?"":"<p class=\"message\" role=\"alert\">"+msg+"</p>"));
    }
    private static void redirect(HttpServletResponse r, String path) {r.setStatus(303); r.setHeader("Location",path);}
    private static void problem(HttpServletResponse r, int code, String msg) throws IOException {
        r.setStatus(code); r.setContentType("application/json;charset=UTF-8"); r.getWriter().write("{\"message\":\""+msg+"\"}");
    }
    @Override protected void doFilterInternal(HttpServletRequest q, HttpServletResponse r, FilterChain chain) throws ServletException, IOException {
        r.setHeader("Cache-Control","no-store");
        r.setHeader("X-Content-Type-Options","nosniff");
        r.setHeader("Referrer-Policy","strict-origin-when-cross-origin");
        r.setHeader("X-Frame-Options","DENY");
        r.setHeader("Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
        String path=q.getRequestURI(), method=q.getMethod();
        boolean read=method.equals("GET") || method.equals("HEAD");
        HttpSession session=q.getSession(false);
        Long since=session==null?null:(Long)session.getAttribute(SIGNED_IN);
        boolean active=since!=null && System.currentTimeMillis()-since<MAX_SESSION_MS;
        if (since!=null && !active) { session.invalidate(); session=null; }
        if (path.equals("/login") && method.equals("GET")) {
            if(active) redirect(r,"/"); else form(r,200, q.getParameter("expired")==null?"":"Сеанс завершён. Войдите снова.");
            return;
        }
        if (path.equals("/login") && method.equals("POST")) {
            if (!origin.equals(q.getHeader("Origin"))) {form(r,403,"Откройте страницу входа по адресу вашей CRM.");return;}
            String type=q.getContentType();
            if (q.getQueryString()!=null || type==null || !type.split(";",2)[0].equalsIgnoreCase("application/x-www-form-urlencoded")) {
                form(r,400,"Используйте форму входа.");return;
            }
            q.setCharacterEncoding("UTF-8");
            String user=q.getParameter("username"), password=q.getParameter("password");
            if (user==null || user.length()>64 || password==null || password.isEmpty() || password.length()>512) {
                form(r,401,"Неверный логин или пароль.");return;
            }
            if (!reserve() || !checks.tryAcquire()) {
                r.setHeader("Retry-After","60");form(r,429,"Слишком много попыток. Попробуйте через минуту.");return;
            }
            boolean ok;
            try {ok=matches(user,password);} finally {checks.release();}
            if(!ok) {form(r,401,"Неверный логин или пароль.");return;}
            if(session!=null) session.invalidate();
            q.getSession(true).setAttribute(SIGNED_IN,System.currentTimeMillis());
            redirect(r,"/");return;
        }
        if (!active) {
            if(read && !path.startsWith("/api/")) redirect(r,"/login");
            else problem(r,401,"Требуется вход");
            return;
        }
        if (!read && !origin.equals(q.getHeader("Origin"))) {problem(r,403,"Источник запроса не совпадает с адресом CRM");return;}
        if (path.equals("/logout")) {
            if (!method.equals("POST")) {r.setHeader("Allow","POST");problem(r,405,"Используйте кнопку выхода");return;}
            session.invalidate();
            Cookie clear=new Cookie("CRMSESSION","");clear.setHttpOnly(true);clear.setSecure(origin.startsWith("https://"));
            clear.setAttribute("SameSite","Lax");clear.setPath("/");clear.setMaxAge(0);r.addCookie(clear);
            redirect(r,"/login");return;
        }
        chain.doFilter(q,r);
    }
}
