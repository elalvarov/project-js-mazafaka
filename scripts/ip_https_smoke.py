"""Exercise the real embedded HTTPS listener and packaged IP TLS settings. Never contacts a CA."""
import http.client, http.cookiejar, json, os, secrets, socket, ssl, subprocess, sys, tempfile, time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, build_opener, HTTPRedirectHandler, HTTPSHandler, HTTPCookieProcessor, ProxyHandler
from test_login import record, write

ROOT=Path(__file__).resolve().parents[1]
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*a):return None

def run():
    with tempfile.TemporaryDirectory() as tmp:
        d=Path(tmp).resolve()
        def openssl(*args):
            subprocess.run(['openssl',*args],cwd=d,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
        openssl('req','-x509','-newkey','rsa:2048','-nodes','-keyout','ca.key','-out','ca.crt','-days','1','-subj','/CN=Temporary IP test CA','-addext','basicConstraints=critical,CA:TRUE')
        openssl('genrsa','-traditional','-out','privkey.pem','2048')
        openssl('req','-new','-key','privkey.pem','-out','leaf.csr','-subj','/CN=127.0.0.1')
        (d/'extensions').write_text('basicConstraints=critical,CA:FALSE\nsubjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n')
        openssl('x509','-req','-in','leaf.csr','-CA','ca.crt','-CAkey','ca.key','-CAcreateserial','-days','1','-extfile','extensions','-out','leaf.pem')
        (d/'fullchain.pem').write_bytes((d/'leaf.pem').read_bytes()+(d/'ca.crt').read_bytes())
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'https://127.0.0.1:{port}'
        pw=secrets.token_urlsafe(24);write(d/'account.json',record('Тест',pw))
        env=dict(os.environ,CRM_AUTH_FILE=str(d/'account.json'),CRM_ORIGIN=origin,PORT=str(port),SERVER_ADDRESS='0.0.0.0',CRM_DEMO='false',CREDENTIALS_DIRECTORY=str(d),SPRING_CONFIG_ADDITIONAL_LOCATION=(ROOT/'deploy/ip/server.properties').as_uri(),DB_URL=f'jdbc:h2:file:{d}/data/tutor-crm;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE',DB_USER='sa',DB_PASSWORD='',SPRING_PROFILES_ACTIVE='default')
        ctx=ssl.create_default_context(cafile=str(d/'ca.crt'))
        cookies=http.cookiejar.CookieJar()
        client=build_opener(ProxyHandler({}),HTTPCookieProcessor(cookies),HTTPSHandler(context=ctx),NoRedirect())
        def req(path,status,data=None,content=None,allow=True):
            headers={'Origin':origin} if allow else {}
            if content:headers['Content-Type']=content
            try:res=client.open(Request(origin+path,data=data,headers=headers),timeout=3)
            except HTTPError as e:res=e
            with res:
                assert res.status==status,(path,res.status,status)
                return res.headers,res.read()
        def login(pw1):return req('/login',303,urlencode({'username':'Тест','password':pw1}).encode(),'application/x-www-form-urlencoded')
        def start():
            p=subprocess.Popen(['java',f'-Djava.io.tmpdir={d}','-jar',str(ROOT/'app/tutor-crm.jar')],cwd=d,env=env,stdout=log,stderr=log)
            try:
                for _ in range(220):
                    if p.poll() is not None:raise RuntimeError('Embedded server did not start')
                    try:req('/login',200);return p
                    except (TimeoutError,ConnectionError,URLError):time.sleep(.1)
                raise RuntimeError('HTTPS readiness timeout')
            except BaseException:p.terminate();p.wait(timeout=20);raise
        with (d/'server.log').open('ab') as log:
            p=start()
            try:
                assert req('/',303)[0]['Location']=='/login'
                assert 'Вход в кабинет'.encode() in req('/login',200)[1]
                req('/api/students',401)
                req('/login',401,urlencode({'username':'Тест','password':'wrong'}).encode(),'application/x-www-form-urlencoded')
                headers,_=login(pw)
                assert headers['Location']=='/' and all(x in headers['Set-Cookie'] for x in ('HttpOnly','Secure','SameSite=Lax'))
                assert b'id="root"' in req('/calendar-24h',200)[1]
                row=json.dumps(dict(fullName='Тест IP',price=100,active=True)).encode()
                req('/api/students',403,row,'application/json',allow=False)
                req('/api/students',201,row,'application/json')
                req('/logout',303,b'');req('/api/students',401)
            finally:p.terminate();p.wait(timeout=20)
            p=start()
            try:
                req('/api/students',401);login(pw)
                assert [s['fullName'] for s in json.loads(req('/api/students',200)[1])]==['Тест IP']
                assert (d/'data/tutor-crm.mv.db').is_file()
            finally:p.terminate();p.wait(timeout=20)
    print('PASS: packaged JAR on a literal IP via verified native TLS, IP SAN, login, secure cookie, private calendar/API, logout and persistence after restart.')
if __name__=='__main__':run()
