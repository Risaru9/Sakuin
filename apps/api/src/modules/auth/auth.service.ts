import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { prisma } from "../../db/prisma.js";
import { env } from "../../config/env.js";
import { HttpError } from "../../utils/http-error.js";
import {
  verifyGoogleIdToken,
  type GoogleIdTokenVerifier,
  type VerifiedGoogleIdentity
} from "../../utils/google-id-token.js";
import { EmailSenderError } from "../../utils/email-sender.js";
import {
  sendPasswordResetEmail,
  type PasswordResetEmailSender
} from "../../utils/password-reset-email.js";
import type {
  AuthResponse,
  AuthUser,
  ForgotPasswordInput,
  GoogleLoginInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput
} from "./auth.types.js";

const PASSWORD_SALT_ROUNDS = 12;
const TOKEN_EXPIRES_IN_SECONDS = 60 * 60 * 24;
const SESSION_EXPIRES_IN_MS = 30 * 24 * 60 * 60 * 1000;
const RESET_PASSWORD_TOKEN_BYTES = 32;
const RESET_PASSWORD_EXPIRES_IN_MINUTES = 30;
const PASSWORD_RESET_COOLDOWN_MS = 60 * 1000;
const INVALID_RESET_TOKEN_MESSAGE = "Token reset password tidak valid atau sudah kedaluwarsa";
const AUTH_HANDOFF_BYTES = 32;
const AUTH_HANDOFF_EXPIRES_IN_MS = 2 * 60 * 1000;
const GOOGLE_PROVIDER = "google";
const JWT_ISSUER = "sakuin-api";
const JWT_AUDIENCE = "sakuin-client";

export const FORGOT_PASSWORD_SUCCESS_MESSAGE =
  "Jika email terdaftar, link reset password akan dikirim.";

type AuthUserEntity = {
  id: string;
  name: string;
  email: string;
  safeBalanceLimit: { toNumber: () => number };
  sessionVersion: number;
};

function toAuthUser(user: AuthUserEntity): AuthUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    safeBalanceLimit: user.safeBalanceLimit.toNumber()
  };
}

function signAccessToken(userId: string, sessionVersion: number, sessionId: string): string {
  return jwt.sign(
    {
      userId,
      sessionVersion,
      sessionId,
      jti: randomUUID()
    },
    env.JWT_SECRET,
    {
      expiresIn: TOKEN_EXPIRES_IN_SECONDS,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      algorithm: "HS256"
    }
  );
}

function buildGoogleUserName(identity: VerifiedGoogleIdentity) {
  if (identity.name) {
    return identity.name;
  }

  const [emailName] = identity.email.split("@");

  return emailName || "Pengguna Google";
}

function hashRefreshToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

async function createAuthResponse(
  user: AuthUserEntity,
  db: Pick<Prisma.TransactionClient, "authSession"> = prisma
): Promise<AuthResponse> {
  const refreshToken = randomBytes(32).toString("base64url");
  const now = new Date();
  await db.authSession.deleteMany({
    where: { userId: user.id, expiresAt: { lte: now } }
  });
  const session = await db.authSession.create({
    data: {
      userId: user.id,
      sessionVersion: user.sessionVersion,
      refreshTokenHash: hashRefreshToken(refreshToken),
      expiresAt: new Date(now.getTime() + SESSION_EXPIRES_IN_MS)
    },
    select: { id: true }
  });

  return {
    token: signAccessToken(user.id, user.sessionVersion, session.id),
    refreshToken,
    user: toAuthUser(user)
  };
}

export async function refreshSession(refreshToken: string) {
  const session = await prisma.authSession.findUnique({
    where: { refreshTokenHash: hashRefreshToken(refreshToken) },
    select: {
      id: true,
      userId: true,
      sessionVersion: true,
      expiresAt: true,
      user: { select: { sessionVersion: true } }
    }
  });

  if (!session || session.expiresAt <= new Date() || session.sessionVersion !== session.user.sessionVersion) {
    throw new HttpError("Sesi sudah tidak berlaku, silakan login kembali", 401);
  }

  return { token: signAccessToken(session.userId, session.sessionVersion, session.id) };
}

export async function revokeRefreshSession(refreshToken: string) {
  await prisma.authSession.deleteMany({
    where: { refreshTokenHash: hashRefreshToken(refreshToken) }
  });
}

function createAuthHandoffCode() {
  return randomBytes(AUTH_HANDOFF_BYTES).toString("base64url");
}

function hashAuthHandoffCode(code: string) {
  return createHash("sha256").update(code).digest("hex");
}

async function createAuthHandoff(userId: string) {
  const code = createAuthHandoffCode();

  await prisma.authHandoff.deleteMany({
    where: { expiresAt: { lt: new Date() } }
  });

  await prisma.authHandoff.create({
    data: {
      userId,
      codeHash: hashAuthHandoffCode(code),
      expiresAt: new Date(Date.now() + AUTH_HANDOFF_EXPIRES_IN_MS)
    }
  });

  return code;
}

function createPasswordResetToken() {
  return randomBytes(RESET_PASSWORD_TOKEN_BYTES).toString("hex");
}

function hashPasswordResetToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function createPasswordResetExpiry() {
  const expiresAt = new Date();

  expiresAt.setMinutes(
    expiresAt.getMinutes() + RESET_PASSWORD_EXPIRES_IN_MINUTES
  );

  return expiresAt;
}

function hashEmailForLog(email: string) {
  return createHash("sha256")
    .update(email.trim().toLowerCase())
    .digest("hex");
}

function shouldWritePasswordResetDiagnosticLog() {
  return env.NODE_ENV !== "test";
}

function writePasswordResetLog(
  event: string,
  metadata: Record<string, string | number | boolean | null>
) {
  if (!shouldWritePasswordResetDiagnosticLog()) {
    return;
  }

  console.info(
    JSON.stringify({
      level: "info",
      event,
      ...metadata,
      timestamp: new Date().toISOString()
    })
  );
}

function writePasswordResetErrorLog(
  event: string,
  metadata: Record<string, string | number | boolean | null>
) {
  if (!shouldWritePasswordResetDiagnosticLog()) {
    return;
  }

  console.error(
    JSON.stringify({
      level: "error",
      event,
      ...metadata,
      timestamp: new Date().toISOString()
    })
  );
}

function logPasswordResetEmailFailure(userId: string, error: unknown) {
  const status = error instanceof EmailSenderError ? error.status : 500;
  const reason =
    error instanceof EmailSenderError
      ? error.reason
      : "password_reset_email_unknown_error";

  writePasswordResetErrorLog("password_reset_email_failed", {
    userKnown: Boolean(userId),
    status,
    reason
  });
}

export async function registerUser(input: RegisterInput): Promise<AuthResponse> {
  const existingUser = await prisma.user.findUnique({
    where: {
      email: input.email
    },
    select: {
      id: true
    }
  });

  if (existingUser) {
    throw new HttpError("Email sudah digunakan", 409);
  }

  const passwordHash = await bcrypt.hash(input.password, PASSWORD_SALT_ROUNDS);

  return prisma.$transaction(async (db) => {
    const user = await db.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash
      },
      select: {
        id: true,
        name: true,
        email: true,
        safeBalanceLimit: true,
        sessionVersion: true
      }
    });

    return createAuthResponse(user, db);
  });
}

export async function loginUser(input: LoginInput): Promise<AuthResponse> {
  const user = await prisma.user.findUnique({
    where: {
      email: input.email
    },
    select: {
      id: true,
      name: true,
      email: true,
      passwordHash: true,
      safeBalanceLimit: true,
      sessionVersion: true
    }
  });

  if (!user?.passwordHash) {
    throw new HttpError("Email atau password salah", 401);
  }

  const isPasswordValid = await bcrypt.compare(input.password, user.passwordHash);

  if (!isPasswordValid) {
    throw new HttpError("Email atau password salah", 401);
  }

  return createAuthResponse(user);
}

async function resolveGoogleUser(
  input: GoogleLoginInput,
  verifier: GoogleIdTokenVerifier = verifyGoogleIdToken
): Promise<AuthUserEntity> {
  const identity = await verifier(input.credential);

  if (!identity.emailVerified) {
    throw new HttpError("Google email belum terverifikasi", 401);
  }

  const existingOauthAccount = await prisma.oauthAccount.findUnique({
    where: {
      provider_providerAccountId: {
        provider: GOOGLE_PROVIDER,
        providerAccountId: identity.providerAccountId
      }
    },
    select: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          safeBalanceLimit: true,
          sessionVersion: true
        }
      }
    }
  });

  if (existingOauthAccount) {
    return existingOauthAccount.user;
  }

  const existingUser = await prisma.user.findUnique({
    where: {
      email: identity.email
    },
    select: {
      id: true,
      name: true,
      email: true,
      safeBalanceLimit: true,
      sessionVersion: true
    }
  });

  if (existingUser) {
    await prisma.oauthAccount.create({
      data: {
        userId: existingUser.id,
        provider: GOOGLE_PROVIDER,
        providerAccountId: identity.providerAccountId
      }
    });

    return existingUser;
  }

  const user = await prisma.user.create({
    data: {
      name: buildGoogleUserName(identity),
      email: identity.email,
      passwordHash: null,
      oauthAccounts: {
        create: {
          provider: GOOGLE_PROVIDER,
          providerAccountId: identity.providerAccountId
        }
      },
    },
    select: {
      id: true,
      name: true,
      email: true,
      safeBalanceLimit: true,
      sessionVersion: true
    }
  });

  return user;
}

export async function loginWithGoogle(
  input: GoogleLoginInput,
  verifier: GoogleIdTokenVerifier = verifyGoogleIdToken
): Promise<AuthResponse> {
  return createAuthResponse(await resolveGoogleUser(input, verifier));
}

export async function createMobileAuthHandoff(
  input: GoogleLoginInput,
  verifier: GoogleIdTokenVerifier = verifyGoogleIdToken
) {
  const user = await resolveGoogleUser(input, verifier);

  return {
    code: await createAuthHandoff(user.id),
    user: toAuthUser(user)
  };
}

export async function exchangeAuthHandoff(code: string): Promise<AuthResponse> {
  const now = new Date();
  const codeHash = hashAuthHandoffCode(code);
  const handoff = await prisma.authHandoff.findUnique({
    where: { codeHash },
    select: { id: true, userId: true, expiresAt: true, usedAt: true }
  });

  if (!handoff || handoff.usedAt || handoff.expiresAt <= now) {
    throw new HttpError("Kode login aplikasi tidak valid atau sudah kedaluwarsa", 400);
  }

  const consumed = await prisma.authHandoff.updateMany({
    where: {
      id: handoff.id,
      usedAt: null,
      expiresAt: { gt: now }
    },
    data: { usedAt: now }
  });

  if (consumed.count !== 1) {
    throw new HttpError("Kode login aplikasi sudah digunakan", 400);
  }

  const user = await prisma.user.findUnique({
    where: { id: handoff.userId },
    select: {
      id: true,
      name: true,
      email: true,
      safeBalanceLimit: true,
      sessionVersion: true
    }
  });

  if (!user) {
    throw new HttpError("User tidak ditemukan", 404);
  }

  return createAuthResponse(user);
}

export async function requestPasswordReset(
  input: ForgotPasswordInput,
  emailSender: PasswordResetEmailSender = sendPasswordResetEmail
): Promise<void> {
  const identifierHash = hashEmailForLog(input.email);

  writePasswordResetLog("password_reset_requested", {
    identifierHash
  });

  const user = await prisma.user.findUnique({
    where: {
      email: input.email
    },
    select: {
      id: true,
      name: true,
      email: true
    }
  });

  if (!user) {
    writePasswordResetLog("password_reset_user_not_found", {
      identifierHash
    });

    return;
  }

  const token = createPasswordResetToken();
  const tokenHash = hashPasswordResetToken(token);
  const requestedAt = new Date();

  const requested = await prisma.user.updateMany({
    where: {
      id: user.id,
      OR: [
        { passwordResetRequestedAt: null },
        { passwordResetRequestedAt: { lte: new Date(requestedAt.getTime() - PASSWORD_RESET_COOLDOWN_MS) } }
      ]
    },
    data: {
      resetPasswordToken: tokenHash,
      resetPasswordExpires: createPasswordResetExpiry(),
      passwordResetRequestedAt: requestedAt
    }
  });

  if (requested.count !== 1) return;

  writePasswordResetLog("password_reset_email_attempted", {
    userId: user.id
  });

  try {
    await emailSender({
      to: user.email,
      name: user.name,
      token
    });

    writePasswordResetLog("password_reset_email_sent", {
      userId: user.id
    });
  } catch (error) {
    await prisma.user.updateMany({
      where: {
        id: user.id,
        resetPasswordToken: tokenHash
      },
      data: {
        resetPasswordToken: null,
        resetPasswordExpires: null,
        passwordResetRequestedAt: null
      }
    });

    logPasswordResetEmailFailure(user.id, error);
  }
}

export async function resetPassword(input: ResetPasswordInput): Promise<void> {
  const tokenHash = hashPasswordResetToken(input.token);
  const now = new Date();

  const user = await prisma.user.findFirst({
    where: {
      resetPasswordToken: tokenHash,
      resetPasswordExpires: {
        gt: now
      }
    },
    select: {
      id: true
    }
  });

  if (!user) {
    throw new HttpError(INVALID_RESET_TOKEN_MESSAGE, 400);
  }

  const passwordHash = await bcrypt.hash(input.password, PASSWORD_SALT_ROUNDS);

  const consumed = await prisma.user.updateMany({
    where: {
      id: user.id,
      resetPasswordToken: tokenHash,
      resetPasswordExpires: { gt: new Date() }
    },
    data: {
      passwordHash,
      resetPasswordToken: null,
      resetPasswordExpires: null,
      passwordResetRequestedAt: null,
      sessionVersion: { increment: 1 }
    }
  });

  if (consumed.count !== 1) {
    throw new HttpError(INVALID_RESET_TOKEN_MESSAGE, 400);
  }
}

export async function getCurrentUser(userId: string): Promise<AuthUser> {
  const user = await prisma.user.findUnique({
    where: {
      id: userId
    },
    select: {
      id: true,
      name: true,
      email: true,
      safeBalanceLimit: true,
      sessionVersion: true
    }
  });

  if (!user) {
    throw new HttpError("User tidak ditemukan", 404);
  }

  return toAuthUser(user);
}

export async function logoutUser(userId: string, sessionId?: string) {
  if (sessionId) {
    await prisma.authSession.deleteMany({ where: { id: sessionId, userId } });
    return;
  }

  await prisma.user.update({
    where: { id: userId },
    data: { sessionVersion: { increment: 1 } }
  });
}
