import type { Metadata } from "next";

import PrivacyPolicyDocument from "@/lib/loyalty/legal-archive/privacy-v1.1/Document";

export const metadata: Metadata = {
  title: "Política de tratamiento de datos personales | TEFF Beauty Salon",
};

export default function PrivacyPolicyPage() {
  return <PrivacyPolicyDocument />;
}
