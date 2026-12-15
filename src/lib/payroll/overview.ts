type Statement = {
  payrollStatus: "DRAFT" | "REVIEWED" | "PAID";
  outstandingPay: number;
  netPay: number;
  totalEarned: number;
  requiresReview: boolean;
};
export function payrollGroup(row: Statement) {
  if (
    row.requiresReview ||
    row.outstandingPay < 0 ||
    (row.payrollStatus === "PAID" && row.outstandingPay !== 0)
  )
    return "Revisar";
  if (row.payrollStatus === "PAID") return "Pagadas";
  if (row.outstandingPay > 0) return "Con saldo";
  return "Saldo cero";
}
export function payrollOverview(rows: Statement[]) {
  return rows.reduce(
    (acc, row) => {
      acc.net += row.netPay;
      acc.earned += row.totalEarned;
      acc.recorded += row.netPay - row.outstandingPay;
      acc.pending += Math.max(0, row.outstandingPay);
      acc.excess += Math.max(0, -row.outstandingPay);
      acc[payrollGroup(row)]++;
      return acc;
    },
    {
      net: 0,
      earned: 0,
      recorded: 0,
      pending: 0,
      excess: 0,
      Revisar: 0,
      Pagadas: 0,
      "Con saldo": 0,
      "Saldo cero": 0,
    },
  );
}
