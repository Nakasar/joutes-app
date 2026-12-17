"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { sheetFetch } from "@/components/characters/api";
import { InvitePicker, useRefusedLine, type Invitee } from "@/components/campaigns/InvitePicker";
import type { Campaign, CampaignInvitation } from "@/lib/types/Character";

type Created = { campaign: Campaign; invited: CampaignInvitation[]; refused: { identifier: string; reason: string }[] };

/**
 * Nouvelle campagne : entre amis (sans groupe, on invite tout de suite), ou
 * dans un groupe de jeu (la création reste dans le groupe, onglet Personnages).
 */
export function NewCampaignDialog({
  open,
  onOpenChange,
  games,
  groups,
  defaultGameId,
  maxPlayers,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  games: { id: string; name: string }[];
  groups: { id: string; name: string }[];
  defaultGameId?: string;
  maxPlayers: number;
}) {
  const t = useTranslations("Campaigns.create");
  const router = useRouter();
  const [where, setWhere] = useState<"friends" | "group">("friends");
  const [groupId, setGroupId] = useState(groups[0]?.id ?? "");
  const [name, setName] = useState("");
  const [gameId, setGameId] = useState(defaultGameId ?? "");
  const [invitees, setInvitees] = useState<Invitee[]>([]);
  const refusedLine = useRefusedLine(invitees);
  const [message, setMessage] = useState("");
  const [link, setLink] = useState(true);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (where === "group") {
      router.push(`/play-groups/${groupId}?view=characters`);
      return;
    }
    setBusy(true);
    try {
      const created = await sheetFetch<Created>("/api/campaigns", {
        method: "POST",
        json: {
          name,
          ...(gameId ? { gameId } : {}),
          invitees: invitees.map((item) => item.key),
          ...(message.trim() ? { message: message.trim() } : {}),
          link,
        },
      });
      for (const refused of created.refused) toast.warning(refusedLine(refused));
      if (created.invited.length) toast.success(t("invited", { count: created.invited.length }));
      onOpenChange(false);
      router.push(`/campaigns/${created.campaign.id}`);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("help")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div role="radiogroup" aria-label={t("where")} className="grid gap-2 sm:grid-cols-2">
            {(["friends", "group"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={where === value}
                onClick={() => setWhere(value)}
                disabled={value === "group" && groups.length === 0}
                className={cn("rounded-xl border p-3 text-left transition disabled:opacity-50", where === value ? "border-primary bg-primary/10" : "hover:border-primary/40")}
              >
                <span className="block font-semibold">{t(`${value}.title`)}</span>
                <span className="block text-xs text-muted-foreground">{t(`${value}.help`)}</span>
              </button>
            ))}
          </div>

          {where === "group" ? (
            <div className="space-y-1.5">
              <Label htmlFor="new-campaign-group">{t("groupLabel")}</Label>
              <select id="new-campaign-group" value={groupId} onChange={(event) => setGroupId(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">{t("groupHelp")}</p>
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-[1.3fr_1fr]">
                <div className="space-y-1.5">
                  <Label htmlFor="new-campaign-name">{t("name")}</Label>
                  <Input id="new-campaign-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-campaign-game">{t("game")}</Label>
                  <select id="new-campaign-game" value={gameId} onChange={(event) => setGameId(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                    <option value="">{t("noGame")}</option>
                    {games.map((game) => (
                      <option key={game.id} value={game.id}>
                        {game.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>{t("invite", { max: maxPlayers })}</Label>
                <InvitePicker value={invitees} onChange={setInvitees} max={maxPlayers} />
              </div>
              {invitees.length > 0 && (
                <div className="space-y-1.5">
                  <Label htmlFor="new-campaign-message">{t("message")}</Label>
                  <Textarea id="new-campaign-message" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={300} rows={2} />
                </div>
              )}
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={link} onChange={(event) => setLink(event.target.checked)} className="mt-0.5 size-4 accent-primary" />
                {t("link")}
              </label>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button disabled={busy || (where === "friends" ? !name.trim() : !groupId)} onClick={submit}>
            {busy && <Loader2 className="animate-spin" />}
            {where === "group" ? t("openGroup") : invitees.length ? t("createAndInvite", { count: invitees.length }) : t("create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
