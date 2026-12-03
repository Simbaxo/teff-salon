import { isAuthorizedCronRequest } from "@/lib/whatsapp/cron-auth";
import { processNextWhatsAppNotification } from "@/lib/whatsapp/process";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const headers = { "Cache-Control": "no-store" };
const batchSize = 4;

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  }

  let processed = 0;
  let accepted = 0;

  try {
    for (let index = 0; index < batchSize; index++) {
      const result = await processNextWhatsAppNotification({
        recoverStuck: index === 0,
      });

      if (result.status === "disabled" || result.status === "empty") {
        return Response.json(
          { status: result.status, processed, accepted },
          { headers },
        );
      }

      processed++;

      if (result.status === "accepted") {
        accepted++;
      }
    }

    return Response.json(
      { status: "batch-complete", processed, accepted },
      { headers },
    );
  } catch {
    return Response.json(
      { error: "WhatsApp sending unavailable", processed, accepted },
      { status: 503, headers },
    );
  }
}
