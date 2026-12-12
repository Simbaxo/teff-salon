import { auth } from "@/auth";
import { Prisma } from "@/generated/prisma/client";
import { updateOwnerRewardsCampaign } from "@/lib/loyalty/owner-campaign-update";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

function json(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function isAllowedOrigin(request: Request): boolean {
  try {
    const allowed = new URL(process.env.TEFF_LOYALTY_PUBLIC_ORIGIN ?? "");

    return (
      (process.env.NODE_ENV !== "production" ||
        allowed.protocol === "https:") &&
      request.headers.get("origin") === allowed.origin
    );
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const session = await auth();

  if (session?.user?.role !== "OWNER") {
    return json({ success: false, code: "NOT_AUTHORIZED" }, 403);
  }

  // Match the configured origin used by the other Rewards settings actions.
  if (!isAllowedOrigin(request)) {
    return json({ success: false, code: "INVALID_ORIGIN" }, 403);
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.split(";")[0].trim().toLowerCase() !== "application/json") {
    return json({ success: false, code: "INVALID_CONTENT_TYPE" }, 415);
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 8192) {
      return json({ success: false, code: "REQUEST_TOO_LARGE" }, 413);
    }
    body = JSON.parse(raw);
  } catch {
    return json({ success: false, code: "INVALID_REQUEST" }, 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ success: false, code: "INVALID_REQUEST" }, 400);
  }

  const { campaign, paused, expectedVersion } = body as Record<string, unknown>;
  if (
    Object.keys(body).length !== 3 ||
    (campaign !== "BIRTHDAY" && campaign !== "REFERRAL") ||
    typeof paused !== "boolean" ||
    typeof expectedVersion !== "number" ||
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 1 ||
    expectedVersion > 2_147_483_647
  ) {
    return json({ success: false, code: "INVALID_REQUEST" }, 400);
  }

  const actorUserId = Number(session.user.id);

  try {
    const result = await prisma.$transaction(
      (tx) =>
        updateOwnerRewardsCampaign(tx, {
          actorUserId,
          campaign,
          paused,
          expectedVersion,
        }),
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 5000,
        timeout: 10000,
      },
    );

    if (!result.success) {
      return json(result, result.code === "NOT_AUTHORIZED" ? 403 : 409);
    }

    return json(result);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      return json({ success: false, code: "VERSION_CONFLICT" }, 409);
    }

    console.error(
      "TEFF Rewards campaign update:",
      error instanceof Error ? error.name : "Unknown error",
    );
    return json({ success: false, code: "UPDATE_FAILED" }, 500);
  }
}
