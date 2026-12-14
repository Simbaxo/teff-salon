const limit = 600_000;
export const cashboxAlertText = "El saldo de caja supera los $600.000 COP.";

export function exceedsCashLimit(balance: number) {
  return balance > limit;
}
