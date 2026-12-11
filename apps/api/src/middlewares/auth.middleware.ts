import type { JwtPayload } from "jsonwebtoken";
import jwt from "jsonwebtoken";
import type { Context, MiddlewareHandler } from "hono";
import type { AppEnv } from "../types/app.js";
import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { HttpError } from "../utils/http-error.js";
import { logSecurityEventFromContext } from "../utils/security-event-logger.js";

type AccessTokenPayload = JwtPayload & {
  userId?: string;
  sessionVersion?: number;
  sessionId?: string;
};

function logAuthFailure(c: Context<AppEnv>, reason: string) {
  logSecurityEventFromContext(c, "auth.auth_failed", {
    status: 401,
    metadata: {
      reason
    }
  });
}

export const authMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.header("Cache-Control", "no-store");
  const authorization = c.req.header("Authorization");

  if (!authorization) {
    logAuthFailure(c, "missing_authorization_header");
    throw new HttpError("Authorization header wajib diisi", 401);
  }

  if (!authorization.startsWith("Bearer ")) {
    logAuthFailure(c, "invalid_authorization_format");
    throw new HttpError("Format token harus Bearer token", 401);
  }

  const token = authorization.split(" ")[1];

  if (!token) {
    logAuthFailure(c, "missing_bearer_token");
    throw new HttpError("Token tidak ditemukan", 401);
  }

  let decoded: AccessTokenPayload;
  try {
    const unverified = jwt.decode(token);
    if (unverified && typeof unverified === "object" &&
      (typeof unverified.userId !== "string" || !unverified.userId)) {
      logAuthFailure(c, "invalid_token_payload");
      throw new HttpError("Payload token tidak valid", 401);
    }

    decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: "sakuin-api",
      audience: "sakuin-client"
    }) as AccessTokenPayload;

  } catch (error) {
    if (error instanceof HttpError) throw error;

    logAuthFailure(c, "invalid_or_expired_token");
    throw new HttpError("Token tidak valid atau sudah kedaluwarsa", 401);
  }

  const { userId, sessionVersion, sessionId } = decoded;
  if (
    !userId || typeof userId !== "string" || typeof sessionVersion !== "number" ||
    (sessionId !== undefined && (typeof sessionId !== "string" || !sessionId))
  ) {
    logAuthFailure(c, "invalid_token_payload");
    throw new HttpError("Payload token tidak valid", 401);
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      sessionVersion: true,
      ...(sessionId === undefined ? {} : {
        authSessions: {
          where: { id: sessionId, sessionVersion, expiresAt: { gt: new Date() } },
          select: { id: true }
        }
      })
    }
  });

  if (
    !user || user.sessionVersion !== sessionVersion ||
    (sessionId !== undefined && !user.authSessions?.length)
  ) {
    logAuthFailure(c, "revoked_session");
    throw new HttpError("Sesi sudah tidak berlaku, silakan login kembali", 401);
  }

  c.set("userId", userId);
  c.set("sessionId", sessionId);
  await next();
};
