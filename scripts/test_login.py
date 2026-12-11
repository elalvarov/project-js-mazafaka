"""Shared disposable account for packaged JAR regression tests; never writes deployment credentials."""
import http.cookiejar
import secrets
import sys
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import build_opener, ProxyHandler, HTTPCookieProcessor, Request

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'deploy'))
from account import write, record


def setup(root, base):
    password=secrets.token_urlsafe(24)
    path=root/'test-account.json'
    write(path,record('Тест',password))
    client=build_opener(ProxyHandler({}),HTTPCookieProcessor(http.cookiejar.CookieJar()))
    client.addheaders=[('Origin',base)]
    def sign_in():
        with client.open(Request(base+'/login',data=urlencode({'username':'Тест','password':password}).encode()),timeout=10) as r:
            assert r.geturl()==base+'/'
    return client,dict(CRM_ORIGIN=base,CRM_AUTH_FILE=str(path)),sign_in
