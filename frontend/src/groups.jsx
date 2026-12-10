import React, { useState } from "react";
import { RepeatFields,useRepeat } from "./repeat";
import { DateTime } from "luxon";

const rub = new Intl.NumberFormat("ru-RU", {style:"currency",currency:"RUB",maximumFractionDigits:2});
const label = row => row.topic || (row.eventId == null ? "Индивидуальное занятие":"Групповое занятие");
export function calendarEvents(rows) {
  const groups=new Map();
  for (const l of rows) {
    const id=l.eventId??l.id;
    if(!groups.has(id)) groups.set(id,[]);
    groups.get(id).push(l);
  }
  return [...groups].map(([id,members])=>{
    const first=members.find(m=>!m.absent)||members[0];
    if(first.eventId==null) return {...first,members};
    const due=members.filter(m=>!m.absent);
    const topics=[...new Set(due.map(x=>x.topic).filter(Boolean))];
    return {...first,id,eventId:id,members,studentName:members.length===1?first.studentName:`Группа · ${members.length} уч. · ${members.slice(0,2).map(m=>m.studentName).join(", ")}${members.length>2?"…":""}`,
      topic:topics.length===1?topics[0]:topics.length?"По индивидуальным планам":"Групповое занятие",
      price:due.reduce((v,m)=>v+Math.round(100*m.price),0)/100,
      paidAmount:due.reduce((v,m)=>v+Math.round(100*m.paidAmount),0)/100};
  });
}
export function movePayload(event, start, end) {
  return {startsAt:start,endsAt:end,notes:event.notes,topic:"", members:event.members.map(m=>({studentId:m.studentId,price:m.price}))};
}
function Field({name,children}){return <label className="field"><span>{name}</span>{children}</label>;}
function Picker({students,ids,change}){
  const [filter,setFilter]=useState(""); const set=new Set(ids);
  const list=students.filter(s=>s.active||set.has(s.id));
  return <section className="roster-picker"><div className="group-head"><b>Участники · {ids.length}</b>
    <button className="text-button" type="button" onClick={()=>change(list.map(s=>s.id))}>Выбрать всех</button>
    <button className="text-button" type="button" onClick={()=>change([])}>Снять выбор</button></div>
    <input aria-label="Поиск участников" placeholder="Найти ученика…" value={filter} onChange={e=>setFilter(e.target.value)}/>
    <div className="roster-list">{list.filter(s=>s.fullName.toLowerCase().includes(filter.trim().toLowerCase())).map(s=><label key={s.id} className="checkbox"><input type="checkbox" checked={set.has(s.id)} onChange={e=>change(e.target.checked?[...ids,s.id]:ids.filter(id=>id!==s.id))}/>{s.fullName}{!s.active?" · неактивен":""}</label>)}</div>
    {!students.some(s=>s.active)&&<p className="input-hint">Сначала добавьте активного ученика.</p>}</section>;
}
export function TeamEditor({team,students,save,busy}) {
  const [name,N]=useState(team?.name||""),[ids,I]=useState(team?.studentIds||[]);
  return <form onSubmit={e=>{e.preventDefault();save({name,studentIds:ids});}}><div className="modal-body">
    <Field name="Название группы"><input autoFocus required maxLength={120} value={name} onChange={e=>N(e.target.value)}/></Field>
    <Picker students={students} ids={ids} change={I}/><p className="input-hint">Изменение состава не меняет уже созданные занятия.</p></div>
    <div className="modal-actions"><button className="primary" disabled={busy||ids.length<2||!name.trim()}>Сохранить группу</button></div></form>;
}
export function GroupForm({students,teams,lesson,studentId,initialIds,start,end,zone,busy,save,topics,lessons}){
  const old=lesson?.members|| (lesson?[lesson]:[]), eligible=students.filter(s=>s.active);
  const [ids,I]=useState(initialIds|| (old.length?old.map(m=>m.studentId):[Number(studentId)||eligible[0]?.id].filter(id=>eligible.some(s=>s.id===id))));
  const [rates,R]=useState(()=>({...Object.fromEntries(students.map(s=>[s.id,s.price])),...Object.fromEntries(old.map(m=>[m.studentId,m.price]))}));
  const [from,F]=useState(start),[to,T]=useState(end),[shared,H]=useState(""),[notes,N]=useState(lesson?.notes||"");
  const repeat=useRepeat(from,zone);
  const pool=new Set(ids), selected=students.filter(s=>pool.has(s.id)), instant=DateTime.fromISO(from,{zone}).toMillis();
  const slots=new Map();for(const l of lessons) if(l.status==="PLANNED" && (l.eventId??l.id)!==(lesson?.eventId??lesson?.id) && DateTime.fromISO(l.startsAt).toMillis()<instant) slots.set(l.studentId,(slots.get(l.studentId)||0)+1);
  return <form onSubmit={e=>{e.preventDefault();if(!repeat.valid||busy)return;save({startsAt:DateTime.fromISO(from,{zone}).toISO(),endsAt:DateTime.fromISO(to,{zone}).toISO(),topic:shared.trim(),notes,members:ids.map(studentId=>({studentId,price:rates[studentId]}))},repeat.rule);}}>
    <div className="modal-body">
      {!!teams.length&&<Field name="Взять состав группы"><select defaultValue="" onChange={e=>{const g=teams.find(g=>String(g.id)===e.target.value);if(g)I(g.studentIds.filter(id=>eligible.some(s=>s.id===id)));e.target.value="";}}><option value="">Выбрать состав…</option>{teams.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>}
      <Picker students={students} ids={ids} change={I}/>
      <div className="form-row"><Field name="Начало"><input type="datetime-local" required value={from} onChange={e=>F(e.target.value)}/></Field><Field name="Окончание"><input type="datetime-local" required min={from} value={to} onChange={e=>T(e.target.value)}/></Field></div>
      <p className="input-hint">Время: {zone}. Одно событие для всего состава.</p>
      <RepeatFields r={repeat} lesson={lesson}/>
      <Field name="Общая тема (необязательно)"><input maxLength={300} value={shared} onChange={e=>H(e.target.value)} placeholder="Оставить темы из планов учеников"/></Field>
      <details><summary>Темы и стоимость каждого · всего {rub.format(ids.reduce((n,id)=>n+Math.round(Number(rates[id]||0)*100),0)/100)}</summary>
       {selected.map(s=><div className="group-member-price" key={s.id}><div><b>{s.fullName}</b><small>{shared.trim()||topics[s.id]?.filter(t=>!t.completedAt)[slots.get(s.id)||0]?.title||"Тема пока не задана"}</small></div>
       <Field name="Тариф, ₽"><input required type="number" min="0" max="1000000" step=".01" value={rates[s.id]} onChange={e=>R({...rates,[s.id]:e.target.value})}/></Field></div>)}</details>
      <Field name="Комментарий к занятию"><textarea maxLength={4000} value={notes} onChange={e=>N(e.target.value)}/></Field></div>
    <div className="modal-actions"><button className="primary" disabled={busy||!ids.length||!from||!to||to<=from||!repeat.valid}>{repeat.weeks?"Сохранить серию":"Сохранить занятие"}</button></div></form>;
}
export function GroupDetail({lesson:l,busy,now,edit,complete,cancel,remove,payment,dateLabel,openNotes,students}){
 const [result,R]=useState(()=>Object.fromEntries(l.members.map(m=>[m.studentId,{studentId:m.studentId,present:true,topic:m.topic||"",homework:null,finishTopic:true}])));
 const [common,C]=useState(""),[hw,H]=useState(""),[taking,A]=useState(false);
 const set=(id,patch)=>R({...result,[id]:{...result[id],...patch}}),planned=l.status==="PLANNED",future=DateTime.fromISO(l.endsAt).toMillis()>now;
 return <form onSubmit={e=>{e.preventDefault();complete(l,{results:Object.values(result)});}}><div className="modal-body">
 <h3>Групповое занятие · {l.members.length} уч.</h3><p>{dateLabel(l.startsAt)} — {dateLabel(l.endsAt)} · {l.status==="COMPLETED"?"Проведено":planned?"Запланировано":"Отменено"}</p>
 {l.notes&&<p className="note-block">{l.notes}</p>}
 {taking&&<details><summary>Общая тема и ДЗ для присутствующих</summary><Field name="Общая тема"><input maxLength={300} value={common} onChange={e=>C(e.target.value)}/></Field><Field name="Общее ДЗ"><textarea maxLength={4000} value={hw} onChange={e=>H(e.target.value)}/></Field><button type="button" className="secondary" onClick={()=>R(Object.fromEntries(Object.entries(result).map(([id,r])=>[id,r.present?{...r,topic:common.trim()||r.topic,homework:hw.trim()||r.homework}:r])))}>Применить заполненные поля</button></details>}
 {l.members.map(m=>{const r=result[m.studentId];return <section className="group-result" key={m.studentId}><div className="group-head"><b>{m.studentName}</b><span>{m.absent?"Отсутствовал · без начисления":rub.format(m.price)}</span></div>
 {taking?<><label className="checkbox"><input type="checkbox" checked={r.present} onChange={e=>set(m.studentId,{present:e.target.checked})}/>Присутствовал</label>
 {r.present&&<><Field name="Что прошли"><input required maxLength={300} value={r.topic} onChange={e=>set(m.studentId,{topic:e.target.value})}/></Field>
 <label className="checkbox"><input type="checkbox" checked={r.finishTopic} onChange={e=>set(m.studentId,{finishTopic:e.target.checked})}/>Тема завершена</label>
 <Field name="Домашнее задание"><textarea maxLength={4000} placeholder="По учебному плану" value={r.homework??""} onChange={e=>set(m.studentId,{homework:e.target.value})}/></Field></>}</>:<>
 <small>{label(m)}{!m.absent&&l.status!=="CANCELLED"&&` · Покрыто оплатами: ${rub.format(m.paidAmount)}`}</small>
 {m.givenHomework&&<small>ДЗ: {m.givenHomework}</small>}
 <div className="button-row"><button type="button" className="text-button" onClick={()=>openNotes(students.find(s=>s.id===m.studentId))}>ДЗ и заметки ученика</button>
 {!m.absent&&l.status!=="CANCELLED"&&<button type="button" className="text-button" onClick={()=>payment(m)}>Записать оплату</button>}</div></>}
 </section>;})}
 {future&&planned&&<p className="input-hint">Проведение доступно после окончания занятия.</p>}</div>
 {l.status!=="COMPLETED"&&<div className="modal-actions group-actions">{!taking&&<><button type="button" className="text-button danger" disabled={busy} onClick={()=>window.confirm("Удалить занятие для всего состава?")&&remove(l)}>Удалить занятие</button>{planned&&<><button type="button" className="text-button danger" disabled={busy} onClick={()=>window.confirm("Отменить занятие для всего состава?")&&cancel(l)}>Отменить занятие</button><button type="button" className="secondary" onClick={()=>edit(l)}>Изменить</button></>}</>}
 {planned&&(taking?<button className="primary" disabled={busy||!Object.values(result).some(r=>r.present)||Object.values(result).some(r=>r.present&&!r.topic.trim())}>Подтвердить проведение</button>:<button type="button" className="primary" disabled={busy||future} onClick={e=>{e.preventDefault();A(true);}}>Провести</button>)}</div>}</form>;
}
