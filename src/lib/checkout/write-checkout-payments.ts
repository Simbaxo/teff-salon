import type { Prisma } from "@/generated/prisma/client";

type CheckoutPayment = {
  paymentMethod: string;
  amount: number;
};

export async function writeCheckoutPayments(
  tx: Prisma.TransactionClient,
  saleId: number,
  payments: readonly CheckoutPayment[],
  boldProcessingFee: number,
): Promise<void> {
  await tx.payment.createMany({
    data: payments.map((payment) => ({
      saleId,
      paymentMethod: payment.paymentMethod,
      amount: payment.amount,
      processingFee: payment.paymentMethod === "BOLD" ? boldProcessingFee : 0,
    })),
  });
}
