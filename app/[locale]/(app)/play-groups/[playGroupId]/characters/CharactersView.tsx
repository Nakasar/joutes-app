import { getLocale } from "next-intl/server";
import { listCampaigns } from "@/lib/db/campaigns";
import { listCampaignCharacters, listGroupCharacters } from "@/lib/db/characters";
import { readAllGames } from "@/lib/db/games-cached";
import { computeSheet, displayValue, fieldsShownIn } from "@/lib/sheets/compute";
import { readGroupMembers, requirePlayGroupMember } from "../group-data";
import CampaignsClient, { type TableCharacter } from "./CampaignsClient";

/**
 * Les personnages du groupe (`?view=characters`) : ses campagnes, et pour la
 * campagne ouverte (`?campaign=`), la tablée — chaque fiche avec les champs
 * marqués « tablée » (PV, états, ressources). Le MJ y clôt une séance.
 */
export default async function CharactersView({ playGroupId, campaignId }: { playGroupId: string; campaignId?: string }) {
  const viewer = await requirePlayGroupMember(playGroupId);
  const locale = await getLocale();
  const [campaigns, characters, members, games] = await Promise.all([
    listCampaigns(playGroupId),
    listGroupCharacters(playGroupId, viewer.userId!, locale),
    readGroupMembers(playGroupId),
    readAllGames(),
  ]);
  const open = campaigns.find((campaign) => campaign.id === campaignId) ?? campaigns.find((campaign) => campaign.status === "active") ?? campaigns[0];
  const table: TableCharacter[] = open
    ? (await listCampaignCharacters(open.id, viewer.userId!, locale)).map(({ character, body, ...summary }) => {
        if (!body) return { summary, fields: [] };
        const computed = computeSheet(body, character.values, character.overrides, character.extraFields);
        const fields = fieldsShownIn(body, "table", character.extraFields)
          .slice(0, 8)
          .map((field) => {
            if (field.type === "gauge") {
              const gauge = computed.gauge(field.key);
              return { key: field.key, label: field.label, kind: "gauge" as const, current: gauge.current, max: gauge.max, temp: gauge.temp, inverted: Boolean(field.inverted), color: field.color };
            }
            if (field.type === "dots") {
              const dots = computed.dots(field.key);
              return { key: field.key, label: field.label, kind: "dots" as const, current: dots.checked, max: dots.max, color: field.color };
            }
            const text = field.type === "checkbox" ? (character.values[field.key] === true ? "✓" : "") : displayValue(computed, field, character.values);
            return { key: field.key, label: field.label, kind: "text" as const, text };
          });
        return { summary, fields };
      })
    : [];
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
