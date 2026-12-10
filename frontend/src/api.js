export async function api(path, method = "GET", body) {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401) {
    window.location.replace("/login?expired");
    throw new Error("Сеанс завершён");
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw new Error(problem.message || `Ошибка сервера (${response.status})`);
  }
  return response.status === 204 ? null : response.json();
}
