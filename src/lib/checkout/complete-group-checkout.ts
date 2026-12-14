import { randomUUID } from "node:crypto";
import type { Session } from "next-auth";
import { Prisma } from "@/generated/prisma/client";
import { canCheckout } from "@/lib/auth-roles";
import { prisma } from "@/lib/prisma";
import { allocateBoldProcessingFee } from "./bold-processing-fee";
import { completeCustomerCheckout } from "./complete-customer-checkout";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInt(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= 2_147_483_647
  );
}

function parseVisit(body: unknown) {
  if (!isRecord(body)) return null;

  const { appointmentId, appointmentIds, payments } = body;
  if (
    !isPositiveInt(appointmentId) ||
    !Array.isArray(appointmentIds) ||
    !appointmentIds.every(isPositiveInt) ||
    !appointmentIds.includes(appointmentId) ||
    !Array.isArray(payments)
  ) {
    return null;
  }

  const boldPayments = payments.filter(
    (payment: unknown) => isRecord(payment) && payment.paymentMethod === "BOLD",
  );

  const boldAmount: unknown = boldPayments[0]?.amount;
  if (
    boldPayments.length > 1 ||
    (boldPayments.length === 1 && !isPositiveInt(boldAmount))
  ) {
    return null;
  }

  return {
    body,
    appointmentId,
    appointmentIds,
    boldAmount: isPositiveInt(boldAmount) ? boldAmount : 0,
  };
}

export async function completeGroupCheckout(
  readBody: Request["json"],
  session: Session | null,
): Promise<Response> {
  if (!session?.user) {
    return Response.json(
      { error: "Inicia sesión para continuar." },
      { status: 401 },
    );
  }
  if (!canCheckout(session.user.role)) {
    return Response.json(
      { error: "No tienes permiso para registrar cobros." },
      { status: 403 },
    );
  }

  const body: unknown = await readBody().catch(() => null);
  if (
    !isRecord(body) ||
    !Array.isArray(body.visits) ||
    body.visits.length < 2
  ) {
    return Response.json(
      { error: "Selecciona al menos dos clientes para el cobro grupal." },
      { status: 400 },
    );
  }

  const visits: NonNullable<ReturnType<typeof parseVisit>>[] = [];
  for (const input of body.visits) {
    const visit = parseVisit(input);
    if (!visit) {
      return Response.json(
        { error: "Revisa las citas y el monto de Bold de cada cliente." },
        { status: 400 },
      );
    }
    visits.push(visit);
  }

  const appointmentIds = visits.flatMap((visit) => visit.appointmentIds);
  if (new Set(appointmentIds).size !== appointmentIds.length) {
    return Response.json(
      { error: "Una cita solo puede incluirse una vez en el cobro grupal." },
      { status: 400 },
    );
  }

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const appointments = await tx.appointment.findMany({
          where: { id: { in: appointmentIds } },
          select: { id: true, customerId: true, date: true },
        });
        if (appointments.length !== appointmentIds.length) {
          const missing = visits.find((visit) =>
            visit.appointmentIds.some(
              (id) => !appointments.some((item) => item.id === id),
            ),
          );
          throw Response.json(
            {
              error: "Una o más citas ya no están disponibles.",
              appointmentId: missing?.appointmentId,
            },
            { status: 404 },
          );
        }

        const appointmentsById = new Map(
          appointments.map((appointment) => [appointment.id, appointment]),
        );
        const customerIds = new Set<number>();
        const customerVisits = visits.map((visit) => {
          const anchor = appointmentsById.get(visit.appointmentId)!;
          if (
            customerIds.has(anchor.customerId) ||
            visit.appointmentIds.some(
              (id) =>
                appointmentsById.get(id)?.customerId !== anchor.customerId,
            )
          ) {
            throw Response.json(
              { error: "Incluye una visita por cliente en el cobro grupal." },
              { status: 400 },
            );
          }

          customerIds.add(anchor.customerId);
          return { ...visit, serviceDate: anchor.date };
        });

        // Visit order determines payroll lock order and fee rounding.
        customerVisits.sort(
          (a, b) =>
            a.serviceDate.getTime() - b.serviceDate.getTime() ||
            a.appointmentId - b.appointmentId,
        );
        const fees = allocateBoldProcessingFee(
          customerVisits.map((visit) => visit.boldAmount),
        );

        const groupPaymentId = randomUUID();
        await tx.groupPayment.create({ data: { id: groupPaymentId } });

        const sales = [];
        for (const [index, visit] of customerVisits.entries()) {
          const response = await completeCustomerCheckout(
            async () => visit.body,
            session,
            { tx, groupPaymentId, boldProcessingFee: fees[index] },
          );

          // Throw to roll back all sales if any customer checkout is rejected.
          if (!response.ok) {
            const detail: unknown = await response.json().catch(() => null);
            throw Response.json(
              {
                ...(isRecord(detail) ? detail : {}),
                appointmentId: visit.appointmentId,
              },
              { status: response.status },
            );
          }
          sales.push(await response.json());
        }

        return {
          groupPaymentId,
          boldProcessingFee: fees.reduce((total, fee) => total + fee, 0),
          sales,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 5000,
        timeout: 15000,
      },
    );

    return Response.json({ success: true, ...result }, { status: 201 });
  } catch (error) {
    if (error instanceof Response) return error;

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      return Response.json(
        {
          error:
            "Una cita cambió durante el cobro. Actualiza la página y vuelve a intentarlo.",
        },
        { status: 409 },
      );
    }

    console.error("Group checkout failed:", error);
    return Response.json(
      { error: "No se pudo completar el cobro grupal." },
      { status: 500 },
    );
  }
}
