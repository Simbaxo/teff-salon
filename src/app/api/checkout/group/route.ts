import { auth } from "@/auth";
import { completeGroupCheckout } from "@/lib/checkout/complete-group-checkout";

export async function POST(request: Request) {
  return completeGroupCheckout(() => request.json(), await auth());
}
