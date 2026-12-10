import React, { useEffect, useState } from "react";
import { api } from "./api";
import "./styles.css";

const emptyForm = { fullName: "", grade: "", goal: "", price: "", active: true };

export default function App() {
  const [students, setStudents] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/students")
      .then(setStudents)
      .catch((problem) => setError(problem.message))
      .finally(() => setBusy(false));
  }, []);

  function edit(student) {
    setEditingId(student.id);
    setForm({
      fullName: student.fullName,
      grade: student.grade ?? "",
      goal: student.goal ?? "",
      price: String(student.price),
      active: student.active,
    });
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const updating = editingId !== null;
    try {
      const student = await api(updating ? `/students/${editingId}` : "/students", updating ? "PUT" : "POST", {
        ...form,
        fullName: form.fullName.trim(),
        price: Number(form.price),
      });
      setStudents((current) => updating
        ? current.map((item) => item.id === student.id ? student : item)
        : [...current, student]);
      setEditingId(null);
      setForm(emptyForm);
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <div className="topline">
        <strong>Tutor CRM</strong>
        <form method="post" action="/logout">
          <button className="text-button" type="submit">Выйти</button>
        </form>
      </div>
      <h1>Ученики</h1>
      {error && <p className="alert" role="alert">{error}</p>}
      <section className="panel">
        <form onSubmit={save}>
          <div className="modal-body">
            <h2>{editingId === null ? "Добавить ученика" : "Карточка ученика"}</h2>
            <label className="field">ФИО<input required maxLength={200} value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} /></label>
            <label className="field">Класс<input maxLength={40} value={form.grade} onChange={(event) => setForm({ ...form, grade: event.target.value })} /></label>
            <label className="field">Цель<input maxLength={200} value={form.goal} onChange={(event) => setForm({ ...form, goal: event.target.value })} /></label>
            <label className="field">Цена занятия<input required type="number" min="0" max="1000000" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></label>
            <label className="checkbox"><input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} /> Активный ученик</label>
          </div>
          <div className="modal-actions">
            {editingId !== null && <button className="secondary" type="button" disabled={busy} onClick={() => { setEditingId(null); setForm(emptyForm); }}>Отмена</button>}
            <button className="primary" disabled={busy}>Сохранить</button>
          </div>
        </form>
      </section>
      <section className="panel">
        <div className="modal-body">
          <h2>Список учеников</h2>
          {students.length === 0 && !busy && <p>Пока нет учеников.</p>}
          <ul>
            {students.map((student) => (
              <li key={student.id}>
                <button className="text-button" type="button" disabled={busy} onClick={() => edit(student)}>{student.fullName}</button>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}
