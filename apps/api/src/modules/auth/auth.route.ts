import { Hono } from "hono";
import type { AppEnv } from "../../types/app.js";
import { authMiddleware } from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validate.middleware.js";
import {
  forgotPasswordSchema,
  googleLoginSchema,
  loginSchema,
  mobileAuthHandoffSchema,
  refreshSessionSchema,
  registerSchema,
  resetPasswordSchema
} from "./auth.schema.js";
import {
  exchangeMobileAuthHandoffController,
  forgotPasswordController,
  googleLoginController,
  loginController,
  logoutController,
  meController,
  mobileGoogleHandoffController,
  refreshSessionController,
  registerController,
  resetPasswordController,
  revokeRefreshSessionController
} from "./auth.controller.js";

export const authRoutes = new Hono<AppEnv>();

authRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

authRoutes.post(
  "/register",
  validateRequest("json", registerSchema),
  registerController
);

authRoutes.post(
  "/login",
  validateRequest("json", loginSchema),
  loginController
);

authRoutes.post(
  "/google",
  validateRequest("json", googleLoginSchema),
  googleLoginController
);

// Only a short-lived, single-use code may cross the native deep-link bridge.
authRoutes.post(
  "/google/mobile-handoff",
  validateRequest("json", googleLoginSchema),
  mobileGoogleHandoffController
);

authRoutes.post(
  "/mobile-handoff/exchange",
  validateRequest("json", mobileAuthHandoffSchema),
  exchangeMobileAuthHandoffController
);

authRoutes.post(
  "/forgot-password",
  validateRequest("json", forgotPasswordSchema),
  forgotPasswordController
);

authRoutes.post(
  "/reset-password",
  validateRequest("json", resetPasswordSchema),
  resetPasswordController
);

authRoutes.get(
  "/me",
  authMiddleware,
  meController
);

authRoutes.post("/logout", authMiddleware, logoutController);

authRoutes.post("/refresh", validateRequest("json", refreshSessionSchema), refreshSessionController);
authRoutes.delete("/refresh", validateRequest("json", refreshSessionSchema), revokeRefreshSessionController);
