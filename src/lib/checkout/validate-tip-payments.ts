type PaymentEntry = {
  paymentMethod: string;
  amount: number;
};

const ELECTRONIC_PAYMENT_METHODS = ["BOLD", "TRANSFER"] as const;

const PAYMENT_METHOD_LABELS = {
  BOLD: "Bold / Tarjeta",
  TRANSFER: "Transferencia",
};

export function validateTipPayments(
  payments: readonly PaymentEntry[],
  tips: readonly PaymentEntry[],
): string[] {
  const errors: string[] = [];

  // Each electronic payment must cover its corresponding tips.
  for (const method of ELECTRONIC_PAYMENT_METHODS) {
    const paymentAmount = payments
      .filter((payment) => payment.paymentMethod === method)
      .reduce((total, payment) => total + payment.amount, 0);

    const tipAmount = tips
      .filter((tip) => tip.paymentMethod === method)
      .reduce((total, tip) => total + tip.amount, 0);

    if (paymentAmount < tipAmount) {
      const missingAmount = tipAmount - paymentAmount;

      errors.push(
        `El pago por ${PAYMENT_METHOD_LABELS[method]} debe cubrir las propinas registradas por este método. Faltan $${missingAmount.toLocaleString("es-CO")}.`,
      );
    }
  }

  return errors;
}
