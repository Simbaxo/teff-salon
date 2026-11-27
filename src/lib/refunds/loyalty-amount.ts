type RefundLoyaltyAmountInput = {
  originalEligibleAmount: number;
  cumulativeEligibleRefundAmount: number;
  originalMinimum: number;
};

export function calculateRefundLoyaltyAmount(input: RefundLoyaltyAmountInput) {
  const {
    originalEligibleAmount,
    cumulativeEligibleRefundAmount,
    originalMinimum,
  } = input;

  const values = [
    originalEligibleAmount,
    cumulativeEligibleRefundAmount,
    originalMinimum,
  ];

  if (
    values.some(
      (value) =>
        !Number.isSafeInteger(value) || value < 0 || value > 2_147_483_647,
    ) ||
    originalMinimum === 0 ||
    originalEligibleAmount < originalMinimum
  ) {
    throw new Error("INVALID_REFUND_LOYALTY_AMOUNT");
  }

  if (cumulativeEligibleRefundAmount > originalEligibleAmount) {
    throw new Error("REFUND_LOYALTY_AMOUNT_REQUIRES_REVIEW");
  }

  const correctedEligibleAmount =
    originalEligibleAmount - cumulativeEligibleRefundAmount;

  return {
    correctedEligibleAmount,
    minimumQualifyingPurchase: originalMinimum,
    remainsQualified: correctedEligibleAmount >= originalMinimum,
  };
}
