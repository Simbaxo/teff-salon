import { timingSafeEqual } from "node:crypto";

export function isAuthorizedCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");

  if (!secret || secret.length < 32 || !authorization?.startsWith("Bearer ")) {
    return false;
  }

  const expected = Buffer.from(secret);
  const provided = Buffer.from(authorization.slice("Bearer ".length));

  return (
    expected.length === provided.length && timingSafeEqual(expected, provided)
  );
}
