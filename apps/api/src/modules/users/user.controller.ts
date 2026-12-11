import type { Context } from "hono";
import type { AppEnv } from "../../types/app.js";
import { successResponse } from "../../utils/api-response.js";
import { recordAuditEventFromContext } from "../../utils/audit-event-recorder.js";
import { HttpError } from "../../utils/http-error.js";
import type { AccountDeletionInput, UpdateUserProfileInput } from "./user.types.js";
import {
  deleteUserAccount,
  getUserProfile,
  previewAccountDeletion,
  updateUserProfile
} from "./user.service.js";

function getAuthenticatedUserId(c: Context<AppEnv>) {
  const userId = c.get("userId");

  if (!userId) {
    throw new HttpError("User belum terautentikasi", 401);
  }

  return userId;
}

function getChangedFields(input: UpdateUserProfileInput) {
  return Object.entries(input)
    .filter(([, value]) => value !== undefined)
    .map(([field]) => field)
    .join(",");
}

export async function getUserProfileController(c: Context<AppEnv>) {
  const userId = getAuthenticatedUserId(c);

  const profile = await getUserProfile(userId);

  return successResponse(c, "Profile berhasil diambil", profile);
}

export async function updateUserProfileController(c: Context<AppEnv>) {
  const userId = getAuthenticatedUserId(c);
  const input = c.get("validatedJson") as UpdateUserProfileInput;

  const profile = await updateUserProfile(userId, input);

  await recordAuditEventFromContext(c, {
    eventType: "profile.updated",
    status: "success",
    targetType: "profile",
    targetId: userId,
    metadata: {
      changedFields: getChangedFields(input)
    }
  });

  return successResponse(c, "Profile berhasil diupdate", profile);
}

export async function accountDeletionPreviewController(c: Context<AppEnv>) {
  const userId = getAuthenticatedUserId(c);
  const preview = await previewAccountDeletion(userId);

  return successResponse(c, "Preview penghapusan akun berhasil diambil", preview);
}

export async function deleteAccountController(c: Context<AppEnv>) {
  const userId = getAuthenticatedUserId(c);
  const input = c.get("validatedJson") as AccountDeletionInput;

  if (input.confirmation !== "HAPUS AKUN SAYA") {
    throw new HttpError("Konfirmasi penghapusan akun tidak valid", 400);
  }

  await deleteUserAccount(userId);
  return successResponse(c, "Akun dan data terkait berhasil dihapus", null);
}
