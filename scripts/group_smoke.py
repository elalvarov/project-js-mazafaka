"""Black box regression checks against the packaged local JAR. Only temporary databases."""
import json, os, socket, subprocess, tempfile, time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener
from contextlib import contextmanager
from datetime import date,timedelta
from test_login import setup
JAR=Path(__file__).resolve().parents[1]/'app'/'tutor-crm.jar'

@contextmanager
def server(root,jar=JAR):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    base=f'http://127.0.0.1:{port}'
    client,auth,sign_in=setup(root,base)
    def api(path,method='GET',body=None,status=None):
        req=Request(base+'/api'+path,data=json.dumps(body).encode() if body is not None else None,method=method,headers={'Content-Type':'application/json'})
        try:r=client.open(req,timeout=45)
        except HTTPError as ex:r=ex
        with r:
            data=r.read()
            assert (r.status==status if status else 200<=r.status<300),(path,r.status) # Never print user data.
            return json.loads(data) if data else None
    env=dict(os.environ,PORT=str(port),SERVER_ADDRESS='127.0.0.1',DB_URL=f'jdbc:h2:file:{root}/db;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;WRITE_DELAY=0',DB_USER='sa',DB_PASSWORD='',CRM_DEMO='false',SPRING_PROFILES_ACTIVE='default')
    env.update(auth)
    with (root/'server.log').open('ab') as log:
        p=subprocess.Popen(['java',f'-Djava.io.tmpdir={root}','-jar',str(jar)],cwd=root,env=env,stdout=log,stderr=log)
        try:
            for _ in range(240):
                if p.poll() is not None: raise RuntimeError('Server did not start; check temporary log')
                try:
                    with client.open(base+'/login',timeout=2): pass
                    sign_in(); api('/config'); break
                except (OSError,URLError,AssertionError):time.sleep(.1) # H2 startup runners may still be finishing.
            else:raise RuntimeError('Server did not start')
            yield api,base
        finally:
            p.terminate();p.wait(timeout=20)

def main():
    with tempfile.TemporaryDirectory() as d:
        root=Path(d).resolve()
        with server(root) as (api,_):
            day=(date.fromisoformat(api('/config')['today'])-timedelta(days=2)).isoformat()
            ids=[api('/students','POST',dict(fullName=f'Ученик {i}',grade='9',goal='',price=500+i,active=True))['id'] for i in range(12)]
            for s in ids[:3]:
                for title in ['А','Б']:api(f'/students/{s}/topics','POST',dict(title=title,homework=title))
            def payload(hour,who):
                return dict(startsAt=f'{day}T{hour:02}:00:00+07:00',endsAt=f'{day}T{hour+1:02}:00:00+07:00',topic='',notes='Тест группы',members=[dict(studentId=s,price='375.25') for s in who])
            def rows(key):return [x for x in api('/lessons') if x['eventId']==key]
            def topics(key):return {r['studentId']:r['topic'] for r in rows(key)}
            team=api('/teams','POST',dict(name='Весь список',studentIds=ids))
            event=api('/events','POST',payload(14,ids))
            assert len(rows(event))==12
            api('/teams/'+str(team),'PUT',dict(name='Новый состав',studentIds=ids[:2]))
            assert len(rows(event))==12
            early=api('/events','POST',payload(12,ids[:2]))
            assert topics(event)[ids[0]]=='Б' and topics(event)[ids[2]]=='А'
            api('/events/'+str(early),'PUT',payload(16,ids[:2]))
            assert topics(event)[ids[0]]=='А'
            api('/events/'+str(early),'PUT',payload(14,ids[:2]),409)
            assert rows(early)[0]['startsAt'][11:13] in ('16','09') # H2 may retain offset or UTC
            api('/events/'+str(early)+'/cancel','POST');api('/events/'+str(early),'DELETE')
            api('/events','POST',payload(10,[ids[0],ids[0]]),400)
            api('/events','POST',payload(10,[ids[0],999999]),409)
            assert len(api('/lessons'))==12
            planned=api(f'/stats?from={day}&to={day}');assert planned['plannedLessons']==1
            api(f'/lessons/{rows(event)[0]["id"]}/cancel','POST',status=409)
            api(f'/students/{ids[0]}/passed','PUT',dict(passed='Ручная заметка'))
            api('/payments','POST',dict(studentId=ids[0],paidOn=day,amount=500,comment=''))
            results=[dict(studentId=s,present=i!=1,topic='А' if i<3 else 'Общая тема',finishTopic=True,homework='Домашнее задание') for i,s in enumerate(ids)]
            bad=[{**x} for x in results];bad[-1]['topic']=''
            api(f'/events/{event}/complete','POST',dict(results=bad),400)
            assert all(r['status']=='PLANNED' for r in rows(event))
            for _ in range(2):api(f'/events/{event}/complete','POST',dict(results=results))
            part={r['studentId']:r for r in rows(event)}
            assert part[ids[1]]['absent'] and part[ids[1]]['paidAmount']==0
            assert part[ids[0]]['givenHomework']=='Домашнее задание'
            assert part[ids[0]]['calendarStatus']=='PAID' and part[ids[2]]['calendarStatus']=='UNPAID'
            students={s['id']:s for s in api('/students')}
            assert students[ids[0]]['balance']==124.75 and students[ids[1]]['balance']==0
            assert students[ids[0]]['passed']=='Ручная заметка'
            assert not api(f'/students/{ids[1]}/topics')[0]['completedAt']
            stats=api(f'/stats?from={day}&to={day}')
            assert stats['completedLessons']==1 and stats['charged']==375.25*11
            assert sum(s['lessonCount'] for s in stats['students'])==11
            api(f'/events/{event}','DELETE',status=409)
            # Convert individual appointment to a group, then remove its original member.
            single=api('/lessons','POST',dict(studentId=ids[0],startsAt=f'{day}T09:00:00+07:00',endsAt=f'{day}T10:00:00+07:00',price=25,topic='',notes=''))
            key=single['id']
            api(f'/events/{key}','PUT',payload(9,ids[:3]));api(f'/events/{key}','PUT',payload(8,ids[1:4]))
            assert {r['studentId'] for r in rows(key)}==set(ids[1:4])
            api(f'/events/{key}','DELETE')
            snap=api('/lessons');namespace=api('/config')['calendarId']
        with server(root) as (api,_):
            assert api('/lessons')==snap and api('/config')['calendarId']==namespace
    print('PASS: group scheduling, all 12 students, template snapshots, move/cancel/delete, conflict rollback, individual-to-group, attendance, finance, progress, persistence.')

if __name__=='__main__':main()
