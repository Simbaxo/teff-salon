import { prisma } from "@/lib/prisma";
import { getExpenseOwner } from "@/lib/expenses/owner-auth";
import { validMonth, validLimits } from "@/lib/expenses/finance";

export async function PUT(request: Request) {
  const owner = await getExpenseOwner();
  if (!owner.success)
    return Response.json({ error: owner.error }, { status: owner.status });
  const { month, revision, limits } =
    (await request.json().catch(() => null)) ?? {};
  const invalid = () =>
    Response.json(
      {
        error: "Revisa el mes, las categorías y los valores en pesos enteros.",
      },
      { status: 400 },
    );
  if (
    !validMonth(month) ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    revision >= 2147483647
  )
    return invalid();
  const categories = await prisma.expenseCategory.findMany({
    select: { id: true },
  });
  if (!validLimits(limits, new Set(categories.map((c) => c.id))))
    return invalid();
  const data = { limits, updatedById: owner.ownerId };
  const conflict = () =>
    Response.json(
      {
        error:
          "El presupuesto cambió en otra sesión. Recarga para ver la última versión.",
      },
      { status: 409 },
    );
  try {
    if (revision === 0)
      await prisma.financeBudget.create({ data: { month, ...data } });
    else {
      const result = await prisma.financeBudget.updateMany({
        where: { month, revision },
        data: { ...data, revision: { increment: 1 } },
      });
      if (result.count !== 1) return conflict();
    }
    return Response.json({ revision: revision + 1 });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    )
      return conflict();
    throw error;
  }
}
