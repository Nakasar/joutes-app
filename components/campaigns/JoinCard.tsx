"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { sheetFetch } from "@/components/characters/api";
import { UserAvatar } from "@/components/campaigns/UserAvatar";
import { CharacterChoice, type CharacterPick } from "@/components/campaigns/CharacterChoice";
import type { MyCampaignInvitation } from "@/lib/types/Character";

/**
 * L'invitation à une campagne entre amis, reçue (`invitation`) ou ouverte par
 * un lien (`token`) : qui, quoi, avec qui, et la fiche à amener.
 */
export function JoinCard({
  campaign,
  invitation,
  token,
}: {
  campaign: MyCampaignInvitation["campaign"];
  invitation?: Pick<MyCampaignInvitation, "invitedByName" | "message">;
  token?: string;
}) {
  const t = useTranslations("Campaigns.join");
  const router = useRouter();
  const [pick, setPick] = useState<CharacterPick>("later");
  const [busy, setBusy] = useState<"join" | "decline" | null>(null);
  const others = campaign.players.filter((player) => player.name !== campaign.gmName);

  async function join() {
    setBusy("join");
    try {
      const characterId = pick !== "new" && pick !== "later" ? pick : undefined;
      const result = await sheetFetch<{ attached?: boolean }>(token ? `/api/campaigns/join/${token}` : `/api/campaigns/${campaign.id}/respond`, {
        method: "POST",
        json: { accept: true, ...(characterId ? { characterId } : {}) },
      });
      if (characterId && !result.attached) toast.warning(t("notAttached"));
      if (pick === "new") {
        router.push(campaign.gameSlug ? `/games/${campaign.gameSlug}/characters?new=1&campaign=${campaign.id}` : `/characters?new=1&campaign=${campaign.id}`);
      } else {
        router.push(`/campaigns/${campaign.id}`);
        router.refresh();
      }
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(null);
    }
  }

  async function decline() {
    setBusy("decline");
    try {
      await sheetFetch(`/api/campaigns/${campaign.id}/respond`, { method: "POST", json: { accept: false } });
      router.push("/campaigns");
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5 rounded-2xl border bg-card p-5 sm:p-7">
      <div className="flex items-center gap-4">
        <UserAvatar name={invitation?.invitedByName || campaign.gmName} size="lg" />
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{t("invites", { name: invitation?.invitedByName || campaign.gmName })}</p>
          <h1 className="text-2xl font-bold">{campaign.name}</h1>
          <p className="text-sm text-muted-foreground">{[campaign.gameName, t("gm", { name: campaign.gmName })].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span className="flex -space-x-2">
          {campaign.players.slice(0, 6).map((player, index) => (
            <UserAvatar key={`${player.name}-${index}`} name={player.name} src={player.avatar} size="sm" />
          ))}
        </span>
        {others.length > 0 ? t("with", { names: others.map((player) => player.name).join(", ") }) : null}
        {campaign.sessionCount > 0 && <span>· {t("sessions", { count: campaign.sessionCount })}</span>}
      </div>
      {invitation?.message && (
        <blockquote className="rounded-xl border bg-background/50 px-4 py-3 text-sm">
          « {invitation.message} » <span className="text-muted-foreground">— {invitation.invitedByName}</span>
        </blockquote>
      )}
      <div className="space-y-2">
        <h2 className="font-semibold">
          {t("character")} <span className="font-normal text-muted-foreground">{t("characterOptional")}</span>
        </h2>
        <CharacterChoice gameId={campaign.gameId} gameName={campaign.gameName} campaignId={campaign.id} value={pick} onChange={setPick} />
        <p className="text-xs text-muted-foreground">{t("privacy")}</p>
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
        {!token && (
          <Button variant="outline" disabled={busy !== null} onClick={decline}>
            {busy === "decline" && <Loader2 className="animate-spin" />} {t("decline")}
          </Button>
        )}
        <Button disabled={busy !== null} onClick={join}>
          {busy === "join" && <Loader2 className="animate-spin" />} {t("join")}
        </Button>
      </div>
    </div>
  );
}
