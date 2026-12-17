import ClientMessages from "@/components/i18n/ClientMessages";

/** Les textes que les composants client de cette section lisent (`i18n/client-messages.ts`). */
export default function CampaignsLayout({ children }: { children: React.ReactNode }) {
  return <ClientMessages section="campaigns">{children}</ClientMessages>;
}
