"use client";

import { useEffect, useState, useTransition } from "react";

import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

type CustomerFilter = "all" | "members" | "non-members" | "rewards";

type Props = {
  query: string;
  filter: CustomerFilter;
  rewardsEnabled: boolean;
};

const filters: {
  value: CustomerFilter;
  label: string;
}[] = [
  { value: "all", label: "Todos" },
  { value: "members", label: "Miembros" },
  {
    value: "non-members",
    label: "Sin membresía",
  },
  {
    value: "rewards",
    label: "Con recompensas",
  },
];

function getSearchUrl(query: string, filter: CustomerFilter) {
  const params = new URLSearchParams();

  const value = query.trim();

  if (value) params.set("q", value);

  if (filter !== "all") {
    params.set("filter", filter);
  }

  const search = params.toString();

  return search ? `/staff/customers?${search}` : "/staff/customers";
}

export default function CustomerSearchForm({
  query,
  filter,
  rewardsEnabled,
}: Props) {
  const router = useRouter();

  const [value, setValue] = useState(query);

  const [isPending, startTransition] = useTransition();

  function navigate(nextQuery: string, nextFilter: CustomerFilter) {
    startTransition(() => {
      router.replace(getSearchUrl(nextQuery, nextFilter), { scroll: false });
    });
  }

  useEffect(() => {
    if (value.trim() === query) return;

    const timer = window.setTimeout(() => {
      startTransition(() => {
        router.replace(getSearchUrl(value, filter), { scroll: false });
      });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [value, query, filter, router]);

  return (
    <form
      action="/staff/customers"
      method="get"
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        navigate(value, filter);
      }}
    >
      <div className="relative">
        <Search
          size={20}
          aria-hidden="true"
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400"
        />

        <input
          id="customer-search"
          name="q"
          type="search"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          maxLength={100}
          autoComplete="off"
          placeholder="Buscar por nombre o celular"
          aria-label="Buscar por nombre o celular"
          className="min-h-12 w-full rounded-xl border border-neutral-300 bg-white py-3 pl-12 pr-12 text-base text-neutral-900 outline-none focus:border-[#254F3B] [&::-webkit-search-cancel-button]:hidden"
        />

        {value && (
          <button
            type="button"
            aria-label="Limpiar búsqueda"
            onClick={() => {
              setValue("");
              navigate("", filter);
            }}
            className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100"
          >
            <X size={19} />
          </button>
        )}
      </div>

      {rewardsEnabled && (
        <div
          role="group"
          aria-label="Filtrar clientes"
          className="flex flex-wrap gap-2"
        >
          {filters.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={filter === item.value}
              disabled={isPending}
              onClick={() => navigate(value, item.value)}
              className={`min-h-10 rounded-full px-3 py-2 text-xs font-medium transition-colors sm:text-sm ${
                filter === item.value
                  ? "bg-[#254F3B] text-white"
                  : "bg-[#F0F2E9] text-[#254F3B] hover:bg-[#E8EDE3]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {isPending && (
        <p role="status" className="text-xs text-neutral-500">
          Actualizando clientes...
        </p>
      )}
    </form>
  );
}
