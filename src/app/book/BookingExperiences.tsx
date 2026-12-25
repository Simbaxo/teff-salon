import Image from "next/image";
import type { BookingExperience } from "@/lib/booking/experiences";

type Language = "es" | "en";

export function ExperienceCategory({
  language,
  onSelect,
}: {
  language: Language;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="group relative col-span-2 flex min-h-28 items-end overflow-hidden rounded-2xl border-2 border-transparent text-left transition-colors hover:border-[#1F5A43]/50 sm:min-h-36"
    >
      <Image
        src="/images/services/manicure.webp"
        alt=""
        fill
        sizes="(max-width: 640px) 100vw, 640px"
        className="object-cover transition-transform duration-300 group-hover:scale-105"
      />
      <div className="absolute inset-0 bg-gradient-to-r from-[#174632]/95 via-[#174632]/65 to-black/10" />
      <div className="relative z-10 w-full px-4 py-5 pr-12 text-white sm:px-6">
        <h2 className="text-lg font-bold leading-tight sm:text-xl">
          TEFF Experiences
        </h2>
        <p className="mt-1 text-xs leading-snug text-white sm:text-sm">
          {language === "es"
            ? "Combina tus servicios favoritos"
            : "Combine your favorite services"}
        </p>
      </div>
      <span
        aria-hidden="true"
        className="absolute bottom-5 right-4 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-sm font-semibold text-black shadow-sm sm:right-6"
      >
        →
      </span>
    </button>
  );
}

export function BookingExperiences({
  language,
  experiences,
  selectedServiceIds,
  rewardsAvailable,
  onToggle,
  onBack,
}: {
  language: Language;
  experiences: BookingExperience[];
  selectedServiceIds: number[];
  rewardsAvailable: boolean;
  onToggle: (serviceIds: number[]) => void;
  onBack: () => void;
}) {
  return (
    <section className="mt-6">
      <button
        type="button"
        onClick={onBack}
        className="mb-4 inline-flex min-h-11 items-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-sm font-medium text-neutral-700 transition-colors hover:border-[#1F5A43] hover:bg-[#EDF6F0]"
      >
        <span aria-hidden="true">←</span>
        {language === "es" ? "Otros servicios" : "Other services"}
      </button>

      <h2 className="text-xl font-semibold text-black">TEFF Experiences</h2>
      <p className="mt-1 text-sm text-neutral-600">
        {language === "es"
          ? "Selecciona una combinación y personaliza tu reserva."
          : "Choose a combination and personalize your booking."}
      </p>

      <div className="mt-4 space-y-3">
        {experiences.map((experience) => {
          const ids = experience.services.map((service) => service.id);
          const isSelected = ids.every((id) => selectedServiceIds.includes(id));
          const includedServices = experience.services
            .map((service) =>
              language === "es" ? service.nameEs : service.nameEn,
            )
            .join(" + ");

          return (
            <button
              key={experience.id}
              type="button"
              onClick={() => onToggle(ids)}
              aria-pressed={isSelected}
              className={`flex w-full items-center gap-3 rounded-2xl border p-4 text-left transition-colors sm:gap-4 ${
                isSelected
                  ? "border-[#1F5A43] bg-[#EDF6F0]"
                  : "border-neutral-200 bg-white hover:border-neutral-300"
              }`}
            >
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold leading-snug text-black sm:text-lg">
                  {experience.name}
                </h3>
                <p className="mt-1 text-sm leading-snug text-neutral-600">
                  {includedServices}
                </p>
                <p className="mt-2 text-xs text-neutral-500">
                  {experience.estimatedDuration} min
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-semibold text-[#1F5A43] sm:text-base">
                  ${experience.price.toLocaleString("es-CO")} COP
                </p>
                <span
                  aria-hidden="true"
                  className={`ml-auto mt-2 flex h-8 w-8 items-center justify-center rounded-full text-lg ${
                    isSelected
                      ? "bg-[#1F5A43] text-white"
                      : "bg-neutral-100 text-neutral-700"
                  }`}
                >
                  {isSelected ? "✓" : "+"}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {rewardsAvailable && (
        <div className="mt-4 rounded-xl bg-[#EDF6F0] px-4 py-3">
          <p className="text-sm font-semibold text-[#174632]">TEFF Rewards</p>
          <p className="mt-1 text-xs text-neutral-700">
            {language === "es"
              ? "Acumula sellos con tus compras elegibles."
              : "Earn stamps on qualifying purchases."}
          </p>
        </div>
      )}
    </section>
  );
}
