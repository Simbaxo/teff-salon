export const contracts = [
  "Por definir",
  "Término indefinido",
  "Término fijo",
  "Prestación de servicios",
  "Otro",
];
export const steps = [
  "Contrato firmado",
  "Documentos verificados",
  "Inducción completada",
  "Accesos revisados",
  "Entrega de uniforme",
  "Devolución de equipos",
  "Accesos retirados",
  "Liquidación revisada",
];
export const kinds = ["Contrato", "Identificación", "Certificado", "Otro"];
export const leaveKinds = [
  "Vacaciones",
  "Permiso remunerado",
  "Permiso no remunerado",
];
export const iso = (day: Date) => day.toISOString().slice(0, 10);
export function remaining(
  total: number,
  requests: { kind: string; status: string; days: number }[],
) {
  return (
    total -
    requests.reduce(
      (n, l) =>
        n + (l.kind === "Vacaciones" && l.status === "APPROVED" ? l.days : 0),
      0,
    )
  );
}
export function until(date: string, today: string) {
  return (Date.parse(date) - Date.parse(today)) / 86400000;
}
export const reminderDays = [30, 15, 7];
export class StaffError extends Error {}
export function requireStaff(
  ok: unknown,
  message = "Revisa los datos ingresados.",
): asserts ok {
  if (!ok) throw new StaffError(message);
}
export function parseDay(value: string) {
  const date = new Date(value);
  requireStaff(
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      value >= "1900-01-01" &&
      value < "2100-01-01" &&
      Number.isFinite(+date) &&
      iso(date) === value,
    "Fecha inválida.",
  );
  return date;
}
