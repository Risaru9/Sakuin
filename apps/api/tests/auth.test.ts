import { afterAll, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";

const testEmail = `auth-test-${Date.now()}@example.com`;
const testPassword = "Password123";
let token = "";

async function readJson(response: Response) {
  return response.json() as Promise<{
    success: boolean;
    message: string;
    data?: any;
    errors?: any;
  }>;
}

describe("Auth API", () => {
  afterAll(async () => {
    await prisma.user.deleteMany({
      where: {
        email: {
          startsWith: "auth-test-"
        }
      }
    });

    await prisma.$disconnect();
  });

  it("Register berhasil", async () => {
    const response = await app.request("/api/auth/register", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        name: "Auth Test User",
        email: testEmail,
        password: testPassword
      })
    });

    const body = await readJson(response);

    expect(response.status).toBe(201);
    expect(body.success).toBe(true);
    expect(body.data.token).toBeTypeOf("string");
    expect(body.data.user.email).toBe(testEmail);
    expect(body.data.user.passwordHash).toBeUndefined();

    token = body.data.token;
  }, 20000);

  it("Register gagal jika email sudah dipakai", async () => {
    const response = await app.request("/api/auth/register", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        name: "Duplicate User",
        email: testEmail,
        password: testPassword
      })
    });

    const body = await readJson(response);

    expect(response.status).toBe(409);
    expect(body.success).toBe(false);
    expect(body.message).toBe("Email sudah digunakan");
  });

  it("Login berhasil", async () => {
    const response = await app.request("/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        email: testEmail,
        password: testPassword
      })
    });

    const body = await readJson(response);

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.token).toBeTypeOf("string");
    expect(body.data.user.email).toBe(testEmail);

    token = body.data.token;
  });

  it("Login gagal jika password salah", async () => {
    const response = await app.request("/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        email: testEmail,
        password: "PasswordSalah123"
      })
    });

    const body = await readJson(response);

    expect(response.status).toBe(401);
    expect(body.success).toBe(false);
    expect(body.message).toBe("Email atau password salah");
  });

  it("GET /api/auth/me gagal tanpa token", async () => {
    const response = await app.request("/api/auth/me", {
      method: "GET"
    });

    const body = await readJson(response);

    expect(response.status).toBe(401);
    expect(body.success).toBe(false);
  });

  it("GET /api/auth/me berhasil dengan token valid", async () => {
    const response = await app.request("/api/auth/me", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    const body = await readJson(response);

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.email).toBe(testEmail);
    expect(body.data.passwordHash).toBeUndefined();
  });

  it("memperbarui access token setelah 24 jam dan mencabut hanya sesi yang keluar", async () => {
    const login = () => app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: testEmail, password: testPassword })
    });
    const me = (accessToken: string) => app.request("/api/auth/me", {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const refresh = (refreshToken: string, method = "POST") => app.request("/api/auth/refresh", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken })
    });

    const first = (await readJson(await login())).data;
    const second = (await readJson(await login())).data;
    const dayMs = 24 * 60 * 60 * 1000;
    const loginTime = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(loginTime + dayMs + 1000);
      expect((await me(first.token)).status).toBe(401);
      const renewedFirst = await refresh(first.refreshToken);
      expect(renewedFirst.status).toBe(200);
      expect(renewedFirst.headers.get("Cache-Control")).toBe("no-store");
      const firstAccessToken = (await readJson(renewedFirst)).data.token;
      expect((await me(firstAccessToken)).status).toBe(200);

      expect((await refresh(first.refreshToken, "DELETE")).status).toBe(200);
      expect((await refresh(first.refreshToken)).status).toBe(401);
      expect((await me(firstAccessToken)).status).toBe(401);
      expect((await refresh(second.refreshToken)).status).toBe(200);

      vi.setSystemTime(loginTime + 30 * dayMs + 1000);
      expect((await refresh(second.refreshToken)).status).toBe(401);
    } finally {
      vi.useRealTimers();
    }
  });

  it("mengembalikan kesalahan server ketika database gagal memeriksa sesi", async () => {
    const lookup = vi.spyOn(prisma.user, "findUnique").mockRejectedValueOnce(new Error("Database unavailable"));
    try {
      const response = await app.request("/api/auth/me", {
        headers: { Authorization: `Bearer ${token}` }
      });
      expect(response.status).toBe(500);
    } finally {
      lookup.mockRestore();
    }
  });
});
