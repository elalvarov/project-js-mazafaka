import React,{useState} from "react";
import {DateTime} from "luxon";

export const frequency = weeks => weeks===2?"Раз в две недели":"Каждую неделю";
const pretty = d => d.setLocale("ru").toFormat("d MMMM yyyy");

export function useRepeat(start,zone) {
  const [weeks,setWeeks]=useState(0),[mode,setMode]=useState("count");
  const [number,setNumber]=useState("4"),[end,setEnd]=useState(null);
  const first=DateTime.fromISO(start||"",{zone});
  const until=end??(first.isValid?first.plus({weeks:(weeks||1)*3}).toISODate():"");
  // Calendar days, not elapsed 24-hour periods, including across DST changes.
  const days=DateTime.fromISO(until||"",{zone:"utc"}).diff(DateTime.fromISO(first.toISODate()||"",{zone:"utc"}),"days").days;
  const count=mode==="count"?Number(number):1+Math.floor(days/(7*(weeks||1)));
  const valid=!weeks||(first.isValid && Number.isInteger(count)&&count>=2&&count<=104);
  const last=weeks&&valid?first.plus({weeks:(count-1)*weeks}):null;
  return {weeks,setWeeks,mode,setMode,number,setNumber,until,setEnd,first,last,count,valid,
    rule:!weeks?null:mode==="count"?{weeks,count}:{weeks,until}};
}

export function RepeatFields({r,lesson}) {
  if(lesson?.seriesId!=null) return <p className="series-label">↻ {frequency(lesson.repeatWeeks)} · № {lesson.occurrenceNo}. Изменения касаются только этого занятия.</p>;
  return <div className="repeat-fields">
    <label className="field"><span>Повторять</span><select value={r.weeks} onChange={e=>r.setWeeks(Number(e.target.value))}>
      <option value={0}>Без повтора</option><option value={1}>Каждую неделю</option><option value={2}>Раз в две недели</option>
    </select></label>
    {!!r.weeks&&<><div className="form-row">
      <label className="field"><span>Окончание серии</span><select value={r.mode} onChange={e=>r.setMode(e.target.value)}>
        <option value="count">По числу занятий</option><option value="until">До даты включительно</option>
      </select></label>
      {r.mode==="count"?<label className="field"><span>Всего занятий, включая первое</span><input required type="number" min="2" max="104" step="1" value={r.number} onChange={e=>r.setNumber(e.target.value)}/></label>:
      <label className="field"><span>Дата окончания</span><input required type="date" value={r.until} min={r.first.isValid?r.first.plus({weeks:r.weeks}).toISODate():undefined} onChange={e=>r.setEnd(e.target.value)}/></label>}
    </div><p className="input-hint" aria-live="polite">{r.valid?`Занятий: ${r.count}. Первое — ${pretty(r.first)}, последнее — ${pretty(r.last)}. Время начала — ${r.first.toFormat("HH:mm")}.`:"Укажите период от 2 до 104 занятий, включая первое."}</p></>}
  </div>;
}
