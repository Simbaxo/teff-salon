import { connect, constants, type ClientHttp2Stream } from "node:http2";
import { loadLoyaltyAppleWalletCertificates } from "./certificates";
import { getLoyaltyAppleWalletConfig } from "./config";

const APNS_ORIGIN = "https://api.push.apple.com";
const REQUEST_TIMEOUT_MS = 5_000;

export type AppleWalletPushResult =
  | "ACCEPTED"
  | "TOKEN_INACTIVE"
  | "INVALID_TOKEN_FORMAT"
  | "RATE_LIMITED"
  | "TEMPORARY_FAILURE"
  | "REJECTED"
  | "OUTCOME_UNCERTAIN";

function classifyApnsStatus(status: number | undefined): AppleWalletPushResult {
  if (status === undefined) return "OUTCOME_UNCERTAIN";
  if (status === 200) return "ACCEPTED";
  if (status === 410) return "TOKEN_INACTIVE";
  if (status === 429) return "RATE_LIMITED";
  if (status >= 500 && status <= 599) return "TEMPORARY_FAILURE";
  return "REJECTED";
}

// Reuse one HTTP/2 session for a batch. The caller closes it in finally.
export function createAppleWalletApnsClient() {
  const config = getLoyaltyAppleWalletConfig();
  const credentials = loadLoyaltyAppleWalletCertificates();

  if (!config || !credentials) {
    throw new Error("LOYALTY_APPLE_WALLET_APNS_CONFIGURATION_UNAVAILABLE");
  }

  const { passTypeIdentifier } = config;
  const { signerCert, signerKey, signerKeyPassphrase, wwdr } =
    credentials.certificates;

  const session = connect(APNS_ORIGIN, {
    cert: Buffer.concat([signerCert, Buffer.from("\n"), wwdr]),
    key: signerKey,
    passphrase: signerKeyPassphrase,
    minVersion: "TLSv1.2",
  });

  session.on("error", () => {
    session.destroy();
  });

  function send(pushToken: string): Promise<AppleWalletPushResult> {
    // APNs requires a hexadecimal token in the request path.
    if (
      pushToken.length === 0 ||
      pushToken.length > 512 ||
      pushToken.length % 2 !== 0 ||
      !/^[0-9a-fA-F]+$/.test(pushToken)
    ) {
      return Promise.resolve("INVALID_TOKEN_FORMAT");
    }

    if (session.closed || session.destroyed) {
      return Promise.resolve("TEMPORARY_FAILURE");
    }

    return new Promise((resolve) => {
      let stream: ClientHttp2Stream;

      try {
        stream = session.request({
          ":method": "POST",
          ":path": `/3/device/${pushToken}`,
          "apns-topic": passTypeIdentifier,
          "apns-priority": "5",
          "content-type": "application/json",
        });
      } catch {
        resolve("TEMPORARY_FAILURE");
        return;
      }

      let status: number | undefined;

      function finish(result: AppleWalletPushResult) {
        clearTimeout(timer);
        resolve(result);
      }

      const timer = setTimeout(() => {
        finish(classifyApnsStatus(status));
        stream.close(constants.NGHTTP2_CANCEL);
      }, REQUEST_TIMEOUT_MS);

      stream.once("response", (headers) => {
        status = headers[":status"];
      });
      stream.once("end", () => finish(classifyApnsStatus(status)));
      stream.once("error", () => finish(classifyApnsStatus(status)));
      stream.once("close", () => finish(classifyApnsStatus(status)));

      // Drain the response without retaining or logging provider data.
      stream.resume();
      stream.end("{}");
    });
  }

  return {
    send,
    close: () => session.destroy(),
  };
}
