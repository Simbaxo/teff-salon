export type WeeklyAuditSale = {
  items: { name: string; price: number }[];
  saleId: number;
  saleDate: string;
  serviceDates: string[];
  customers: string[];
  subtotal: number;
  discountTotal: number;
  finalTotal: number;
  attributionMode: string;
  technicians: {
    employeeId: number;
    name: string;
    production: number;
    services: {
      id: number;
      name: string;
      type: string;
      price: number;
    }[];
  }[];
  payments: {
    paymentMethod: string;
    amount: number;
    processingFee: number;
  }[];
  tips: {
    employeeId: number;
    employeeName: string;
    amount: number;
    paymentMethod: string;
  }[];
  issues: string[];
};

export type WeeklyAuditResponse = {
  checks: ReturnType<typeof import("@/lib/sales/checklist").checklist>;
  week: string;
  readOnly: boolean;
  sales: WeeklyAuditSale[];
  snapshotHash: string;
  canReview: boolean;
  reviewIssues: {
    saleId: number;
    codes: string[];
  }[];
};

export type WeeklyReviewStatus = {
  week: string;
  status: "PENDING" | "REVIEWED" | "OUTDATED";
  canReview: boolean;
  issues: {
    saleId: number;
    codes: string[];
  }[];
  salesCount: number;
  salesTotal: number;
  snapshotHash: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
};
