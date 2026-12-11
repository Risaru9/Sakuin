import type { ApiRequestOptions, ApiResponse } from "../types/api";
import {
  getActiveAccountScope,
  getStoredRefreshToken,
  getStoredToken,
  removeCachedUser,
  removeStoredToken,
  setStoredToken,
  syncTokenToServiceWorker
} from "./auth-storage";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "https://sakuin-api.vercel.app";
const PRIVATE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const PRIVATE_CACHE_MAX_BYTES = 250_000;

export class ApiClientError extends Error {
  status: number;
  errors: unknown;

  constructor(message: string, status: number, errors: unknown = null) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.errors = errors;
  }
}

export function buildUrl(path: string) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  if (!API_BASE_URL) {
    throw new ApiClientError(
      "VITE_API_BASE_URL belum dikonfigurasi",
      500
    );
  }

  return `${API_BASE_URL}${normalizedPath}`;
}

function handleUnauthorized(token: string | null) {
  if (!token || getStoredToken() !== token) return;

  removeStoredToken();
  removeCachedUser();
  syncTokenToServiceWorker(null);
  window.dispatchEvent(new Event("sakuin:session-expired"));
  const currentPath = window.location.pathname;
  if (currentPath !== "/login") {
    window.location.replace("/login?expired=true");
  }
}

let pendingRefresh: { refreshToken: string; request: Promise<string | null> } | undefined;

function refreshAccessToken(token: string, refreshToken: string): Promise<string | null> {
  if (pendingRefresh?.refreshToken === refreshToken) return pendingRefresh.request;

  const request = apiRequest<{ token: string }>("/api/auth/refresh", {
    method: "POST",
    body: { refreshToken },
    token: null
  }).then((result) => {
    if (getStoredRefreshToken() !== refreshToken) return null;
    if (getStoredToken() !== token) return getStoredToken();
    if (typeof result?.token !== "string" || !result.token) {
      throw new ApiClientError("Respons pembaruan sesi tidak valid", 502);
    }

    setStoredToken(result.token);
    syncTokenToServiceWorker(result.token);
    return result.token;
  }).catch((error: unknown) => {
    if (error instanceof ApiClientError && error.status === 401) return null;
    throw error;
  }).finally(() => {
    if (pendingRefresh?.request === request) pendingRefresh = undefined;
  });

  pendingRefresh = { refreshToken, request };
  return request;
}

async function fetchWithSession(path: string, options: ApiRequestOptions) {
  const managesSession = options.token === undefined;
  const token = managesSession ? getStoredToken() : options.token ?? null;
  const refreshToken = managesSession ? getStoredRefreshToken() : null;
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (options.body !== undefined) headers.set("Content-Type", "application/json");

  const url = buildUrl(path);
  const method = options.method ?? "GET";
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  function send(accessToken: string | null) {
    if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
    return fetch(url, { method, headers: new Headers(headers), body });
  }

  function checkSession() {
    if (!managesSession || !token) return;
    const sameSession = refreshToken
      ? getStoredRefreshToken() === refreshToken
      : getStoredToken() === token;
    if (!sameSession) throw new ApiClientError("Sesi sudah berubah", 401);
  }

  let response = await send(token);
  checkSession();
  let requestToken = token;

  if (response.status === 401 && token && refreshToken) {
    const currentToken = getStoredToken();
    const renewedToken = currentToken !== token
      ? currentToken
      : await refreshAccessToken(token, refreshToken);
    checkSession();
    if (renewedToken) {
      requestToken = renewedToken;
      response = await send(renewedToken);
      checkSession();
    }
  }

  return { response, token: managesSession ? requestToken : null };
}

function isMissingSessionUser<T>(
  response: Response,
  result: ApiResponse<T>
) {
  return (
    response.status === 404 &&
    result.success === false &&
    result.message === "User tidak ditemukan"
  );
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const method = options.method ?? "GET";
  const cacheKey = getPrivateCacheKey(path);

  let response: Response;
  let token: string | null;
  try {
    ({ response, token } = await fetchWithSession(path, options));
  } catch (error) {
    // Jika fetch gagal (koneksi terputus/server mati) dan metode GET, gunakan cache jika tersedia
    if (method === "GET" && (!cacheKey || cacheKey === getPrivateCacheKey(path)) &&
      !(error instanceof ApiClientError && error.status === 401)) {
      const cached = getCachedResponse<T>(cacheKey, path);
      if (cached.hit) {
        console.warn(`[ApiClient] Koneksi gagal. Menggunakan data cache untuk path: ${path}`);
        return cached.data;
      }
    }
    throw error;
  }

  const contentType = response.headers.get("content-type");
  const isJson = contentType?.includes("application/json");

  if (!isJson) {
    if (response.status === 401) {
      handleUnauthorized(token);
      throw new ApiClientError("Sesi telah berakhir, silakan login kembali", 401);
    }

    if (!response.ok) {
      // Jika server error (>= 500) dan metode GET, coba ambil dari cache
      if (method === "GET" && response.status >= 500) {
        const cached = getCachedResponse<T>(cacheKey, path);
        if (cached.hit) {
          console.warn(`[ApiClient] Server error (${response.status}). Menggunakan data cache untuk path: ${path}`);
          return cached.data;
        }
      }
      throw new ApiClientError(
        `Request gagal dengan status ${response.status}`,
        response.status
      );
    }

    return response as unknown as T;
  }

  const result = (await response.json()) as ApiResponse<T>;

  if (response.status === 401 || (token && isMissingSessionUser(response, result))) {
    handleUnauthorized(token);
    const errMessage = result.success === false ? result.message : undefined;
    const errErrors = result.success === false ? result.errors : undefined;
    throw new ApiClientError(errMessage || "Sesi telah berakhir, silakan login kembali", 401, errErrors);
  }

  if (result.success === false) {
    // Jika server error (>= 500) dan metode GET, coba ambil dari cache
    if (method === "GET" && response.status >= 500) {
      const cached = getCachedResponse<T>(cacheKey, path);
      if (cached.hit) {
        console.warn(`[ApiClient] Server error (${response.status}). Menggunakan data cache untuk path: ${path}`);
        return cached.data;
      }
    }
    throw new ApiClientError(result.message, response.status, result.errors);
  }

  if (!response.ok) {
    throw new ApiClientError(result.message, response.status);
  }

  // Simpan data sukses ke cache jika metode GET
  if (method === "GET" && cacheKey) {
    try {
      const serialized = JSON.stringify({
        data: result.data,
        cachedAt: Date.now()
      });

      if (serialized.length <= PRIVATE_CACHE_MAX_BYTES) {
        localStorage.setItem(cacheKey, serialized);
      }
    } catch (e) {
      console.error("[ApiClient] Gagal menyimpan ke cache localStorage:", e);
    }
  }

  return result.data;
}

export async function apiDownload(
  path: string,
  options: Omit<ApiRequestOptions, "body"> = {}
) {
  const { response, token } = await fetchWithSession(path, options);

  if (!response.ok) {
    if (response.status === 401) {
      handleUnauthorized(token);
      throw new ApiClientError("Sesi telah berakhir, silakan login kembali", 401);
    }

    const contentType = response.headers.get("content-type");

    if (contentType?.includes("application/json")) {
      const error = (await response.json()) as ApiResponse<unknown>;

      if (error.success === false) {
        throw new ApiClientError(error.message, response.status, error.errors);
      }

      throw new ApiClientError("Download gagal", response.status);
    }

    throw new ApiClientError("Download gagal", response.status);
  }

  return response;
}

function getPrivateCacheKey(path: string) {
  const accountScope = getActiveAccountScope();

  return accountScope
    ? `api_cache:${encodeURIComponent(accountScope)}:${path}`
    : null;
}

function getCachedResponse<T>(cacheKey: string | null, path: string) {
  if (!cacheKey) {
    return { hit: false as const };
  }

  const cached = localStorage.getItem(cacheKey);

  if (!cached) {
    return { hit: false as const };
  }

  try {
    window.dispatchEvent(
      new CustomEvent("sakuin-offline-cache-hit", { detail: { path } })
    );
    const parsed = JSON.parse(cached) as { data?: T; cachedAt?: number };
    const cachedAt = parsed.cachedAt;

    if (typeof cachedAt === "number") {
      if (Date.now() - cachedAt > PRIVATE_CACHE_TTL_MS) {
        localStorage.removeItem(cacheKey);
        return { hit: false as const };
      }

      return { hit: true as const, data: parsed.data as T };
    }

    // Remove legacy unbounded entries instead of serving them indefinitely.
    localStorage.removeItem(cacheKey);
    return { hit: false as const };
  } catch (error) {
    console.error("[ApiClient] Gagal mem-parse cache localStorage:", error);
    localStorage.removeItem(cacheKey);
    return { hit: false as const };
  }
}
