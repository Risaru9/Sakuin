import type { z } from "zod";
import type { accountDeletionSchema, updateUserProfileSchema } from "./user.schema.js";

export type UpdateUserProfileInput = z.infer<typeof updateUserProfileSchema>;
export type AccountDeletionInput = z.infer<typeof accountDeletionSchema>;

export type UserProfileResponse = {
  id: string;
  name: string;
  email: string;
  safeBalanceLimit: string;
  createdAt: string;
  updatedAt: string;
};

export type AccountDeletionPreview = {
  email: string;
  counts: {
    transactions: number;
    goals: number;
    categories: number;
    emailConnections: number;
    emailImports: number;
    chatMessages: number;
  };
};
