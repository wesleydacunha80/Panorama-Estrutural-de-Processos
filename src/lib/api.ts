/**
 * Acesso à API do app a partir do cliente (web e desktop).
 *
 * - Web (Vercel/dev): a API está na mesma origem; caminhos relativos e cookies.
 * - Desktop (Tauri, export estático): não há servidor no app; a API é a deploy
 *   web em `NEXT_PUBLIC_API_URL` e a sessão vai como `Authorization: Bearer`
 *   (cookies cross-site não são confiáveis no WebView do Tauri).
 */

export const IS_TAURI = process.env.NEXT_PUBLIC_TAURI === "1";

/** App Android (APK gerado pelo Tauri). */
export const IS_ANDROID_APP = process.env.NEXT_PUBLIC_TAURI_PLATFORM === "android";

/** Origem da API; vazio = mesma origem da página. */
export const API_BASE_URL = IS_TAURI
  ? (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "")
  : "";

/** Usa token bearer quando a API está em outra origem (app desktop empacotado). */
export const USE_BEARER_AUTH = API_BASE_URL !== "";

const TOKEN_KEY = "panorama.auth-token";

export function getAuthToken(): string | null {
  if (!USE_BEARER_AUTH || typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string) {
  if (!USE_BEARER_AUTH || typeof window === "undefined") return;
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearAuthToken() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(ADMIN_TOKEN_KEY);
}

/**
 * Desktop: token da sessão do admin guardado durante a impersonação. Na web o
 * Better Auth guarda essa sessão no cookie assinado `admin_session`, que não
 * existe no modo bearer.
 */
const ADMIN_TOKEN_KEY = "panorama.admin-auth-token";

/** Mesma duração da sessão impersonada (`impersonationSessionDuration`). */
const ADMIN_TOKEN_TTL_MS = 60 * 60 * 1000;

export function stashAdminToken() {
  const token = getAuthToken();
  if (!token) return;
  const stash = { token, expiresAt: Date.now() + ADMIN_TOKEN_TTL_MS };
  window.localStorage.setItem(ADMIN_TOKEN_KEY, JSON.stringify(stash));
}

/** Lê e apaga o token do admin guardado (nulo se não houver ou se venceu). */
function takeAdminToken(): string | null {
  if (!USE_BEARER_AUTH || typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(ADMIN_TOKEN_KEY);
  if (!raw) return null;
  window.localStorage.removeItem(ADMIN_TOKEN_KEY);
  try {
    const stash = JSON.parse(raw) as { token?: unknown; expiresAt?: unknown };
    if (typeof stash.token !== "string") return null;
    if (typeof stash.expiresAt !== "number" || stash.expiresAt < Date.now()) {
      revokeToken(stash.token);
      return null;
    }
    return stash.token;
  } catch {
    return null;
  }
}

/** Encerra no servidor a sessão de um token (melhor esforço). */
function revokeToken(token: string) {
  void fetch(apiUrl("/api/auth/sign-out"), {
    method: "POST",
    credentials: "omit",
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null);
}

/** Volta para o token do admin guardado; `false` se não houver ou se venceu. */
export function restoreAdminToken(): boolean {
  const token = takeAdminToken();
  if (!token) return false;
  window.localStorage.setItem(TOKEN_KEY, token);
  return true;
}

/**
 * Sessão carregou sem impersonação, mas sobrou um token de admin guardado
 * (impersonação expirou, app fechado): descarta e encerra aquela sessão.
 */
export function discardAdminToken() {
  if (!USE_BEARER_AUTH || typeof window === "undefined") return;
  if (!window.localStorage.getItem(ADMIN_TOKEN_KEY)) return;
  const token = takeAdminToken();
  if (token) revokeToken(token);
}

/** `/api/...` → URL absoluta da API no desktop; inalterado na web. */
export function apiUrl(path: string): string {
  return `${API_BASE_URL}${path}`;
}

/** `fetch` para a API do app, com o token de sessão no desktop. */
export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  if (!token) return fetch(apiUrl(path), init);

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return fetch(apiUrl(path), { ...init, headers });
}

/** Resposta de erro da API, com o status para decidir se vale tentar de novo. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Servidor fora do ar ou acordando. */
function isUnavailable(status: number) {
  return status === 502 || status === 503 || status === 504;
}

const SAVE_RETRY_DELAYS_MS = [2_000, 5_000, 15_000];

/**
 * `apiFetch` para gravações que podem ser repetidas sem efeito extra. Tenta de novo
 * só em falha de rede ou erro do servidor (5xx); as recusas (4xx) voltam na hora.
 * Não use em criação sem ID próprio (ex.: usuário).
 */
export async function apiSave(
  path: string,
  init: RequestInit,
  delays: readonly number[] = SAVE_RETRY_DELAYS_MS,
): Promise<Response> {
  for (let attempt = 0; ; attempt += 1) {
    const last = attempt >= delays.length;
    try {
      const response = await apiFetch(path, init);
      if (last || response.status < 500) return response;
    } catch (error) {
      if (last) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
  }
}

/**
 * Leituras (React Query): 4xx não se resolve repetindo. Rede ou servidor
 * indisponível: 6 tentativas (~1 min, o tempo de o Render acordar). Outros: 3.
 */
export function shouldRetryRead(failureCount: number, error: unknown): boolean {
  const status = error instanceof ApiError ? error.status : null;
  if (status !== null && status < 500) return status === 429 && failureCount < 3;
  return failureCount < (status === null || isUnavailable(status) ? 6 : 3);
}
