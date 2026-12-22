import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { getLoyaltyRequestIpHash } from "@/lib/loyalty/request-identity";
import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";
import { createLoyaltyVerification } from "@/lib/loyalty/verification-service";
import { deliverLoyaltyVerification } from "@/lib/loyalty/verification-delivery";
import { enrollLoyaltyCustomer } from "@/lib/loyalty/enrollment-service";
import { getConfiguredLoyaltyLegalVersions } from "@/lib/loyalty/legal-documents";
import {
  loginLoyaltyMember,
  revokeLoyaltyCustomerSession,
} from "@/lib/loyalty/session-service";
import { LOYALTY_SESSION_COOKIE_NAME } from "@/lib/loyalty/constants";
import { updateLoyaltyCustomerPreferences } from "@/lib/loyalty/customer-preferences";
import { loadOrCreateLoyaltyReferralCode } from "@/lib/loyalty/referral-repository";
import {
  isLoyaltyReferralCampaignEnabled,
  isValidLoyaltyReferralCode,
} from "@/lib/loyalty/referral-code";
import {
  isLoyaltyBirthdayCampaignEnabled,
  isValidBirthdayMonthDay,
} from "@/lib/loyalty/birthday";

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  maxWait: 5000,
  timeout: 10000,
};

const noStoreHeaders = {
  "Cache-Control": "no-store",
};

function json(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: noStoreHeaders,
  });
}

function failure(reason: string, message: string, status = 400) {
  return json(
    {
      success: false,
      reason,
      message,
    },
    status,
  );
}

// Require requests to originate from the configured
// TEFF website or the isolated local test application.

function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");

  if (!origin) {
    return false;
  }

  const configuredOrigin = process.env.TEFF_LOYALTY_PUBLIC_ORIGIN;

  if (!configuredOrigin) {
    return false;
  }

  try {
    const allowed = new URL(configuredOrigin);

    if (process.env.NODE_ENV === "production") {
      if (allowed.protocol !== "https:") {
        return false;
      }
    }

    return origin === allowed.origin;
  } catch {
    return false;
  }
}

// Policy versions must be configured on the server.
// Never accept arbitrary policy versions from clients.

function getPolicyVersions() {
  const termsVersion = process.env.TEFF_LOYALTY_TERMS_VERSION;

  const privacyPolicyVersion = process.env.TEFF_LOYALTY_PRIVACY_VERSION;

  if (!termsVersion || !privacyPolicyVersion) {
    throw new Error("LOYALTY_POLICY_VERSION_NOT_CONFIGURED");
  }

  return {
    termsVersion,
    privacyPolicyVersion,
  };
}

function authenticatedResponse(
  data: {
    sessionToken: string;
    sessionExpiresAt: Date;
  },
  payload: object,
) {
  const response = json({
    success: true,
    ...payload,
  });

  // Never return the session token in JSON.
  // Customer authentication uses its own cookie.

  response.cookies.set({
    name: LOYALTY_SESSION_COOKIE_NAME,
    value: data.sessionToken,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: data.sessionExpiresAt,
  });

  return response;
}

export async function POST(request: Request) {
  if (!isLoyaltyAuthEnabled()) {
    return failure(
      "LOYALTY_AUTH_DISABLED",
      "TEFF Rewards no está disponible actualmente.",
      503,
    );
  }

  if (!isAllowedOrigin(request)) {
    return failure("INVALID_ORIGIN", "Solicitud no autorizada.", 403);
  }

  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .includes("application/json")
  ) {
    return failure(
      "INVALID_CONTENT_TYPE",
      "Formato de solicitud no válido.",
      415,
    );
  }

  try {
    const rawBody = await request.text();

    if (rawBody.length > 4096) {
      return failure("REQUEST_TOO_LARGE", "Solicitud demasiado extensa.", 413);
    }

    let body;

    try {
      body = JSON.parse(rawBody);
    } catch {
      return failure("INVALID_REQUEST", "La solicitud no es válida.");
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return failure("INVALID_REQUEST", "La solicitud no es válida.");
    }

    const now = new Date();

    switch (body.action) {
      case "REQUEST_CODE": {
        if (typeof body.phone !== "string" || body.phone.length > 50) {
          return failure(
            "INVALID_PHONE",
            "Ingresa un número de celular válido.",
          );
        }

        const requestIpHash = getLoyaltyRequestIpHash(request);

        const result = await prisma.$transaction(
          (tx) =>
            createLoyaltyVerification(tx, {
              phone: body.phone,
              requestIpHash,
              now: new Date(),
            }),
          {
            ...transactionOptions,
            isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          },
        );

        if (!result.success) {
          const rateLimited =
            result.reason === "RESEND_TOO_SOON" ||
            result.reason === "VERIFICATION_RATE_LIMIT" ||
            result.reason === "VERIFICATION_IP_RATE_LIMIT" ||
            result.reason === "VERIFICATION_DAILY_LIMIT";

          return json(result, rateLimited ? 429 : 400);
        }

        const challenge = result.data;

        // Delivery happens after the database
        // transaction commits.

        try {
          const delivery = await deliverLoyaltyVerification(challenge);

          if (!delivery.accepted) {
            throw new Error("LOYALTY_DELIVERY_FAILED");
          }

          if (delivery.providerMessageId) {
            await prisma.loyaltyVerification.updateMany({
              where: {
                id: challenge.challengeId,
                status: "PENDING",
                consumedAt: null,
              },
              data: {
                providerMessageId: delivery.providerMessageId,
              },
            });
          }
        } catch {
          // Invalidate the challenge if delivery submission fails
          // or its outcome cannot be confirmed.
          // It still counts toward resend limits.

          await prisma.loyaltyVerification.updateMany({
            where: {
              id: challenge.challengeId,
              status: "PENDING",
              consumedAt: null,
            },
            data: {
              status: "CANCELLED",
              cancelledAt: new Date(),
            },
          });

          return failure(
            "VERIFICATION_DELIVERY_FAILED",
            "No se pudo enviar el código. Intenta nuevamente más tarde.",
            503,
          );
        }

        // Never expose the original code or hash.

        return json({
          success: true,
          challengeId: challenge.challengeId,
          expiresAt: challenge.expiresAt,
          message:
            "Hemos solicitado el envío de tu código de verificación por WhatsApp.",
        });
      }

      case "ENROLL": {
        if (
          typeof body.phone !== "string" ||
          typeof body.challengeId !== "string" ||
          typeof body.code !== "string" ||
          typeof body.name !== "string" ||
          typeof body.whatsappConsent !== "boolean"
        ) {
          return failure(
            "INVALID_ENROLLMENT",
            "Completa los datos de inscripción.",
          );
        }

        const versions = getConfiguredLoyaltyLegalVersions(now);

        if (!versions) {
          return failure(
            "LEGAL_DOCUMENTS_NOT_APPROVED",
            "Las inscripciones no están disponibles actualmente.",
            503,
          );
        }

        // Ensure the customer accepted the same
        // policy versions currently configured.

        if (
          body.termsVersion !== versions.termsVersion ||
          body.privacyPolicyVersion !== versions.privacyPolicyVersion
        ) {
          return failure(
            "POLICY_VERSION_CHANGED",
            "Los términos han cambiado. Actualiza la página y revísalos nuevamente.",
            409,
          );
        }

        const result = await prisma.$transaction(
          (tx) =>
            enrollLoyaltyCustomer(tx, {
              challengeId: body.challengeId,
              phone: body.phone,
              code: body.code,
              name: body.name,
              acceptedTerms: body.acceptedTerms === true,
              acceptedPrivacyPolicy: body.acceptedPrivacyPolicy === true,
              whatsappConsent: body.whatsappConsent,
              referralCode: isValidLoyaltyReferralCode(body.referralCode)
                ? body.referralCode
                : undefined,
              enrollmentSource: body.enrollmentSource,
              enrollmentSourceConsentVersion: body.enrollmentSourceConsentVersion,
              ...versions,
              now,
            }),
          transactionOptions,
        );

        if (!result.success) {
          return json(result, 400);
        }

        return authenticatedResponse(result.data, {
          welcomeRewardIssued: result.data.welcomeRewardIssued,
          requiresOwnerReview: result.data.requiresOwnerReview,
        });
      }

      case "LOGIN": {
        if (
          typeof body.phone !== "string" ||
          typeof body.challengeId !== "string" ||
          typeof body.code !== "string"
        ) {
          return failure("INVALID_LOGIN", "Ingresa los datos de verificación.");
        }

        const result = await prisma.$transaction(
          (tx) =>
            loginLoyaltyMember(tx, {
              phone: body.phone,
              challengeId: body.challengeId,
              code: body.code,
              now,
            }),
          transactionOptions,
        );

        if (!result.success) {
          return json(result, 400);
        }

        return authenticatedResponse(result.data, {
          message: "Sesión iniciada correctamente.",
        });
      }

      case "CREATE_REFERRAL_LINK": {
        if (!isLoyaltyReferralCampaignEnabled()) {
          return failure("REFERRAL_UNAVAILABLE", "Las invitaciones no están disponibles.", 409);
        }

        const cookieStore = await cookies();
        const token = cookieStore.get(LOYALTY_SESSION_COOKIE_NAME)?.value;
        const result = await prisma.$transaction(
          (tx) => loadOrCreateLoyaltyReferralCode(tx, token, now),
          transactionOptions,
        );
        if (!result.success) {
          const status = result.reason === "AUTHENTICATION_REQUIRED" ? 401 : 409;
          return failure(result.reason, "No se pudo generar tu enlace de invitación.", status);
        }

        return json({ success: true, code: result.code });
      }

      case "UPDATE_PREFERENCES": {
        const birthdayMonthDay: unknown = body.birthdayMonthDay;
        if (birthdayMonthDay !== undefined) {
          if (!isLoyaltyBirthdayCampaignEnabled()) {
            return failure("BIRTHDAY_UNAVAILABLE", "La opción de cumpleaños no está disponible.", 409);
          }

          if (birthdayMonthDay !== null && !isValidBirthdayMonthDay(birthdayMonthDay)) {
            return failure("INVALID_BIRTHDAY", "Selecciona un día y un mes válidos.");
          }
        }

        if (
          typeof body.whatsappConsent !== "boolean" ||
          (body.appointmentWhatsappConsent !== undefined &&
            typeof body.appointmentWhatsappConsent !== "boolean")
        ) {
          return failure(
            "INVALID_CONSENT",
            "La preferencia seleccionada no es válida.",
          );
        }

        const cookieStore = await cookies();

        const token = cookieStore.get(LOYALTY_SESSION_COOKIE_NAME)?.value;

        const result = await prisma.$transaction(
          (tx) =>
            updateLoyaltyCustomerPreferences(tx, {
              token,
              whatsappConsent: body.whatsappConsent,
              appointmentWhatsappConsent: body.appointmentWhatsappConsent,
              birthdayMonthDay,
              now,
            }),
          transactionOptions,
        );

        if (!result.success) {
          return json(result, 401);
        }

        return json({
          success: true,
          preferences: {
            whatsappConsent: result.data.whatsappConsent,
            appointmentWhatsappConsent: result.data.appointmentWhatsappConsent,
            birthdayMonthDay: result.data.birthdayMonthDay,
          },
          message: "Tus preferencias se actualizaron correctamente.",
        });
      }

      case "LOGOUT": {
        const cookieStore = await cookies();

        const token = cookieStore.get(LOYALTY_SESSION_COOKIE_NAME)?.value;

        await prisma.$transaction(
          (tx) => revokeLoyaltyCustomerSession(tx, token, now),
          transactionOptions,
        );

        const response = json({
          success: true,
        });

        response.cookies.set({
          name: LOYALTY_SESSION_COOKIE_NAME,
          value: "",
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          path: "/",
          maxAge: 0,
        });

        return response;
      }

      default:
        return failure(
          "INVALID_ACTION",
          "La operación solicitada no es válida.",
        );
    }
  } catch (error) {
    // Never log request bodies, verification codes,
    // phone numbers, session tokens or provider secrets.

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      return failure(
        "CONCURRENT_REQUEST",
        "Intenta nuevamente en unos segundos.",
        409,
      );
    }

    console.error(
      "Rewards authentication failed:",
      error instanceof Error ? error.name : "Unknown error",
    );

    return failure(
      "LOYALTY_AUTH_ERROR",
      "No se pudo completar la solicitud.",
      500,
    );
  }
}
