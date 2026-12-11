import {
  signLoyaltyGoogleWalletJwt,
  type GoogleWalletServiceAccount,
} from "./service-account";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const WALLET_ISSUER_SCOPE =
  "https://www.googleapis.com/auth/wallet_object.issuer";

export async function requestLoyaltyGoogleWalletAccessToken(
  account: GoogleWalletServiceAccount,
): Promise<string> {
  const issuedAt = Math.floor(Date.now() / 1000);
  const assertion = signLoyaltyGoogleWalletJwt(account, {
    aud: TOKEN_URL,
    scope: WALLET_ISSUER_SCOPE,
    iat: issuedAt,
    exp: issuedAt + 300,
  });

  let response: Response;

  try {
    response = await fetch(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw new Error("LOYALTY_GOOGLE_WALLET_TOKEN_TEMPORARY_FAILURE");
  }

  if (response.status === 429 || response.status >= 500) {
    throw new Error("LOYALTY_GOOGLE_WALLET_TOKEN_TEMPORARY_FAILURE");
  }

  if (!response.ok) {
    throw new Error("LOYALTY_GOOGLE_WALLET_TOKEN_REJECTED");
  }

  const payload: unknown = await response.json().catch(() => null);

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("LOYALTY_GOOGLE_WALLET_INVALID_TOKEN_RESPONSE");
  }

  const { access_token: token, token_type: tokenType } = payload as Record<
    string,
    unknown
  >;

  if (
    typeof token !== "string" ||
    !/^[A-Za-z0-9._~+/-]+=*$/.test(token) ||
    typeof tokenType !== "string" ||
    tokenType.toLowerCase() !== "bearer"
  ) {
    throw new Error("LOYALTY_GOOGLE_WALLET_INVALID_TOKEN_RESPONSE");
  }

  return token;
}
