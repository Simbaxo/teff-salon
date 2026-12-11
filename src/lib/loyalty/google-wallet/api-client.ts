import type { buildLoyaltyGoogleWalletClass } from "./loyalty-class";
import type { buildLoyaltyGoogleWalletObject } from "./loyalty-object";

const API_ROOT = "https://walletobjects.googleapis.com/walletobjects/v1";

type LoyaltyClass = ReturnType<typeof buildLoyaltyGoogleWalletClass>;
type LoyaltyObject = ReturnType<typeof buildLoyaltyGoogleWalletObject>;

export type GoogleWalletApiResult =
  | {
      status: "OK";
      id: string;
      classId: string | null;
      reviewStatus: string | null;
      objectSummary: {
        state: string;
        hasMemberFields: boolean;
      } | null;
    }
  | {
      status:
        | "NOT_FOUND"
        | "CONFLICT"
        | "RATE_LIMITED"
        | "TEMPORARY_FAILURE"
        | "REJECTED"
        | "OUTCOME_UNCERTAIN";
    };

export function createLoyaltyGoogleWalletApiClient(accessToken: string) {
  async function request(
    resource: "loyaltyClass" | "loyaltyObject",
    method: "GET" | "POST" | "PUT",
    id: string,
    body?: LoyaltyClass | LoyaltyObject,
  ): Promise<GoogleWalletApiResult> {
    const read = method === "GET";
    const path =
      method === "POST" ? resource : `${resource}/${encodeURIComponent(id)}`;
    const unknownOutcome = read ? "TEMPORARY_FAILURE" : "OUTCOME_UNCERTAIN";

    let response: Response;

    try {
      response = await fetch(`${API_ROOT}/${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      return { status: unknownOutcome };
    }

    if (response.status === 404) return { status: "NOT_FOUND" };
    if (response.status === 409) return { status: "CONFLICT" };
    if (response.status === 429) return { status: "RATE_LIMITED" };
    if (response.status >= 500) return { status: unknownOutcome };
    if (!response.ok) return { status: "REJECTED" };

    const payload: unknown = await response.json().catch(() => null);

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return { status: unknownOutcome };
    }

    const data = payload as Record<string, unknown>;

    if (
      data.id !== id ||
      (resource === "loyaltyClass" && typeof data.reviewStatus !== "string") ||
      (resource === "loyaltyObject" && typeof data.classId !== "string")
    ) {
      return { status: unknownOutcome };
    }

    return {
      status: "OK",
      id,
      classId: typeof data.classId === "string" ? data.classId : null,
      reviewStatus:
        typeof data.reviewStatus === "string" ? data.reviewStatus : null,
      objectSummary:
        resource === "loyaltyObject"
          ? {
              state:
                typeof data.state === "string" &&
                ["ACTIVE", "INACTIVE", "EXPIRED", "COMPLETED"].includes(
                  data.state.toUpperCase(),
                )
                  ? data.state.toUpperCase()
                  : "UNKNOWN",
              hasMemberFields: [
                data.accountName,
                data.accountId,
                data.loyaltyPoints,
                data.secondaryLoyaltyPoints,
                data.barcode,
              ].some((field) => field != null),
            }
          : null,
    };
  }

  return {
    getClass: (id: string) => request("loyaltyClass", "GET", id),
    insertClass: (payload: LoyaltyClass) =>
      request("loyaltyClass", "POST", payload.id, payload),
    getObject: (id: string) => request("loyaltyObject", "GET", id),
    insertObject: (payload: LoyaltyObject) =>
      request("loyaltyObject", "POST", payload.id, payload),
    replaceObject: (payload: LoyaltyObject) =>
      request("loyaltyObject", "PUT", payload.id, payload),
  };
}
