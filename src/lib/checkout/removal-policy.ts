// Regular checkout only. Prices and commissions are calculated from the
// actual paid amounts; a complimentary removal remains a zero-COP line.
export const REMOVAL_POLICY_START = "2027-01-02";
export type RemovalOrigin = "TEFF" | "EXTERNAL";
export type RemovalKind = "GEL" | "EXTENSION" | "LASH_TEFF" | "LASH_EXTERNAL";
export type RemovalClaim = {
  lineKey: string;
  parentServiceId: number;
  origin: RemovalOrigin;
};
export type RemovalLine = {
  key: string;
  id: number;
  nameEs: string;
  type: "SERVICE" | "ADDON";
  price: number;
  parentServiceId?: number | null;
};
export type PaidService = { id: number; nameEs: string; price: number };

export function removalKind(line: Pick<RemovalLine, "id" | "nameEs" | "type">): RemovalKind | undefined {
  if (line.type === "SERVICE") {
    if (line.id === 15 && ["Retiro Semi", "Retiro de Semipermanente"].includes(line.nameEs)) return "GEL";
    if (line.id === 16 && ["Retiro de Extensiones", "Retiro de Acrílico / Extensión"].includes(line.nameEs)) return "EXTENSION";
    if (line.nameEs === "Retiro de Pestañas TEFF") return "LASH_TEFF";
    if (line.nameEs === "Retiro de Pestañas de Otro Salón") return "LASH_EXTERNAL";
  } else {
    if (line.id === 10 && ["Retiro Semi", "Retiro de Semipermanente"].includes(line.nameEs)) return "GEL";
    if (line.id === 11 && ["Retiro de Extensiones", "Retiro de Acrílico / Extensiones"].includes(line.nameEs)) return "EXTENSION";
  }
}

const nailApplicationIds = new Set([1,2,3,4,5,8,9,10,11,12,13,14,17,18]);
const handApplicationIds = new Set([1,3,4,8,10,11,12,13,14,17]);
const lashSetIds = new Set([19,21,23,25,27,29,30,32,34,35,36]);

export function removalEligible(
  line: RemovalLine,
  parent: PaidService,
  origin: RemovalOrigin,
  verifiedMember: boolean,
): boolean {
  if (parent.price <= 0 || (line.type === "SERVICE" && line.id === parent.id)) return false;
  if (line.type === "ADDON" && line.parentServiceId !== undefined && line.parentServiceId !== parent.id) return false;
  const kind = removalKind(line);
  const spaManicure = parent.nameEs === "Manicure Spa";
  switch (kind) {
    case "GEL":
      return origin === "TEFF"
        ? nailApplicationIds.has(parent.id) || spaManicure
        : origin === "EXTERNAL" && verifiedMember && [1,2].includes(parent.id);
    case "EXTENSION":
      return origin === "TEFF" && (handApplicationIds.has(parent.id) || spaManicure);
    case "LASH_TEFF":
      return origin === "TEFF" && lashSetIds.has(parent.id);
    case "LASH_EXTERNAL":
      return origin === "EXTERNAL" && verifiedMember && lashSetIds.has(parent.id);
    default:
      return false;
  }
}

export function removalPolicyError(
  lines: RemovalLine[],
  services: PaidService[],
  claims: unknown,
  verifiedMember: boolean,
): string | null {
  if (claims === undefined) claims = [];
  if (!Array.isArray(claims)) return "La información de cortesía no es válida.";
  const free = lines.filter((line) => line.price === 0 && removalKind(line));
  if (free.length !== claims.length) return "Confirma la procedencia y el servicio asociado de cada retiro sin costo.";
  const usedLines = new Set<string>();
  const usedParents = new Set<number>();
  for (const claim of claims) {
    if (!claim || typeof claim.lineKey !== "string" || !Number.isSafeInteger(claim.parentServiceId) ||
        !["TEFF", "EXTERNAL"].includes(claim.origin) || usedLines.has(claim.lineKey) ||
        usedParents.has(claim.parentServiceId)) {
      return "Cada cortesía debe corresponder a un retiro y servicio pagado distintos.";
    }
    const line = free.find((l) => l.key === claim.lineKey);
    const parent = services.find((s) => s.id === claim.parentServiceId);
    if (!line || !parent || !removalEligible(line, parent, claim.origin, verifiedMember)) {
      return "El retiro no cumple las condiciones de cortesía. Verifica la membresía, procedencia y servicio asociado.";
    }
    usedLines.add(claim.lineKey);
    usedParents.add(claim.parentServiceId);
  }
  return null;
}

export function removalPolicyActive(date: string, localTest = false): boolean {
  return localTest || date >= REMOVAL_POLICY_START;
}

export function localRemovalPolicyTest(env: { NODE_ENV?: string; DATABASE_URL?: string; TEFF_CATALOG_TEST?: string }): boolean {
  if (env.NODE_ENV !== "development" || env.TEFF_CATALOG_TEST !== "true" || !env.DATABASE_URL) return false;
  try {
    const url = new URL(env.DATABASE_URL);
    return ["postgres:", "postgresql:"].includes(url.protocol) &&
      url.hostname === "127.0.0.1" && url.pathname === "/teff_catalog_2027_test";
  } catch {
    return false;
  }
}
