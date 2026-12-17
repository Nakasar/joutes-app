"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Home, Plus, ScrollText, UsersRound } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { campaignHref } from "@/lib/campaigns/table";
import { sheetFetch } from "@/components/characters/api";
import { UserAvatar } from "@/components/campaigns/UserAvatar";
import { NewCampaignDialog } from "@/components/campaigns/NewCampaignDialog";
import type { Campaign, MyCampaignInvitation } from "@/lib/types/Character";

type Listed = Campaign & { playGroupName: string };

function CampaignTile({ campaign, userId }: { campaign: Listed; userId: string }) {
  const t = useTranslations("Campaigns");
  const isGm = campaign.gmUserId === userId;
  const players = campaign.members ?? [];
  return (
    <Link href={campaignHref(campaign)} className={cn("flex h-full flex-col gap-2.5 rounded-xl border bg-card p-4 transition hover:border-primary/50", campaign.status === "ended" && "opacity-70")}>
      <div className="flex items-start justify-between gap-2">
        <span className="font-semibold">{campaign.name}</span>
        <Badge variant={isGm ? "default" : "secondary"}>{campaign.status === "ended" ? t("ended") : isGm ? t("gm") : t("player")}</Badge>
      </div>
      <span className="text-sm text-muted-foreground">
        {[campaign.gameName, campaign.playGroupName, !isGm && campaign.gmName ? t("gmName", { name: campaign.gmName }) : null].filter(Boolean).join(" · ")}
      </span>
      {players.length > 0 && (
        <span className="flex items-center gap-2">
          <span className="flex -space-x-2">
            {players.slice(0, 5).map((member) => (
              <UserAvatar key={member.userId} name={member.name} src={member.avatar} size="sm" />
            ))}
          </span>
          <span className="text-xs text-muted-foreground">{t("playersCount", { count: players.length - 1 })}</span>
        </span>
      )}
      <span className="mt-auto flex flex-wrap gap-1.5">
        <Badge variant="outline">{t("sessions", { count: campaign.sessionCount })}</Badge>
        {campaign.product && <Badge variant="outline">{campaign.product.name}</Badge>}
      </span>
    </Link>
  );
}

/** Mes campagnes : invitations reçues, campagnes entre amis, campagnes de mes groupes. */
export default function CampaignsHome({
  userId,
  campaigns,
  invitations,
  games,
  groups,
  maxPlayers,
  openNew,
  defaultGameId,
}: {
  userId: string;
  campaigns: Listed[];
  invitations: MyCampaignInvitation[];
  games: { id: string; name: string }[];
  groups: { id: string; name: string }[];
  maxPlayers: number;
  openNew: boolean;
  defaultGameId?: string;
}) {
  const t = useTranslations("Campaigns");
  const router = useRouter();
  const [creating, setCreating] = useState(openNew);
  const friends = campaigns.filter((campaign) => campaign.friends);
  const inGroups = campaigns.filter((campaign) => !campaign.friends);

  async function decline(invitation: MyCampaignInvitation) {
    try {
      await sheetFetch(`/api/campaigns/${invitation.campaign.id}/respond`, { method: "POST", json: { accept: false } });
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/characters">
              <ScrollText /> {t("myCharacters")}
            </Link>
          </Button>
          <Button onClick={() => setCreating(true)}>
            <Plus /> {t("new")}
          </Button>
        </div>
      </div>

      {invitations.length > 0 && (
        <ul className="space-y-2" aria-label={t("invitations")}>
          {invitations.map((invitation) => (
            <li key={invitation.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/60 bg-primary/5 p-3">
              <UserAvatar name={invitation.invitedByName} size="md" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t("invitedBy", { name: invitation.invitedByName, campaign: invitation.campaign.name })}</p>
                <p className="text-xs text-muted-foreground">
                  {[invitation.campaign.gameName, t("playersCount", { count: Math.max(0, invitation.campaign.players.length - 1) })].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => decline(invitation)}>
                  {t("decline")}
                </Button>
                <Button size="sm" asChild>
                  <Link href={`/campaigns/${invitation.campaign.id}`}>{t("seeInvitation")}</Link>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <UsersRound className="size-5 text-primary" aria-hidden /> {t("friendsTitle")}
        </h2>
        {friends.length === 0 ? (
          <div className="rounded-xl border border-dashed p-6 text-center">
            <p className="font-medium">{t("friendsEmpty")}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t("friendsEmptyHelp")}</p>
            <Button className="mt-3" onClick={() => setCreating(true)}>
              <Plus /> {t("newFriends")}
            </Button>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {friends.map((campaign) => (
              <li key={campaign.id}>
                <CampaignTile campaign={campaign} userId={userId} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {inGroups.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Home className="size-5 text-primary" aria-hidden /> {t("groupsTitle")}
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {inGroups.map((campaign) => (
              <li key={campaign.id}>
                <CampaignTile campaign={campaign} userId={userId} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <NewCampaignDialog open={creating} onOpenChange={setCreating} games={games} groups={groups} defaultGameId={defaultGameId} maxPlayers={maxPlayers} />
    </div>
  );
}
