import type { Context } from "hono";
import type { AppEnv } from "../../types/app.js";
import { successResponse } from "../../utils/api-response.js";
import { HttpError } from "../../utils/http-error.js";
import {
  createSecurityHash,
  logSecurityEventFromContext
} from "../../utils/security-event-logger.js";
import type {
  ForgotPasswordInput,
  GoogleLoginInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput
} from "./auth.types.js";
import {
  FORGOT_PASSWORD_SUCCESS_MESSAGE,
  createMobileAuthHandoff,
  exchangeAuthHandoff,
  getCurrentUser,
  loginUser,
  loginWithGoogle,
  logoutUser,
  refreshSession,
  registerUser,
  requestPasswordReset,
  resetPassword,
  revokeRefreshSession
} from "./auth.service.js";

export async function registerController(c: Context<AppEnv>) {
  const input = c.get("validatedJson") as RegisterInput;

  const result = await registerUser(input);

  return successResponse(c, "Register berhasil", result, 201);
}

export async function loginController(c: Context<AppEnv>) {
  const input = c.get("validatedJson") as LoginInput;

  try {
    const result = await loginUser(input);

    return successResponse(c, "Login berhasil", result);
  } catch (error) {
    if (error instanceof HttpError && error.statusCode === 401) {
      logSecurityEventFromContext(c, "auth.login_failed", {
        status: 401,
        metadata: {
          reason: "invalid_credentials",
          identifierHash: createSecurityHash(input.email)
        }
      });
    }

    throw error;
  }
}

export async function googleLoginController(c: Context<AppEnv>) {
  const input = c.get("validatedJson") as GoogleLoginInput;

  const result = await loginWithGoogle(input);

  return successResponse(c, "Login Google berhasil", result);
}

export async function mobileGoogleHandoffController(c: Context<AppEnv>) {
  const input = c.get("validatedJson") as GoogleLoginInput;
  const result = await createMobileAuthHandoff(input);

  return successResponse(c, "Kode login aplikasi berhasil dibuat", result);
}

export async function exchangeMobileAuthHandoffController(c: Context<AppEnv>) {
  const input = c.get("validatedJson") as { code: string };
  const result = await exchangeAuthHandoff(input.code);

  return successResponse(c, "Login aplikasi berhasil", result);
}

export async function logoutController(c: Context<AppEnv>) {
  const userId = c.get("userId");

  if (!userId) {
    throw new HttpError("User belum terautentikasi", 401);
  }

  await logoutUser(userId, c.get("sessionId"));
  return successResponse(c, "Logout berhasil", null);
}

export async function refreshSessionController(c: Context<AppEnv>) {
  const { refreshToken } = c.get("validatedJson") as { refreshToken: string };
  return successResponse(c, "Sesi diperbarui", await refreshSession(refreshToken));
}

export async function revokeRefreshSessionController(c: Context<AppEnv>) {
  const { refreshToken } = c.get("validatedJson") as { refreshToken: string };
  await revokeRefreshSession(refreshToken);
  return successResponse(c, "Logout berhasil", null);
}

export async function forgotPasswordController(c: Context<AppEnv>) {
  const input = c.get("validatedJson") as ForgotPasswordInput;

  await requestPasswordReset(input);

  return successResponse(c, FORGOT_PASSWORD_SUCCESS_MESSAGE, null);
}

export async function resetPasswordController(c: Context<AppEnv>) {
  const input = c.get("validatedJson") as ResetPasswordInput;

  await resetPassword(input);

  return successResponse(c, "Password berhasil direset", null);
}

export async function meController(c: Context<AppEnv>) {
  const userId = c.get("userId");

  if (!userId) {
    throw new HttpError("User belum terautentikasi", 401);
  }

  const user = await getCurrentUser(userId);

  return successResponse(c, "Profile berhasil diambil", user);
}
