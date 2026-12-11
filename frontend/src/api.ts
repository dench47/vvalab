// HTTP-клиент к /api. 401 в зоне учителя → редирект на /login.
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, method: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method };
  if (body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "Content-Type": "application/json" };
  }
  const res = await fetch(path, init);
  if (res.status === 401 && !path.startsWith("/api/auth/")) {
    // в зоне ученика не выкидываем на витрину из-за учительского эндпоинта
    const inStudentZone = window.location.pathname.startsWith("/s/");
    if (!inStudentZone) {
      // запоминаем, куда шли: после входа вернём на ту же страницу (урок, класс и т.п.)
      const next = window.location.pathname + window.location.search;
      const target = next && next !== "/" ? `/?login=1&next=${encodeURIComponent(next)}` : "/?login=1";
      window.location.assign(target);
    }
    throw new ApiError("нужен вход в кабинет", 401);
  }
  if (!res.ok) {
    let message = `Ошибка ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // ответ не JSON — останется общий текст
    }
    throw new ApiError(message, res.status);
  }
  if (res.status === 204 || res.headers.get("content-length") === "0") {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path, "GET"),
  post: <T>(path: string, body?: unknown) => request<T>(path, "POST", body),
  put: <T>(path: string, body?: unknown) => request<T>(path, "PUT", body),
  patch: <T>(path: string, body?: unknown) => request<T>(path, "PATCH", body),
  del: <T>(path: string) => request<T>(path, "DELETE"),
  upload: <T>(path: string, form: FormData) => request<T>(path, "POST", form),
};
