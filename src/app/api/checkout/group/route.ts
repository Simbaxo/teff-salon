import { scheduleCashboxAlert } from "@/lib/cashbox/owner-alert";
import { auth } from "@/auth";
import { completeGroupCheckout } from "@/lib/checkout/complete-group-checkout";

export async function POST(request: Request) {
  const response = await completeGroupCheckout(
    () => request.json(),
    await auth(),
  );
  if (response.status === 201) scheduleCashboxAlert();
  return response;
}
