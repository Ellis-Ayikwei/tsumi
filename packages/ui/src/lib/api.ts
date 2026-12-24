/** API client shared by the customer and agent apps. Each app gets its own token storage. */

import type { SessionUser } from "./types";

/** Mirrors the backend error envelope: {success: false, error: {code, message, details, meta}}. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: { field: string; issue: string }[] = [],
    public meta: Record<string, number | string | boolean> = {}
  ) {
    super(message);
  }
}

export interface RegisterPayload {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
  phone_number?: string;
  user_type: "customer" | "agent";
}

async function toApiError(res: Response): Promise<ApiError> {
  try {
    const err = (await res.json())?.error;
    if (err?.code) return new ApiError(res.status, err.code, err.message, err.details, err.meta);
  } catch {
    // Non-JSON body (proxy error page): fall through to a generic error.
  }
  return new ApiError(res.status, "api_error", `Request failed (${res.status}). Try again.`);
}

export const networkError = () =>
  new ApiError(0, "network_error", "You seem to be offline. Check your connection and try again.");

export function qs(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : "";
}

export function createApiClient({ baseUrl, storagePrefix }: { baseUrl: string; storagePrefix: string }) {
  const API_BASE = `${baseUrl}/tsumi/api/v1`;
  const ACCESS_KEY = `${storagePrefix}_access`;
  const REFRESH_KEY = `${storagePrefix}_refresh`;

  const storage = (): Storage | null => {
    try {
      return typeof window === "undefined" ? null : window.localStorage;
    } catch {
      return null;
    }
  };

  const tokens = {
    access: () => storage()?.getItem(ACCESS_KEY) ?? null,
    refresh: () => storage()?.getItem(REFRESH_KEY) ?? null,
    set(access: string, refresh?: string) {
      storage()?.setItem(ACCESS_KEY, access);
      if (refresh) storage()?.setItem(REFRESH_KEY, refresh);
    },
    clear() {
      storage()?.removeItem(ACCESS_KEY);
      storage()?.removeItem(REFRESH_KEY);
    },
  };

  // One in-flight refresh shared by every request that hit a 401 at the same time.
  let refreshing: Promise<boolean> | null = null;
  /**
   * True when a usable token is stored, false when there is no refresh token or
   * the server rejected it. Throws an ApiError when the outcome is unknown
   * (offline, timeout, 429, 5xx, unreadable body): the session survives those.
   */
  const refreshAccessToken = (): Promise<boolean> => {
    const refresh = tokens.refresh();
    if (!refresh) return Promise.resolve(false);
    // The stored token changes under us on sign out, or when another tab rotates
    // it (the old one is then blacklisted). Never overwrite or clear that.
    const changed = () => tokens.refresh() !== refresh;
    const run = async (): Promise<boolean> => {
      if (changed()) return tokens.refresh() !== null;
      try {
        const res = await fetch(`${API_BASE}/auth/refresh_token/`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh }),
          signal: AbortSignal.timeout(20_000),
        });
        if (changed()) return tokens.refresh() !== null;
        if (res.status === 400 || res.status === 401) return false;
        if (!res.ok) throw await toApiError(res);
        const data = (await res.json().catch(() => null)) as { access?: unknown; refresh?: string } | null;
        if (typeof data?.access !== "string") {
          throw new ApiError(res.status, "api_error", `Request failed (${res.status}). Try again.`);
        }
        if (changed()) return tokens.refresh() !== null;
        tokens.set(data.access, data.refresh);
        return true;
      } catch (err) {
        if (changed()) return tokens.refresh() !== null;
        throw err instanceof ApiError ? err : networkError();
      }
    };
    // The lock makes tabs take turns, so two of them never send the same token.
    refreshing ??= Promise.resolve(
      typeof navigator !== "undefined" && navigator.locks ? navigator.locks.request(REFRESH_KEY, run) : run()
    ).finally(() => {
      refreshing = null;
    });
    return refreshing;
  };

  async function send(path: string, init: RequestInit, retry = true): Promise<Response> {
    const headers = new Headers(init.headers);
    const access = tokens.access();
    if (access) headers.set("Authorization", `Bearer ${access}`);
    let res: Response;
    try {
      res = await fetch(`${API_BASE}${path}`, { ...init, headers });
    } catch {
      throw networkError();
    }
    if (res.status === 401 && retry) {
      // A newer access token may already be stored by a refresh that finished first.
      const current = tokens.access();
      if ((current && current !== access) || (await refreshAccessToken())) return send(path, init, false);
    }
    if (res.status === 401 && tokens.access() === access) tokens.clear();
    if (!res.ok) throw await toApiError(res);
    return res;
  }

  /** `keepalive` lets the request finish after the page is closed. */
  async function api<T>(
    path: string,
    options: { method?: string; body?: unknown; keepalive?: boolean } = {}
  ): Promise<T> {
    const res = await send(path, {
      method: options.method ?? "GET",
      keepalive: options.keepalive,
      headers: options.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
  }

  /** multipart/form-data upload; the browser sets the boundary header. */
  async function apiForm<T>(path: string, form: FormData): Promise<T> {
    return (await (await send(path, { method: "POST", body: form })).json()) as T;
  }

  async function authenticate(path: string, body: unknown): Promise<SessionUser> {
    let res: Response;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      throw networkError();
    }
    if (!res.ok) throw await toApiError(res);
    const data = (await res.json()) as { access: string; refresh: string; user: SessionUser };
    tokens.set(data.access, data.refresh);
    return data.user;
  }

  /** Signed-out request with an empty reply. */
  async function anonymous(path: string, body: unknown): Promise<void> {
    let res: Response;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      throw networkError();
    }
    if (!res.ok) throw await toApiError(res);
  }

  return {
    api,
    apiForm,
    tokens,
    refresh: refreshAccessToken,
    requestPasswordReset: (email: string) => anonymous("/auth/password-reset/", { email }),
    resetPassword: (uid: string, token: string, new_password: string) =>
      anonymous("/auth/password-reset/confirm/", { uid, token, new_password }),
    /** `restore` keeps an account that is being deleted. Without it that fails with `can_keep` in the meta. */
    login: (email: string, password: string, restore = false) =>
      authenticate("/auth/login/", { email, password, restore }),
    register: (payload: RegisterPayload) => authenticate("/auth/register/", payload),
    async logout() {
      const refresh = tokens.refresh();
      if (refresh) await api("/auth/logout/", { method: "POST", body: { refresh } }).catch(() => undefined);
      tokens.clear();
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
