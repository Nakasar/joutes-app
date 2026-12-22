"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowLeft, Flag, Loader2, Plus, UsersRound } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { sheetFetch } from "@/components/characters/api";
import { TableCard } from "@/app/[locale]/(app)/play-groups/[playGroupId]/characters/CampaignsClient";
import { JournalProvider } from "@/components/characters/journal/JournalContext";
import { JournalView } from "@/components/characters/journal/Journal";
import { UserAvatar } from "@/components/campaigns/UserAvatar";
import { CharacterChoice, type CharacterPick } from "@/components/campaigns/CharacterChoice";
import { PlayersPanel } from "@/components/campaigns/PlayersPanel";
import { NextSessionCard } from "@/components/campaigns/NextSessionCard";
import type { CampaignPageData } from "@/lib/campaigns/page-data";

type Member = Extract<CampaignPageData, { kind: "member" }>;
type Pane = "table" | "journal" | "players";

/** La page d'une campagne entre amis : la tablée, le journal commun et les joueurs. */
export function CampaignClient({ data, userId, initialPane }: { data: Member; userId: string; initialPane?: Pane }) {
  const { campaign, role, table, invitations, link, seats } = data;
  const t = useTranslations("Campaigns.page");
  const tg = useTranslations("Characters.group");
  const tj = useTranslations("Characters.journal");
  const router = useRouter();
  const [pane, setPane] = useState<Pane>(initialPane ?? "table");
  const [closing, setClosing] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [pick, setPick] = useState<CharacterPick>("later");
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState({ xp: "", label: "" });
  const members = campaign.members ?? [];
  const mine = table.some((entry) => entry.summary.ownerId === userId);
  const active = campaign.status === "active";

  async function closeSession() {
    setBusy(true);
    try {
      const result = await sheetFetch<{ session: number; characters: number }>(`/api/campaigns/${campaign.id}/close-session`, {
        method: "POST",
        json: { ...(session.xp ? { xp: Number(session.xp) } : {}), ...(session.label.trim() ? { label: session.label.trim() } : {}) },
      });
      toast.success(tg("sessionClosed", { session: result.session, count: result.characters }));
      setClosing(false);
      setSession({ xp: "", label: "" });
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function place() {
    if (pick === "later") return setPlacing(false);
    if (pick === "new") {
      router.push(campaign.gameSlug ? `/games/${campaign.gameSlug}/characters?new=1&campaign=${campaign.id}` : `/characters?new=1&campaign=${campaign.id}`);
      return;
    }
    setBusy(true);
    try {
      await sheetFetch(`/api/characters/${pick}`, { method: "PUT", json: { campaignId: campaign.id } });
      toast.success(t("placed"));
      setPlacing(false);
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const panes: { value: Pane; label: string }[] = [
    { value: "table", label: t("tableTab", { count: table.length }) },
    { value: "journal", label: t("journalTab") },
    { value: "players", label: t("playersTab", { count: Math.max(0, members.length - 1) }) },
  ];

  return (
    <div className="space-y-5">
      <Link href="/campaigns" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {t("back")}
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <h1 className="text-2xl font-bold">{campaign.name}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {campaign.gameName && <Badge variant="outline">{campaign.gameName}</Badge>}
            <Badge variant="secondary">
              <UsersRound /> {t("friends")}
            </Badge>
            <Badge variant="outline">{tg("sessions", { count: campaign.sessionCount })}</Badge>
            {!active && <Badge variant="destructive">{t("ended")}</Badge>}
            {role.isGm ? <Badge>{t("youGm")}</Badge> : <span className="text-muted-foreground">{t("gmIs", { name: campaign.gmName ?? "?" })}</span>}
          </div>
          <div className="flex items-center gap-2">
            <span className="flex -space-x-2">
              {members.slice(0, 8).map((member) => (
                <UserAvatar key={member.userId} name={member.name} src={member.avatar} size="sm" />
              ))}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!mine && active && (
            <Button variant="outline" onClick={() => setPlacing(true)}>
              <Plus /> {t("place")}
            </Button>
          )}
          {role.isGm && active && (
            <Button onClick={() => setClosing(true)}>
              <Flag /> {tg("closeSession")}
            </Button>
          )}
        </div>
      </header>

      <NextSessionCard campaign={campaign} canManage={role.canManage} isGm={role.isGm} onCloseSession={() => setClosing(true)} />

      {/* Le trait sous les onglets est une ombre intérieure et non une bordure : un
          onglet qui débordait d'un pixel dessus faisait apparaître, sous Windows,
          une barre de défilement verticale. */}
      <div role="tablist" aria-label={campaign.name} className="flex gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--color-border)]">
        {panes.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={pane === value}
            onClick={() => setPane(value)}
            className={cn("min-h-10 shrink-0 border-b-2 px-3 text-sm", pane === value ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </div>

      {pane === "table" && (
        <section className="space-y-3">
          {table.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center">
              <p className="font-medium">{t("emptyTable")}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t("emptyTableHelp")}</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {table.map((entry) => (
                <TableCard key={entry.summary.id} entry={entry} />
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">{role.isGm ? t("gmHelp") : t("playerHelp")}</p>
        </section>
      )}

      {pane === "journal" && (
        <section className="space-y-3">
          <p className="text-xs text-muted-foreground">{tj("groupHint")}</p>
          <JournalProvider key={campaign.id} campaignId={campaign.id}>
            <JournalView />
          </JournalProvider>
        </section>
      )}

      {pane === "players" && <PlayersPanel campaign={campaign} role={role} userId={userId} table={table} invitations={invitations} link={link} seats={seats} />}

      <Dialog open={placing} onOpenChange={setPlacing}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("place")}</DialogTitle>
            <DialogDescription>{t("placeHelp")}</DialogDescription>
          </DialogHeader>
          <CharacterChoice gameId={campaign.gameId} gameName={campaign.gameName} campaignId={campaign.id} value={pick} onChange={setPick} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPlacing(false)}>
              {tg("cancel")}
            </Button>
            <Button disabled={busy || pick === "later"} onClick={place}>
              {busy && <Loader2 className="animate-spin" />} {pick === "new" ? t("createCharacter") : t("placeConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={closing} onOpenChange={setClosing}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tg("closeSession")}</DialogTitle>
            <DialogDescription>{tg("closeSessionHelp", { count: table.length })}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input aria-label={tg("sessionLabel", { session: campaign.sessionCount + 1 })} value={session.label} onChange={(event) => setSession({ ...session, label: event.target.value })} placeholder={tg("sessionLabel", { session: campaign.sessionCount + 1 })} maxLength={80} />
            <Input aria-label={tg("xp")} type="number" min={0} value={session.xp} onChange={(event) => setSession({ ...session, xp: event.target.value })} placeholder={tg("xp")} />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setClosing(false)}>
              {tg("cancel")}
            </Button>
            <Button disabled={busy} onClick={closeSession}>
              {busy && <Loader2 className="animate-spin" />} {tg("confirmClose")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
