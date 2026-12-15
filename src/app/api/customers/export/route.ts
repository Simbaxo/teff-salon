import { auth } from "@/auth";
import { directory } from "@/lib/customers/directory";
import { metrics } from "@/lib/customers/care";
import { tableWorkbook } from "@/lib/sales/excel";
export async function GET(req: Request) {
  if ((await auth())?.user?.role !== "OWNER")
    return new Response(null, { status: 403 });
  const month = new URL(req.url).searchParams.get("month") || "";
  if (!/^20\d\d-(0[1-9]|1[012])$/.test(month))
    return new Response(null, { status: 400 });
  const { rows } = await directory();
  const data = metrics(rows, month);
  return new Response(
    tableWorkbook(
      [
        ["Mes", "ID", "Cliente", "Visitas", "Gasto verificado"],
        ...data.ranking.map((r) => [
          month,
          rows[r.index].id,
          rows[r.index].name,
          r.count,
          r.amount,
        ]),
      ],
      "Clientes",
      "E",
    ),
    {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition":
          'attachment; filename="clientes-' + month + '.xlsx"',
      },
    },
  );
}
