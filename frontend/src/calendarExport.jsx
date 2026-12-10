import React,{useState} from "react";
import {DateTime} from "luxon";
const utc=x=>DateTime.fromISO(x).toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'");
const members=e=>e.members||[e];
const name=e=>members(e).map(m=>m.studentName).join(", ")+" — "+(e.topic||(e.eventId==null?"Индивидуальное занятие":"Групповое занятие"));
const esc=s=>String(s??"").replace(/\\/g,"\\\\").replace(/\r\n?|\n/g,"\\n").replace(/;/g,"\\;").replace(/,/g,"\\,");
function fold(line){const enc=new TextEncoder();let count=0,out="";for(const c of line){const n=enc.encode(c).length;if(count+n>75){out+="\r\n ";count=1;}out+=c;count+=n;}return out;}
export function googleLink(e,zone){return "https://calendar.google.com/calendar/r/eventedit?"+new URLSearchParams({action:"TEMPLATE",text:name(e),dates:utc(e.startsAt)+"/"+utc(e.endsAt),ctz:zone,details:e.notes||""});}
export function buildICS(events,details,namespace){return ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Praktika//Tutor Calendar//RU","CALSCALE:GREGORIAN",...events.flatMap(e=>["BEGIN:VEVENT","UID:"+namespace+"-"+e.id+"@praktika.local","DTSTAMP:"+utc(DateTime.utc().toISO()),"DTSTART:"+utc(e.startsAt),"DTEND:"+utc(e.endsAt),"SUMMARY:"+esc(name(e)),...(details?["DESCRIPTION:"+esc([e.notes,...members(e).filter(m=>m.givenHomework).map(m=>m.studentName+": "+m.givenHomework)].filter(Boolean).join("\n"))]:[]),"END:VEVENT"]),"END:VCALENDAR"].map(fold).join("\r\n")+"\r\n";}
export function ExportForm({events,students,range,zone,namespace}){
 const [from,F]=useState(range.from),[to,T]=useState(range.to),[sid,S]=useState(""),[status,U]=useState(""),[details,D]=useState(false),[done,Z]=useState(false);
 const rows=events.filter(e=>{let d=DateTime.fromISO(e.startsAt).setZone(zone).toISODate();return e.status!=="CANCELLED"&&(!status||e.status===status)&&d>=from&&d<=to&&(!sid||members(e).some(m=>m.studentId===Number(sid)&&!m.absent));});
 return <form onSubmit={e=>{e.preventDefault();const url=URL.createObjectURL(new Blob([buildICS(rows,details,namespace)],{type:"text/calendar;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="praktika-"+from+"-"+to+".ics";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);Z(true);}}>
 <div className="modal-body"><p>Для импорта в Google Календарь на компьютере: Настройки → Импорт и экспорт. Изменения после импорта не синхронизируются.</p>
 <div className="form-row"><label className="field">С<input type="date" required value={from} onChange={e=>F(e.target.value)}/></label><label className="field">По<input type="date" required min={from} value={to} onChange={e=>T(e.target.value)}/></label></div>
 <label className="field">Ученик<select value={sid} onChange={e=>S(e.target.value)}><option value="">Все ученики</option>{students.map(s=><option key={s.id} value={s.id}>{s.fullName}</option>)}</select></label>
 <label className="field">Занятия<select value={status} onChange={e=>U(e.target.value)}><option value="">Все, кроме отменённых</option><option value="PLANNED">Запланированные</option><option value="COMPLETED">Проведённые</option></select></label>
 <label className="checkbox"><input type="checkbox" checked={details} onChange={e=>D(e.target.checked)}/>Включить комментарии и выданное ДЗ</label><p>Событий: {rows.length}. Групповое занятие экспортируется один раз с именами участников.</p>{done&&<p role="status">Файл скачан.</p>}</div><div className="modal-actions"><button className="primary" disabled={!rows.length||!from||!to||from>to}>Скачать .ics</button></div></form>;
}
