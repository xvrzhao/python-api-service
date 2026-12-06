/**
 * authFetch — wraps fetch() with automatic token handling:
 * 1. Attaches Authorization: Bearer <token> header
 * 2. Reads X-New-Access-Token response header → transparently updates localStorage
 * 3. On 401 → clears token and redirects to /login
 *
 * 开发环境默认留空 VITE_API_BASE_URL，让请求走 Vite 的 /api proxy，
 * 这样不需要为 localhost:5173 额外放开后端 CORS。
 * 生产环境把 VITE_API_BASE_URL 设为后端地址即可。
 */

const RAW_API_BASE = import.meta.env.VITE_API_BASE_URL ?? "";
const API_BASE = RAW_API_BASE.replace(/\/+$/, "");

export function getApiBase(): string {
  return API_BASE;
}

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

/** 把 FastAPI / auth 接口的错误响应转成可展示的文案。 */
export async function readErrorMessage(resp: Response): Promise<string> {
  const textFallback = resp.clone();
  try {
    const body = await resp.json();
    const detail = body?.detail;
    if (typeof detail === "string") return detail;

    // FastAPI 422: detail is an array of { loc, msg, type }
    if (Array.isArray(detail)) {
      const messages = detail
        .map((item: any) => {
          const loc = Array.isArray(item?.loc)
            ? item.loc.filter((part: unknown) => part !== "body").join(".")
            : "";
          return loc ? `${loc}: ${item?.msg ?? "参数不合法"}` : item?.msg;
        })
        .filter(Boolean);
      if (messages.length) return messages.join("；");
    }

    if (typeof body?.message === "string") return body.message;
  } catch {
    // 不是 JSON，继续尝试文本
  }

  try {
    const text = (await textFallback.text()).trim();
    if (text) return text;
  } catch {
    // ignore
  }

  return `请求失败（HTTP ${resp.status}）`;
}

export async function authFetch(input: RequestInfo, init?: RequestInit): Promise<Response> {
  const token = localStorage.getItem("access_token");
  const headers = new Headers(init?.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const resp = await fetch(input, { ...init, headers });

  // Transparent renewal: backend sent a new token → update localStorage
  const newToken = resp.headers.get("X-New-Access-Token");
  if (newToken) {
    localStorage.setItem("access_token", newToken);
  }

  // Token fully expired (>30 days inactive) → redirect to login
  if (resp.status === 401) {
    localStorage.removeItem("access_token");
    window.location.href = "/login";
  }

  return resp;
}
