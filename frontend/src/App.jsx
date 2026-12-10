import React, { useEffect, useId, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import luxonPlugin from "@fullcalendar/luxon3";
import ruLocale from "@fullcalendar/core/locales/ru";
import { DateTime } from "luxon";
import { api } from "./api";
import { calendarEvents, movePayload, TeamEditor, GroupForm, GroupDetail } from "./groups";
import { ExportForm, googleLink } from "./calendarExport";
import { frequency, RepeatFields, useRepeat } from "./repeat";
import "./styles.css";

const nav = [
  ["calendar", "Календарь", "calendar"],
  ["students", "Ученики", "people"],
  ["groups", "Группы", "people"],
  ["payments", "Оплаты", "wallet"],
  ["plan", "Учебный план", "book"],
  ["stats", "Статистика", "chart"],
];
const money = (value) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 2,
  }).format(value || 0);
const initials = (name) =>
  name
    .split(" ")
    .slice(0, 2)
    .map((s) => s[0])
    .join("");
const statusText = {
  PLANNED: "Запланировано",
  COMPLETED: "Проведено",
  CANCELLED: "Отменено",
};
const calendarStatusText = {
  PAID: "Оплачено",
  UNPAID: "Не оплачено",
  PLANNED: "Запланировано",
  CANCELLED: "Отменено",
};
function calendarStatus(lesson, now) {
  if (lesson.status === "CANCELLED") return "CANCELLED";
  if (DateTime.fromISO(lesson.endsAt).toMillis() > now) return "PLANNED";
  return Number(lesson.paidAmount || 0) >= Number(lesson.price)
    ? "PAID"
    : "UNPAID";
}
function Icon({ name, size = 20 }) {
  const paths = {
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="3" />
        <path d="M7 3v4m10-4v4M3 11h18m-13 4h2m4 0h2" />
      </>
    ),
    people: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 21v-3a6 6 0 0 1 12 0v3m2-16a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 4v3" />
      </>
    ),
    wallet: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="3" />
        <path d="M3 8h15m3 5h-6v5h6m-4-2h.01M6 5V3h11v2" />
      </>
    ),
    book: (
      <>
        <path d="M12 5v16M3 4h5a4 4 0 0 1 4 2 4 4 0 0 1 4-2h5v15h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3z" />
      </>
    ),
    chart: (
      <>
        <path d="M4 3v18h17M8 16v-4m5 4V6m5 10V9" />
      </>
    ),
    plus: <path d="M12 5v14M5 12h14" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
    check: <path d="m5 12 4 4L19 6" />,
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] || paths.calendar}
    </svg>
  );
}
function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
function Empty({ children }) {
  return (
    <div className="empty">
      <Icon name="book" size={28} />
      <p>{children}</p>
    </div>
  );
}
function Balance({ value }) {
  return (
    <span
      className={`balance ${value < 0 ? "negative" : value > 0 ? "positive" : ""}`}
    >
      {money(value)}
    </span>
  );
}
function Modal({ title, close, children, busy }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const previous = document.activeElement;
    ref.current.showModal();
    return () => {
      if (ref.current?.open) ref.current.close();
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="modal-head">
        <h2 id={titleId}>{title}</h2>
        <button
          className="icon-button"
          aria-label="Закрыть"
          disabled={busy}
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  );
}

function App() {
  const [page, setPage] = useState("calendar");
  const [config, setConfig] = useState(null);
  const [students, setStudents] = useState([]);
  const [lessons, setLessons] = useState([]);
  const [teams,setTeams]=useState([]);
  const [calRange,setCalRange]=useState(null);
  const calendarPanel = useRef(null);
  const timeGrid = calRange?.viewType === "timeGridDay" || calRange?.viewType === "timeGridWeek";
  function jumpToSlot(time) {
    calendarPanel.current?.querySelector(`.fc-timegrid-slot-lane[data-time="${time}"]`)
      ?.scrollIntoView({block: "center"});
  }
  const events=React.useMemo(()=>calendarEvents(lessons),[lessons]);
  const [payments, setPayments] = useState([]);
  const [topics, setTopics] = useState({});
  const [range, setRange] = useState(null);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [query, setQuery] = useState("");
  const [activeOnly, setActiveOnly] = useState(true);
  const [planStudent, setPlanStudent] = useState("");
  const [planDetailOpen, setPlanDetailOpen] = useState(false);
  const [planQuery, setPlanQuery] = useState("");
  const [now, setNow] = useState(Date.now());
  const statSequence = useRef(0);
  const zone = config?.zone || "Asia/Krasnoyarsk";
  const today = config?.today || DateTime.now().setZone(zone).toISODate();
  const dt = (iso) => DateTime.fromISO(iso, { zone }).setZone(zone);
  const dateLabel = (iso) => dt(iso).setLocale("ru").toFormat("d MMM, HH:mm");
  const inputDate = (iso) => dt(iso).toFormat("yyyy-MM-dd'T'HH:mm");

  async function loadData() {
    const [s, l, p, gs, ts] = await Promise.all([
      api("/students"),
      api("/lessons"),
      api("/payments"), api("/teams"),api("/topics"),
    ]);
    const by={}; for(const t of ts) (by[t.studentId]??=[]).push(t);
    setTeams(gs);
    setStudents(s);
    setLessons(l);
    setPayments(p);
    setTopics(by);
    setPlanStudent((current) => current || String(s[0]?.id || ""));
  }
  useEffect(() => {
    (async () => {
      try {
        const c = await api("/config");
        setConfig(c);
        const month = DateTime.fromISO(c.today, { zone: c.zone });
        setRange({
          from: month.startOf("month").toISODate(),
          to: month.endOf("month").toISODate(),
        });
        await loadData();
      } catch (e) {
        setError(
          `Не удалось загрузить CRM: ${e.message}. Проверьте, что сервер запущен.`,
        );
      } finally {
        setLoading(false);
      }
    })();
  }, []);
  async function loadStats() {
    if (!range?.from || !range?.to) return;
    const sequence = ++statSequence.current;
    try {
      const data = await api(`/stats?from=${range.from}&to=${range.to}`);
      if (sequence === statSequence.current) setStats(data);
    } catch (e) {
      if (sequence === statSequence.current) {
        setStats(null);
        setError(e.message);
      }
    }
  }
  useEffect(() => {
    if (range) {
      setStats(null);
      loadStats();
    }
  }, [range?.from, range?.to]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  async function mutate(action, message, close = true) {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
      if (close) setModal(null);
      await loadData();
      await loadStats();
      setNotice(message);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function newLesson(start, end, studentId = planStudent) {
    const time =
      start ||
      DateTime.fromISO(today, { zone })
        .plus({ days: 1 })
        .set({ hour: 16 })
        .toISO();
    setModal({
      type: "lesson",
      studentId,
      start: time,
      end: end || dt(time).plus({ hours: 1 }).toISO(),
    });
  }
  const upcoming = events.filter(
    (l) =>
      l.status === "PLANNED" &&
      dt(l.endsAt).toMillis() >= DateTime.now().toMillis(),
  );
  const selectedEvent=events.find(l=>l.id===modal?.id);
  function openRow(row) {setModal({type:"detail",id:row.eventId??row.id});}
  const Detail=selectedEvent?.eventId!=null?GroupDetail:LessonDetails;
  const target=l=>l.eventId==null?`/lessons/${l.id}`:`/events/${l.id}`;
  function move(info) {
    const l=info.event.extendedProps,start=info.event.start.toISOString(),end=info.event.end.toISOString();
    return api(target(l),"PUT",l.eventId==null?{...lessonPayload(l),startsAt:start,endsAt:end}:movePayload(l,start,end));
  }
  function saveAppointment(kind,input,repeat) {
    const id=modal.lesson?.id;
    if(repeat) return mutate(()=>api("/series","POST",{existingId:id??null,...repeat,[kind]:input}),"Серия занятий сохранена");
    const route=kind==="event"?"/events":"/lessons";
    return mutate(()=>api(id==null?route:route+"/"+id,id==null?"POST":"PUT",input),"Занятие сохранено");
  }
  function stopSeries(l) {
    const remaining=events.filter(e=>e.seriesId===l.seriesId&&e.occurrenceNo>=l.occurrenceNo&&e.status==="PLANNED").length;
    if(window.confirm("Отменить это и следующие запланированные занятия серии ("+remaining+")? Проведённые занятия сохранятся."))
      mutate(()=>api(`/series/${l.seriesId}/stop-from/${l.id}`,"POST"),"Повторы отменены");
  }
  const heading = nav.find((n) => n[0] === page)?.[1];
  const subtitle = {
    calendar: "Каждое занятие — на своём месте",
    students: "Люди, цели и маленькие победы",
    groups: "Сохраняйте составы для повторных занятий",
    payments: "Все поступления и баланс учеников",
    plan: "Последний урок, следующая тема и домашнее задание",
    stats: "Ваша практика в цифрах",
  }[page];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            setPage("calendar");
          }}
        >
          <span className="brand-mark">
            <Icon name="book" size={23} />
          </span>
          <span>
            практика<small>CRM РЕПЕТИТОРА</small>
          </span>
        </a>
        <div className="workspace-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav>
          {nav.map(([id, label, icon]) => (
            <button
              key={id}
              className={page === id ? "nav-item selected" : "nav-item"}
              onClick={() => {
                setPage(id);
                setError("");
              }}
            >
              <Icon name={icon} />
              {label}
              {id === "students" && (
                <span className="nav-count">
                  {students.filter((s) => s.active).length}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-note">
          <span className="online-dot" /> Личная практика
          <small>Часовой пояс: {zone}</small>
        </div>
        <div className="profile">
          <div className="avatar">Р</div>
          <div>
            Репетитор<small>Моё пространство</small>
          </div>
        </div>
      </aside>
      <main>
        <div className="topline">
          <span>
            Рабочее пространство / <b>{heading}</b>
          </span>
          <form className="logout-form" method="post" action="/logout"><button className="text-button" type="submit">Выйти</button></form>
          <span>
            {DateTime.fromISO(today).setLocale("ru").toFormat("d MMMM yyyy")}
          </span>
        </div>
        <header className="page-header">
          <div>
            <div className="eyebrow">МОЯ ПРАКТИКА</div>
            <h1>{heading}</h1>
            <p>{subtitle}</p>
          </div>
          <button
            className="primary"
            disabled={busy || loading}
            onClick={() =>
              page === "groups" ? setModal({type:"team"}) : page === "students"
                ? setModal({ type: "student" })
                : page === "payments"
                  ? setModal({ type: "payment" })
                  : newLesson()
            }
          >
            <Icon name="plus" />
            {page === "groups" ? "＋ Группа" : page === "students"
              ? "Добавить ученика"
              : page === "payments"
                ? "Записать оплату"
                : "Новое занятие"}
          </button>
        </header>
        {error && (
          <div className="alert" role="alert">
            {error}
            <button aria-label="Закрыть сообщение" onClick={() => setError("")}>
              <Icon name="close" size={16} />
            </button>
          </div>
        )}
        {notice && (
          <div className="toast" role="status">
            <Icon name="check" />
            {notice}
          </div>
        )}
        {loading ? (
          <div className="panel empty">Загружаем вашу практику…</div>
        ) : (
          <>
            {page === "calendar" && (
              <>
                <div className="summary-strip">
                  <div>
                    <span className="dot green" />
                    <b>{upcoming.length}</b> предстоящих занятий
                  </div>
                  <div>
                    <span className="dot blue" />
                    <b>{students.filter((s) => s.active).length}</b> активных
                    учеников
                  </div>
                  <div className="muted">{zone} · время занятий</div>
                </div>
                <div className="panel calendar-panel" ref={calendarPanel}>
                  <div className="calendar-tools">
                    {timeGrid && <div className="day-scale">
                      <strong>Полные сутки · 00:00–24:00</strong>
                      <button className="text-button" onClick={()=>jumpToSlot("00:00:00")}>К началу суток</button>
                      <button className="text-button" onClick={()=>jumpToSlot("23:30:00")}>К концу суток</button>
                    </div>}
                    <button className="text-button export-button" onClick={()=>setModal({type:"export"})}>Экспорт в Google</button>
                  </div>
                  <FullCalendar
                    datesSet={v=>{const r={from:dt(v.startStr).toISODate(),to:dt(v.endStr).minus({days:1}).toISODate(),viewType:v.view.type};setCalRange(prev=>prev?.from===r.from&&prev?.to===r.to&&prev?.viewType===r.viewType?prev:r);}}
                    plugins={[
                      dayGridPlugin,
                      timeGridPlugin,
                      interactionPlugin,
                      luxonPlugin,
                    ]}
                    locale={ruLocale}
                    timeZone={zone}
                    firstDay={1}
                    initialDate={today}
                    initialView="timeGridWeek"
                    headerToolbar={{
                      left: "prev,next today",
                      center: "title",
                      right: "dayGridMonth,timeGridWeek,timeGridDay",
                    }}
                    buttonText={{
                      today: "Сегодня",
                      month: "Месяц",
                      week: "Неделя",
                      day: "День",
                    }}
                    height="auto"
                    allDaySlot={false}
                    slotMinTime="00:00:00"
                    slotMaxTime="24:00:00"
                    slotDuration="00:30:00"
                    slotLabelInterval="00:30:00"
                    scrollTime="00:00:00"
                    slotLabelFormat={{hour:"2-digit",minute:"2-digit",hour12:false}}
                    nowIndicator
                    selectable
                    selectMirror
                    editable={!busy}
                    eventDurationEditable={!busy}
                    dayMaxEvents={3}
                    events={events.map((l) => ({
                      id: String(l.id),
                      title: l.studentName,
                      start: l.startsAt,
                      end: l.endsAt,
                      editable: l.status === "PLANNED" && !busy,
                      classNames: [
                        `event-${calendarStatus(l, now).toLowerCase()}`,
                      ],
                      extendedProps: l,
                    }))}
                    select={(info) => {
                      newLesson(
                        info.allDay
                          ? dt(info.startStr).set({ hour: 16 }).toISO()
                          : info.startStr,
                        info.allDay ? undefined : info.endStr,
                      );
                      info.view.calendar.unselect();
                    }}
                    eventClick={(info) => {
                      setPlanStudent(
                        String(info.event.extendedProps.studentId),
                      );
                      setModal({ type: "detail", id: Number(info.event.id) });
                    }}
                    eventContent={(info) => (
                      <div
                        className="event-content"
                        data-lesson-id={info.event.id}
                      >
                        <div className="event-meta">
                          <span>{info.timeText}</span>
                          <span className="event-state">
                            {
                              calendarStatusText[
                                calendarStatus(info.event.extendedProps, now)
                              ]
                            }
                          </span>
                        </div>
                        <b>{info.event.extendedProps.seriesId!=null&&<span title={frequency(info.event.extendedProps.repeatWeeks)}>↻ </span>}{info.event.title}</b>
                        <small>
                          {info.event.extendedProps.topic || "Индивидуальное занятие"}
                        </small>
                      </div>
                    )}
                    eventDrop={async (info) => {
                      const ok = await mutate(
                        () => move(info),
                        "Занятие перенесено",
                      );
                      if (!ok) info.revert();
                    }}
                    eventResize={async (info) => {
                      const ok = await mutate(
                        () => move(info),
                        "Продолжительность изменена",
                      );
                      if (!ok) info.revert();
                    }}
                  />
                  {timeGrid && <div className="calendar-day-end"><b>24:00</b><span>Конец суток</span></div>}
                </div>
                <div className="calendar-footer">
                  <span>
                    <i className="dot blue" /> Запланировано
                  </span>
                  <span>
                    <i className="dot green" /> Оплачено
                  </span>
                  <span>
                    <i className="dot orange" /> Не оплачено
                  </span>
                  <span>
                    <i className="dot gray" /> Отменено
                  </span>
                  <small>Оплаты покрывают занятия по хронологии</small>
                </div>
              </>
            )}
            {page==="groups"&&<div className="panel"><div className="panel-toolbar"><h2>Сохранённые группы</h2></div>{teams.length?teams.map(g=><div className="group-result" key={g.id}><div className="group-head"><b>{g.name} · {g.studentIds.length} уч.</b><button className="text-button" onClick={()=>setModal({type:"team",team:g})}>Изменить состав</button><button className="secondary" onClick={()=>{newLesson();setModal(m=>({...m,group:true,ids:g.studentIds.filter(id=>students.some(s=>s.id===id&&s.active))}));}}>Новое занятие</button></div><small>{g.studentIds.map(id=>students.find(s=>s.id===id)?.fullName).join(", ")}</small></div>):<Empty>Создайте постоянную группу или выберите участников прямо в календаре.</Empty>}</div>}
            {page === "students" && (
              <div className="panel">
                <div className="panel-toolbar">
                  <div className="search">
                    <input
                      aria-label="Поиск ученика"
                      placeholder="Найти ученика по имени…"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={activeOnly}
                      onChange={(e) => setActiveOnly(e.target.checked)}
                    />{" "}
                    Только активные
                  </label>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Ученик</th>
                        <th>Цель</th>
                        <th>Стоимость</th>
                        <th>Баланс</th>
                        <th>Статус</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {students
                        .filter(
                          (s) =>
                            (!activeOnly || s.active) &&
                            s.fullName
                              .toLowerCase()
                              .includes(query.toLowerCase()),
                        )
                        .map((s) => (
                          <tr key={s.id}>
                            <td>
                              <button
                                className="person"
                                onClick={() => {
                                  setPlanStudent(String(s.id));
                                  setModal({ type: "pupil", id: s.id });
                                }}
                              >
                                <span className="avatar">
                                  {initials(s.fullName)}
                                </span>
                                <span>
                                  <b>{s.fullName}</b>
                                  <small>{s.grade || "Класс не указан"}</small>
                                </span>
                              </button>
                            </td>
                            <td>{s.goal || "—"}</td>
                            <td>
                              {money(s.price)}
                              <small>за занятие</small>
                            </td>
                            <td>
                              <Balance value={s.balance} />
                              <small>
                                {s.balance < 0
                                  ? "задолженность"
                                  : s.balance > 0
                                    ? "аванс"
                                    : "всё оплачено"}
                              </small>
                            </td>
                            <td>
                              <span
                                className={`badge ${s.active ? "green" : "gray"}`}
                              >
                                {s.active ? "Активен" : "Неактивен"}
                              </span>
                            </td>
                            <td>
                              <button
                                className="text-button"
                                onClick={() => {
                                  setPlanStudent(String(s.id));
                                  setModal({ type: "student", student: s });
                                }}
                              >
                                Изменить
                              </button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                {!students.length && <Empty>Добавьте первого ученика</Empty>}
              </div>
            )}
            {page === "payments" && (
              <>
                <div className="metric-grid compact">
                  <Metric
                    label="Все поступления"
                    value={money(payments.reduce((a, p) => a + p.amount, 0))}
                    icon="wallet"
                  />
                  <Metric
                    label="Задолженность учеников"
                    value={money(
                      students.reduce((a, s) => a + Math.max(0, -s.balance), 0),
                    )}
                    icon="people"
                  />
                  <Metric
                    label="Авансы учеников"
                    value={money(
                      students.reduce((a, s) => a + Math.max(0, s.balance), 0),
                    )}
                    icon="chart"
                  />
                </div>
                <div className="panel">
                  <div className="panel-title">
                    <h2>История оплат</h2>
                    <span>{payments.length} операций</span>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Дата операции</th>
                          <th>Ученик</th>
                          <th>Сумма</th>
                          <th>Комментарий</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {payments.map((p) => (
                          <tr key={p.id}>
                            <td>
                              {DateTime.fromISO(p.paidOn).toFormat(
                                "dd.MM.yyyy",
                              )}
                            </td>
                            <td>
                              <b>{p.studentName}</b>
                            </td>
                            <td className="positive">+ {money(p.amount)}</td>
                            <td className="muted">{p.comment || "—"}</td>
                            <td>
                              <button
                                className="text-button danger"
                                disabled={busy}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      "Удалить ошибочную оплату? Баланс будет пересчитан.",
                                    )
                                  )
                                    mutate(
                                      () => api(`/payments/${p.id}`, "DELETE"),
                                      "Оплата удалена",
                                    );
                                }}
                              >
                                Удалить
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!payments.length && (
                    <Empty>Здесь появятся записанные оплаты</Empty>
                  )}
                </div>
              </>
            )}
            {page === "plan" && (
              <StudyPlan
                students={students}
                lessons={lessons}
                topics={topics}
                selectedId={planStudent}
                select={setPlanStudent}
                detailOpen={planDetailOpen}
                setDetailOpen={setPlanDetailOpen}
                query={planQuery}
                setQuery={setPlanQuery}
                dateLabel={dateLabel}
                busy={busy}
                openRow={openRow} editTopic={(student,topic)=>setModal({type:"edit-topic",student,topic})} passedNote={student=>setModal({type:"passed",student})}
                notes={(student) => setModal({ type: "plan-notes", student })}
                history={(student) =>
                  setModal({ type: "topic-history", student })
                }
                addTopic={(student, input) =>
                  mutate(
                    () => api(`/students/${student.id}/topics`, "POST", input),
                    "Тема добавлена, занятия обновлены",
                    false,
                  )
                }
              />
            )}
            {page === "stats" && (
              <>
                <div className="period-bar">
                  <Field label="С">
                    <input
                      type="date"
                      value={range?.from || ""}
                      onChange={(e) =>
                        setRange({ ...range, from: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="По">
                    <input
                      type="date"
                      value={range?.to || ""}
                      onChange={(e) =>
                        setRange({ ...range, to: e.target.value })
                      }
                    />
                  </Field>
                  <button
                    className="secondary"
                    onClick={() => {
                      const month = DateTime.fromISO(today);
                      setRange({
                        from: month.startOf("month").toISODate(),
                        to: month.endOf("month").toISODate(),
                      });
                    }}
                  >
                    Этот месяц
                  </button>
                  <button
                    className="secondary"
                    onClick={() => {
                      const month = DateTime.fromISO(today).minus({
                        months: 1,
                      });
                      setRange({
                        from: month.startOf("month").toISODate(),
                        to: month.endOf("month").toISODate(),
                      });
                    }}
                  >
                    Прошлый месяц
                  </button>
                </div>
                {stats && (
                  <>
                    <div className="metric-grid">
                      <Metric
                        label="Получено за период"
                        value={money(stats.received)}
                        icon="wallet"
                        highlight
                      />
                      <Metric
                        label="Стоимость проведённых"
                        value={money(stats.charged)}
                        icon="chart"
                      />
                      <Metric
                        label="Проведено занятий"
                        value={stats.completedLessons}
                        icon="check"
                      />
                      <Metric
                        label="Запланировано в периоде"
                        value={stats.plannedLessons}
                        icon="calendar"
                      />
                    </div>
                    <div className="panel">
                      <div className="panel-title">
                        <h2>По ученикам</h2>
                        <span>Баланс за всё время</span>
                      </div>
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Ученик</th>
                              <th>Получено</th>
                              <th>Проведено на сумму</th>
                              <th>Занятий</th>
                              <th>Баланс</th>
                            </tr>
                          </thead>
                          <tbody>
                            {stats.students.map((s) => (
                              <tr key={s.studentId}>
                                <td>
                                  <b>{s.fullName}</b>
                                </td>
                                <td>{money(s.received)}</td>
                                <td>{money(s.charged)}</td>
                                <td>{s.lessonCount}</td>
                                <td>
                                  <Balance value={s.balance} />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    <p className="footnote">
                      Оплаты учитываются по дате операции, занятия — по дате
                      начала в часовом поясе {zone}. Общая задолженность:{" "}
                      {money(stats.totalDebt)}. Авансы:{" "}
                      {money(stats.totalAdvance)}.
                    </p>
                  </>
                )}
              </>
            )}
          </>
        )}
      </main>
      {modal && (
        <Modal
          key={`${modal.type}:${modal.id || modal.student?.id || "new"}`}
          title={
            {
              student: modal.student ? "Редактировать ученика" : "Новый ученик",
              lesson: modal.lesson ? "Редактировать занятие" : "Новое занятие",
              payment: "Записать оплату",
              detail: "Карточка занятия",
              pupil: "Карточка ученика",
              team: "Состав группы", passed:"Пройдено", export:"Экспорт в Google Календарь", "edit-topic":"Редактировать тему",
              "plan-notes": "ДЗ / проблема",
              "topic-history": "Пройденные темы",
            }[modal.type]
          }
          busy={busy}
          close={() => setModal(null)}
        >
          {error && (
            <div className="alert modal-alert" role="alert">
              {error}
            </div>
          )}
          {modal.type==="export"&&<ExportForm events={events} students={students} range={calRange||{from:today,to:today}} zone={zone} namespace={config.calendarId}/>}
          {modal.type==="team"&&<TeamEditor students={students} team={modal.team} busy={busy} save={p=>mutate(()=>api(modal.team?`/teams/${modal.team.id}`:"/teams",modal.team?"PUT":"POST",p),"Состав группы сохранён")}/>}
          {modal.type==="passed"&&<form onSubmit={e=>{e.preventDefault();const passed=e.currentTarget.elements.note.value;mutate(()=>api(`/students/${modal.student.id}/passed`,"PUT",{passed}),"Заметка сохранена");}}><div className="modal-body"><Field label={modal.student.fullName}><textarea name="note" autoFocus rows={8} maxLength={100000} defaultValue={modal.student.passed}/></Field></div><div className="modal-actions"><button className="primary" disabled={busy}>Сохранить</button></div></form>}
          {modal.type==="edit-topic"&&<form onSubmit={e=>{e.preventDefault();const f=e.currentTarget.elements;const p={title:f.title.value,homework:f.hw.value};mutate(()=>api(`/students/${modal.student.id}/topics/${modal.topic.id}`,"PUT",p),"Тема сохранена");}}><div className="modal-body"><Field label="Тема"><input name="title" required maxLength={300} defaultValue={modal.topic.title}/></Field><Field label="ДЗ для темы"><textarea name="hw" maxLength={4000} defaultValue={modal.topic.homework}/></Field></div><div className="modal-actions"><button className="primary" disabled={busy}>Сохранить</button></div></form>}
          {modal.type === "plan-notes" && (
            <PlanNotes
              student={modal.student}
              busy={busy}
              inModal
              save={(input) =>
                mutate(
                  () => api(`/students/${modal.student.id}/plan`, "PUT", input),
                  "ДЗ и заметки сохранены",
                )
              }
            />
          )}
          {modal.type === "topic-history" && (
            <div className="modal-body">
              <h3>{modal.student.fullName}</h3>
              {(topics[modal.student.id] || [])
                .filter((t) => t.completedAt)
                .map((t) => (
                  <div className="topic-row done" key={t.id}>
                    <Icon name="check" />
                    <div>
                      <b>{t.title}</b>
                      <small>{dateLabel(t.completedAt)}</small>
                    </div>
                  </div>
                ))}
            </div>
          )}
          {modal.type === "student" && (
            <StudentForm
              student={modal.student}
              busy={busy}
              save={(input) =>
                mutate(
                  () =>
                    api(
                      modal.student
                        ? `/students/${modal.student.id}`
                        : "/students",
                      modal.student ? "PUT" : "POST",
                      input,
                    ),
                  "Карточка ученика сохранена",
                )
              }
            />
          )}
          {modal.type==="lesson"&&modal.lesson?.eventId==null&&<div className="mode-picker" role="group" aria-label="Формат занятия">{[[false,"Индивидуальное"],[true,"Групповое"]].map(([v,name])=><button key={name} aria-pressed={!!modal.group===v} className={!!modal.group===v?"primary":"secondary"} onClick={()=>setModal({...modal,group:v})}>{name}</button>)}</div>}
          {modal.type==="lesson"&&(modal.group||modal.lesson?.eventId!=null)&&<GroupForm students={students} teams={teams} topics={topics} lessons={lessons} lesson={modal.lesson} studentId={modal.studentId} initialIds={modal.ids} start={inputDate(modal.lesson?.startsAt||modal.start)} end={inputDate(modal.lesson?.endsAt||modal.end)} zone={zone} busy={busy} save={(p,r)=>saveAppointment("event",p,r)}/>}
          {modal.type === "lesson" && !modal.group && modal.lesson?.eventId==null && (
            <LessonForm
              lesson={modal.lesson}
              studentId={modal.studentId}
              students={students}
              topics={topics}
              lessons={lessons}
              selectStudent={(id) => setPlanStudent(String(id))}
              zone={zone}
              start={inputDate(modal.lesson?.startsAt || modal.start)}
              end={inputDate(modal.lesson?.endsAt || modal.end)}
              busy={busy}
              save={(input,r)=>saveAppointment("lesson",input,r)}
            />
          )}
          {modal.type === "payment" && (
            <PaymentForm
              students={students}
              studentId={modal.studentId}
              today={today}
              busy={busy}
              save={(input) =>
                mutate(() => api("/payments", "POST", input), "Оплата записана")
              }
            />
          )}
          {modal.type==="detail"&&selectedEvent?.seriesId!=null&&<div className="series-label"><strong>↻ {frequency(selectedEvent.repeatWeeks)} · Занятие № {selectedEvent.occurrenceNo}</strong>
            {selectedEvent.status==="PLANNED"&&<><p>Перенос, удаление и обычная отмена касаются только этой даты.</p><button type="button" className="text-button danger" disabled={busy} onClick={()=>stopSeries(selectedEvent)}>Отменить это и следующие занятия серии</button></>}</div>}
          {modal.type==="detail"&&selectedEvent&&selectedEvent.status!=="CANCELLED"&&<div className="export-tools"><a className="text-button" href={googleLink(selectedEvent,zone)} target="_blank" rel="noreferrer">Добавить в Google Календарь ↗</a></div>}
          {modal.type === "detail" && (
            <Detail openNotes={student=>setModal({type:"plan-notes",student})}
              lesson={selectedEvent}
              students={students}
              topics={topics}
              dateLabel={dateLabel}
              zone={zone}
              now={now}
              busy={busy}
              remove={(l) =>
                mutate(
                  () => api(target(l), "DELETE"),
                  "Занятие удалено, темы перераспределены",
                )
              }
              payment={(l) =>
                setModal({ type: "payment", studentId: l.studentId })
              }
              edit={(l) => setModal({ type: "lesson", lesson: l })}
              complete={(l, input) =>
                mutate(
                  () => api(target(l)+"/complete", "POST", input),
                  "Занятие проведено, баланс обновлён",
                )
              }
              cancel={(l) =>
                mutate(
                  () => api(target(l)+"/cancel", "POST"),
                  "Занятие отменено",
                )
              }
            />
          )}
          {modal.type === "pupil" && (
            <PupilDetails
              student={students.find((s) => s.id === modal.id)}
              lessons={lessons}
              dateLabel={dateLabel}
              edit={(s) => setModal({ type: "student", student: s })}
              payment={(s) => setModal({ type: "payment", studentId: s.id })}
              newLesson={(s) => newLesson(undefined, undefined, s.id)}
              plan={(s) => {
                setPlanStudent(String(s.id));
                setPage("plan");
                setPlanDetailOpen(true);
                setModal(null);
              }}
            />
          )}
        </Modal>
      )}
    </div>
  );
}

function lessonPayload(l) {
  return {
    studentId: l.studentId,
    startsAt: l.startsAt,
    endsAt: l.endsAt,
    price: l.price,
    topic: l.topic,
    notes: l.notes,
    autoTopic: true,
  };
}
function Metric({ label, value, icon, highlight }) {
  return (
    <div className={`metric ${highlight ? "highlight" : ""}`}>
      <div className="metric-label">
        {label}
        <Icon name={icon} />
      </div>
      <strong>{value}</strong>
    </div>
  );
}
function StudentForm({ student, save, busy }) {
  const [data, setData] = useState(
    student
      ? {
          fullName: student.fullName,
          grade: student.grade,
          goal: student.goal,
          price: student.price,
          active: student.active,
        }
      : { fullName: "", grade: "", goal: "", price: 1500, active: true },
  );
  const bind = (name) => ({
    value: data[name],
    onChange: (e) => setData({ ...data, [name]: e.target.value }),
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save({ ...data, price: Number(data.price) });
      }}
    >
      <div className="modal-body">
        <Field label="ФИО">
          <input
            autoFocus
            required
            maxLength={200}
            {...bind("fullName")}
            placeholder="Анна Смирнова"
          />
        </Field>
        <div className="form-row">
          <Field label="Класс / уровень">
            <input maxLength={40} {...bind("grade")} placeholder="11 класс" />
          </Field>
          <Field label="Цена занятия, ₽">
            <input
              required
              type="number"
              min="0"
              max="1000000"
              step="0.01"
              {...bind("price")}
            />
          </Field>
        </div>
        <Field label="Цель обучения">
          <input
            maxLength={200}
            {...bind("goal")}
            placeholder="ЕГЭ, ОГЭ, повышение успеваемости"
          />
        </Field>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={data.active}
            onChange={(e) => setData({ ...data, active: e.target.checked })}
          />{" "}
          Ученик активен
        </label>
      </div>
      <div className="modal-actions">
        <button className="primary" disabled={busy}>
          {busy ? "Сохраняем…" : "Сохранить ученика"}
        </button>
      </div>
    </form>
  );
}
function LessonForm({
  lesson,
  studentId,
  students,
  topics,
  lessons,
  selectStudent,
  start,
  end,
  zone,
  save,
  busy,
}) {
  const availableStudents = students.filter(
    (s) =>
      s.active ||
      s.id === lesson?.studentId ||
      String(s.id) === String(studentId),
  );
  const first =
    students.find((s) => s.id === lesson?.studentId) ||
    students.find((s) => String(s.id) === String(studentId)) ||
    availableStudents[0];
  const topicFor = (id) => topics[id]?.find((t) => !t.completedAt)?.title || "";
  const [data, setData] = useState({
    studentId: first?.id || "",
    startsAt: start,
    endsAt: end,
    price: lesson?.price ?? first?.price ?? 0,
    topic: lesson?.topic ?? topicFor(first?.id),
    notes: lesson?.notes || "",
    autoTopic: true,
  });
  const repeat=useRepeat(data.startsAt,zone);
  const [planEdits,P]=useState({}),[topicEdits,E]=useState({});
  const selected = students.find((s) => s.id === Number(data.studentId));
  const plan=planEdits[data.studentId]||{homework:selected?.homework||"",problems:selected?.problems||""};
  const slot = lessons.filter(
    (l) =>
      l.status === "PLANNED" &&
      l.studentId === Number(data.studentId) &&
      l.id !== lesson?.id &&
      DateTime.fromISO(l.startsAt).toMillis() <
        DateTime.fromISO(data.startsAt, { zone }).toMillis(),
  ).length;
  const preview = (topics[data.studentId] || []).filter((t) => !t.completedAt)[
    slot
  ];
  const bind = (name) => ({
    value: data[name],
    onChange: (e) => setData({ ...data, [name]: e.target.value }),
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!selected?.active || busy || !repeat.valid) return;
        save({
          ...data,
          studentId: Number(data.studentId),
          price: Number(data.price),
          topic: data.autoTopic ? "" : data.topic,
          plan:planEdits[data.studentId]||null,topicEdit:data.autoTopic&&preview?topicEdits[preview.id]||null:null,
          startsAt: DateTime.fromISO(data.startsAt, { zone }).toISO(),
          endsAt: DateTime.fromISO(data.endsAt, { zone }).toISO(),
        },repeat.rule);
      }}
    >
      <div className="modal-body">
        {!availableStudents.length && (
          <p className="muted">Сначала добавьте активного ученика.</p>
        )}
        {selected && !selected.active && (
          <p className="alert" role="status">
            Этот ученик неактивен. Активируйте его карточку перед созданием
            занятия или выберите другого ученика.
          </p>
        )}
        <Field label="Ученик">
          <select
            autoFocus
            required
            value={data.studentId}
            onChange={(e) => {
              const s = students.find((s) => s.id === Number(e.target.value));
              selectStudent(s.id);
              setData({
                ...data,
                studentId: s.id,
                price: s.price,
                topic: topicFor(s.id),
              });
            }}
          >
            {availableStudents.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName}
                {!s.active ? " · неактивен" : ""}
              </option>
            ))}
          </select>
        </Field>
        <div className="form-row">
          <Field label="Начало">
            <input type="datetime-local" required {...bind("startsAt")} />
          </Field>
          <Field label="Окончание">
            <input
              type="datetime-local"
              required
              min={data.startsAt}
              {...bind("endsAt")}
            />
          </Field>
        </div>
        <p className="input-hint">Время в часовом поясе {zone}</p>
        <RepeatFields r={repeat} lesson={lesson}/>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={data.autoTopic}
            onChange={(e) =>
              setData({
                ...data,
                autoTopic: e.target.checked,
                topic: preview?.title || "",
              })
            }
          />
          Брать тему из плана по порядку занятий
        </label>
        <div className="form-row">
          <Field label="Тема">
            <input
              maxLength={300}
              readOnly={data.autoTopic&&!preview}
              required={!data.autoTopic}
              value={data.autoTopic ? (topicEdits[preview?.id]?.title??preview?.title??"") : data.topic}
              onChange={(e) => data.autoTopic&&preview?E({...topicEdits,[preview.id]:{id:preview.id,homework:preview.homework,...topicEdits[preview.id],title:e.target.value}}):setData({ ...data, topic: e.target.value })}
              placeholder={
                data.autoTopic
                  ? "Для этого занятия тема ещё не задана"
                  : "Новая тема занятия"
              }
            />
          </Field>
          <Field label="Стоимость, ₽">
            <input
              type="number"
              required
              min="0"
              max="1000000"
              step="0.01"
              {...bind("price")}
            />
          </Field>
        </div>
        <p className="input-hint">
          {data.autoTopic
            ? "При изменении времени темы незавершённых занятий перераспределяются по очереди плана."
            : "Эта тема появится в учебном плане на месте занятия; последующие темы сдвинутся."}
        </p>
        {data.autoTopic&&preview&&<Field label="ДЗ для этой темы"><textarea maxLength={4000} value={topicEdits[preview.id]?.homework??preview.homework} onChange={e=>E({...topicEdits,[preview.id]:{id:preview.id,title:preview.title,...topicEdits[preview.id],homework:e.target.value}})}/></Field>}
        <details><summary>ДЗ и проблемы ученика</summary>{[["homework","Домашнее задание"],["problems","Проблемы / заметки"]].map(([k,name])=><Field key={k} label={name}><textarea maxLength={4000} value={plan[k]} onChange={e=>P({...planEdits,[data.studentId]:{...plan,[k]:e.target.value}})}/></Field>)}</details>
        <Field label="Комментарий к занятию">
          <textarea maxLength={4000} rows={3} {...bind("notes")} />
        </Field>
      </div>
      <div className="modal-actions">
        <button className="primary" disabled={busy || !selected?.active || !repeat.valid}>
          {busy ? "Сохраняем…" : repeat.weeks ? "Сохранить серию" : "Сохранить занятие"}
        </button>
      </div>
    </form>
  );
}
function PaymentForm({ students, studentId, today, save, busy }) {
  const [data, setData] = useState({
    studentId: studentId || students[0]?.id || "",
    paidOn: today,
    amount: students.find((s) => s.id === studentId)?.price || 1500,
    comment: "",
  });
  const bind = (name) => ({
    value: data[name],
    onChange: (e) => setData({ ...data, [name]: e.target.value }),
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save({
          ...data,
          studentId: Number(data.studentId),
          amount: Number(data.amount),
        });
      }}
    >
      <div className="modal-body">
        <Field label="Ученик">
          <select autoFocus required {...bind("studentId")}>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName}
              </option>
            ))}
          </select>
        </Field>
        <div className="form-row">
          <Field label="Дата операции">
            <input type="date" required max={today} {...bind("paidOn")} />
          </Field>
          <Field label="Сумма, ₽">
            <input
              type="number"
              required
              min="0.01"
              max="10000000"
              step="0.01"
              {...bind("amount")}
            />
          </Field>
        </div>
        <Field label="Комментарий · необязательно">
          <textarea
            rows={3}
            maxLength={1000}
            {...bind("comment")}
            placeholder="Например, аванс за четыре занятия"
          />
        </Field>
      </div>
      <div className="modal-actions">
        <button className="primary" disabled={busy || !students.length}>
          {busy ? "Сохраняем…" : "Записать оплату"}
        </button>
      </div>
    </form>
  );
}
function StudyPlan({
  students,
  lessons,
  topics,
  selectedId,
  select,
  detailOpen,
  setDetailOpen,
  query,
  setQuery,
  dateLabel,
  busy,
  notes,
  history, openRow, editTopic, passedNote,
  addTopic,
}) {
  const chosen = students.find((s) => String(s.id) === String(selectedId));
  const pending = (topics[selectedId] || []).filter((t) => !t.completedAt);
  const done = (topics[selectedId] || []).filter((t) => t.completedAt);
  const choose = (id) => {
    select(String(id));
    setDetailOpen(true);
  };
  const visible = students.filter((s) =>
    `${s.fullName} ${s.grade} ${s.goal}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  if (!students.length) return <Empty>Сначала добавьте ученика</Empty>;
  return (
    <>
      <div className="panel plan-overview">
        <div className="panel-toolbar">
          <div className="search">
            <input
              aria-label="Поиск в учебном плане"
              placeholder="Найти ученика…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <span className="muted">{visible.length} учеников</span>
        </div>
        <div className="table-wrap">
          <table className="plan-table">
            <thead>
              <tr>
                <th>Ученик</th>
                <th>Последний урок</th>
                <th>Следующий урок</th>
                <th>ДЗ / проблема</th>
                <th>Пройдено</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((s) => {
                const own = lessons.filter((l) => l.studentId === s.id);
                const last = own
                  .filter((l) => l.status === "COMPLETED")
                  .sort(
                    (a, b) =>
                      DateTime.fromISO(b.startsAt).toMillis() -
                      DateTime.fromISO(a.startsAt).toMillis(),
                  )[0];
                const next = own
                  .filter((l) => l.status === "PLANNED")
                  .sort(
                    (a, b) =>
                      DateTime.fromISO(a.startsAt).toMillis() -
                      DateTime.fromISO(b.startsAt).toMillis(),
                  )[0];
                const pupilTopics = topics[s.id] || [];
                const passed = pupilTopics.filter((t) => t.completedAt);
                const nextTopic = pupilTopics.find((t) => !t.completedAt);
                return (
                  <tr
                    key={s.id}
                    className={
                      String(s.id) === String(selectedId)
                        ? "selected-plan-row"
                        : ""
                    }
                  >
                    <td>
                      <button
                        className="person plan-person"
                        onClick={() => choose(s.id)}
                      >
                        <span className="avatar">{initials(s.fullName)}</span>
                        <span>
                          <b>{s.fullName}</b>
                          <small>
                            {[s.grade, s.goal].filter(Boolean).join(" · ") ||
                              "Цель не указана"}
                            {!s.active && " · неактивен"}
                          </small>
                        </span>
                      </button>
                      <button
                        className="text-button"
                        onClick={() => choose(s.id)}
                      >
                        Последовательность тем
                      </button>
                    </td>
                    <td>
                      <b>{last?.topic || "—"}</b>
                      {last && <><small>{dateLabel(last.startsAt)}</small><button className="text-button" onClick={()=>openRow(last)}>Карточка занятия</button></>}
                    </td>
                    <td>
                      <b>
                        {next
                          ? next.topic || (next.eventId==null?"Индивидуальное занятие":"Групповое занятие")
                          : nextTopic?.title || "—"}
                      </b>
                      <small>
                        {next
                          ? dateLabel(next.startsAt)
                          : nextTopic
                            ? "Ещё не запланировано"
                            : "План завершён"}
                      </small>{next&&<button className="text-button" onClick={()=>openRow(next)}>Редактировать занятие</button>}
                    </td>
                    <td>
                      <div className="plan-notes-preview">
                        {s.homework && <p>{s.homework}</p>}
                        {s.problems && (
                          <p className="plan-problem">
                            <b>Проблема:</b> {s.problems}
                          </p>
                        )}
                        {!s.homework && !s.problems && (
                          <span className="muted">—</span>
                        )}
                      </div>
                    </td>
                    <td><div className="passed-note">{s.passed||"—"}</div><button className="text-button" onClick={()=>passedNote(s)}>Изменить</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!visible.length && <Empty>По этому запросу учеников нет</Empty>}
      </div>
      {chosen && (
        <div className="panel plan-sequence">
          <div className="panel-title">
            <button
              className="sequence-toggle"
              aria-expanded={detailOpen}
              onClick={() => setDetailOpen(!detailOpen)}
            >
              <Icon name="book" />
              <span>Последовательность тем · {chosen.fullName}</span>
              <span className="badge">{pending.length} впереди</span>
            </button>
            <button
              className="text-button"
              onClick={() => setDetailOpen(!detailOpen)}
            >
              {detailOpen ? "Свернуть" : "Открыть"}
            </button>
          </div>
          {detailOpen && (
            <>
              <div className="topic-list">
                {pending.map((t, i) => {
                  const assigned = lessons.find(
                    (l) =>
                      l.studentId === chosen.id &&
                      l.status === "PLANNED" &&
                      l.topicId === t.id,
                  );
                  return (
                    <div
                      className={`topic-row ${i === 0 ? "current" : ""}`}
                      key={t.id}
                    >
                      <span className="topic-number">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <div>
                        <b>{t.title || (assigned?.eventId!=null?"Групповое занятие":"Индивидуальное занятие")}</b>
                        <small>
                          {assigned
                            ? dateLabel(assigned.startsAt)
                            : "Не запланировано"}
                          {t.homework && ` · ДЗ: ${t.homework}`}
                        </small>
                      </div>
                      <button className="text-button" onClick={()=>assigned?openRow(assigned):editTopic(chosen,t)}>{assigned?"Редактировать занятие":"Редактировать тему"}</button>
                      <span className="badge">
                        {i === 0 ? "Следующая" : "Впереди"}
                      </span>
                    </div>
                  );
                })}
              </div>
              {!pending.length && (
                <div className="sequence-empty">
                  Добавьте темы — они распределятся по занятиям в порядке
                  времени.
                </div>
              )}
              <TopicForm busy={busy} add={(input) => addTopic(chosen, input)} />
              {done.length > 0 && (
                <div className="sequence-history">
                  <button
                    className="text-button"
                    onClick={() => history(chosen)}
                  >
                    Пройденные темы ({done.length})
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}

function LessonDetails({
  lesson: l,
  students,
  dateLabel,
  zone,
  now,
  busy,
  edit,
  complete,
  cancel,
  remove,
  payment,
}) {
  const [topic, setTopic] = useState(l?.topic || "");
  const [override, setOverride] = useState(false);
  const [homework, setHomework] = useState("");
  if (!l) return <Empty>Занятие не найдено</Empty>;
  const s = students.find((s) => s.id === l.studentId);
  const state = calendarStatus(l, now);
  const future = DateTime.fromISO(l.endsAt).toMillis() > now;
  const unfinished = l.status !== "COMPLETED";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && !future && topic.trim())
          complete(l, {
            finishTopic: true,
            topic: topic.trim(),
            homework: override ? homework : null,
          });
      }}
    >
      <div className="modal-body">
        <div className="detail-person">
          <span className="avatar large">{initials(l.studentName)}</span>
          <div>
            <h2>{l.studentName}</h2>
            <p>
              {s?.grade} · {s?.goal || "Цель не указана"}
            </p>
          </div>
          <span className={`badge payment-${state.toLowerCase()}`}>
            {calendarStatusText[state]}
          </span>
        </div>
        <div className="detail-grid">
          <div>
            <small>Когда</small>
            <b>
              {dateLabel(l.startsAt)} —{" "}
              {DateTime.fromISO(l.endsAt).setZone(zone).toFormat("HH:mm")}
            </b>
          </div>
          <div>
            <small>Стоимость занятия</small>
            <b>{money(l.price)}</b>
          </div>
          <div>
            <small>Оплачено в счёт занятия</small>
            <b>
              {money(l.paidAmount)} из {money(l.price)}
            </b>
          </div>
          <div>
            <small>Баланс ученика</small>
            <Balance value={s?.balance} />
          </div>
        </div>
        {l.status === "COMPLETED" && (
          <span className="badge blue">Занятие проведено</span>
        )}
        {l.status === "PLANNED" && !future && (
          <p className="input-hint">
            Время занятия прошло. Подтвердите проведение, чтобы сохранить урок в
            архив и списать его стоимость.
          </p>
        )}
        {l.status !== "PLANNED" && (
          <div>
            <small>Тема</small>
            <b>{l.topic || "Не указана"}</b>
          </div>
        )}
        {l.notes && <p className="note-block">{l.notes}</p>}
        {l.status === "PLANNED" && (
          <div className="completion-options">
            <Field label="Тема занятия">
              <input
                required
                maxLength={300}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Укажите тему перед завершением"
              />
            </Field>
            <p className="input-hint">
              При завершении тема попадёт в «Пройдено», а домашнее задание
              обновится по следующей теме плана.
            </p>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={override}
                onChange={(e) => {
                  setOverride(e.target.checked);
                  setHomework(s?.homework || "");
                }}
              />{" "}
              Задать своё домашнее задание
            </label>
            {override ? (
              <Field label="Домашнее задание">
                <textarea
                  rows={3}
                  maxLength={4000}
                  value={homework}
                  onChange={(e) => setHomework(e.target.value)}
                />
              </Field>
            ) : (
              s?.homework && (
                <p className="input-hint">Текущее ДЗ: {s.homework}</p>
              )
            )}
            {future && (
              <p className="input-hint">
                Завершить занятие можно после времени его окончания.
              </p>
            )}
          </div>
        )}
        {state === "UNPAID" && (
          <div>
            <button
              type="button"
              className="secondary"
              onClick={() => payment(l)}
            >
              Записать оплату
            </button>
          </div>
        )}
      </div>
      {unfinished && (
        <div className="modal-actions lesson-actions">
          <div className="lesson-danger-actions">
            <button
              type="button"
              className="text-button danger"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Удалить незавершённое занятие? Темы остальных занятий будут перераспределены по плану.",
                  )
                )
                  remove(l);
              }}
            >
              Удалить занятие
            </button>
            {l.status === "PLANNED" && (
              <button
                type="button"
                className="text-button danger"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Отменить занятие? Его тема останется в плане и перейдёт к следующему занятию.",
                    )
                  )
                    cancel(l);
                }}
              >
                Отменить занятие
              </button>
            )}
          </div>
          {l.status === "PLANNED" && (
            <div className="lesson-main-actions">
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => edit(l)}
              >
                Изменить
              </button>
              <button
                type="submit"
                className="primary"
                disabled={busy || future || !topic.trim()}
              >
                Провести
              </button>
            </div>
          )}
        </div>
      )}
    </form>
  );
}

function PupilDetails({
  student: s,
  lessons,
  dateLabel,
  edit,
  payment,
  plan,
  newLesson,
}) {
  if (!s) return <Empty>Ученик не найден</Empty>;
  const archive = lessons
    .filter((l) => l.studentId === s.id && (l.status === "COMPLETED"||l.absent))
    .reverse();
  return (
    <>
      <div className="modal-body">
        <div className="detail-person">
          <span className="avatar large">{initials(s.fullName)}</span>
          <div>
            <h2>{s.fullName}</h2>
            <p>
              {s.grade || "Класс не указан"} ·{" "}
              {s.active ? "Активен" : "Неактивен"}
            </p>
          </div>
        </div>
        <div className="detail-grid">
          <div>
            <small>Цель</small>
            <b>{s.goal || "Не указана"}</b>
          </div>
          <div>
            <small>Тариф за занятие</small>
            <b>{money(s.price)}</b>
          </div>
          <div>
            <small>Баланс</small>
            <Balance value={s.balance} />
          </div>
        </div>
        <div className="button-row">
          <button className="primary" onClick={() => newLesson(s)}>
            <Icon name="plus" /> Новое занятие
          </button>
          <button className="secondary" onClick={() => plan(s)}>
            Учебный план
          </button>
          <button className="secondary" onClick={() => payment(s)}>
            Записать оплату
          </button>
        </div>
        <h3>Архив занятий</h3>
        {archive.length ? (
          <div className="archive">
            {archive.map((l) => (
              <div key={l.id}>
                <span>
                  <b>{l.topic || "Занятие без темы"}</b>
                  <small>
                    {dateLabel(l.startsAt)}
                    {l.absent?" · Отсутствовал":l.eventId!=null?" · Группа":""}{l.givenHomework&&` · ДЗ: ${l.givenHomework}`}{l.notes && ` · ${l.notes}`}
                  </small>
                </span>
                <b>{money(l.absent?0:l.price)}</b>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">Проведённых занятий пока нет</p>
        )}
      </div>
      <div className="modal-actions">
        <button className="primary" onClick={() => edit(s)}>
          Редактировать ученика
        </button>
      </div>
    </>
  );
}
function PlanNotes({ student, busy, save, inModal = false }) {
  const [homework, setHomework] = useState(student.homework);
  const [problems, setProblems] = useState(student.problems);
  return (
    <form
      className={inModal ? "modal-body plan-notes-form" : "panel notes-panel"}
      onSubmit={(e) => {
        e.preventDefault();
        save({ homework, problems });
      }}
    >
      <div className="form-row">
        <Field label="Домашнее задание">
          <textarea
            maxLength={4000}
            rows={4}
            value={homework}
            onChange={(e) => setHomework(e.target.value)}
            placeholder="Что закрепить к следующему уроку"
          />
        </Field>
        <Field label="Проблемы / заметки">
          <textarea
            maxLength={4000}
            rows={4}
            value={problems}
            onChange={(e) => setProblems(e.target.value)}
            placeholder="Что требует внимания"
          />
        </Field>
      </div>
      <button className="secondary" disabled={busy}>
        Сохранить заметки
      </button>
    </form>
  );
}
function TopicForm({ busy, add }) {
  const [title, setTitle] = useState("");
  const [homework, setHomework] = useState("");
  return (
    <form
      className="topic-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await add({ title, homework })) {
          setTitle("");
          setHomework("");
        }
      }}
    >
      <Field label="Новая тема">
        <input
          required
          maxLength={300}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Например, тригонометрия"
        />
      </Field>
      <Field label="ДЗ для этой темы">
        <input
          maxLength={4000}
          value={homework}
          onChange={(e) => setHomework(e.target.value)}
          placeholder="Необязательно"
        />
      </Field>
      <button className="primary" disabled={busy}>
        <Icon name="plus" />
        Добавить
      </button>
    </form>
  );
}

export default App;
