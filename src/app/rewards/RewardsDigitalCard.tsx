"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { useLanguage } from "@/context/LanguageContext";
import RewardsPreferences from "./RewardsPreferences";
import RewardsNotifications from "./RewardsNotifications";
import RewardsGoogleWalletButton from "./RewardsGoogleWalletButton";
import RewardsReferralLink from "./RewardsReferralLink";

type DigitalCard = {
  appleWalletAvailable: boolean;
  googleWalletAvailable: boolean;
  referralsAvailable?: boolean;
  customer: {
    firstName: string;
    enrolledAt: string;
  };

  program: {
    name: string;
    status: "ACTIVE" | "PAUSED" | "DRAFT";
    minimumQualifyingPurchase: number;
    nextRewardDiscountPercent: number;
    nextRewardMaximumDiscount: number;
    stampInactivityDays: number;
  };

  progress: {
    availableStamps: number;
    requiredStamps: number;
    remainingStamps: number;
    progressPercent: number;
    availableRewards: number;
    stampExpirationAt: string | null;
  };

  rewards: {
    id: number;
    type: string;
    discountPercent: number;
    maximumDiscount: number;
    minimumPurchase: number;
    expiresAt: string;
    status: string;
  }[];

  permissions: {
    canEarnStamps: boolean;
    canRedeemRewards: boolean;
    dailyRedemptionLimitReached: boolean;
    milestoneIssuancePending: boolean;
    requiresOwnerReview: boolean;
  };

  preferences: {
    whatsappConsent: boolean;
    appointmentWhatsappConsent: boolean;
    birthdayMonthDay?: string | null;
  };

  activity: {
    id: number;
    type: string;
    title: string;
    date: string;
  }[];

  notifications: {
    unreadCount: number;
  };
  calculatedAt: string;
};

export type { DigitalCard };

type Props = {
  card: DigitalCard;
  onRefresh: () => Promise<void>;
  onLogout: () => Promise<void>;
};

const englishActivity: Record<string, string> = {
  MEMBER_ENROLLED: "Joined TEFF Rewards",
  STAMP_EARNED: "New stamp earned",
  STAMP_EXPIRED: "Stamp expired",
  STAMP_REVERSED: "Stamp adjusted",
  STAMP_RECOVERED: "Stamp restored",
  REWARD_ISSUED: "New reward unlocked",
  REWARD_REDEEMED: "Reward redeemed",
  REWARD_EXPIRED: "Reward expired",
  REWARD_REVOKED: "Reward adjusted",
  REWARD_RESTORED: "Reward restored",
  REDEMPTION_REVERSED: "Redemption corrected",
};

function RewardIcon({
  type = "gift",
  size = 24,
}: {
  type?: "gift" | "calendar" | "check" | "refresh";
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {type === "gift" && (
        <>
          <rect x="3" y="8" width="18" height="4" rx="1" />
          <path d="M5 12v9h14v-9M12 8v13" />
          <path d="M12 8H7.5A2.5 2.5 0 1 1 10 5.5L12 8Z" />
          <path d="M12 8h4.5A2.5 2.5 0 1 0 14 5.5L12 8Z" />
        </>
      )}

      {type === "calendar" && (
        <>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M16 3v4M8 3v4M3 10h18" />
        </>
      )}

      {type === "check" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M8 12l3 3 5-6" />
        </>
      )}

      {type === "refresh" && (
        <>
          <path d="M20 7v5h-5" />
          <path d="M19.5 11a8 8 0 1 0-2 7" />
        </>
      )}
    </svg>
  );
}

export default function RewardsDigitalCard({
  card,
  onRefresh,
  onLogout,
}: Props) {
  const { language } = useLanguage();

  const es = language === "es";

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const [notificationCountOverride, setNotificationCountOverride] = useState<{
    count: number;
    calculatedAt: string;
  } | null>(null);

  const unreadCount =
    notificationCountOverride?.calculatedAt === card.calculatedAt
      ? notificationCountOverride.count
      : card.notifications.unreadCount;

  const {
    customer,
    program,
    progress,
    rewards,
    permissions,
    preferences,
    activity,
  } = card;

  function t(spanish: string, english: string) {
    return es ? spanish : english;
  }

  function money(amount: number) {
    return `$${amount.toLocaleString(es ? "es-CO" : "en-US")} COP`;
  }

  function formatDate(value: string) {
    return new Intl.DateTimeFormat(es ? "es-CO" : "en-US", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "America/Bogota",
    }).format(new Date(value));
  }

  function progressMessage() {
    if (permissions.milestoneIssuancePending) {
      return t(
        "Tu próxima recompensa está pendiente de confirmación.",
        "Your next reward is awaiting confirmation.",
      );
    }

    if (!permissions.canEarnStamps) {
      return t(
        "La acumulación de sellos no está disponible actualmente.",
        "Stamp collection is currently unavailable.",
      );
    }

    const remaining = progress.remainingStamps;
    const discount = program.nextRewardDiscountPercent;

    if (remaining === 1) {
      return t(
        `¡Solo te falta 1 sello para tu próximo ${discount}% de descuento!`,
        `Just 1 more stamp until your next ${discount}% reward!`,
      );
    }

    return t(
      `Estás a ${remaining} sellos de tu próximo ${discount}% de descuento.`,
      `You're ${remaining} stamps away from your next ${discount}% reward.`,
    );
  }

  async function performAction(action: () => Promise<void>) {
    if (busy) return;

    setBusy(true);
    setError(false);

    try {
      await action();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 pb-4">
      {/* Personalized membership card */}
      <section className="-mt-4 overflow-hidden rounded-3xl border border-[#BDAC7F] bg-[#254F3B] p-4 text-white shadow-md sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] tracking-[0.22em] text-[#E8D3A0]">
              {t("MI TARJETA DIGITAL", "MY DIGITAL CARD")}
            </p>

            <h2 className="mt-3 break-words font-serif text-3xl">
              {t(
                `¡Hola, ${customer.firstName}!`,
                `Hello, ${customer.firstName}!`,
              )}
            </h2>

            <p className="mt-2 text-xs text-white/80">
              {t("Miembro desde", "Member since")}{" "}
              {formatDate(customer.enrolledAt)}
            </p>
          </div>

          <div className="flex shrink-0 flex-col items-center gap-3">
            <Image
              src="/images/brand/teff-emblem-gold.png"
              alt=""
              width={48}
              height={48}
              className="h-11 w-11 object-contain"
            />

            <button
              type="button"
              aria-expanded={notificationsOpen}
              aria-controls={
                notificationsOpen ? "rewards-notifications" : undefined
              }
              aria-label={t(
                `Notificaciones: ${unreadCount} sin leer`,
                `Notifications: ${unreadCount} unread`,
              )}
              onClick={() => setNotificationsOpen((previous) => !previous)}
              className="relative flex h-11 w-11 items-center justify-center rounded-full border border-[#829986] text-[#E8D3A0] transition hover:bg-white/10"
            >
              <svg
                aria-hidden="true"
                width={22}
                height={22}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
                <path d="M10 21h4" />
              </svg>

              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-[#E8D3A0] px-1 text-[10px] font-bold text-[#254F3B]">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="mt-5 border-t border-white/20 pt-5">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">
              {t("Mis sellos", "My stamps")}
            </p>

            <p className="font-serif text-2xl text-[#E8D3A0]">
              {progress.availableStamps}/{progress.requiredStamps}
            </p>
          </div>

          {/* Official TEFF digital stamps */}
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            {Array.from(
              {
                length: Math.min(progress.requiredStamps, 20),
              },
              (_, index) => {
                const filled = index < progress.availableStamps;

                return (
                  <div
                    key={index}
                    role="img"
                    aria-label={
                      filled
                        ? t(
                            `Sello ${index + 1} acumulado`,
                            `Stamp ${index + 1} earned`,
                          )
                        : t(
                            `Sello ${index + 1} pendiente`,
                            `Stamp ${index + 1} pending`,
                          )
                    }
                    className={`flex h-10 w-10 items-center justify-center rounded-full border sm:h-12 sm:w-12 ${
                      filled
                        ? "border-[#E8D3A0] bg-[#E8D3A0]"
                        : "border-[#829986] bg-transparent"
                    }`}
                  >
                    <Image
                      src={
                        filled
                          ? "/images/brand/teff-emblem.png"
                          : "/images/brand/teff-emblem-gold.png"
                      }
                      alt=""
                      width={28}
                      height={28}
                      className={`h-6 w-6 object-contain sm:h-7 sm:w-7 ${
                        filled ? "opacity-100" : "opacity-40"
                      }`}
                    />
                  </div>
                );
              },
            )}
          </div>

          <div
            role="progressbar"
            aria-label={t("Progreso de fidelidad", "Loyalty progress")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress.progressPercent}
            className="mt-5 h-1.5 overflow-hidden rounded-full bg-[#193C2D]"
          >
            <div
              className="h-full rounded-full bg-[#E8D3A0] transition-all"
              style={{
                width: `${Math.min(
                  100,
                  Math.max(0, progress.progressPercent),
                )}%`,
              }}
            />
          </div>

          <p className="mt-4 text-center text-sm leading-relaxed">
            {progressMessage()}
          </p>
        </div>

        <p className="mt-5 text-center text-xs leading-relaxed text-white/80">
          {t(
            `Acumula un sello con una compra elegible de ${money(program.minimumQualifyingPurchase)} después de descuentos.`,
            `Earn a stamp with an eligible purchase of ${money(program.minimumQualifyingPurchase)} after discounts.`,
          )}
        </p>

        {progress.stampExpirationAt && progress.availableStamps > 0 && (
          <p className="mt-2 text-center text-xs text-[#E8D3A0]">
            {t("Vigencia de sellos hasta", "Stamps valid until")}{" "}
            {formatDate(progress.stampExpirationAt)}
          </p>
        )}
      </section>

      {card.appleWalletAvailable && (
        <form
          action="/api/wallet/apple/download"
          method="post"
          className="flex justify-center"
        >
          <button
            type="submit"
            className="rounded-lg p-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#254F3B]"
          >
            <Image
              src={`/images/wallet/add-to-apple-wallet-${es ? "es" : "en"}.svg`}
              alt={t("Agregar a Apple Wallet", "Add to Apple Wallet")}
              width={111}
              height={35}
              className="h-10 w-auto"
              unoptimized
            />
          </button>
        </form>
      )}

      {card.googleWalletAvailable && <RewardsGoogleWalletButton es={es} />}

      {notificationsOpen && (
        <RewardsNotifications
          unreadCount={unreadCount}
          onUnreadCountChange={(count) =>
            setNotificationCountOverride({
              count,
              calculatedAt: card.calculatedAt,
            })
          }
          onClose={() => setNotificationsOpen(false)}
        />
      )}

      {/* Program status */}
      {program.status === "PAUSED" && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {t(
            "El programa está temporalmente pausado. Puedes utilizar tus recompensas existentes si cumplen las condiciones.",
            "The program is temporarily paused. You may still redeem existing rewards if eligible.",
          )}
        </div>
      )}

      {permissions.requiresOwnerReview && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {t(
            "Algunos beneficios requieren revisión. Nuestro equipo puede ayudarte en recepción.",
            "Some benefits require review. Our reception team can assist you.",
          )}
        </div>
      )}

      {/* Rewards */}
      <section>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-serif text-2xl text-[#254F3B]">
            {t("Mis recompensas", "My rewards")}
          </h2>

          <span className="shrink-0 rounded-full bg-[#E8EDE3] px-3 py-1 text-xs font-medium text-[#254F3B]">
            {progress.availableRewards}{" "}
            {t(
              progress.availableRewards === 1 ? "disponible" : "disponibles",
              "available",
            )}
          </span>
        </div>

        {permissions.dailyRedemptionLimitReached && (
          <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            {t(
              "Ya utilizaste una recompensa hoy. Podrás utilizar otra a partir del próximo día.",
              "You've already redeemed a reward today. You may redeem another starting tomorrow.",
            )}
          </p>
        )}

        <div className="mt-4 space-y-3">
          {rewards.length === 0 && (
            <div className="rounded-2xl border border-[#D6DDCF] bg-white p-6 text-center">
              <Image
                src="/images/brand/teff-emblem.png"
                alt=""
                width={40}
                height={40}
                className="mx-auto h-10 w-10 opacity-70"
              />

              <p className="mt-3 font-serif text-xl text-[#254F3B]">
                {t(
                  "Tu próxima recompensa te espera.",
                  "Your next reward awaits.",
                )}
              </p>

              <p className="mt-2 text-sm text-neutral-600">
                {permissions.canEarnStamps
                  ? t(
                      "Sigue acumulando sellos en tus visitas.",
                      "Keep collecting stamps with your visits.",
                    )
                  : t(
                      "Consulta nuevamente cuando la acumulación de sellos esté disponible.",
                      "Check back when stamp collection is available.",
                    )}
              </p>
            </div>
          )}

          {rewards.map((reward) => (
            <article
              key={reward.id}
              className="rounded-2xl border border-[#DDD0B3] bg-[#F3EBDD] p-5"
            >
              <div className="flex items-center justify-between gap-3 text-[#806330]">
                <p className="text-xs font-medium tracking-wide">
                  {reward.type === "WELCOME"
                    ? t("REGALO DE BIENVENIDA", "WELCOME REWARD")
                    : reward.type === "BIRTHDAY"
                      ? t("REGALO DE CUMPLEAÑOS", "BIRTHDAY REWARD")
                      : reward.type === "REFERRAL"
                        ? t("RECOMPENSA POR INVITACIÓN", "REFERRAL REWARD")
                        : t("RECOMPENSA DE FIDELIDAD", "LOYALTY REWARD")}
                </p>

                <div className="shrink-0">
                  <RewardIcon size={28} />
                </div>
              </div>

              <p className="mt-3 font-serif text-5xl text-[#254F3B]">
                {reward.discountPercent}%
              </p>

              <p className="mt-1 font-medium text-[#254F3B]">
                {t("de descuento", "off")}
              </p>

              <p className="mt-3 text-sm text-neutral-700">
                {t("Hasta", "Up to")} {money(reward.maximumDiscount)}
              </p>

              <p className="mt-1 text-sm text-neutral-700">
                {t("Compra mínima:", "Minimum purchase:")}{" "}
                {money(reward.minimumPurchase)}
              </p>

              <div className="mt-4 space-y-3 border-t border-[#DDD0B3] pt-4">
                <div className="flex items-center gap-2 text-[#675331]">
                  <RewardIcon type="calendar" size={16} />

                  <p className="text-xs">
                    {t("Vence el", "Expires on")} {formatDate(reward.expiresAt)}
                  </p>
                </div>

                <div className="flex items-center gap-2 text-[#254F3B]">
                  {reward.status === "AVAILABLE" &&
                    permissions.canRedeemRewards && (
                      <RewardIcon type="check" size={18} />
                    )}

                  <p className="text-sm font-medium">
                    {reward.status === "REQUIRES_REVIEW"
                      ? t("Requiere revisión", "Review required")
                      : reward.status !== "AVAILABLE"
                        ? t("No elegible actualmente", "Currently ineligible")
                        : !permissions.canRedeemRewards
                          ? t(
                              "Uso no disponible actualmente",
                              "Redemption currently unavailable",
                            )
                          : t(
                              "Disponible para una compra elegible",
                              "Available for an eligible purchase",
                            )}
                  </p>
                </div>
              </div>
            </article>
          ))}
        </div>

        <p className="mt-3 text-xs leading-relaxed text-neutral-600">
          {t(
            "La elegibilidad de las recompensas se confirma al finalizar el cobro en TEFF.",
            "Reward eligibility is confirmed at checkout at TEFF.",
          )}
        </p>
      </section>

      {/* Booking */}
      <Link
        href="/book"
        className="flex min-h-12 items-center justify-center gap-3 rounded-xl bg-[#254F3B] px-4 py-3 text-center text-sm font-medium text-white transition hover:bg-[#1B3D2D]"
      >
        <RewardIcon type="calendar" size={20} />

        {t("Reservar mi próxima cita", "Book my next appointment")}
      </Link>

      {/* Recent activity */}
      <section className="rounded-2xl border border-[#D6DDCF] bg-white p-4 sm:p-5">
        <h2 className="font-serif text-2xl text-[#254F3B]">
          {t("Actividad reciente", "Recent activity")}
        </h2>

        {activity.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-600">
            {t(
              "Tus próximas visitas aparecerán aquí.",
              "Your upcoming loyalty activity will appear here.",
            )}
          </p>
        ) : (
          <div className="mt-3 divide-y divide-neutral-100">
            {activity.map((event) => (
              <div key={event.id} className="flex items-center gap-3 py-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E8EDE3] text-[#254F3B]">
                  {event.type.startsWith("STAMP") ? (
                    <Image
                      src="/images/brand/teff-emblem.png"
                      alt=""
                      width={23}
                      height={23}
                      className="h-6 w-6 object-contain"
                    />
                  ) : (
                    <RewardIcon
                      type={
                        event.type.startsWith("REWARD")
                          ? "gift"
                          : event.type === "MEMBER_ENROLLED"
                            ? "check"
                            : "refresh"
                      }
                      size={20}
                    />
                  )}
                </div>

                <div className="min-w-0">
                  <p className="text-sm font-medium text-neutral-800">
                    {es
                      ? event.title
                      : (englishActivity[event.type] ??
                        "TEFF Rewards activity")}
                  </p>

                  <p className="mt-1 text-xs text-neutral-600">
                    {formatDate(event.date)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <RewardsPreferences
        whatsappConsent={preferences.whatsappConsent}
        appointmentWhatsappConsent={preferences.appointmentWhatsappConsent}
        birthdayMonthDay={preferences.birthdayMonthDay}
        onRefresh={onRefresh}
      />

      {card.referralsAvailable && <RewardsReferralLink />}

      {/* Account controls */}
      <section className="space-y-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void performAction(onRefresh)}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#254F3B] bg-white px-4 py-3 text-sm font-medium text-[#254F3B] disabled:opacity-50"
        >
          <RewardIcon type="refresh" size={18} />

          {busy
            ? t("Procesando...", "Processing...")
            : t("Actualizar mi tarjeta", "Refresh my card")}
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => void performAction(onLogout)}
          className="min-h-11 w-full px-4 py-3 text-sm text-neutral-600 underline disabled:opacity-50"
        >
          {t("Cerrar sesión", "Sign out")}
        </button>

        {error && (
          <p role="alert" className="text-center text-sm text-red-700">
            {t(
              "No se pudo completar la solicitud. Intenta nuevamente.",
              "We couldn't complete your request. Please try again.",
            )}
          </p>
        )}

        <div className="flex flex-wrap justify-center gap-4 text-xs text-neutral-600">
          <Link href="/rewards/terminos">
            {t("Términos y condiciones", "Terms and conditions (Spanish)")}
          </Link>

          <Link href="/privacidad">
            {t("Privacidad", "Privacy policy (Spanish)")}
          </Link>
        </div>
      </section>
    </div>
  );
}
