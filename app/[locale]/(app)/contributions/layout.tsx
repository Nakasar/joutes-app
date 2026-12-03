import type { Metadata } from "next";

import ClientMessages from "@/components/i18n/ClientMessages";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/** Les textes que les composants client de cette section lisent (`i18n/client-messages.ts`). */
export default function ContributionsLayout({ children }: { children: React.ReactNode }) {
  return <ClientMessages section="contributions">{children}</ClientMessages>;
}
