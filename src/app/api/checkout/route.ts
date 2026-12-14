import { scheduleCashboxAlert } from "@/lib/cashbox/owner-alert";
import { auth } from "@/auth";
import { completeCustomerCheckout } from "@/lib/checkout/complete-customer-checkout";

export async function POST(request: Request) {
  const response = await completeCustomerCheckout(
    () => request.json(),
    await auth(),
  );
  if (response.status === 201) scheduleCashboxAlert();
  return response;
}
