import { batchOk } from "@/lib/api/cron-outcome";
import {NextResponse} from 'next/server';
import db from "@/lib/mongodb";
import {REST} from "@discordjs/rest";
import {ButtonStyle, Routes} from "discord-api-types/v10";
import {DiscordBoard} from "@/app/discord/route";
import {getEventsByLairIds} from "@/lib/db/events";
import {DateTime} from "luxon";
import {ActionRowBuilder, ButtonBuilder, EmbedBuilder} from "@discordjs/builders";
import {DiscordEmojis} from "@/app/discord/utils";
import { cronRoute } from "@/lib/api/cron-route";

const rest = new REST({version: "10"}).setToken(
  process.env.DISCORD_TOKEN ?? "",
);

export const GET = cronRoute("update-discord-boards", async () => {
  try {
    const boardsToUpdateCursor = db.collection<DiscordBoard>('discord-boards').find({});

    let updated = 0;
    let failed = 0;
    while (await boardsToUpdateCursor.hasNext()) {
      const board = await boardsToUpdateCursor.next();
      if (board && board.lairs.length > 0 && board.games.length > 0) {
        console.log(`Updating board ${board.messageId}`);

        const currentDate = DateTime.utc();

        const events = await getEventsByLairIds(board.lairs.map(id => id.toString()), {
          gameIds: board.games.map(id => id.toString()),
          afterDate: currentDate.toISO(),
          beforeDate: currentDate.plus({ weeks: 2 }).toISO(),
        });

        await rest.patch(Routes.channelMessage(
          board.channelId,
          board.messageId,
        ), {
          body: {
            embeds: [
              new EmbedBuilder()
                .setTitle(`Events`)
                .setDescription(`Voici les évènements à venir :\n\n${events.length > 0 ? events.map(e => `-${e.game?.slug ? ` <:${e.game.slug}:${DiscordEmojis[e.game.slug] ?? ''}>` : ''} [${e.name}](https://joutes.app/events/${e.id}) le ${DateTime.fromISO(e.startDateTime, {
                  zone: 'Europe/Paris',
                  locale: 'fr'
                }).toLocaleString(DateTime.DATETIME_MED)} à ${e.lair?.name ?? 'Lieu Inconnu'}`).join('\n') : 'Aucun évènement à venir.'}`)
                .setFooter({
                  text: `Updated: ${currentDate.setZone('Europe/Paris').toLocaleString(DateTime.DATETIME_MED, { locale: 'fr' })}`,
                }),
            ],
            content: null,
            components: [
              new ButtonBuilder()
                .setLabel("Actualiser")
                .setCustomId(`refresh-events-board-${board._id.toString()}`)
                .setStyle(ButtonStyle.Primary),
              new ActionRowBuilder<ButtonBuilder>().addComponents(
                new ButtonBuilder()
                  .setLabel("Modifier")
                  .setCustomId(`modify-events-board-${board._id.toString()}`)
                  .setStyle(ButtonStyle.Secondary),
              ),
            ]
          },
        }).then(() => { updated += 1; }).catch(err => {
          failed += 1;
          console.warn('Failed to update board message (might have been deleted)');
          console.warn(err);
        });
      }
    }

    return NextResponse.json({
      ok: batchOk({ done: updated, failed }),
      updated,
      failed,
    });
  } catch (error) {
    console.error('Erreur lors de la mise à jour des boards discord:', error);
    return NextResponse.json({
      ok: false,
      error: 'Erreur lors de la mise à jour des boards discord.'
    }, {status: 500});
  }
});
