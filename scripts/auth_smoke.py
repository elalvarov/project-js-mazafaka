"""Exercise the shipped server, including a browser-style cookie jar over local TLS.
Requires Python 3.9+, Java 17 and openssl. No public DNS, services or user files."""
import http.client, http.cookiejar, http.server, json, os, secrets, socket, ssl, subprocess, tempfile, threading, time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import build_opener, ProxyHandler, HTTPRedirectHandler, HTTPCookieProcessor, HTTPSHandler, Request
from test_login import write, record

JAR=Path(__file__).resolve().parents[1]/'app'/'tutor-crm.jar'
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):return None

def run():
    with tempfile.TemporaryDirectory() as directory:
        d=Path(directory).resolve()
        with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
        class Proxy(http.server.BaseHTTPRequestHandler):
            def forward(self):
                conn=http.client.HTTPConnection('127.0.0.1',port,timeout=8)
                try:
                    n=int(self.headers.get('Content-Length',0))
                    conn.request(self.command,self.path,self.rfile.read(n) if n else None,dict(self.headers))
                    res=conn.getresponse();data=res.read();self.send_response(res.status)
                    for k,v in res.getheaders():
                        if k.lower() not in ('connection','transfer-encoding','content-length','server','date'): self.send_header(k,v)
                    self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
                finally:conn.close()
            do_GET=do_POST=do_DELETE=forward
            def log_message(self,*args):pass
        proxy=http.server.ThreadingHTTPServer(('127.0.0.1',0),Proxy)
        domain='https://localhost:'+str(proxy.server_port)
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',str(d/'key'),'-out',str(d/'cert')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
        tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(d/'cert',d/'key')
        proxy.socket=tls.wrap_socket(proxy.socket,server_side=True)
        thread=threading.Thread(target=proxy.serve_forever,daemon=True);thread.start()
        jar=http.cookiejar.CookieJar()
        client=build_opener(ProxyHandler({}),HTTPSHandler(context=ssl.create_default_context(cafile=str(d/'cert'))),HTTPCookieProcessor(jar),NoRedirect())
        login='Репетитор';password=secrets.token_urlsafe(18)+'Я'
        auth=d/'account.json'
        env=dict(os.environ,CRM_AUTH_FILE=str(auth),CRM_ORIGIN=domain,CRM_DEMO='false',PORT=str(port),SERVER_ADDRESS='127.0.0.1',DB_URL=f'jdbc:h2:file:{d}/db;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE',DB_USER='sa',DB_PASSWORD='',SPRING_PROFILES_ACTIVE='default')
        def start():return subprocess.Popen(['java',f'-Djava.io.tmpdir={d}','-jar',str(JAR)],cwd=d,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        def req(status,path,method='GET',data=None,origin=None,headers=None):
            hdr=dict(headers or {})
            if origin:hdr['Origin']=origin
            if isinstance(data,dict):hdr['Content-Type']='application/x-www-form-urlencoded'; data=urlencode(data).encode()
            try:r=client.open(Request(domain+path,method=method,data=data,headers=hdr),timeout=6)
            except HTTPError as e:r=e
            with r:
                assert r.status==status,(path,r.status,status)
                return r.headers,r.read()
        def wait(p):
            for _ in range(250):
                if p.poll() is not None:raise RuntimeError('Server exited')
                try:
                    with socket.create_connection(('127.0.0.1',port),timeout=.4):break
                except OSError:time.sleep(.1)
            req(200,'/login')
        try:
            closed=start()
            try: assert closed.wait(timeout=35)!=0, 'must require account'
            finally:
                if closed.poll() is None:closed.terminate();closed.wait()
            write(auth,record(login,password))
            p=start()
            try:
                wait(p)
                for name in ['/','/calendar-24h','/index.html']: assert req(303,name)[0]['Location']=='/login'
                assert 'Вход в кабинет'.encode() in req(200,'/login')[1]
                for path in ('/api/students','/api/lessons','/api/teams','/api/config','/api/payments','/api/topics','/api/stats'):req(401,path)
                req(401,'/api/students','POST',b'{}')
                fields=dict(username=login,password=password)
                req(401,'/login','POST',dict(username=login,password='ошибка'),domain)
                req(403,'/login','POST',fields,'https://other.invalid')
                headers,_=req(303,'/login','POST',fields,domain)
                assert headers['Location']=='/' and all(flag in headers['Set-Cookie'] for flag in ['HttpOnly','Secure','SameSite=Lax','Path=/'])
                session=next(iter(jar));assert session.secure
                assert b'id="root"' in req(200,'/calendar-24h')[1]
                req(403,'/api/students','POST',b'{}')
                req(403,'/api/students','POST',b'{}','https://other.invalid')
                student=dict(fullName='Проверка VPS',grade='',goal='',price=500,active=True)
                req(201,'/api/students','POST',json.dumps(student).encode(),domain,{'Content-Type':'application/json'})
                req(405,'/logout');req(403,'/logout','POST',b'', 'https://other.invalid')
                assert req(303,'/logout','POST',b'',domain)[0]['Location']=='/login'
                assert not list(jar)
                req(401,'/api/students',headers={'Cookie':session.name+'='+session.value})
                req(303,'/login','POST',fields,domain)
                p.terminate();p.wait(timeout=20);p=start();wait(p)
                req(401,'/api/students')
                req(303,'/login','POST',fields,domain)
                assert len(json.loads(req(200,'/api/students')[1]))==1
                req(303,'/logout','POST',b'',domain)
                for i in range(11):req(401,'/login','POST',dict(username=login,password='ошибка'),domain)
                assert req(429,'/login','POST',fields,domain)[0]['Retry-After']=='60'
            finally:p.terminate();p.wait(timeout=20)
        finally:proxy.shutdown();proxy.server_close();thread.join()
    print('PASS: account required, guest/login/secure session, origin validation, logout and invalidation, restart persistence, attempt limit over local TLS.')
if __name__=='__main__':run()
