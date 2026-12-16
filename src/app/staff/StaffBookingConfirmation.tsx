"use client";

import {
  CalendarDays,
  Check,
  Download,
  ImagePlus,
  MapPin,
  Share2,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

export type StaffBookingConfirmationDetails = {
  bookingId: number;
  customerName: string;
  date: string;
  services: {
    id: number;
    name: string;
    technician: string;
    startTime: string;
  }[];
};

type Props = {
  booking: StaffBookingConfirmationDetails;
  onNewBooking: () => void;
  onClose: () => void;
};

function formatDate(date: string) {
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "full",
    timeZone: "UTC",
  }).format(new Date(`${date.slice(0, 10)}T12:00:00Z`));
}

function formatTime(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  const hour = hours % 12 || 12;
  const period = hours >= 12 ? "p. m." : "a. m.";

  return `${hour}:${String(minutes).padStart(2, "0")} ${period}`;
}

export default function StaffBookingConfirmation({
  booking,
  onNewBooking,
  onClose,
}: Props) {
  const firstTime = booking.services[0]?.startTime;

  // References only the customer-facing confirmation card.
  const confirmationCardRef = useRef<HTMLElement>(null);

  const [exportingImage, setExportingImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [confirmationImage, setConfirmationImage] = useState<Blob | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [preparingImage, setPreparingImage] = useState(true);

  const [canShareImage, setCanShareImage] = useState(false);

  const [imageNotice, setImageNotice] = useState<string | null>(null);

  const imageFileName = `TEFF-Confirmacion-${booking.bookingId}.png`;

  // Prepare the full-resolution image before staff opens the share sheet.
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    setPreparingImage(true);
    setConfirmationImage(null);
    setPreviewUrl(null);
    setCanShareImage(false);
    setImageError(null);
    setImageNotice(null);

    async function prepareImage() {
      try {
        const card = confirmationCardRef.current;

        if (!card) {
          throw new Error("Confirmation card unavailable");
        }

        const [{ toBlob }] = await Promise.all([
          import("html-to-image"),
          document.fonts.ready,
        ]);

        if (cancelled) return;

        const image = await toBlob(card, {
          pixelRatio: 2,
          backgroundColor: "#ffffff",
          cacheBust: true,
          style: {
            position: "relative",
            top: "0",
            left: "0",
            right: "auto",
            bottom: "auto",
            transform: "none",
            margin: "0",
            width: "480px",
            height: "auto",
            opacity: "1",
            visibility: "visible",
          },
        });

        if (cancelled) return;

        if (!image) {
          throw new Error("Image generation failed");
        }

        objectUrl = URL.createObjectURL(image);

        setConfirmationImage(image);
        setPreviewUrl(objectUrl);

        const file = new File([image], imageFileName, { type: "image/png" });

        setCanShareImage(
          typeof navigator.share === "function" &&
            typeof navigator.canShare === "function" &&
            navigator.canShare({ files: [file] }),
        );
      } catch (error) {
        if (!cancelled) {
          console.error("Confirmation image generation failed:", error);

          setImageError("No se pudo preparar la imagen de confirmación.");
        }
      } finally {
        if (!cancelled) {
          setPreparingImage(false);
        }
      }
    }

    void prepareImage();

    return () => {
      cancelled = true;

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [booking, imageFileName]);

  // Downloads remain available on desktop and unsupported devices.
  function handleDownloadImage() {
    if (!confirmationImage || exportingImage) return;

    setImageError(null);
    setImageNotice(null);

    const url = URL.createObjectURL(confirmationImage);

    const link = document.createElement("a");

    link.href = url;
    link.download = imageFileName;

    document.body.appendChild(link);
    link.click();
    link.remove();

    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  // Use the prepared PNG immediately to preserve user activation.
  async function handleShareImage() {
    if (!confirmationImage || exportingImage) return;

    setImageError(null);
    setImageNotice(null);

    const file = new File([confirmationImage], imageFileName, {
      type: "image/png",
    });

    if (!canShareImage) {
      setImageNotice(
        "Tu navegador no permite compartir imágenes directamente. Usa Descargar o mantén presionada la imagen.",
      );

      return;
    }

    setExportingImage(true);

    try {
      await navigator.share({
        files: [file],
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }

      console.error("Confirmation image sharing failed:", error);

      setImageError(
        "No se pudo compartir la imagen. Puedes descargarla o mantener presionada la vista previa.",
      );
    } finally {
      setExportingImage(false);
    }
  }

  // On supported devices, Photos saving uses the native share sheet.
  function handleSaveImage() {
    if (!confirmationImage || exportingImage) return;

    if (canShareImage) {
      void handleShareImage();
      return;
    }

    setImageError(null);

    setImageNotice(
      "Mantén presionada la imagen y selecciona Guardar en Fotos, si tu dispositivo ofrece esta opción.",
    );
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-hidden bg-black/60 p-3 sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="staff-confirmation-dialog-title"
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl sm:max-h-[calc(100dvh-3rem)]"
      >
        {/* Keep the close button accessible at all times. */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E4F1E7] text-[#1F5A43]">
              <Check size={22} />
            </div>

            <div>
              <h2
                id="staff-confirmation-dialog-title"
                className="font-bold text-black"
              >
                Cita registrada
              </h2>

              <p className="text-xs text-neutral-500">
                Reserva #{booking.bookingId}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar confirmación"
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-neutral-200 text-neutral-600 hover:bg-neutral-100"
          >
            <X size={22} />
          </button>
        </header>

        {/* Render the original graphic offscreen for full-resolution export. */}
        <article
          ref={confirmationCardRef}
          aria-hidden="true"
          className="pointer-events-none fixed top-0 -left-[10000px] w-[480px] overflow-hidden rounded-3xl bg-white text-neutral-900"
        >
          <div className="bg-[#F7F2F0] px-6 pb-7 pt-8 text-center">
            <div className="font-serif text-5xl tracking-[0.22em] text-neutral-900">
              TEFF
            </div>

            <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.32em] text-neutral-600">
              Beauty Salon
            </p>

            <div className="mx-auto mt-7 flex h-16 w-16 items-center justify-center rounded-full bg-[#E4F1E7] text-[#377A55]">
              <Check className="h-9 w-9" strokeWidth={2.5} />
            </div>

            <h2
              id="staff-confirmation-title"
              className="mt-5 text-2xl font-bold tracking-tight"
            >
              ¡Tu cita está confirmada!
            </h2>

            <p className="mt-2 text-sm text-neutral-600">
              ¡Gracias por elegir TEFF! 💗
            </p>
          </div>

          <div className="space-y-5 px-6 py-6">
            <div className="text-center">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#1F5A43]">
                Tu próxima cita
              </p>

              <p className="mt-2 text-xl font-semibold">
                {booking.customerName}
              </p>

              <p className="mt-1 text-xs text-neutral-500">
                Reserva #{booking.bookingId}
              </p>
            </div>

            <div className="rounded-2xl bg-neutral-50 p-4">
              <div className="flex items-start gap-3">
                <CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-[#1F5A43]" />

                <div>
                  <p className="text-sm font-semibold capitalize">
                    {formatDate(booking.date)}
                  </p>

                  {firstTime && (
                    <p className="mt-1 text-sm text-neutral-600">
                      {formatTime(firstTime)}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="border-t border-neutral-200 pt-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Sparkles className="h-5 w-5 text-[#1F5A43]" />
                Tus servicios
              </h3>

              <div className="mt-4 divide-y divide-neutral-100">
                {booking.services.map((service) => (
                  <div key={service.id} className="py-3 first:pt-0">
                    <p className="font-semibold">{service.name}</p>

                    <p className="mt-1 text-sm text-neutral-600">
                      Profesional: {service.technician}
                    </p>

                    <p className="mt-1 text-xs text-neutral-500">
                      Hora: {formatTime(service.startTime)}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-neutral-200 pt-5">
              <div className="flex items-start gap-3">
                <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#1F5A43]" />

                <div>
                  <p className="text-sm font-semibold">TEFF Beauty Salon</p>

                  <p className="mt-1 text-sm leading-6 text-neutral-600">
                    Cra. 43A #11-73
                    <br />
                    El Poblado, Medellín
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-[#F7F2F0] px-6 py-4 text-center">
            <p className="text-xs font-medium text-neutral-600">
              ¡Te esperamos para consentirte! ✨
            </p>
          </div>
        </article>

        {/* Compact, scrollable image preview. */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          <div className="flex min-h-24 items-center justify-center rounded-xl bg-neutral-100 p-3">
            {preparingImage ? (
              <p role="status" className="py-8 text-sm text-neutral-500">
                Preparando imagen...
              </p>
            ) : previewUrl ? (
              // Native image element preserves the mobile long-press menu.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt="Confirmación de cita TEFF"
                className="block max-h-[38dvh] max-w-full select-none rounded-lg object-contain shadow-sm sm:max-h-[45dvh]"
              />
            ) : (
              <p className="py-6 text-center text-sm text-neutral-600">
                La cita fue registrada, pero la imagen no está disponible.
              </p>
            )}
          </div>

          {previewUrl && (
            <p className="mt-2 text-center text-xs text-neutral-500">
              Vista previa · Imagen en alta resolución
            </p>
          )}

          {imageNotice && (
            <p
              role="status"
              className="mt-3 rounded-lg bg-[#F0F4EE] p-3 text-xs leading-relaxed text-[#254F3B]"
            >
              {imageNotice}
            </p>
          )}

          {imageError && (
            <p
              role="alert"
              className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700"
            >
              {imageError}
            </p>
          )}
        </div>

        {/* Keep sharing and navigation controls outside the scrollable area. */}
        <footer className="shrink-0 space-y-3 border-t border-neutral-200 bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={handleShareImage}
            disabled={!confirmationImage || exportingImage}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1F5A43] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
          >
            <Share2 size={18} aria-hidden="true" />

            {exportingImage ? "Compartiendo..." : "Compartir imagen"}
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleSaveImage}
              disabled={!confirmationImage || exportingImage}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-neutral-300 px-2 py-2 text-xs font-semibold text-black disabled:opacity-50 sm:text-sm"
            >
              <ImagePlus
                size={18}
                className="shrink-0 text-[#1F5A43]"
                aria-hidden="true"
              />
              Guardar en Fotos
            </button>

            <button
              type="button"
              onClick={handleDownloadImage}
              disabled={!confirmationImage || exportingImage}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-neutral-300 px-2 py-2 text-xs font-semibold text-black disabled:opacity-50 sm:text-sm"
            >
              <Download
                size={18}
                className="shrink-0 text-[#1F5A43]"
                aria-hidden="true"
              />
              Descargar
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-neutral-200 pt-3">
            <button
              type="button"
              onClick={onNewBooking}
              className="min-h-11 rounded-xl border border-[#1F5A43] px-2 py-2 text-sm font-semibold text-[#1F5A43]"
            >
              Nueva cita
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-xl bg-neutral-100 px-2 py-2 text-sm font-semibold text-black hover:bg-neutral-200"
            >
              Volver a la agenda
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
