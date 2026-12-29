"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Flag, Loader2, Plus, ScrollText } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { Campaign, CharacterSummary } from "@/lib/types/Character";
import type { TableCharacter } from "@/lib/campaigns/table";
import { CharacterCard } from "@/components/characters/CharacterCard";
import { Portrait } from "@/components/characters/CreateCharacterDialog";
import { colorClasses, sheetFetch } from "@/components/characters/api";
import { JournalProvider } from "@/components/characters/journal/JournalContext";
import { JournalView } from "@/components/characters/journal/Journal";
import { NextSessionCard } from "@/components/campaigns/NextSessionCard";

/** Une fiche sur la tablée : portrait, joueur et champs « tablée ». */
export function TableCard({ entry }: { entry: TableCharacter }) {
  const t = useTranslations("Characters.group");
  const { summary } = entry;
  return (
    <Link href={`/characters/${summary.id}`} className="flex flex-col gap-3 rounded-xl border bg-card p-4 transition hover:border-primary/50">
      <div className="flex items-center gap-3">
        <Portrait src={summary.portrait} name={summary.name} />
        <div className="min-w-0">
          <p className="truncate font-semibold">{summary.name || t("unnamed")}</p>
          <p className="truncate text-xs text-muted-foreground">{[summary.subtitle, summary.ownerName].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      {entry.fields.length === 0 && <p className="text-xs text-muted-foreground">{t("noTableFields")}</p>}
      {entry.fields.map((field) => {
        if (field.kind === "gauge") {
          const colors = colorClasses(field.color, field.inverted ? "amber" : "green");
          return (
            <div key={field.key}>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-muted-foreground">{field.label}</span>
                <span className="tabular-nums">
                  {field.current}
                  {field.max !== null && ` / ${field.max}`}
                  {field.temp > 0 && <span className="text-sky-300"> +{field.temp}</span>}
                  {field.aggravated ? <span title={t("aggravated", { count: field.aggravated })}> ({t("aggravated", { count: field.aggravated })})</span> : null}
                </span>
              </div>
              {field.max ? (
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className={cn("h-full rounded-full", colors.bar)} style={{ width: `${Math.max(0, Math.min(100, (field.current / field.max) * 100))}%` }} />
                </div>
              ) : null}
            </div>
          );
        }
        if (field.kind === "dots") {
          const colors = colorClasses(field.color);
          return (
            <div key={field.key} className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">{field.label}</span>
              <span className="flex gap-1">
                {Array.from({ length: field.max }, (_, index) => (
                  <span key={index} className={cn("size-2.5 rounded-full border", index < field.current ? colors.dot : "border-muted-foreground/60")} />
                ))}
              </span>
            </div>
          );
        }
        return (
          <div key={field.key} className="flex justify-between gap-2 text-xs">
            <span className="text-muted-foreground">{field.label}</span>
            <span className="truncate text-right">{field.text || "—"}</span>
          </div>
        );
      })}
    </Link>
  );
}

export default function CampaignsClient({
  playGroupId,
  userId,
  canManage,
  campaigns,
  openId,
  table,
  characters,
  members,
  games,
}: {
  playGroupId: string;
  userId: string;
  canManage: boolean;
  campaigns: Campaign[];
  openId: string | null;
  table: TableCharacter[];
  characters: CharacterSummary[];
  members: { userId: string; name: string }[];
  games: { id: string; name: string }[];
}) {
  const t = useTranslations("Characters.group");
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", gameId: games[0]?.id ?? "", gmUserId: userId });
  const [session, setSession] = useState({ xp: "", label: "" });
  const [pane, setPane] = useState<"table" | "journal">("table");
  const tj = useTranslations("Characters.journal");
  const open = campaigns.find((campaign) => campaign.id === openId);
  const isGm = open?.gmUserId === userId;
  const outside = characters.filter((character) => !character.campaignId);

  async function createCampaign() {
    setBusy(true);
    try {
      const campaign = await sheetFetch<Campaign>(`/api/play-groups/${playGroupId}/campaigns`, {
        method: "POST",
        json: { name: form.name, ...(form.gameId ? { gameId: form.gameId } : {}), ...(form.gmUserId !== userId ? { gmUserId: form.gmUserId } : {}) },
      });
      setCreating(false);
      router.push(`/play-groups/${playGroupId}?view=characters&campaign=${campaign.id}`);
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function closeSession() {
    if (!open) return;
    setBusy(true);
    try {
      const result = await sheetFetch<{ session: number; characters: number }>(`/api/play-groups/${playGroupId}/campaigns/${open.id}/close-session`, {
        method: "POST",
        json: { ...(session.xp ? { xp: Number(session.xp) } : {}), ...(session.label.trim() ? { label: session.label.trim() } : {}) },
      });
      toast.success(t("sessionClosed", { session: result.session, count: result.characters }));
      setClosing(false);
      setSession({ xp: "", label: "" });
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(status: "active" | "ended") {
    if (!open) return;
    try {
      await sheetFetch(`/api/play-groups/${playGroupId}/campaigns/${open.id}`, { method: "PUT", json: { status } });
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/characters">
              <ScrollText /> {t("myCharacters")}
            </Link>
          </Button>
          <Button onClick={() => setCreating(true)}>
            <Plus /> {t("newCampaign")}
          </Button>
        </div>
      </div>

      {campaigns.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <p className="font-medium">{t("noCampaign")}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t("noCampaignHelp")}</p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {campaigns.map((campaign) => (
              <Link
                key={campaign.id}
                href={`/play-groups/${playGroupId}?view=characters&campaign=${campaign.id}`}
                className={cn("rounded-lg border px-3 py-1.5 text-sm", campaign.id === openId ? "border-primary bg-primary/10" : "text-muted-foreground hover:text-foreground", campaign.status === "ended" && "opacity-70")}
              >
                {campaign.name}
                {campaign.status === "ended" && <span className="ml-1 text-xs">({t("ended")})</span>}
              </Link>
            ))}
          </div>
          {open && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">{open.name}</h2>
                {open.gameName && <Badge variant="outline">{open.gameName}</Badge>}
                <Badge variant="secondary">{t("gm", { name: open.gmName ?? "?" })}</Badge>
                <Badge variant="outline">{t("sessions", { count: open.sessionCount })}</Badge>
                <div className="ml-auto flex flex-wrap gap-2">
                  {isGm && open.status === "active" && (
                    <Button size="sm" onClick={() => setClosing(true)}>
                      <Flag /> {t("closeSession")}
                    </Button>
                  )}
                  {(isGm || canManage) && (
                    <Button size="sm" variant="ghost" onClick={() => setStatus(open.status === "active" ? "ended" : "active")}>
                      {open.status === "active" ? t("end") : t("reopen")}
                    </Button>
                  )}
                </div>
              </div>
              <NextSessionCard key={open.id} campaign={open} canManage={isGm || canManage} isGm={isGm} onCloseSession={() => setClosing(true)} />
              <div role="tablist" aria-label={open.name} className="flex gap-1 border-b">
                {(["table", "journal"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={pane === value}
                    onClick={() => setPane(value)}
                    className={cn("-mb-px min-h-10 border-b-2 px-3 text-sm", pane === value ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
                  >
                    {value === "table" ? t("tableTab") : tj("groupTab")}
                  </button>
                ))}
              </div>
              {pane === "journal" ? (
                <>
                  <p className="text-xs text-muted-foreground">{tj("groupHint")}</p>
                  <JournalProvider key={open.id} campaignId={open.id}>
                    <JournalView />
                  </JournalProvider>
                </>
              ) : (
                <>
                  {table.length === 0 ? (
                    <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{t("emptyTable")}</p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {table.map((entry) => (
                        <TableCard key={entry.summary.id} entry={entry} />
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">{isGm ? t("gmHelp") : t("playerHelp")}</p>
                </>
              )}
            </section>
          )}
        </>
      )}

      {outside.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">{t("others")}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {outside.map((character) => (
              <CharacterCard key={character.id} character={character} href={`/characters/${character.id}`} />
            ))}
          </div>
        </section>
      )}

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("newCampaign")}</DialogTitle>
            <DialogDescription>{t("newCampaignHelp")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input aria-label={t("campaignName")} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={t("campaignName")} maxLength={80} />
            <select value={form.gameId} onChange={(event) => setForm({ ...form, gameId: event.target.value })} className="h-9 w-full rounded-md border bg-background px-2 text-sm" aria-label={t("game")}>
              <option value="">{t("noGame")}</option>
              {games.map((game) => (
                <option key={game.id} value={game.id}>
                  {game.name}
                </option>
              ))}
            </select>
            <select value={form.gmUserId} onChange={(event) => setForm({ ...form, gmUserId: event.target.value })} className="h-9 w-full rounded-md border bg-background px-2 text-sm" aria-label={t("gmLabel")}>
              {members.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {t("gm", { name: member.name })}
                </option>
              ))}
            </select>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreating(false)}>
              {t("cancel")}
            </Button>
            <Button disabled={busy || !form.name.trim()} onClick={createCampaign}>
              {busy && <Loader2 className="animate-spin" />} {t("create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={closing} onOpenChange={setClosing}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("closeSession")}</DialogTitle>
            <DialogDescription>{t("closeSessionHelp", { count: table.length })}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input aria-label={t("sessionLabel", { session: (open?.sessionCount ?? 0) + 1 })} value={session.label} onChange={(event) => setSession({ ...session, label: event.target.value })} placeholder={t("sessionLabel", { session: (open?.sessionCount ?? 0) + 1 })} maxLength={80} />
            <Input aria-label={t("xp")} type="number" min={0} value={session.xp} onChange={(event) => setSession({ ...session, xp: event.target.value })} placeholder={t("xp")} />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setClosing(false)}>
              {t("cancel")}
            </Button>
            <Button disabled={busy} onClick={closeSession}>
              {busy && <Loader2 className="animate-spin" />} {t("confirmClose")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
