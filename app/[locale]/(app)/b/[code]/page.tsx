import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { DateTime } from "luxon";
import { Ticket } from "lucide-react";
import { auth } from "@/lib/auth";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { AccountPanelSkeleton } from "@/components/AccountPanelSkeleton";
import { getEventById } from "@/lib/db/events";
import { findEventTicketByCode } from "@/lib/db/event-tickets";
import { viewerCanCheckIn } from "@/lib/events/check-in-service";
import { formatTicketCode, normalizeTicketCode } from "@/lib/events/tickets";
import TicketCheckIn from "./TicketCheckIn";

const EVENT_ZONE = "Europe/Paris";

/**
 * L'adresse que porte le QR d'un billet. Elle s'ouvre avec n'importe quel
 * appareil photo :
 * - l'organisation connectée (qui peut pointer) y pointe le joueur ;
 * - le titulaire retrouve son billet sur la page de l'événement ;
 * - toute autre personne ne voit que l'événement, sans nom.
 */
async function TicketPageContent({ params }: { params: Promise<{ code: string; locale: string }> }) {
  const { code: raw, locale } = await params;
  const t = await getTranslations("EventDetail.ticketPage");
  const code = normalizeTicketCode(raw);
  const ticket = code ? await findEventTicketByCode(code) : null;
  const event = ticket ? await getEventById(ticket.eventId) : null;

  if (!ticket || !event || !code) {
    return (
      <div className="mx-auto max-w-md space-y-3 rounded-2xl border bg-card p-6 text-center">
        <Ticket className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />
        <h1 className="text-lg font-bold">{t("unknownTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("unknownDescription")}</p>
      </div>
    );
  }

  const session = await auth.api.getSession({ headers: await headers() });
  const viewerId = session?.user?.id ?? null;

  if (viewerId && viewerId === ticket.participantId) {
    redirect(`/events/${event.id}?billet=1`);
  }

  const start = DateTime.fromISO(event.startDateTime, { zone: EVENT_ZONE, locale });
  const when = start.toLocaleString(DateTime.DATETIME_MED_WITH_WEEKDAY);

  if (await viewerCanCheckIn(event, viewerId)) {
    return (
      <div className="mx-auto max-w-md space-y-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("checkInTitle")}</p>
          <h1 className="text-2xl font-extrabold uppercase">{event.name}</h1>
          <p className="text-sm text-muted-foreground">{when}{event.lair?.name ? ` · ${event.lair.name}` : ""}</p>
        </div>
        <TicketCheckIn eventId={event.id} code={code} />
        <Button asChild variant="outline" className="w-full">
          <Link href={`/events/${event.id}?tab=checkin`}>{t("openCheckIn")}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-4 rounded-2xl border bg-card p-6">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("publicTitle")}</p>
      <div>
        <h1 className="text-xl font-extrabold uppercase">{event.name}</h1>
        <p className="text-sm text-muted-foreground">{when}{event.lair?.name ? ` · ${event.lair.name}` : ""}</p>
      </div>
      <p className="font-mono text-sm tracking-wider">{formatTicketCode(code)}</p>
      <p className="text-sm text-muted-foreground">{viewerId ? t("publicDescription") : t("loginDescription")}</p>
      <div className="flex flex-col gap-2">
        {!viewerId && (
          <Button asChild>
            <Link href={`/login?redirect=/b/${code}`}>{t("login")}</Link>
          </Button>
        )}
        <Button asChild variant="outline">
          <Link href={`/events/${event.id}`}>{t("openEvent")}</Link>
        </Button>
      </div>
    </div>
  );
}

export default function TicketPage(props: Parameters<typeof TicketPageContent>[0]) {
  return (
    <div className="container mx-auto px-4 py-8">
      <Suspense fallback={<AccountPanelSkeleton cards={1} label="Chargement du billet" />}>
        <TicketPageContent {...props} />
      </Suspense>
    </div>
  );
}
