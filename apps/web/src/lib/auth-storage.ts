import type { AuthResponse, AuthUser } from "../features/auth/auth.types";

const AUTH_TOKEN_KEY = "sakuin_auth_token";
const AUTH_REFRESH_TOKEN_KEY = "sakuin_auth_refresh_token";
const AUTH_CACHED_USER_KEY = "sakuin_cached_user";
const PRIVATE_API_CACHE_PREFIX = "api_cache:";
const OFFLINE_QUEUE_PREFIX = "sakuin_offline_transactions_queue";

export function getStoredToken() {
  return localStorage.getItem(AUTH_TOKEN_KEY);
}

export function setStoredToken(token: string) {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
}

export function getStoredRefreshToken() {
  return localStorage.getItem(AUTH_REFRESH_TOKEN_KEY);
}

export function setStoredSession({ token, refreshToken, user }: AuthResponse) {
  if (getActiveAccountScope() !== user.id) {
    clearPrivateApiCache();
  }

  if (refreshToken) {
    localStorage.setItem(AUTH_REFRESH_TOKEN_KEY, refreshToken);
  } else {
    localStorage.removeItem(AUTH_REFRESH_TOKEN_KEY);
  }
  setStoredToken(token);
  setCachedUser(user);
  syncTokenToServiceWorker(token);
}

export function removeStoredToken() {
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(AUTH_REFRESH_TOKEN_KEY);
  clearPrivateApiCache();
}

export function hasStoredToken() {
  return Boolean(getStoredToken());
}

export function getCachedUser(): AuthUser | null {
  try {
    const data = localStorage.getItem(AUTH_CACHED_USER_KEY);
    return data ? JSON.parse(data) : null;
  } catch {
    return null;
  }
}

export function setCachedUser(user: AuthUser) {
  try {
    localStorage.setItem(AUTH_CACHED_USER_KEY, JSON.stringify(user));
  } catch {}
}

export function removeCachedUser() {
  localStorage.removeItem(AUTH_CACHED_USER_KEY);
}

export function getActiveAccountScope() {
  return getCachedUser()?.id ?? null;
}

export function clearPrivateApiCache() {
  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index);

    if (key?.startsWith(PRIVATE_API_CACHE_PREFIX)) {
      localStorage.removeItem(key);
    }

    if (key?.startsWith(OFFLINE_QUEUE_PREFIX)) {
      localStorage.removeItem(key);
    }
  }
}

declare global {
  interface Window {
    AndroidWidgetBridge?: {
      saveConfig: (token: string | null, apiUrl: string) => void;
      isWidgetPinningSupported?: () => boolean;
      requestPinWidget?: () => "REQUESTED" | "FAILED" | "UNSUPPORTED_ANDROID_VERSION" | "UNSUPPORTED_LAUNCHER" | string;
      getAppVersionCode?: () => number;
      getAppVersionName?: () => string;
      consumePendingWidgetQuickAction?: () => boolean;
      /** APK 2.1+: a page the quick-entry window or a notification asked to open, or "". */
      consumePendingRoute?: () => string;
      /** APK 2.1+: which Saku notifications are on, as JSON. */
      setNotificationPrefs?: (prefsJson: string) => void;
    };
  }
}

export function syncTokenToServiceWorker(token?: string | null) {
  const finalToken = token !== undefined ? token : getStoredToken();
  const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || "https://sakuin-api.vercel.app";

  if (typeof navigator !== "undefined" && navigator.serviceWorker) {
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({
        type: "SET_TOKEN",
        token: finalToken,
        apiBaseUrl
      });
    }
  }

  if (typeof window !== "undefined" && window.AndroidWidgetBridge) {
    try {
      window.AndroidWidgetBridge.saveConfig(finalToken, apiBaseUrl);
    } catch (error) {
      console.error("Gagal menyinkronkan token ke widget Android", error);
    }
  }
}
