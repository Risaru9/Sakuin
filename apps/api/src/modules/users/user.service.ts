import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma.js";
import { HttpError } from "../../utils/http-error.js";
import type {
  AccountDeletionPreview,
  UpdateUserProfileInput,
  UserProfileResponse
} from "./user.types.js";
import { invalidateCachedFinancialContext } from "../ai/ai-financial-context-cache.js";

type UserProfileEntity = {
  id: string;
  name: string;
  email: string;
  safeBalanceLimit: Prisma.Decimal;
  createdAt: Date;
  updatedAt: Date;
};

function toDecimal(value: Prisma.Decimal.Value) {
  return new Prisma.Decimal(value);
}

function decimalToString(value: Prisma.Decimal) {
  return value.toFixed(2);
}

function mapUserProfileToResponse(user: UserProfileEntity): UserProfileResponse {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    safeBalanceLimit: decimalToString(user.safeBalanceLimit),
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString()
  };
}

export async function getUserProfile(
  userId: string
): Promise<UserProfileResponse> {
  const user = await prisma.user.findUnique({
    where: {
      id: userId
    },
    select: {
      id: true,
      name: true,
      email: true,
      safeBalanceLimit: true,
      createdAt: true,
      updatedAt: true
    }
  });

  if (!user) {
    throw new HttpError("User tidak ditemukan", 404);
  }

  return mapUserProfileToResponse(user);
}

export async function updateUserProfile(
  userId: string,
  input: UpdateUserProfileInput
): Promise<UserProfileResponse> {
  const data: Prisma.UserUpdateInput = {};

  if (input.name !== undefined) {
    data.name = input.name;
  }

  if (input.safeBalanceLimit !== undefined) {
    data.safeBalanceLimit = toDecimal(input.safeBalanceLimit);
  }

  const user = await prisma.user.update({
    where: {
      id: userId
    },
    data,
    select: {
      id: true,
      name: true,
      email: true,
      safeBalanceLimit: true,
      createdAt: true,
      updatedAt: true
    }
  });

  invalidateCachedFinancialContext(userId);
  return mapUserProfileToResponse(user);
}

export async function previewAccountDeletion(
  userId: string
): Promise<AccountDeletionPreview> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true }
  });

  if (!user) {
    throw new HttpError("User tidak ditemukan", 404);
  }

  const [transactions, goals, categories, emailConnections, emailImports, chatMessages] =
    await Promise.all([
      prisma.transaction.count({ where: { userId } }),
      prisma.goal.count({ where: { userId } }),
      prisma.category.count({ where: { userId } }),
      prisma.emailConnection.count({ where: { userId } }),
      prisma.emailTransactionImport.count({ where: { userId } }),
      prisma.chatMessage.count({ where: { userId } })
    ]);

  return {
    email: user.email,
    counts: {
      transactions,
      goals,
      categories,
      emailConnections,
      emailImports,
      chatMessages
    }
  };
}

export async function deleteUserAccount(userId: string) {
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true }
    });

    if (!user) {
      throw new HttpError("User tidak ditemukan", 404);
    }

    await tx.chatMessage.deleteMany({ where: { userId } });
    await tx.emailTransactionImport.deleteMany({ where: { userId } });
    await tx.emailConnection.deleteMany({ where: { userId } });
    await tx.recurringRuleRun.deleteMany({ where: { userId } });
    await tx.recurringRule.deleteMany({ where: { userId } });
    await tx.goalHistory.deleteMany({ where: { goal: { userId } } });
    await tx.goal.deleteMany({ where: { userId } });
    await tx.transaction.deleteMany({ where: { userId } });
    await tx.accountTransfer.deleteMany({ where: { userId } });
    await tx.account.deleteMany({ where: { userId } });
    await tx.categoryBudget.deleteMany({ where: { userId } });
    await tx.category.deleteMany({ where: { userId } });
    await tx.pushSubscription.deleteMany({ where: { userId } });
    await tx.reminderPreference.deleteMany({ where: { userId } });
    await tx.oauthAccount.deleteMany({ where: { userId } });
    await tx.authHandoff.deleteMany({ where: { userId } });
    await tx.auditLog.deleteMany({ where: { actorUserId: userId } });
    await tx.user.delete({ where: { id: userId } });
  });
}
