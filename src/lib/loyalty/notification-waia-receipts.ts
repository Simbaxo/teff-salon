import type {
  PrismaClient,
  LoyaltyNotificationStatus,
} from "@/generated/prisma/client";

type ReceiptTransition = {
  from: LoyaltyNotificationStatus[];
  to: LoyaltyNotificationStatus;
  timestamp?: "sentAt" | "deliveredAt" | "readAt";
  error?: string;
};

const transitions = new Map<string, ReceiptTransition>([
  [
    "sent",
    {
      from: ["ACCEPTED"],
      to: "SENT",
      timestamp: "sentAt",
    },
  ],
  [
    "delivered",
    {
      from: ["ACCEPTED", "SENT"],
      to: "DELIVERED",
      timestamp: "deliveredAt",
    },
  ],
  [
    "read",
    {
      from: ["ACCEPTED", "SENT", "DELIVERED"],
      to: "READ",
      timestamp: "readAt",
    },
  ],
  [
    "failed",
    {
      from: ["ACCEPTED", "SENT"],
      to: "FAILED",
      error: "WAIA_DELIVERY_FAILED",
    },
  ],
  [
    "held",
    {
      from: ["ACCEPTED", "SENT"],
      to: "FAILED",
      error: "WAIA_DELIVERY_HELD",
    },
  ],
]);

type ReceiptInput = {
  providerMessageId: string;
  status: string;
  occurredAt: Date;
};

export async function recordLoyaltyWaiaReceipt(
  prisma: PrismaClient,
  input: ReceiptInput,
): Promise<{
  matched: boolean;
  updated: boolean;
}> {
  const { providerMessageId, status, occurredAt } = input;

  const transition = transitions.get(status);

  if (
    !transition ||
    !/^msg_[a-zA-Z0-9-]{16,100}$/.test(providerMessageId) ||
    !(occurredAt instanceof Date) ||
    !Number.isFinite(occurredAt.getTime())
  ) {
    return {
      matched: false,
      updated: false,
    };
  }

  // Only genuine WAIA Rewards notifications may receive
  // external delivery status updates.
  const updated = await prisma.loyaltyNotification.updateMany({
    where: {
      channel: "WHATSAPP",
      providerMessageId,
      acceptedAt: {
        not: null,
      },
      status: {
        in: transition.from,
      },
      cancelledAt: null,
    },

    data: {
      status: transition.to,
      lastError: transition.error ?? null,

      ...(transition.timestamp
        ? {
            [transition.timestamp]: occurredAt,
          }
        : {}),
    },
  });

  if (updated.count === 1) {
    return {
      matched: true,
      updated: true,
    };
  }

  // Duplicate or out-of-order receipts are acknowledged
  // without regressing the notification status.
  const existing = await prisma.loyaltyNotification.findFirst({
    where: {
      channel: "WHATSAPP",
      providerMessageId,
      acceptedAt: {
        not: null,
      },
    },

    select: {
      id: true,
    },
  });

  return {
    matched: existing !== null,
    updated: false,
  };
}
