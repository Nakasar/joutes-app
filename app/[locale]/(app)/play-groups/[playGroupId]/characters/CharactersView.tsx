import { getLocale } from "next-intl/server";
import { listCampaigns, withSessionFor } from "@/lib/db/campaigns";
import { listCampaignCharacters, listGroupCharacters } from "@/lib/db/characters";
import { readAllGames } from "@/lib/db/games-cached";
import { toTableCharacter, type TableCharacter } from "@/lib/campaigns/table";
import { readGroupMembers, requirePlayGroupMember } from "../group-data";
import CampaignsClient from "./CampaignsClient";

/**
 * Les personnages du groupe (`?view=characters`) : ses campagnes, et pour la
 * campagne ouverte (`?campaign=`), la tablée — chaque fiche avec les champs
 * marqués « tablée » (PV, états, ressources). Le MJ y clôt une séance.
 */
export default async function CharactersView({ playGroupId, campaignId }: { playGroupId: string; campaignId?: string }) {
  const viewer = await requirePlayGroupMember(playGroupId);
  const locale = await getLocale();
  const [campaigns, characters, members, games] = await Promise.all([
    listCampaigns(playGroupId).then((list) => withSessionFor(list, viewer.userId!)),
    listGroupCharacters(playGroupId, viewer.userId!, locale),
    readGroupMembers(playGroupId),
    readAllGames(),
  ]);
  const open = campaigns.find((campaign) => campaign.id === campaignId) ?? campaigns.find((campaign) => campaign.status === "active") ?? campaigns[0];
  const table: TableCharacter[] = open ? (await listCampaignCharacters(open.id, viewer.userId!, locale)).map(toTableCharacter) : [];
  return (
    <CampaignsClient
      playGroupId={playGroupId}
      userId={viewer.userId!}
      canManage={viewer.canManage}
      campaigns={campaigns}
      openId={open?.id ?? null}
      table={table}
      characters={characters}
      members={members.map((member) => ({ userId: member.userId, name: member.displayName }))}
      games={games.filter((game) => game.type === "RolePlaying").map((game) => ({ id: game.id, name: game.name }))}
    />
  );
}
