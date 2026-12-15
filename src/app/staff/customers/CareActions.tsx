"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { btn, field, primary } from "./customer-controls";
import { read } from "@/app/sales/ui";
import { fields, outcomes, type Prefs } from "@/lib/customers/care";
type Identity = {
  name: string;
  id: number;
  phone: string | null;
  email: string | null;
};
type Result = {
  version: number;
  phone: string;
  name: string;
  token?: string;
  preview?: (Identity & {
    citas: number;
    reservas: number;
    historial: number;
    bloqueo: boolean;
  })[];
};
function useSave() {
  const [busy, setBusy] = useState(false),
    [msg, set] = useState(""),
    router = useRouter();
  async function save(body: unknown, refresh = true) {
    if (busy) return;
    setBusy(true);
    set("");
    try {
      const r = await read<Result>("/api/customers/care", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (refresh && !r.token) {
        set("Guardado");
        router.refresh();
      }
      return r;
    } catch (e) {
      set((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return {
    busy,
    save,
    status: (
      <p className="text-sm font-semibold" role="status">
        {busy ? "Guardando…" : msg}
      </p>
    ),
  };
}
export function Follow({
  id,
  version,
  blocked,
  stopped,
}: {
  id: number;
  version: number;
  blocked: string;
  stopped: boolean;
}) {
  const { busy, save, status } = useSave(),
    [draft, set] = useState<Result>(),
    [kind, choose] = useState(outcomes[0]);
  if (stopped) return <b>No contactar</b>;
  const allowed = !blocked || blocked === "Ya gestionado hoy";
  return (
    <div className="space-y-2 border-t border-neutral-100 pt-3">
      {blocked ? (
        <p className="text-sm text-amber-800">{blocked}</p>
      ) : draft?.phone ? (
        <a
          className={primary}
          href={
            "https://wa.me/" +
            draft.phone.slice(1) +
            "?text=" +
            encodeURIComponent(
              "Hola " +
                draft.name.split(" ")[0] +
                " 💚 Somos TEFF Beauty Salon. ¿Te gustaría que te ayudemos a agendar tu próxima cita? Si prefieres no recibir estos mensajes, cuéntanos.",
            )
          }
          target="_blank"
          rel="noreferrer"
        >
          Abrir WhatsApp ↗
        </a>
      ) : (
        <button
          className={primary}
          disabled={busy}
          onClick={async () =>
            set(await save({ id, action: "start", version }, false))
          }
        >
          Preparar WhatsApp
        </button>
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const data = Object.fromEntries(new FormData(e.currentTarget));
          if (
            data.kind === "No contactar" &&
            !confirm("¿Bloquear el seguimiento manual de este cliente?")
          )
            return;
          await save({
            ...data,
            action: "touch",
            id,
            version: draft?.version ?? version,
          });
        }}
      >
        <select
          aria-label="Resultado"
          name="kind"
          className={field + " sm:max-w-52"}
          onChange={(e) => choose(e.target.value)}
        >
          {outcomes
            .filter((x) => allowed || x === "No contactar")
            .map((x) => (
              <option key={x}>{x}</option>
            ))}
        </select>
        {kind === "Contactar después" && (
          <input
            type="date"
            name="due"
            required
            aria-label="Volver a contactar"
            className={field + " sm:max-w-48"}
          />
        )}
        <input
          name="note"
          placeholder="Nota interna"
          aria-label="Nota"
          maxLength={500}
          className={field + " sm:flex-1"}
        />
        <button className={btn} disabled={busy}>
          Registrar
        </button>
      </form>
      {status}
    </div>
  );
}
export function Preferences({
  id,
  current,
  birthday,
  suggested,
}: {
  id: number;
  current: Prefs;
  birthday?: string;
  suggested: Prefs;
}) {
  const { busy, save, status } = useSave();
  const keys = Object.keys(fields) as (keyof Prefs)[];
  return (
    <form
      className="grid gap-4 rounded-2xl bg-white p-5 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save({
          id,
          action: "prefs",
          values: Object.fromEntries(new FormData(e.currentTarget)),
          version: JSON.stringify(keys.map((k) => current[k] || "")),
        });
      }}
    >
      {keys.map((k) => (
        <label key={k} className="text-sm font-medium">
          {fields[k]}
          {k === "notes" ? (
            <textarea
              className={field}
              name={k}
              maxLength={1000}
              defaultValue={current[k]}
            />
          ) : (
            <input
              className={field}
              name={k}
              maxLength={150}
              readOnly={k === "birthday" && !!birthday}
              defaultValue={
                k === "birthday" && birthday ? birthday : current[k]
              }
              placeholder={suggested[k]}
            />
          )}
          {suggested[k] && <small>Según historial · {suggested[k]}</small>}
          {k === "birthday" && birthday && (
            <small>Gestionado desde Rewards</small>
          )}
        </label>
      ))}
      <button className={primary} disabled={busy}>
        Guardar preferencias
      </button>
      {status}
    </form>
  );
}
export function Corrections({ customer: c }: { customer: Identity }) {
  const { busy, save, status } = useSave(),
    [preview, set] = useState<Result>();
  return (
    <details className="rounded-2xl bg-white p-4">
      <summary className="cursor-pointer font-semibold">
        Administrar datos · Solo administración
      </summary>
      <form
        className="my-4 grid gap-2 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save({
            ...Object.fromEntries(new FormData(e.currentTarget)),
            action: "edit",
            id: c.id,
            version: JSON.stringify(c),
          });
        }}
      >
        <label>
          Nombre
          <input className={field} name="name" defaultValue={c.name} required />
        </label>
        <label>
          Teléfono
          <input className={field} name="phone" defaultValue={c.phone || ""} />
        </label>
        <label>
          Correo
          <input
            className={field}
            type="email"
            name="email"
            defaultValue={c.email || ""}
          />
        </label>
        <label>
          Motivo
          <input className={field} name="reason" minLength={5} required />
        </label>
        <button className={btn} disabled={busy}>
          Guardar corrección
        </button>
      </form>
      <form
        className="space-y-2 border-t border-neutral-200 pt-4"
        onChange={() => set(undefined)}
        onSubmit={async (e) => {
          e.preventDefault();
          const data = Object.fromEntries(new FormData(e.currentTarget));
          if (
            preview?.token &&
            !confirm(
              "Se integrará el historial y se eliminará el perfil duplicado. ¿Confirmas que se trata de la misma persona?",
            )
          )
            return;
          const result = await save({
            id: c.id,
            other: Number(data.other),
            reason: data.reason,
            action: "merge",
            token: preview?.token,
          });
          set(result?.token ? result : undefined);
        }}
      >
        <b>Unificar duplicado en #{c.id}</b>
        <p className="text-sm">
          Verifica la identidad antes de continuar. Se trasladarán citas,
          reservas y registros de seguimiento. Se respetará cualquier bloqueo.
        </p>
        <input
          type="number"
          className={field}
          placeholder="ID del cliente duplicado"
          aria-label="ID del duplicado"
          name="other"
          min={1}
          required
        />
        <input
          className={field}
          name="reason"
          required
          minLength={5}
          placeholder="Motivo de la unificación"
          aria-label="Motivo de la unificación"
        />
        {preview?.preview?.map((x) => (
          <p className="rounded-xl bg-amber-50 p-3 text-sm" key={x.id}>
            {x.id === c.id ? "Conservar" : "Eliminar perfil duplicado"} · #
            {x.id} {x.name} · {x.phone} · {x.email}
            <br />
            {x.citas} citas · {x.reservas} reservas · {x.historial} registros{" "}
            {x.bloqueo && "· No contactar"}
          </p>
        ))}
        <button className={btn} disabled={busy}>
          {preview?.token ? "Confirmar unificación" : "Ver comparación"}
        </button>
      </form>
      {status}
    </details>
  );
}
