import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { directory } from "@/lib/loyalty/owner-directory";
import { tableWorkbook } from "@/lib/sales/excel";
import { getLoyaltyLocalDate } from "@/lib/loyalty/dates";
export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== "OWNER")
    return new Response(null, { status: 403 });
  const params = new URL(req.url).searchParams;
  const rows = await prisma.$transaction(
    async (tx) => {
      const p = await tx.loyaltyProgram.findUniqueOrThrow({ where: { id: 1 } });
      return directory(
        tx,
        p,
        new Date(),
        (params.get("q") || "").slice(0, 80),
        params.get("filter") || "all",
      );
    },
    { isolationLevel: "RepeatableRead", timeout: 15000 },
  );
  return new Response(
    tableWorkbook(
      [
        [
          "Miembro",
          "Cliente",
          "Estado",
          "Sellos",
          "Visitas",
          "Última visita válida",
          "Recompensas registradas",
          "Próximo vencimiento",
        ],
        ...rows.map((m) => [
          m.id,
          m.name,
          m.flags.paused
            ? "Suspendido"
            : m.flags.review
              ? "En revisión"
              : "Activo",
          m.stamps,
          m.visits,
          m.last ? getLoyaltyLocalDate(m.last) : "",
          m.rewards.length,
          m.rewards.length ? getLoyaltyLocalDate(m.rewards[0].expiresAt) : "",
        ]),
      ],
      "Rewards",
      "H",
    ),
    {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="rewards.xlsx"',
      },
    },
  );
}
