import { apiRequest } from "../../lib/api-client";
import { getStoredRefreshToken, getStoredToken } from "../../lib/auth-storage";
import type {
  AuthResponse,
  AuthUser,
  ForgotPasswordInput,
  GoogleLoginInput,
  LoginInput,
  MobileAuthHandoffResponse,
  RegisterInput,
  ResetPasswordInput
} from "./auth.types";

export function loginUser(input: LoginInput) {
  return apiRequest<AuthResponse>("/api/auth/login", {
    method: "POST",
    body: input,
    token: null
  });
}

export function registerUser(input: RegisterInput) {
  return apiRequest<AuthResponse>("/api/auth/register", {
    method: "POST",
    body: input,
    token: null
  });
}

export function googleLoginUser(input: GoogleLoginInput) {
  return apiRequest<AuthResponse>("/api/auth/google", {
    method: "POST",
    body: input,
    token: null
  });
}

export function requestPasswordReset(input: ForgotPasswordInput) {
  return apiRequest<null>("/api/auth/forgot-password", {
    method: "POST",
    body: input,
    token: null
  });
}

export function resetPasswordUser(input: ResetPasswordInput) {
  return apiRequest<null>("/api/auth/reset-password", {
    method: "POST",
    body: input,
    token: null
  });
}

export function getCurrentUser() {
  return apiRequest<AuthUser>("/api/auth/me");
}

export function createMobileGoogleHandoff(input: GoogleLoginInput) {
  return apiRequest<MobileAuthHandoffResponse>("/api/auth/google/mobile-handoff", {
    method: "POST",
    body: input,
    token: null
  });
}

export function exchangeMobileAuthHandoff(code: string) {
  return apiRequest<AuthResponse>("/api/auth/mobile-handoff/exchange", {
    method: "POST",
    body: { code },
    token: null
  });
}

export function logoutUser() {
  const refreshToken = getStoredRefreshToken();
  if (refreshToken) {
    return apiRequest<null>("/api/auth/refresh", {
      method: "DELETE",
      body: { refreshToken },
      token: null
    });
  }

  return apiRequest<null>("/api/auth/logout", {
    method: "POST",
    token: getStoredToken()
  });
}
