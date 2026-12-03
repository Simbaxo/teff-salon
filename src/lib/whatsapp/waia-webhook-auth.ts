import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_CLOCK_SKEW_SECONDS = 5 * 60;

export function isAuthorizedWaiaWebhook(
  headers: Headers,
  rawBody: Buffer,
  secret: string,
  now = new Date(),
): boolean {
  const timestamp = headers.get("x-connect-timestamp") ?? "";
  const signature = headers.get("x-connect-signature-256") ?? "";
  const match = /^sha256=([0-9a-f]{64})$/i.exec(signature);

  if (!secret || !/^\d{1,12}$/.test(timestamp) || !match) {
    return false;
  }

  if (
    Math.abs(now.getTime() / 1000 - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS
  ) {
    return false;
  }

  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest();

  return timingSafeEqual(expected, Buffer.from(match[1], "hex"));
}
