export function calculateBoldProcessingFee(amount: number): number {
  if (amount <= 0) return 0;
  if (amount <= 100_000) return 5_000;

  return Math.round(amount * 0.05);
}

export function allocateBoldProcessingFee(
  boldAmounts: readonly number[],
): number[] {
  if (
    boldAmounts.some((amount) => !Number.isSafeInteger(amount) || amount < 0)
  ) {
    throw new RangeError("Bold amounts must be nonnegative whole pesos.");
  }

  const total = boldAmounts.reduce((sum, amount) => sum + amount, 0);
  if (!Number.isSafeInteger(total)) {
    throw new RangeError(
      "Combined Bold amount exceeds the safe integer range.",
    );
  }
  if (total === 0) return boldAmounts.map(() => 0);

  const totalPesos = BigInt(total);
  const feePesos = BigInt(calculateBoldProcessingFee(total));
  let runningAmount = BigInt(0);
  let allocatedFee = BigInt(0);

  // Round cumulative shares so the allocations add up to the combined fee.
  return boldAmounts.map((amount) => {
    runningAmount += BigInt(amount);
    const runningFee = (runningAmount * feePesos) / totalPesos;
    const share = runningFee - allocatedFee;
    allocatedFee = runningFee;
    return Number(share);
  });
}
