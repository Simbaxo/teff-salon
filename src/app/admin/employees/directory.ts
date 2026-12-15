export type Member = {
  id: number;
  name: string;
  active: boolean;
  isBookable: boolean;
  compensationType: "COMMISSION" | "FIXED_WEEKLY";
  employeeServices: { service: { nameEs: string; category: string } }[];
};
export const categories: Record<string, string> = {
  NAILS: "Uñas",
  LASHES: "Pestañas",
  BROWS: "Cejas y depilación",
  ESTHETICS: "Estética",
};
export function normalize(text: string) {
  return text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
export function matches(e: Member, query: string) {
  const key = normalize(query);
  return (
    normalize(e.name).includes(key) ||
    e.employeeServices.some(
      ({ service: s }) =>
        normalize(s.nameEs).includes(key) ||
        normalize(categories[s.category] ?? s.category).includes(key),
    )
  );
}
