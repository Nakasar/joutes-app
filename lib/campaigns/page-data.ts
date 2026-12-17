import 'server-only';

import { campaignPlayerLimit, getCampaignInviteLink, getMyCampaignInvitation, listCampaignInvitations, memberCampaign, seatsTaken, withSessionFor } from "@/lib/db/campaigns";
import { listCampaignCharacters } from "@/lib/db/characters";
import { toTableCharacter, type TableCharacter } from "@/lib/campaigns/table";
import type { Campaign, CampaignInvitation, CampaignRole, MyCampaignInvitation } from "@/lib/types/Character";

export type CampaignPageData =
  | {
      kind: "member";
      campaign: Campaign;
      role: CampaignRole;
      table: TableCharacter[];
      invitations: CampaignInvitation[];
      /** Le lien d'invitation, pour qui peut inviter. */
      link: { token: string; expiresAt: string; uses: number } | null;
      /** Places prises (joueurs sans le MJ + invitations en attente) et permises. */
      seats: { taken: number; limit: number } | null;
    }
  | { kind: "invited"; invitation: MyCampaignInvitation };

/**
 * Ce que voit un joueur sur la page d'une campagne : la tablée, les
 * invitations et le lien s'il en est ; s'il n'en est pas mais qu'une
 * invitation l'attend, cette invitation. `null` sinon (pas de fuite).
 */
export async function loadCampaignPage(id: string, userId: string, locale?: string): Promise<CampaignPageData | null> {
  const found = await memberCampaign(id, userId);
  if (!found) {
    const invitation = await getMyCampaignInvitation(id, userId);
    return invitation ? { kind: "invited", invitation } : null;
  }
  const { campaign, role } = found;
  const table = (await listCampaignCharacters(campaign.id, userId, locale)).map(toTableCharacter);
  if (!campaign.friends) {
    const [visible] = await withSessionFor([campaign], userId);
    return { kind: "member", campaign: visible, role, table, invitations: [], link: null, seats: null };
  }
  const [invitations, link, limit, taken] = await Promise.all([
    listCampaignInvitations(campaign.id, userId),
    getCampaignInviteLink(campaign.id, userId),
    campaignPlayerLimit(campaign.gmUserId),
    seatsTaken(campaign),
  ]);
  return { kind: "member", campaign, role, table, invitations, link, seats: { taken, limit } };
}

/** La campagne d'un lien, montrée avant d'entrer : rien de plus que son invitation. */
export function previewOf(campaign: Campaign): MyCampaignInvitation["campaign"] {
  return {
    id: campaign.id,
    name: campaign.name,
    ...(campaign.gameId ? { gameId: campaign.gameId, gameName: campaign.gameName, gameSlug: campaign.gameSlug } : {}),
    gmName: campaign.gmName ?? "",
    sessionCount: campaign.sessionCount,
    players: (campaign.members ?? []).map((member) => ({ name: member.name, ...(member.avatar ? { avatar: member.avatar } : {}) })),
  };
}

