"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { ImageIcon, LoaderCircle, RotateCcw, X } from "lucide-react";

type Props = {
  bookingId: number;
};

export default function BookingDesignPhotoViewer({ bookingId }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  function openPhoto() {
    setFailed(false);
    setLoading(true);
    setOpen(true);
    dialogRef.current?.showModal();
  }

  function retryPhoto() {
    setFailed(false);
    setLoading(true);
    setAttempt((current) => current + 1);
  }

  return (
    <>
      <button
        type="button"
        onClick={openPhoto}
        aria-label={`Ver diseño de la reserva #${bookingId}`}
        className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#C9DED1] bg-[#EDF6F0] px-3 py-2 text-sm font-semibold text-[#1F5A43] transition-colors hover:bg-[#DCEDE2]"
      >
        <ImageIcon className="h-4 w-4" aria-hidden="true" />
        Ver diseño
      </button>

      <dialog
        ref={dialogRef}
        aria-label="Foto de referencia"
        onClose={() => {
          setOpen(false);
          setLoading(false);
          setFailed(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            dialogRef.current?.close();
          }
        }}
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-3xl overflow-hidden rounded-2xl bg-white p-0 shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm"
      >
        <div>
          <div className="flex items-center justify-between gap-3 bg-[#1F5A43] px-5 py-4">
            <div>
              <h2 className="text-lg font-bold text-white">
                Foto de referencia
              </h2>

              <p className="mt-0.5 text-sm text-[#E8D39A]">
                Reserva #{bookingId}
              </p>
            </div>

            <button
              type="button"
              aria-label="Cerrar foto"
              onClick={() => dialogRef.current?.close()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
            >
              <X className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>

          <div className="relative h-[70dvh] max-h-[760px] bg-neutral-950">
            {open && !failed && (
              <Image
                key={`${bookingId}-${attempt}`}
                src={`/api/bookings/${bookingId}/design-photo`}
                alt={`Diseño de referencia de la reserva #${bookingId}`}
                fill
                unoptimized
                loading="eager"
                className="object-contain"
                onLoad={() => setLoading(false)}
                onError={() => {
                  setLoading(false);
                  setFailed(true);
                }}
              />
            )}

            {open && loading && (
              <div
                role="status"
                className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-neutral-950 text-white"
              >
                <LoaderCircle
                  className="h-8 w-8 animate-spin text-[#E8D39A]"
                  aria-hidden="true"
                />
                <p className="text-sm">Cargando foto...</p>
              </div>
            )}

            {open && failed && (
              <div
                role="alert"
                className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center"
              >
                <ImageIcon
                  className="h-12 w-12 text-neutral-400"
                  aria-hidden="true"
                />

                <p className="font-semibold text-white">
                  No se pudo cargar la foto.
                </p>

                <button
                  type="button"
                  onClick={retryPhoto}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-[#1F5A43]"
                >
                  <RotateCcw className="h-4 w-4" />
                  Reintentar
                </button>
              </div>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
