import { z } from "zod";

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama wajib diisi")
    .max(100, "Nama maksimal 100 karakter"),
  email: z
    .string()
    .trim()
    .email("Email tidak valid")
    .transform((email) => email.toLowerCase()),
  password: z
    .string()
    .min(8, "Password minimal 8 karakter")
    .regex(/[0-9]/, "Password harus mengandung angka")
});

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Email tidak valid")
    .transform((email) => email.toLowerCase()),
  password: z.string().min(1, "Password wajib diisi")
});

export const googleLoginSchema = z.object({
  credential: z.string().trim().min(1, "Google credential wajib diisi")
});

export const mobileAuthHandoffSchema = z.object({
  code: z.string().trim().min(20, "Kode login aplikasi tidak valid").max(200)
});

export const refreshSessionSchema = z.object({
  refreshToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/)
});

export const forgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Email tidak valid")
    .transform((email) => email.toLowerCase())
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(1, "Token reset password wajib diisi"),
  password: z
    .string()
    .min(8, "Password minimal 8 karakter")
    .regex(/[0-9]/, "Password harus mengandung angka")
});
