import { auth } from "@/auth";
import { completeCustomerCheckout } from "@/lib/checkout/complete-customer-checkout";

export async function POST(request: Request) {
  return completeCustomerCheckout(() => request.json(), await auth());
}
