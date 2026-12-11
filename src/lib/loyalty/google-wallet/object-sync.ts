import type { createLoyaltyGoogleWalletApiClient } from "./api-client";
import type { buildLoyaltyGoogleWalletObject } from "./loyalty-object";

type GoogleWalletApiClient = ReturnType<
  typeof createLoyaltyGoogleWalletApiClient
>;
type GoogleWalletLoyaltyObject = ReturnType<
  typeof buildLoyaltyGoogleWalletObject
>;

export async function synchronizeLoyaltyGoogleWalletObject(
  client: GoogleWalletApiClient,
  object: GoogleWalletLoyaltyObject,
  confirmCurrent: () => Promise<boolean>,
) {
  const existing = await client.getObject(object.id);

  if (existing.status !== "OK" && existing.status !== "NOT_FOUND") {
    return existing;
  }

  if (existing.status === "OK" && existing.classId !== object.classId) {
    return { status: "CLASS_MISMATCH" as const };
  }

  if (!(await confirmCurrent())) {
    return { status: "STALE_SNAPSHOT" as const };
  }

  // There is no installed object to redact if Google has no record of it.
  if (existing.status === "NOT_FOUND" && object.state === "INACTIVE") {
    return { status: "ABSENT" as const };
  }

  // Replace the full object so an inactive payload can clear active-only fields.
  const written =
    existing.status === "NOT_FOUND"
      ? await client.insertObject(object)
      : await client.replaceObject(object);

  if (written.status !== "OK") {
    return written;
  }

  if (written.classId !== object.classId) {
    return { status: "OUTCOME_UNCERTAIN" as const };
  }

  return { status: "SYNCED" as const, externalId: written.id };
}
