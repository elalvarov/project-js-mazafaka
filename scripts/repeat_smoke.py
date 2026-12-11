"""Exercise recurring appointments in the packaged JAR, using an isolated H2 database."""
from datetime import datetime
from pathlib import Path
import tempfile
from unittest.mock import patch
from zoneinfo import ZoneInfo
from group_smoke import server

def run():
    zone=ZoneInfo('Europe/Berlin')
    def local(s):return datetime.fromisoformat(s).astimezone(zone).strftime('%Y-%m-%d %H:%M')
    def times(fr,to):return dict(startsAt=datetime.fromisoformat(fr).replace(tzinfo=zone).isoformat(),endsAt=datetime.fromisoformat(to).replace(tzinfo=zone).isoformat())
    with tempfile.TemporaryDirectory() as d, patch.dict('os.environ',{'CRM_ZONE':'Europe/Berlin'}):
        root=Path(d)
        with server(root) as (api,_):
            ids=[api('/students','POST',dict(fullName=f'Тест {i}',price=750+i,grade='',goal='',active=True))['id'] for i in range(4)]
            def body(fr,to,topic='',idx=0):
                return dict(**times(fr,to),price='500.25',studentId=ids[idx],autoTopic=not topic,topic=topic,notes='Вечером')
            def by_series(key):return sorted([r for r in api('/lessons') if r['seriesId']==key],key=lambda r:(r['occurrenceNo'],r['studentId']))
            for t in ('А','Б','В','Г'):api(f'/students/{ids[0]}/topics','POST',dict(title=t,homework='Задача'))
            # Midnight-to-midnight grid, overnight duration, DST transition in week 3.
            first=body('2025-03-17T23:30','2025-03-18T00:30')
            conflict=body('2025-04-01T00:05','2025-04-01T00:40',idx=1)
            old=api('/lessons','POST',first)['id']
            block=api('/lessons','POST',conflict)['id']
            series=dict(weeks=1,count=4,existingId=old,lesson=first)
            api('/series','POST',series,409)
            assert len(api('/lessons'))==2 and all(x['seriesId'] is None for x in api('/lessons'))
            api(f'/lessons/{block}','DELETE')
            resp=api('/series','POST',series,201);key=resp['seriesId'];assert key==old and resp['count']==4
            a=by_series(key);assert [x['topic'] for x in a]==['А','Б','В','Г']
            assert [local(x['startsAt']) for x in a]==[x+' 23:30' for x in ['2025-03-17','2025-03-24','2025-03-31','2025-04-07']]
            assert all(local(x['endsAt']).endswith('00:30') and x['price']==500.25 for x in a)
            assert datetime.fromisoformat(a[2]['startsAt']).timestamp()-datetime.fromisoformat(a[1]['startsAt']).timestamp()==(7*24-1)*3600
            api('/series','POST',series,409)
            api(f'/lessons/{a[1]["id"]}','PUT',body('2025-03-26T00:00','2025-03-26T01:00'))
            edit=by_series(key);assert [a[i]['startsAt']==edit[i]['startsAt'] for i in range(4)]==[True,False,True,True]
            api(f'/lessons/{a[0]["id"]}/complete','POST',dict(finishTopic=True))
            # Cancel one date, then stop later repetitions; keep old and completed occurrences.
            api(f'/lessons/{a[1]["id"]}/cancel','POST')
            assert [x['status'] for x in by_series(key)]==['COMPLETED','CANCELLED','PLANNED','PLANNED']
            api(f'/series/{key}/stop-from/{a[2]["id"]}','POST')
            assert [x['status'] for x in by_series(key)]==['COMPLETED','CANCELLED','CANCELLED','CANCELLED']
            api(f'/lessons/{a[-1]["id"]}','DELETE');assert len(by_series(key))==3
            # Group until-date between occurrences; manual topic repeats are separate plan items.
            group=dict(**times('2025-06-01T00:00','2025-06-01T01:00'),members=[dict(studentId=i,price='225.25') for i in ids],topic='Повторение',notes='Группа')
            g=api('/series','POST',dict(weeks=2,until='2025-07-01',event=group))['seriesId']
            gr=by_series(g);assert len(gr)==12 and len(set(x['eventId'] for x in gr))==3
            assert sorted({local(x['startsAt']) for x in gr})==['2025-06-01 00:00','2025-06-15 00:00','2025-06-29 00:00']
            assert all(x['topic']=='Повторение' and x['notes']=='Группа' and x['price']==225.25 and x['repeatWeeks']==2 for x in gr)
            assert len(set(x['topicId'] for x in gr))==12
            ed=gr[4]['eventId'];api(f'/events/{ed}','PUT',{**group,**times('2025-06-16T03:00','2025-06-16T04:00'), 'topic':'','members':group['members'][1:]})
            assert len(by_series(g))==11 and sum(x['occurrenceNo']==2 for x in by_series(g))==3
            stats=api('/stats?from=2025-06-01&to=2025-07-01');assert stats['plannedLessons']==3
            # Explicit inclusive boundary and a non-existent local time at the DST jump.
            q=dict(lesson=body('2025-09-01T05:00','2025-09-01T06:00','Повторение'),weeks=2,until='2025-09-15')
            s2=api('/series','POST',q);assert s2['count']==2
            assert len({r['topicId'] for r in by_series(s2['seriesId'])})==2
            for bad in ({'count':1,'until':None},{'count':105,'until':None},{'count':3},{'weeks':3},{'until':'2025-09-13'}):api('/series','POST',{**q,**bad},400)
            gap=body('2025-03-23T02:15','2025-03-23T03:15')
            api('/series','POST',dict(weeks=1,count=2,lesson=gap),400)
            state=api('/lessons');balances=api('/students')
        with server(root) as (api,_):
            assert api('/lessons')==state and api('/students')==balances
    print('PASS: weekly and biweekly, count and inclusive end, existing lesson conversion, group roster/price/topic snapshots, dates across midnight/DST, conflict rollback, exceptions, stats and persistence.')

if __name__=='__main__':run()
