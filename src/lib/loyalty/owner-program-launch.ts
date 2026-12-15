import "server-only";
import { isLoyaltyCheckoutEnabled } from "@/lib/checkout/is-loyalty-checkout-enabled";

import { getWaiaAuthenticationConfig } from "@/lib/whatsapp/waia-config";
import { isLoyaltyAuthEnabled } from "./auth-enabled";
import { REWARDS_LAUNCH_AT } from "./legal-documents";
import { validateCompleteRewardsTermsConsistency } from "./published-terms";
import type { LoyaltyProgramConfig } from "./types";

const earliestProductionLaunch = Date.parse(REWARDS_LAUNCH_AT);

export function getRewardsLaunchBlockers(
  program: LoyaltyProgramConfig,
  now = new Date(),
): string[] {
  const blockers: string[] = [];

  if (!isLoyaltyAuthEnabled()) {
    blockers.push(
      "Habilita el acceso de clientes a TEFF Rewards en la configuración del servidor.",
    );
  }

  if (!isLoyaltyCheckoutEnabled()) {
    blockers.push(
      "Habilita TEFF Rewards en el cobro antes de activar el programa.",
    );
  }

  const terms = validateCompleteRewardsTermsConsistency(
    program,
    process.env.TEFF_LOYALTY_TERMS_VERSION,
    process.env.TEFF_LOYALTY_PRIVACY_VERSION,
    now,
  );
  if (!terms.valid) {
    blockers.push(
      terms.code === "TERMS_VERSION_NOT_APPROVED"
        ? "Publica y configura las versiones vigentes de los términos y la política de privacidad."
        : terms.message,
    );
  }

  if (
    Buffer.byteLength(process.env.TEFF_LOYALTY_AUTH_SECRET ?? "", "utf8") < 32
  ) {
    blockers.push("Configura la clave de autenticación de TEFF Rewards.");
  }

  if (process.env.NODE_ENV === "production") {
    if (now.getTime() < earliestProductionLaunch) {
      blockers.push(
        "El lanzamiento está disponible a partir del 2 de enero de 2027 (hora de Colombia).",
      );
    }

    if (process.env.TEFF_LOYALTY_DELIVERY_MODE !== "waia") {
      blockers.push("Habilita los códigos de verificación por WhatsApp.");
    } else {
      try {
        getWaiaAuthenticationConfig();
      } catch {
        blockers.push(
          "Completa la configuración de WhatsApp y de la plantilla de verificación.",
        );
      }
    }
  }

  return blockers;
}
