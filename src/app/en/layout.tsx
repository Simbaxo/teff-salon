import type { ReactNode } from "react";
import { PublicLanguageProvider } from "@/context/LanguageContext";

export default function EnglishLayout({ children }: { children: ReactNode }) {
  return (
    <PublicLanguageProvider language="en">{children}</PublicLanguageProvider>
  );
}
