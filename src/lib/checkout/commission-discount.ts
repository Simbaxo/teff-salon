// Calculate the portion of a customer discount
// that reduces technician commissionable revenue.
//
// Ordinary discounts: no protection.
// Welcome rewards: no protection.
// Milestone rewards: full protection.
//
// Protection must originate from verified server-side
// loyalty reward calculations.

export function calculateCheckoutCommissionDiscount(
  subtotal: number,
  discountTotal: number,
  protectedCommissionBaseAmount: number = 0,
): number {
  const amounts = [subtotal, discountTotal, protectedCommissionBaseAmount];

  if (
    amounts.some(
      (amount) =>
        !Number.isSafeInteger(amount) || amount < 0 || amount > 2_147_483_647,
    ) ||
    discountTotal > subtotal
  ) {
    throw new Error("INVALID_CHECKOUT_DISCOUNT");
  }

  if (
    protectedCommissionBaseAmount > discountTotal ||
    (protectedCommissionBaseAmount !== 0 &&
      protectedCommissionBaseAmount !== discountTotal)
  ) {
    throw new Error("INVALID_CHECKOUT_COMMISSION_PROTECTION");
  }

  return discountTotal - protectedCommissionBaseAmount;
}
