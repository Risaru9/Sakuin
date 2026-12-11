import { afterEach, describe, expect, it, vi } from "vitest";
import { apiDownload, apiRequest, buildUrl } from "./api-client";
import {
  getStoredRefreshToken,
  getStoredToken,
  removeStoredToken,
  setCachedUser,
  setStoredSession,
  setStoredToken
} from "./auth-storage";

const apiBaseUrl =
  import.meta.env.VITE_API_BASE_URL || "https://sakuin-api.vercel.app";

const session = {
  token: "access-token",
  refreshToken: "renew-session",
  user: { id: "user-a", name: "User A", email: "a@example.com", safeBalanceLimit: "0" }
};

function unauthorized(message = "Token kedaluwarsa") {
  return Response.json({ success: false, message, errors: null }, { status: 401 });
}

describe("api-client URL builder", () => {
  it("mempertahankan kontrak route /api tanpa menambahkan versi secara implisit", () => {
    expect(buildUrl("/api/auth/login")).toBe(`${apiBaseUrl}/api/auth/login`);
    expect(buildUrl("api/summary")).toBe(`${apiBaseUrl}/api/summary`);
  });

  it("tidak memakai cache GET milik akun lain saat koneksi gagal", async () => {
    setCachedUser({
      id: "user-a",
      name: "User A",
      email: "user-a@example.com",
      safeBalanceLimit: "0"
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            message: "ok",
            data: { balance: "10000" }
          }),
          { headers: { "Content-Type": "application/json" } }
        )
      )
    );

    await apiRequest("/api/summary");

    setCachedUser({
      id: "user-b",
      name: "User B",
      email: "user-b@example.com",
      safeBalanceLimit: "0"
    });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("offline")));

    await expect(apiRequest("/api/summary")).rejects.toThrow("offline");

    setCachedUser({
      id: "user-a",
      name: "User A",
      email: "user-a@example.com",
      safeBalanceLimit: "0"
    });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("offline")));

    await expect(apiRequest("/api/summary")).resolves.toEqual({
      balance: "10000"
    });
  });

  it("menghapus sesi ketika token merujuk ke user yang sudah tidak ada", async () => {
    window.history.replaceState({}, "", "/login");
    setStoredToken("stale-token");
    setCachedUser({
      id: "deleted-user",
      name: "Deleted User",
      email: "deleted@example.com",
      safeBalanceLimit: "0"
    });
    const sessionExpiredListener = vi.fn();
    window.addEventListener("sakuin:session-expired", sessionExpiredListener);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            message: "User tidak ditemukan",
            data: null
          }),
          {
            status: 404,
            headers: { "Content-Type": "application/json" }
          }
        )
      )
    );

    await expect(apiRequest("/api/transactions")).rejects.toThrow(
      "User tidak ditemukan"
    );

    expect(getStoredToken()).toBeNull();
    expect(sessionExpiredListener).toHaveBeenCalledOnce();
    window.removeEventListener("sakuin:session-expired", sessionExpiredListener);
  });
});

describe("api-client sesi login", () => {
  it("memperbarui sesi satu kali untuk permintaan bersamaan dan mengulang penyimpanan serta unduhan", async () => {
    setStoredSession(session);
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      const authorization = new Headers(init.headers).get("Authorization");
      if (url.endsWith("/api/auth/refresh")) {
        expect(authorization).toBeNull();
        expect(JSON.parse(init.body as string)).toEqual({ refreshToken: session.refreshToken });
        return Response.json({ success: true, data: { token: "renewed-token" } });
      }
      if (authorization === `Bearer ${session.token}`) return unauthorized();
      expect(authorization).toBe("Bearer renewed-token");
      if (url.endsWith("/api/export")) return new Response("download content");
      expect(init.method).toBe("POST");
      expect(init.body).toBe(JSON.stringify({ amount: 100 }));
      return Response.json({ success: true, data: { saved: true } });
    });
    vi.stubGlobal("fetch", fetchMock);

    const [saved, download] = await Promise.all([
      apiRequest("/api/transactions", { method: "POST", body: { amount: 100 } }),
      apiDownload("/api/export")
    ]);

    expect(saved).toEqual({ saved: true });
    expect(await download.text()).toBe("download content");
    expect(fetchMock.mock.calls.filter(([url]) => url.endsWith("/api/auth/refresh"))).toHaveLength(1);
    expect(getStoredToken()).toBe("renewed-token");
  });

  it("mempertahankan sesi ketika percobaan login tanpa token ditolak", async () => {
    setStoredSession(session);
    const fetchMock = vi.fn().mockResolvedValueOnce(unauthorized("Email atau password salah"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest("/api/auth/login", { method: "POST", token: null }))
      .rejects.toThrow("Email atau password salah");

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(getStoredToken()).toBe(session.token);
    expect(getStoredRefreshToken()).toBe(session.refreshToken);
  });

  it("mempertahankan sesi ketika layanan pembaruan sementara gagal", async () => {
    setStoredSession(session);
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(new Response("unavailable", { status: 503 })));

    await expect(apiRequest("/api/auth/me")).rejects.toMatchObject({ status: 503 });
    expect(getStoredToken()).toBe(session.token);
    expect(getStoredRefreshToken()).toBe(session.refreshToken);
  });

  it("mengakhiri sesi setelah server menolak refresh token", async () => {
    window.history.replaceState({}, "", "/login");
    setStoredSession(session);
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(unauthorized("Sesi sudah dicabut")));

    await expect(apiRequest("/api/auth/me")).rejects.toMatchObject({ status: 401 });
    expect(getStoredToken()).toBeNull();
    expect(getStoredRefreshToken()).toBeNull();
  });

  it("mengabaikan pembaruan yang selesai setelah pengguna logout", async () => {
    setStoredSession(session);
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(unauthorized())
      .mockImplementationOnce(async () => {
        removeStoredToken();
        return Response.json({ success: true, data: { token: "renewed-token" } });
      }));

    await expect(apiRequest("/api/auth/me")).rejects.toMatchObject({ status: 401 });
    expect(getStoredToken()).toBeNull();
    expect(getStoredRefreshToken()).toBeNull();
  });
});

afterEach(() => {
  window.history.replaceState({}, "", "/");
  localStorage.clear();
  vi.unstubAllGlobals();
});
