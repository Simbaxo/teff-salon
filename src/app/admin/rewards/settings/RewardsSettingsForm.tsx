"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import {
  getChangedRewardsFields,
  parseEditableRewardsSettings,
  rewardsSettingsLabels,
  type EditableRewardsSettings,
  type EditableRewardsField,
} from "@/lib/loyalty/owner-program-settings";

import { REWARDS_INITIAL_TERMS_SETTINGS } from "@/lib/loyalty/published-terms";

import { Gift, ShieldCheck, LockKeyhole, Save, RotateCcw } from "lucide-react";

import Image from "next/image";

import type { ReactNode } from "react";

type NumericField = Exclude<
  keyof EditableRewardsSettings,
  "welcomeDiscountEnabled"
>;

type ProtectedSettings = {
  stampsRequired: number;
  maximumStampsPerDay: number;
  stampInactivityDays: number;
  maximumRedemptionsPerDay: number;

  protectTechnicianCommissions: boolean;
  allowDiscountStacking: boolean;
  earnStampsOnRedemption: boolean;
  allowRewardAccumulation: boolean;
};

type Props = {
  initial: EditableRewardsSettings;
  protectedSettings: ProtectedSettings;
  version: number;
};

function money(value: number) {
  return `$${value.toLocaleString("es-CO")}`;
}

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-5">
      <div className="flex items-center gap-3">
        {icon}

        <h2 className="text-lg font-semibold text-[#254F3B]">{title}</h2>
      </div>

      <div className="mt-5 space-y-4">{children}</div>
    </section>
  );
}

function NumberField({
  label,
  value,
  onChange,
  suffix,
  prefix,
  maximum = 2_147_483_647,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  suffix?: string;
  prefix?: string;
  maximum?: number;
}) {
  return (
    <label className="block min-w-0 space-y-2">
      <span className="block text-sm font-medium text-neutral-700">
        {label}
      </span>

      <span className="flex min-h-12 items-center gap-2 rounded-xl border border-neutral-300 bg-white px-3 focus-within:border-[#254F3B]">
        {prefix && <span className="text-sm text-neutral-500">{prefix}</span>}

        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={maximum}
          step={1}
          required
          value={Number.isNaN(value) ? "" : value}
          onChange={(event) =>
            onChange(
              event.target.value === "" ? NaN : Number(event.target.value),
            )
          }
          className="min-w-0 flex-1 bg-transparent py-3 text-base font-medium text-neutral-900 outline-none"
        />

        {suffix && (
          <span className="shrink-0 text-sm text-neutral-500">{suffix}</span>
        )}
      </span>
    </label>
  );
}

function ProtectedRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl bg-neutral-50 p-4">
      <span className="text-sm text-neutral-600">{label}</span>

      <div className="flex shrink-0 items-center gap-2">
        <span className="text-sm font-semibold text-neutral-900">{value}</span>

        <LockKeyhole
          size={15}
          className="text-neutral-400"
          aria-label="Configuración protegida"
        />
      </div>
    </div>
  );
}

export default function RewardsSettingsForm({
  initial,
  protectedSettings,
  version,
}: Props) {
  const [values, setValues] = useState<EditableRewardsSettings>(initial);

  const router = useRouter();

  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [versionConflict, setVersionConflict] = useState(false);

  const submitting = useRef(false);

  const changedFields = getChangedRewardsFields(initial, values);

  const dirty = changedFields.length > 0;

  const valid = parseEditableRewardsSettings(values) !== null;

  const requiresTermsUpdate =
    getChangedRewardsFields(REWARDS_INITIAL_TERMS_SETTINGS, values).length > 0;

  const canSave =
    dirty && valid && reason.trim().length > 0 && !saving && !versionConflict;

  function formatSetting(field: EditableRewardsField, value: number | boolean) {
    if (typeof value === "boolean") {
      return value ? "Activado" : "Desactivado";
    }

    if (field.endsWith("DiscountPercent")) {
      return value + "%";
    }

    if (field.endsWith("ValidityDays")) {
      return value + " días";
    }

    return money(value) + " COP";
  }

  async function saveSettings() {
    if (!canSave || !confirming || submitting.current) return;

    submitting.current = true;
    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const response = await fetch("/api/admin/rewards/settings", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          expectedVersion: version,
          settings: values,
          reason: reason.trim(),
        }),
      });

      const result = await response.json();

      if (!response.ok || result.success !== true) {
        if (
          result.code === "VERSION_CONFLICT" ||
          result.code === "CONCURRENT_REQUEST"
        ) {
          setVersionConflict(true);
        }

        setError(result.message || "No se pudo actualizar la configuración.");

        return;
      }

      setSuccess(result.message || "Configuración actualizada correctamente.");

      setReason("");
      setConfirming(false);

      router.refresh();
    } catch {
      setError(
        "No se pudo completar la solicitud. Verifica la conexión e inténtalo nuevamente.",
      );
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  function updateNumber(field: NumericField, value: number) {
    setValues((previous) => ({
      ...previous,
      [field]: value,
    }));
  }

  function reset() {
    setValues(initial);
    setReason("");
    setError("");
    setSuccess("");
    setConfirming(false);
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();

        if (!canSave || confirming) return;

        setError("");
        setSuccess("");
        setConfirming(true);
      }}
    >
      <fieldset disabled={confirming || saving} className="min-w-0 space-y-5">
        {/* Stamp accumulation */}

        <Section
          title="Acumulación de sellos"
          icon={
            <Image
              src="/images/brand/teff-emblem.png"
              alt=""
              width={25}
              height={25}
            />
          }
        >
          <NumberField
            label="Compra mínima elegible"
            value={values.minimumQualifyingPurchase}
            onChange={(value) =>
              updateNumber("minimumQualifyingPurchase", value)
            }
            prefix="$"
            suffix="COP"
          />

          <p className="text-xs leading-relaxed text-neutral-500">
            Importe mínimo elegible después de descuentos, sin incluir propinas.
          </p>

          <ProtectedRow
            label="Sellos para una recompensa"
            value={String(protectedSettings.stampsRequired)}
          />

          <ProtectedRow
            label="Máximo de sellos por día"
            value={String(protectedSettings.maximumStampsPerDay)}
          />

          <ProtectedRow
            label="Vigencia por inactividad"
            value={`${protectedSettings.stampInactivityDays} días`}
          />
        </Section>

        {/* Welcome reward */}

        <Section
          title="Recompensa de bienvenida"
          icon={<Gift size={24} className="text-[#254F3B]" />}
        >
          <div className="flex items-center justify-between gap-4 rounded-xl bg-[#F0F2E9] p-4">
            <div>
              <p className="text-sm font-semibold text-[#254F3B]">
                Promoción de bienvenida
              </p>

              <p className="mt-1 text-xs text-neutral-600">
                Para nuevos clientes elegibles.
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-label="Promoción de bienvenida"
              aria-checked={values.welcomeDiscountEnabled}
              onClick={() =>
                setValues((previous) => ({
                  ...previous,
                  welcomeDiscountEnabled: !previous.welcomeDiscountEnabled,
                }))
              }
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                values.welcomeDiscountEnabled
                  ? "bg-[#254F3B]"
                  : "bg-neutral-300"
              }`}
            >
              <span
                className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                  values.welcomeDiscountEnabled
                    ? "left-1 translate-x-5"
                    : "left-1"
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <NumberField
              label="Descuento"
              value={values.welcomeDiscountPercent}
              onChange={(value) =>
                updateNumber("welcomeDiscountPercent", value)
              }
              maximum={99}
              suffix="%"
            />

            <NumberField
              label="Descuento máximo"
              value={values.welcomeMaximumDiscount}
              onChange={(value) =>
                updateNumber("welcomeMaximumDiscount", value)
              }
              prefix="$"
            />

            <NumberField
              label="Compra mínima"
              value={values.welcomeMinimumPurchase}
              onChange={(value) =>
                updateNumber("welcomeMinimumPurchase", value)
              }
              prefix="$"
            />

            <NumberField
              label="Vigencia"
              value={values.welcomeValidityDays}
              onChange={(value) => updateNumber("welcomeValidityDays", value)}
              maximum={3650}
              suffix="días"
            />
          </div>

          <div className="rounded-xl bg-[#F0F2E9] p-4">
            <p className="text-sm font-semibold text-[#254F3B]">
              Comisión compartida
            </p>

            <p className="mt-2 text-xs leading-relaxed text-neutral-600">
              El descuento reduce la base de comisión según la distribución
              habitual de la venta.
            </p>
          </div>
        </Section>

        {/* Milestone reward */}

        <Section
          title="Recompensa de fidelidad"
          icon={<Gift size={24} className="text-[#96753E]" />}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <NumberField
              label="Descuento"
              value={values.rewardDiscountPercent}
              onChange={(value) => updateNumber("rewardDiscountPercent", value)}
              maximum={99}
              suffix="%"
            />

            <NumberField
              label="Descuento máximo"
              value={values.rewardMaximumDiscount}
              onChange={(value) => updateNumber("rewardMaximumDiscount", value)}
              prefix="$"
            />

            <NumberField
              label="Compra mínima"
              value={values.rewardMinimumPurchase}
              onChange={(value) => updateNumber("rewardMinimumPurchase", value)}
              prefix="$"
            />

            <NumberField
              label="Vigencia"
              value={values.rewardValidityDays}
              onChange={(value) => updateNumber("rewardValidityDays", value)}
              maximum={3650}
              suffix="días"
            />
          </div>

          <div className="rounded-xl bg-[#F3EBDD] p-4 text-[#806330]">
            <div className="flex items-center gap-2">
              <ShieldCheck size={21} />

              <p className="text-sm font-semibold">Comisiones protegidas</p>
            </div>

            <p className="mt-2 text-xs leading-relaxed">
              TEFF asume el 100% del descuento de fidelidad. La comisión de la
              técnica se conserva.
            </p>
          </div>
        </Section>

        {/* Protected policies */}

        <Section
          title="Políticas del programa"
          icon={<ShieldCheck size={24} className="text-[#254F3B]" />}
        >
          <ProtectedRow
            label="Acumular recompensas"
            value={protectedSettings.allowRewardAccumulation ? "Sí" : "No"}
          />

          <ProtectedRow
            label="Acumular sellos al redimir"
            value={protectedSettings.earnStampsOnRedemption ? "Sí" : "No"}
          />

          <ProtectedRow
            label="Combinar descuentos"
            value={protectedSettings.allowDiscountStacking ? "Sí" : "No"}
          />

          <ProtectedRow
            label="Máximo de redenciones por día"
            value={String(protectedSettings.maximumRedemptionsPerDay)}
          />

          <ProtectedRow
            label="Proteger comisiones de fidelidad"
            value={protectedSettings.protectTechnicianCommissions ? "Sí" : "No"}
          />

          <p className="text-xs leading-relaxed text-neutral-500">
            Estas políticas permanecen protegidas para conservar la integridad
            de los beneficios y registros financieros.
          </p>
        </Section>

        {/* Configuration change preview */}

        <Section title="Guardar configuración">
          <p className="text-sm leading-relaxed text-neutral-600">
            Versión actual: {version}. Los cambios autorizados generarán una
            nueva versión y un registro de auditoría.
          </p>

          {dirty && (
            <div className="rounded-xl border border-[#E8D3A0] bg-[#FAF6EC] p-4 text-[#806330]">
              <p className="text-sm font-semibold">Cambios sin guardar</p>

              <p className="mt-2 text-xs leading-relaxed">
                Los cambios de este formulario todavía no se han aplicado al
                programa.
              </p>
            </div>
          )}

          <label className="block space-y-2">
            <span className="text-sm font-medium text-neutral-700">
              Motivo del cambio
            </span>

            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Describe el motivo del cambio..."
              className="w-full resize-y rounded-xl border border-neutral-300 bg-white p-3 text-sm text-neutral-900 outline-none focus:border-[#254F3B]"
            />

            <span className="block text-right text-xs text-neutral-500">
              {reason.length}/1000
            </span>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={reset}
              disabled={!dirty && reason.length === 0}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-neutral-200 px-4 text-sm font-medium text-[#254F3B] disabled:opacity-50"
            >
              <RotateCcw size={18} />
              Restaurar valores
            </button>

            <button
              type="submit"
              disabled={!canSave}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save size={18} />
              Guardar cambios
            </button>
          </div>

          <p className="text-xs leading-relaxed text-neutral-500">
            Los cambios están sujetos a validación de los términos y
            condiciones. Las recompensas previamente emitidas conservan sus
            condiciones originales.
          </p>
        </Section>
      </fieldset>

      {confirming && (
        <Section
          title="Confirmar cambios"
          icon={<ShieldCheck size={24} className="text-[#254F3B]" />}
        >
          <p className="text-sm text-neutral-600">Versión actual: {version}</p>

          <div className="space-y-4">
            {changedFields.map((field) => (
              <article
                key={field}
                className="rounded-xl border border-neutral-200 p-4"
              >
                <p className="text-sm font-semibold text-neutral-900">
                  {rewardsSettingsLabels[field]}
                </p>

                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div className="min-w-0 rounded-lg bg-neutral-100 p-3">
                    <p className="text-xs text-neutral-500">Valor actual</p>

                    <p className="mt-2 break-words font-semibold text-neutral-700">
                      {formatSetting(field, initial[field])}
                    </p>
                  </div>

                  <div className="min-w-0 rounded-lg bg-[#E8EDE3] p-3">
                    <p className="text-xs text-[#254F3B]">Nuevo valor</p>

                    <p className="mt-2 break-words font-semibold text-[#254F3B]">
                      {formatSetting(field, values[field])}
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </div>

          <div className="rounded-xl bg-neutral-50 p-4">
            <p className="text-xs font-semibold text-neutral-600">
              Motivo del cambio
            </p>

            <p className="mt-2 whitespace-pre-wrap break-words text-sm text-neutral-700">
              {reason.trim()}
            </p>
          </div>

          {requiresTermsUpdate && (
            <div className="rounded-xl border border-[#E8D3A0] bg-[#FAF6EC] p-4 text-[#806330]">
              <p className="text-sm font-semibold">
                Actualización de términos requerida
              </p>

              <p className="mt-2 text-xs leading-relaxed">
                Los valores propuestos no coinciden con la versión de prueba
                registrada. El servidor rechazará su publicación hasta que
                exista una versión autorizada.
              </p>
            </div>
          )}

          <p className="text-xs leading-relaxed text-neutral-500">
            Las recompensas previamente emitidas conservarán sus condiciones
            originales.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setConfirming(false);
                setError("");
              }}
              className="min-h-12 rounded-xl border border-neutral-200 px-4 text-sm font-medium text-[#254F3B] disabled:opacity-50"
            >
              Cancelar
            </button>

            <button
              type="button"
              disabled={!canSave}
              onClick={() => void saveSettings()}
              className="min-h-12 rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white disabled:opacity-50"
            >
              {saving
                ? "Validando..."
                : requiresTermsUpdate
                  ? "Verificar publicación"
                  : "Confirmar y guardar"}
            </button>
          </div>
        </Section>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          {error}

          {versionConflict && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-3 block font-semibold underline"
            >
              Recargar configuración
            </button>
          )}
        </div>
      )}

      {success && (
        <div
          role="status"
          className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-[#254F3B]"
        >
          {success}
        </div>
      )}
    </form>
  );
}
