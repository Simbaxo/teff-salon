import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { ChevronRight, Gift } from "lucide-react";

import { auth } from "@/auth";
import InternalHeader from "@/components/InternalHeader";
import { canManageStaff } from "@/lib/auth-roles";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";

import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";
import { calculateStampExpiration } from "@/lib/loyalty/dates";

import CustomerSearchForm from "./CustomerSearchForm";

type CustomerFilter = "all" | "members" | "non-members" | "rewards";

type CustomersPageProps = {
  searchParams: Promise<{
    q?: string | string[];
    filter?: string | string[];
    page?: string | string[];
  }>;
};

const PAGE_SIZE = 30;

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
}

function getFilter(value: unknown): CustomerFilter {
  if (value === "members" || value === "non-members" || value === "rewards") {
    return value;
  }

  return "all";
}

function getPageUrl(query: string, filter: CustomerFilter, page: number) {
  const params = new URLSearchParams();

  if (query) params.set("q", query);
  if (filter !== "all") params.set("filter", filter);
  if (page > 1) params.set("page", String(page));

  const search = params.toString();

  return search ? `/staff/customers?${search}` : "/staff/customers";
}

export default async function CustomersPage({
  searchParams,
}: CustomersPageProps) {
  const session = await auth();

  if (!session?.user) redirect("/login");

  const role = session.user.role;

  if (!canManageStaff(role)) {
    notFound();
  }

  const params = await searchParams;

  const query =
    typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";

  const pageValue = typeof params.page === "string" ? Number(params.page) : 1;

  const page =
    Number.isSafeInteger(pageValue) && pageValue > 0 && pageValue <= 10000
      ? pageValue
      : 1;

  const now = new Date();

  const program = isLoyaltyAuthEnabled()
    ? await prisma.loyaltyProgram.findUnique({
        where: { id: 1 },

        select: {
          status: true,
          stampsRequired: true,
          stampInactivityDays: true,
        },
      })
    : null;

  const rewardsEnabled = program !== null && program.status !== "DRAFT";

  const filter = rewardsEnabled ? getFilter(params.filter) : "all";

  const looksLikePhone = /^[+\d\s().-]+$/.test(query);

  const phoneDigits = looksLikePhone ? query.replace(/\D/g, "") : "";

  const validSearch =
    query.length === 0 ||
    (looksLikePhone ? phoneDigits.length >= 3 : query.length >= 2);

  const conditions: Prisma.CustomerWhereInput[] = [];

  if (query && validSearch) {
    conditions.push(
      looksLikePhone
        ? {
            phone: {
              contains: phoneDigits,
            },
          }
        : {
            name: {
              contains: query,
              mode: "insensitive",
            },
          },
    );
  }

  // Filter customers before pagination.

  if (filter === "members") {
    conditions.push({
      loyaltyMember: {
        isNot: null,
      },
    });
  }

  if (filter === "non-members") {
    conditions.push({
      loyaltyMember: {
        is: null,
      },
    });
  }

  if (filter === "rewards") {
    conditions.push({
      loyaltyMember: {
        is: {
          status: "ACTIVE",

          rewards: {
            some: {
              status: "AVAILABLE",
              expiresAt: { gt: now },
            },
          },
        },
      },
    });
  }

  const customers = validSearch
    ? await prisma.customer.findMany({
        where: {
          AND: conditions,
        },

        select: {
          id: true,
          name: true,
          phone: true,

          loyaltyMember: {
            select: {
              status: true,
              lastQualifyingVisitAt: true,

              _count: {
                select: {
                  stamps: {
                    where: {
                      status: "AVAILABLE",
                    },
                  },

                  rewards: {
                    where: {
                      status: "AVAILABLE",
                      expiresAt: {
                        gt: now,
                      },
                    },
                  },
                },
              },
            },
          },
        },

        orderBy: [{ name: "asc" }, { id: "asc" }],

        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE + 1,
      })
    : [];

  const hasNextPage = customers.length > PAGE_SIZE;

  const visibleCustomers = customers.slice(0, PAGE_SIZE);

  return (
    <main className="min-h-screen bg-neutral-100 px-4 py-6 text-neutral-900 sm:px-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <InternalHeader userRole={role} userName={session.user.name} />

        <section>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#254F3B]">
            TEFF Staff
          </p>

          <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">
            Clientes
          </h1>

          <p className="mt-2 text-sm leading-relaxed text-neutral-600">
            {rewardsEnabled
              ? "Consulta perfiles, visitas y beneficios de TEFF Rewards."
              : "Consulta perfiles e historial de visitas."}
          </p>
        </section>

        <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
          <CustomerSearchForm
            key={`${query}:${filter}`}
            query={query}
            filter={filter}
            rewardsEnabled={rewardsEnabled}
          />

          {!validSearch && (
            <p className="py-4 text-center text-sm text-neutral-600">
              Escribe al menos 2 letras del nombre o 3 dígitos del celular.
            </p>
          )}

          {validSearch && visibleCustomers.length === 0 && (
            <p className="py-8 text-center text-sm text-neutral-600">
              No se encontraron clientes.
            </p>
          )}

          <div className="space-y-3">
            {visibleCustomers.map((customer) => {
              const member = rewardsEnabled ? customer.loyaltyMember : null;

              const active = member?.status === "ACTIVE";

              const expiration =
                member && program
                  ? calculateStampExpiration(
                      member.lastQualifyingVisitAt,
                      program.stampInactivityDays,
                    )
                  : null;

              const recordedStamps =
                active && expiration && expiration > now
                  ? member._count.stamps
                  : 0;

              const recordedRewards = active ? member._count.rewards : 0;

              return (
                <Link
                  key={customer.id}
                  href={`/staff/customers/${customer.id}`}
                  prefetch={false}
                  className="block rounded-xl border border-neutral-200 bg-white p-4 transition-colors hover:border-[#254F3B] hover:bg-[#F8FAF6]"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E8EDE3] text-sm font-semibold text-[#254F3B]">
                      {getInitials(customer.name)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="break-words font-semibold text-neutral-900">
                        {customer.name}
                      </p>

                      <p className="mt-1 break-all text-xs text-neutral-500 sm:text-sm">
                        {customer.phone || "Sin celular registrado"}
                      </p>
                    </div>

                    <ChevronRight
                      size={20}
                      aria-hidden="true"
                      className="shrink-0 text-[#254F3B]"
                    />
                  </div>

                  {rewardsEnabled && (
                    <div className="mt-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`text-xs font-medium sm:text-sm ${
                            active
                              ? "text-[#254F3B]"
                              : member?.status === "SUSPENDED"
                                ? "text-amber-800"
                                : "text-neutral-500"
                          }`}
                        >
                          {active
                            ? "Miembro activo"
                            : member?.status === "SUSPENDED"
                              ? "Membresía suspendida"
                              : "Sin membresía"}
                        </span>

                        {active && program && (
                          <span className="inline-flex items-center gap-2 text-xs font-medium text-[#254F3B] sm:text-sm">
                            <Image
                              src="/images/brand/teff-emblem.png"
                              alt=""
                              width={19}
                              height={19}
                              className="h-5 w-5 object-contain"
                            />
                            {recordedStamps}/{program.stampsRequired} sellos
                          </span>
                        )}
                      </div>

                      {recordedRewards > 0 && (
                        <div className="flex items-center gap-2 text-xs font-medium text-[#806330] sm:text-sm">
                          <Gift size={18} aria-hidden="true" />
                          {recordedRewards}{" "}
                          {recordedRewards === 1
                            ? "recompensa por consultar"
                            : "recompensas por consultar"}
                        </div>
                      )}
                    </div>
                  )}
                </Link>
              );
            })}
          </div>

          {rewardsEnabled && visibleCustomers.length > 0 && (
            <p className="text-xs leading-relaxed text-neutral-500">
              Los sellos y recompensas mostrados son un resumen de los registros
              vigentes. Consulta el perfil para verificar los beneficios y su
              elegibilidad.
            </p>
          )}

          {(page > 1 || hasNextPage) && (
            <div className="flex items-center justify-between gap-3 border-t border-neutral-100 pt-4">
              {page > 1 ? (
                <Link
                  href={getPageUrl(query, filter, page - 1)}
                  prefetch={false}
                  className="rounded-lg border border-neutral-200 px-4 py-3 text-sm font-medium"
                >
                  ← Anterior
                </Link>
              ) : (
                <span />
              )}

              <p className="text-xs text-neutral-500">Página {page}</p>

              {hasNextPage ? (
                <Link
                  href={getPageUrl(query, filter, page + 1)}
                  prefetch={false}
                  className="rounded-lg border border-neutral-200 px-4 py-3 text-sm font-medium"
                >
                  Siguiente →
                </Link>
              ) : (
                <span />
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
