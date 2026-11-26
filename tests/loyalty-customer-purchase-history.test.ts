import assert from "node:assert/strict";
import { test } from "node:test";

import type { Prisma } from "../src/generated/prisma/client";

import {
  loadLoyaltyCustomerPurchaseHistory,
  type LoyaltyCustomerPurchaseHistoryInput,
} from "../src/lib/loyalty/customer-purchase-history";

type CustomerReference = {
  customerId: number;
  customer: {
    name: string;
  };
};

type MockLineItem = {
  itemType: string;
  unitPrice: number;
  appointment: CustomerReference | null;
};

type MockSale = {
  id: number;
  saleAppointments: {
    appointment: CustomerReference;
  }[];
  lineItems: MockLineItem[];
};

type MockCustomer = {
  id: number;
  phone: string | null;
};

const customer: MockCustomer = {
  id: 10,
  phone: "+573001234567",
};

function appointment(customerId = 10): CustomerReference {
  return {
    customerId,
    customer: {
      name: `Customer ${customerId}`,
    },
  };
}

function lineItem(changes: Partial<MockLineItem> = {}): MockLineItem {
  return {
    itemType: "SERVICE",
    unitPrice: 80000,
    appointment: appointment(),
    ...changes,
  };
}

function sale(changes: Partial<MockSale> = {}): MockSale {
  return {
    id: 100,
    saleAppointments: [
      {
        appointment: appointment(),
      },
    ],
    lineItems: [lineItem()],
    ...changes,
  };
}

type MockOptions = {
  customer?: MockCustomer | null;
  sales?: MockSale[];
  failCustomerRead?: boolean;
  failSaleRead?: boolean;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const storedCustomer =
    options.customer === undefined
      ? structuredClone(customer)
      : structuredClone(options.customer);

  const sales = structuredClone(options.sales ?? []);

  const tx = {
    loyaltyReviewCase: {
      findMany: async () => [],
    },

    customer: {
      findUnique: async (args: {
        where: {
          id: number;
        };
      }) => {
        calls.push("FIND_CUSTOMER");

        if (options.failCustomerRead) {
          throw new Error("Simulated customer read failure");
        }

        return storedCustomer?.id === args.where.id
          ? structuredClone(storedCustomer)
          : null;
      },
    },

    sale: {
      findMany: async (args: {
        where: {
          id?: {
            not: number;
          };
          OR: [
            {
              saleAppointments: {
                some: {
                  appointment: {
                    customerId: number;
                  };
                };
              };
            },
            {
              lineItems: {
                some: {
                  appointment: {
                    customerId: number;
                  };
                };
              };
            },
          ];
        };
        select: {
          lineItems: {
            where: {
              itemType: {
                in: string[];
              };
              unitPrice: {
                gt: number;
              };
            };
          };
        };
      }) => {
        calls.push("FIND_SALES");

        if (options.failSaleRead) {
          throw new Error("Simulated sale read failure");
        }

        const appointmentCustomerId =
          args.where.OR[0].saleAppointments.some.appointment.customerId;

        const lineItemCustomerId =
          args.where.OR[1].lineItems.some.appointment.customerId;

        const itemFilter = args.select.lineItems.where;

        return structuredClone(
          sales
            .filter(
              (record) =>
                record.id !== args.where.id?.not &&
                (record.saleAppointments.some(
                  (link) =>
                    link.appointment.customerId === appointmentCustomerId,
                ) ||
                  record.lineItems.some(
                    (item) =>
                      item.appointment?.customerId === lineItemCustomerId,
                  )),
            )
            .sort((a, b) => a.id - b.id)
            .map((record) => ({
              id: record.id,

              saleAppointments: record.saleAppointments,

              lineItems: record.lineItems
                .filter(
                  (item) =>
                    itemFilter.itemType.in.includes(item.itemType) &&
                    item.unitPrice > itemFilter.unitPrice.gt,
                )
                .map((item) => ({
                  appointment: item.appointment,
                })),
            })),
        );
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    sales,
  };
}

function history(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyCustomerPurchaseHistoryInput> = {},
) {
  return loadLoyaltyCustomerPurchaseHistory(tx, {
    customerId: 10,
    ...changes,
  });
}

// New and existing customer classification.

test("recognizes a customer without purchase history", async () => {
  const db = createMockTransaction();

  const result = await history(db.tx);

  assert.equal(result.status, "NEW_CUSTOMER");
  assert.equal(result.hasPreviousCompletedPurchase, false);
  assert.equal(result.eligibleForWelcomeReward, true);
  assert.equal(result.previousSaleId, null);
  assert.equal(result.ambiguousSaleId, null);
});

test("recognizes an existing customer with a completed purchase", async () => {
  const db = createMockTransaction({
    sales: [sale()],
  });

  const result = await history(db.tx);

  assert.equal(result.status, "EXISTING_CUSTOMER");
  assert.equal(result.hasPreviousCompletedPurchase, true);
  assert.equal(result.eligibleForWelcomeReward, false);
  assert.equal(result.previousSaleId, 100);
});

test("purchases below the stamp minimum establish customer history", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        lineItems: [
          lineItem({
            unitPrice: 35000,
          }),
        ],
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.status, "EXISTING_CUSTOMER");
  assert.equal(result.eligibleForWelcomeReward, false);
});

test("positive service purchases establish history regardless of value", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        lineItems: [
          lineItem({
            unitPrice: 1,
          }),
        ],
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.hasPreviousCompletedPurchase, true);
});

test("positive add-on purchases establish customer history", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        lineItems: [
          lineItem({
            itemType: "ADDON",
            unitPrice: 10000,
          }),
        ],
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.status, "EXISTING_CUSTOMER");
});

test("returns the oldest matching sale identifier", async () => {
  const db = createMockTransaction({
    sales: [sale({ id: 300 }), sale({ id: 100 }), sale({ id: 200 })],
  });

  const result = await history(db.tx);

  assert.equal(result.previousSaleId, 100);
});

// Customer attribution.

test("recognizes directly attributed line items", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        saleAppointments: [],
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.status, "EXISTING_CUSTOMER");
});

test("resolves unattributed items through one linked customer", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        lineItems: [
          lineItem({
            appointment: null,
          }),
        ],
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.status, "EXISTING_CUSTOMER");
});

test("resolves multiple appointments belonging to the same customer", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        saleAppointments: [
          { appointment: appointment(10) },
          { appointment: appointment(10) },
        ],
        lineItems: [
          lineItem({
            appointment: null,
          }),
        ],
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.status, "EXISTING_CUSTOMER");
});

test("recognizes directly attributed purchases in shared checkouts", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        saleAppointments: [
          { appointment: appointment(10) },
          { appointment: appointment(20) },
        ],
        lineItems: [
          lineItem({
            appointment: appointment(10),
          }),
          lineItem({
            appointment: appointment(20),
          }),
        ],
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.status, "EXISTING_CUSTOMER");
});

test("does not attribute another customer's service to the current customer", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        saleAppointments: [
          { appointment: appointment(10) },
          { appointment: appointment(20) },
        ],
        lineItems: [
          lineItem({
            appointment: appointment(20),
          }),
        ],
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.status, "NEW_CUSTOMER");
  assert.equal(result.eligibleForWelcomeReward, true);
});

test("ignores sales belonging entirely to another customer", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        saleAppointments: [{ appointment: appointment(20) }],
        lineItems: [
          lineItem({
            appointment: appointment(20),
          }),
        ],
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.status, "NEW_CUSTOMER");
});

// Ambiguous purchase history.

test("flags ambiguous service ownership in shared checkouts", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        saleAppointments: [
          { appointment: appointment(10) },
          { appointment: appointment(20) },
        ],
        lineItems: [
          lineItem({
            appointment: null,
          }),
        ],
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.status, "REQUIRES_REVIEW");
  assert.equal(result.ambiguousSaleId, 100);
  assert.equal(result.eligibleForWelcomeReward, false);
});

test("flags associated legacy sales without line items", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        lineItems: [],
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.status, "REQUIRES_REVIEW");
  assert.equal(result.eligibleForWelcomeReward, false);
});

test("flags associated sales without positive eligible purchases", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        lineItems: [
          lineItem({
            unitPrice: 0,
          }),
        ],
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.status, "REQUIRES_REVIEW");
  assert.equal(result.eligibleForWelcomeReward, false);
});

test("excluded items do not establish confirmed service purchase history", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        lineItems: [
          lineItem({ itemType: "TIP" }),
          lineItem({ itemType: "PRODUCT" }),
          lineItem({ itemType: "GIFT_CARD" }),
        ],
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.hasPreviousCompletedPurchase, false);
  assert.equal(result.status, "REQUIRES_REVIEW");
  assert.equal(result.eligibleForWelcomeReward, false);
});

test("confirmed purchase history takes precedence over ambiguous history", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        id: 100,
        lineItems: [],
      }),
      sale({
        id: 200,
      }),
    ],
  });

  const result = await history(db.tx);

  assert.equal(result.status, "EXISTING_CUSTOMER");
  assert.equal(result.previousSaleId, 200);
  assert.equal(result.ambiguousSaleId, null);
});

// Current checkout exclusion.

test("excludes the current checkout from previous purchase history", async () => {
  const db = createMockTransaction({
    sales: [sale({ id: 100 })],
  });

  const result = await history(db.tx, {
    excludeSaleId: 100,
  });

  assert.equal(result.status, "NEW_CUSTOMER");
  assert.equal(result.eligibleForWelcomeReward, true);
});

test("excluding the current sale preserves earlier purchase history", async () => {
  const db = createMockTransaction({
    sales: [sale({ id: 100 }), sale({ id: 200 })],
  });

  const result = await history(db.tx, {
    excludeSaleId: 200,
  });

  assert.equal(result.status, "EXISTING_CUSTOMER");
  assert.equal(result.previousSaleId, 100);
});

test("excludes ambiguous current checkout records", async () => {
  const db = createMockTransaction({
    sales: [
      sale({
        id: 100,
        lineItems: [],
      }),
    ],
  });

  const result = await history(db.tx, {
    excludeSaleId: 100,
  });

  assert.equal(result.status, "NEW_CUSTOMER");
  assert.equal(result.ambiguousSaleId, null);
});

// Customer identity validation.

test("rejects missing customer records", async () => {
  const db = createMockTransaction({
    customer: null,
  });

  await assert.rejects(() => history(db.tx), /LOYALTY_CUSTOMER_NOT_FOUND/);
});

test("anonymous customers require verification", async () => {
  const db = createMockTransaction({
    customer: {
      id: 10,
      phone: null,
    },
  });

  const result = await history(db.tx);

  assert.equal(result.status, "REQUIRES_REVIEW");
  assert.equal(result.eligibleForWelcomeReward, false);

  assert.deepEqual(db.calls, ["FIND_CUSTOMER"]);
});

test("rejects noncanonical customer phone numbers", async () => {
  const db = createMockTransaction({
    customer: {
      id: 10,
      phone: "3001234567",
    },
  });

  const result = await history(db.tx);

  assert.equal(result.status, "REQUIRES_REVIEW");
  assert.equal(result.eligibleForWelcomeReward, false);
});

test("supports international customer identities", async () => {
  const db = createMockTransaction({
    customer: {
      id: 10,
      phone: "+14155552671",
    },
  });

  const result = await history(db.tx);

  assert.equal(result.status, "NEW_CUSTOMER");
});

test("rejects invalid customer identifiers before querying", async () => {
  const db = createMockTransaction();

  for (const customerId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    await assert.rejects(
      () =>
        history(db.tx, {
          customerId,
        }),
      /LOYALTY_INVALID_CUSTOMER_ID/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid excluded sale identifiers before querying", async () => {
  const db = createMockTransaction();

  for (const excludeSaleId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    await assert.rejects(
      () =>
        history(db.tx, {
          excludeSaleId,
        }),
      /LOYALTY_INVALID_SALE_ID/,
    );
  }

  assert.equal(db.calls.length, 0);
});

// Failure propagation and immutability.

test("propagates customer database read failures", async () => {
  const db = createMockTransaction({
    failCustomerRead: true,
  });

  await assert.rejects(() => history(db.tx), /Simulated customer read failure/);
});

test("propagates sale database read failures", async () => {
  const db = createMockTransaction({
    failSaleRead: true,
  });

  await assert.rejects(() => history(db.tx), /Simulated sale read failure/);
});

test("does not mutate the supplied sales or customer fixtures", async () => {
  const sales = [sale()];

  const before = structuredClone({
    customer,
    sales,
  });

  const db = createMockTransaction({
    customer,
    sales,
  });

  await history(db.tx);

  assert.deepEqual({ customer, sales }, before);
});
