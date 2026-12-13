"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  Camera,
  ImagePlus,
  LoaderCircle,
  Trash2,
  CheckCircle2,
} from "lucide-react";
import { prepareDesignPhoto } from "@/lib/booking/prepare-design-photo";

type Props = {
  language: "es" | "en";
  photo: File | null;
  onChange: (photo: File | null) => void;
  onProcessingChange: (processing: boolean) => void;
  disabled?: boolean;
};

export default function BookingDesignPhoto({
  language,
  photo,
  onChange,
  onProcessingChange,
  disabled = false,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const requestId = useRef(0);

  const [preview, setPreview] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const es = language === "es";

  useEffect(() => {
    if (!photo) {
      setPreview(null);
      return;
    }

    const url = URL.createObjectURL(photo);
    setPreview(url);

    return () => URL.revokeObjectURL(url);
  }, [photo]);

  useEffect(() => {
    return () => {
      requestId.current += 1;
      onProcessingChange(false);
    };
  }, [onProcessingChange]);

  async function handlePhoto(file: File) {
    const currentRequest = ++requestId.current;

    setError(null);
    setProcessing(true);
    onProcessingChange(true);

    try {
      const prepared = await prepareDesignPhoto(file);

      if (currentRequest !== requestId.current) return;

      onChange(prepared);
    } catch (err) {
      if (currentRequest !== requestId.current) return;

      const reason = err instanceof Error ? err.message : "";

      if (reason === "PHOTO_SIZE") {
        setError(
          es
            ? "Elige una foto de máximo 20 MB."
            : "Choose a photo up to 20 MB.",
        );
      } else if (reason === "PHOTO_FORMAT" || reason === "PHOTO_DECODE") {
        setError(
          es
            ? "No pudimos abrir esta foto. Intenta con una imagen JPG, PNG o WebP."
            : "We couldn't open this photo. Try a JPG, PNG or WebP image.",
        );
      } else {
        setError(
          es
            ? "No pudimos preparar la foto. Intenta con otra imagen."
            : "We couldn't prepare the photo. Try another image.",
        );
      }
    } finally {
      if (currentRequest === requestId.current) {
        setProcessing(false);
        onProcessingChange(false);
      }
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-[#DCE8E0] bg-[#F7FAF8] p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1F5A43]">
          <Camera className="h-5 w-5 text-[#E8D39A]" aria-hidden="true" />
        </div>

        <div className="min-w-0">
          <h3 className="text-base font-bold text-[#1F5A43]">
            {es ? "¿Tienes un diseño en mente?" : "Have a design in mind?"}
          </h3>

          <p className="mt-1 text-sm leading-relaxed text-neutral-600">
            {es
              ? "Comparte una foto de inspiración para que tu especialista pueda prepararse para tu cita."
              : "Share an inspiration photo so your specialist can prepare for your appointment."}
          </p>
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
        className="hidden"
        disabled={disabled || processing}
        onChange={(event) => {
          const file = event.target.files?.[0];

          event.target.value = "";

          if (file) void handlePhoto(file);
        }}
      />

      {processing ? (
        <div
          role="status"
          className="flex min-h-32 flex-col items-center justify-center gap-3 rounded-xl border border-[#DCE8E0] bg-white"
        >
          <LoaderCircle
            className="h-7 w-7 animate-spin text-[#1F5A43]"
            aria-hidden="true"
          />

          <p className="text-sm font-medium text-[#1F5A43]">
            {es ? "Preparando tu foto..." : "Preparing your photo..."}
          </p>
        </div>
      ) : photo && preview ? (
        <div className="space-y-3">
          <div className="relative h-64 overflow-hidden rounded-xl border border-neutral-200 bg-white sm:h-80">
            <Image
              src={preview}
              alt={es ? "Diseño de referencia" : "Reference design"}
              fill
              unoptimized
              className="object-contain"
            />
          </div>

          <div
            role="status"
            className="flex items-center justify-center gap-2 text-sm font-semibold text-[#1F5A43]"
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />

            {es ? "Foto lista para adjuntar" : "Photo ready to attach"}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={disabled}
              onClick={() => inputRef.current?.click()}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#1F5A43] bg-white px-3 py-3 text-sm font-semibold text-[#1F5A43] transition-colors hover:bg-[#E4F0E8] disabled:opacity-50"
            >
              <ImagePlus className="h-4 w-4" aria-hidden="true" />

              {es ? "Cambiar foto" : "Change photo"}
            </button>

            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setError(null);
                onChange(null);
              }}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-3 py-3 text-sm font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />

              {es ? "Quitar" : "Remove"}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className="flex min-h-32 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#A9C7B7] bg-white px-4 py-5 transition-colors hover:border-[#1F5A43] hover:bg-[#EFF6F1] disabled:opacity-50"
        >
          <ImagePlus className="h-7 w-7 text-[#1F5A43]" aria-hidden="true" />

          <span className="text-sm font-semibold text-[#1F5A43]">
            {es ? "Agregar foto" : "Add photo"}
          </span>

          <span className="text-xs text-neutral-500">
            {es ? "Opcional · Hasta 20 MB" : "Optional · Up to 20 MB"}
          </span>
        </button>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {error}
        </p>
      )}
    </section>
  );
}
