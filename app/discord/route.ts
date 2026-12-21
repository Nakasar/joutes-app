import {getUserById} from "@/lib/db/users";
import {canSeeLair} from "@/lib/lairs/can-see";
import {REST, type RawFile} from "@discordjs/rest";
import {
  APIApplicationCommandAutocompleteInteraction,
  APIApplicationCommandInteraction,
  APIChatInputApplicationCommandInteraction,
  APIContextMenuInteraction,
  APIMessage,
  APIMessageApplicationCommandInteractionDataResolved,
  APIMessageComponentButtonInteraction,
  APIMessageComponentInteraction,
  APIModalSubmitInteraction, APIModalSubmitStringSelectComponent, APIModalSubmitTextInputComponent,
  ApplicationCommandType,
  ButtonStyle,
  ComponentType,
  InteractionResponseType,
  InteractionType,
  Routes,
  TextInputStyle
} from "discord-api-types/v10";
import {verify} from "discord-verify/node";
import {NextResponse} from "next/server";
import crypto from "node:crypto";
import db from "@/lib/mongodb";
import {BoosterCard} from "@/lib/types/booster";
import {
  ActionRowBuilder,
  ButtonBuilder,
  EmbedBuilder,
  LabelBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder
} from "@discordjs/builders";
import {getErratasByCardId} from "@/lib/db/erratas";
import {answerFromDiscord} from "@/lib/daily-quiz/delivery";
import {DISCORD_ANSWER_PREFIX} from "@/lib/daily-quiz/discord";
import {Game} from "@/lib/types/Game";
import {
  addParticipantToEvent,
  EventDocument,
  getEventById,
  getEventsByLairIds,
  removeParticipantFromEvent
} from "@/lib/db/events";
import {DateTime} from "luxon";
import {ObjectId} from "mongodb";
import {RegistrationStatus} from "@/lib/types/Event";
import {canJoinDirectly} from "@/lib/events/waitlist";
import {findUserIdByDiscordId} from "@/lib/db/discord-notifications";
import {disableDiscordDm, discordOptInErrorMessage, enableDiscordDm} from "@/lib/notifications/discord-optin";
import {joutesBaseUrl} from "@/lib/notifications/discord-message";
import {advanceEventWaitlist} from "@/lib/events/waitlist-service";
import {
  makeEventDiscordInfoMessage,
  makeEventsBoardDiscordMessages
} from "@/lib/discord/utils";
import {GameDocument, getGameBySlugOrId} from "@/lib/db/games";
import {
  DeckList,
  DeckListCard,
  getDeckFromPiltover,
  getDeckFromPiltoverCode,
  validateDeckList
} from "@/app/[locale]/(app)/games/riftbound/deck-checker/action";
import {parseDeckList, serializeDeckList} from "@/app/[locale]/(app)/games/riftbound/deck-checker/utils";
import {getLairById, LairDocument} from "@/lib/db/lairs";
import {DiscordEmojis} from "@/app/discord/utils";
import {renderPosterImage} from "@/lib/posters/image";
import {listAccountPosters, resolveAccountPoster} from "@/lib/posters/library";
import {
  formatPosterRef,
  matchPosterChoices,
  type PosterChoice,
  type PosterRefKind
} from "@/lib/posters/references";
import {POSTER_BOT_LOCALE, posterStrings, posterVenueStrings} from "@/lib/posters/strings";
import {inspect} from "node:util";

const agentId = "yGypfIpDEb";
const aiAllowedDiscordIds = JSON.parse(
  process.env.AI_ALLOWED_DISCORD_IDS ?? "[]",
) as string[];

const rest = new REST({version: "10"}).setToken(
  process.env.DISCORD_TOKEN ?? "",
);

export type DiscordBoard = {
  channelId: string;
  messageId: string;
  creatorDiscordId: string;
  lairs: ObjectId[];
  games: ObjectId[];
};

export async function POST(req: Request) {
  // Le corps est lu brut : la signature porte sur les octets reçus. Le
  // re-sérialiser avant de vérifier ne tenait que tant que `JSON.stringify`
  // rendait exactement ce que Discord avait écrit.
  const rawBody = await req.text();

  const signature = req.headers.get("x-signature-ed25519");
  const timestamp = req.headers.get("x-signature-timestamp");

  const isValid = await verify(
    rawBody,
    signature,
    timestamp,
    process.env.DISCORD_PUBLIC_KEY ?? "",
    crypto.webcrypto.subtle,
  );

  if (!isValid) {
    console.warn("Invalid request signature");
    return NextResponse.json({success: false}, {status: 403});
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({success: false}, {status: 400});
  }

  try {
    if (body.type === 1) {
      return NextResponse.json({type: 1});
    } else if (body.type === InteractionType.ApplicationCommand) {
      return handleApplicationCommand(
        body as APIChatInputApplicationCommandInteraction,
      );
    } else if (body.type === InteractionType.MessageComponent) {
      return handleComponentInteraction(
        body as APIMessageComponentInteraction,
      );
    } else if (body.type === InteractionType.ModalSubmit) {
      return handleModalSubmitInteraction(body as APIModalSubmitInteraction)
    } else if (body.type === InteractionType.ApplicationCommandAutocomplete) {
      // L'autocomplétion répond dans la réponse HTTP elle-même, et non par un
      // appel à l'API : Discord ferme la fenêtre au bout de trois secondes, et
      // un aller-retour de plus se voit à la frappe.
      return handleAutocompleteInteraction(
        body as APIApplicationCommandAutocompleteInteraction,
      );
    }
  } catch (error) {
    console.error(inspect(error, false, 20));
  }


  return NextResponse.json({success: true}, {status: 200});
}

async function handleModalSubmitInteraction(interaction: APIModalSubmitInteraction) {
  if (interaction.data.custom_id.startsWith('modify-events-board-')) {
    return handleModifyEventBoardModalSubmit(interaction);
  }

  await rest.post(
    Routes.interactionCallback(interaction.id, interaction.token),
    {
      body: {
        type: 4,
        data: {
          content: "Commande inconnue.",
          flags: 64, // Ephemeral
        },
      },
    },
  );
  return NextResponse.json({success: true}, {status: 200});
}

/**
 * Le lieu d'un tableau, si la personne qui le demande a le droit de le voir : un
 * tableau publie tout l'agenda du lieu dans un salon.
 */
async function readBoardLair(lairId: string, discordUserId: string | undefined) {
  const lair = await getLairById(lairId);
  if (!lair?.isPrivate) return lair;
  const userId = await findLinkedJoutesUserId(discordUserId);
  return canSeeLair(lair, userId ? await getUserById(userId.toString()) : null) ? lair : null;
}

async function handleModifyEventBoardModalSubmit(interaction: APIModalSubmitInteraction) {
  const discordUserId = interaction.user?.id || interaction.member?.user?.id;
  const boardId = interaction.data.custom_id.split('modify-events-board-')[1];

  const board = await db.collection<DiscordBoard>('discord-boards').findOne({
    _id: new ObjectId(boardId),
    creatorDiscordId: discordUserId,
  });

  if (!board) {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Commande inconnue.",
            flags: 64, // Ephemeral
          },
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  const gamesSelected = (interaction.data.components.find(c => c.type === ComponentType.Label && c.component.type === ComponentType.StringSelect && c.component.custom_id === 'games') as {
    component: APIModalSubmitStringSelectComponent
  } | undefined)?.component.values ?? [];
  const games = gamesSelected.length > 0 ? await db.collection<GameDocument>('games').find({
    slug: {$in: gamesSelected},
  }, {projection: {_id: 1, slug: 1, name: 1}}).toArray() : [];

  const lairsSelected = (interaction.data.components.find(c => c.type === ComponentType.Label && c.component.type === ComponentType.StringSelect && c.component.custom_id === 'lairs') as {
    component: APIModalSubmitStringSelectComponent
  } | undefined)?.component.values ?? [];
  const lairs = lairsSelected.map(id => new ObjectId(id));

  const lairToAdd = (interaction.data.components.find(c => c.type === ComponentType.Label && c.component.type === ComponentType.TextInput && c.component.custom_id === 'addLair') as {
    component: APIModalSubmitTextInputComponent
  } | undefined)?.component.value;
  if (lairToAdd) {
    const lairUrl = new URL(lairToAdd);
    const lairId = lairUrl.pathname.split('/lairs/').pop();
    if (!lairId) {
      await rest.patch(
        Routes.webhookMessage(
          interaction.application_id,
          interaction.token,
          "@original",
        ),
        {
          body: {
            content: "Précisez une URL d'un lieu à suivre en premier sur ce tableau.\nRendez-vous sur [Joutes](https://joutes.app/lairs) pour découvrir des lieux.",
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }

    const lair = await readBoardLair(lairId, discordUserId);
    if (!lair) {
      await rest.patch(
        Routes.webhookMessage(
          interaction.application_id,
          interaction.token,
          "@original",
        ),
        {
          body: {
            content: "Précisez une URL d'un lieu à suivre en premier sur ce tableau.\nRendez-vous sur [Joutes](https://joutes.app/lairs) pour découvrir des lieux.",
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }

    lairs.push(new ObjectId(lair.id));
  }

  await db.collection('discord-boards').updateOne({
    _id: board._id,
  }, {
    $set: {
      games: games.map(g => g._id),
      lairs,
    },
  });

  // update the board content
  const currentDate = DateTime.utc();

  const events = await getEventsByLairIds(lairs.map(id => id.toString()), {
    gameIds: games.map(g => g._id.toString()),
    afterDate: currentDate.toISO(),
    beforeDate: currentDate.plus({weeks: 2}).toISO(),
  });

  try {
    const messages = makeEventsBoardDiscordMessages(board._id.toString(), currentDate, events);
    for (const [idx, message] of messages.entries()) {
      if (idx === 0) {
        await rest.patch(
          Routes.webhookMessage(
            interaction.application_id,
            interaction.token,
            "@original",
          ),
          {
            body: messages[0],
          }
        );
      } else {
        await rest.post(Routes.webhook(interaction.application_id, interaction.token),
          {
            body: message
          });
      }
    }
  } catch (err) {
    console.warn('Failed to update original message.');
    console.warn(err);
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Les paramètres du tableau ont été modifié, mais impossible de modifier le message du tableau (probablement un problème de permissions ou le message originel a été supprimé). Actualisez manuellement le tableau.",
            flags: 64, // Ephemeral
          },
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  await rest.post(
    Routes.interactionCallback(interaction.id, interaction.token),
    {
      body: {
        type: 4,
        data: {
          content: "Tableau mis à jour.",
          flags: 64, // Ephemeral
        },
      },
    },
  );
  return NextResponse.json({success: true}, {status: 200});
}

async function handleComponentInteraction(
  body: APIMessageComponentInteraction,
) {
  switch (body.data.component_type) {
    case ComponentType.Button:
      return handleComponentButtonInteraction(body as APIMessageComponentButtonInteraction);
    default:
      await rest.post(
        Routes.interactionCallback(body.id, body.token),
        {
          body: {
            type: 4,
            data: {
              content: "Commande inconnue.",
              flags: 64, // Ephemeral
            },
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
  }
}

async function handleComponentButtonInteraction(interaction: APIMessageComponentButtonInteraction) {
  if (interaction.data.custom_id.startsWith(DISCORD_ANSWER_PREFIX)) {
    // Réponse au quiz du jour, depuis le message privé envoyé aux abonnés.
    // Discord veut une réponse en 3 s : on accuse réception d'abord (réponse
    // différée, visible du seul joueur), puis on remplace ce message d'attente.
    await rest.post(Routes.interactionCallback(interaction.id, interaction.token), { body: { type: 5, data: { flags: 64 } } });
    let data: Awaited<ReturnType<typeof answerFromDiscord>>;
    try {
      data = await answerFromDiscord(interaction.data.custom_id, interaction.user?.id || interaction.member?.user?.id);
    } catch (error) {
      console.error("Quiz du jour : réponse Discord en échec", error);
      data = { content: "Une erreur est survenue. Réessayez sur joutes.app.", flags: 64 };
    }
    const { flags: _flags, ...message } = data;
    await rest.patch(Routes.webhookMessage(interaction.application_id, interaction.token, "@original"), { body: message });
    return NextResponse.json({success: true}, {status: 200});
  }
  if (interaction.data.custom_id.startsWith("event-registration-")) {
    const discordUserId = interaction.user?.id || interaction.member?.user?.id;
    const user = await findLinkedJoutesUser(discordUserId);
    if (!user) {
      await rest.post(
        Routes.interactionCallback(interaction.id, interaction.token),
        {
          body: {
            type: 4,
            data: {
              content: "Votre compte Discord ne semble pas connecté à un compte Joutes.",
              flags: 64, // Ephemeral
              components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                  new ButtonBuilder()
                    .setLabel("Lier mon compte Joutes")
                    .setURL(`https://joutes.app/account/security`)
                    .setStyle(ButtonStyle.Link),
                ),
              ],
            },
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }

    const eventId = interaction.data.custom_id.split('event-registration-')[1];
    const event = await getEventById(eventId);

    if (!event) {
      await rest.post(
        Routes.interactionCallback(interaction.id, interaction.token),
        {
          body: {
            type: 4,
            data: {
              content: "Cet évènement n'existe pas ou ne vous est pas accessible.",
              flags: 64, // Ephemeral
              components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                  new ButtonBuilder()
                    .setLabel("Voir sur Joutes")
                    .setURL(`https://joutes.app/events/${eventId}`)
                    .setStyle(ButtonStyle.Link),
                ),
              ],
            },
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }

    const currentRegistrationStatus: RegistrationStatus = (event.preRegistration ? event.participantRegistrations?.[user._id.toString()] : (event.participants?.includes(user._id.toString()) ? "REGISTERED" : "NOT_REGISTERED")) ?? 'NOT_REGISTERED';

    if (currentRegistrationStatus === 'REGISTERED') {
      await rest.post(
        Routes.interactionCallback(interaction.id, interaction.token),
        {
          body: {
            type: 4,
            data: {
              content: `Bonjour ${user.displayName ?? 'utilisateur anonyme'}#${user.discriminator ?? ''} ! Actuellement vous êtes enregistré pour cet évènement.`,
              flags: 64, // Ephemeral
              components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                  new ButtonBuilder()
                    .setLabel("Me désinscrire")
                    .setCustomId(`event-unregister-${event.id}`)
                    .setStyle(ButtonStyle.Danger),
                ),
              ],
            },
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    } else if (currentRegistrationStatus === 'PRE_REGISTERED') {
      await rest.post(
        Routes.interactionCallback(interaction.id, interaction.token),
        {
          body: {
            type: 4,
            data: {
              content: `Bonjour ${user.displayName ?? 'utilisateur anonyme'}#${user.discriminator ?? ''} ! Actuellement vous êtes pré-enregistré pour cet évènement, et votre inscription est en attente de validation par l'organisateur du tournoi.`,
              flags: 64, // Ephemeral
              components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                  new ButtonBuilder()
                    .setLabel("Me désinscrire")
                    .setCustomId(`event-unregister-${event.id}`)
                    .setStyle(ButtonStyle.Danger),
                ),
              ],
            },
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    } else if (currentRegistrationStatus === 'EXCLUDED') {
      await rest.post(
        Routes.interactionCallback(interaction.id, interaction.token),
        {
          body: {
            type: 4,
            data: {
              content: `Bonjour ${user.displayName ?? 'utilisateur anonyme'}#${user.discriminator ?? ''} ! Actuellement vous êtes noté comme exclu de cet évènement par l'organisateur et ne pouvez pas vous réinscrire.`,
              flags: 64, // Ephemeral
            },
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    } else if (currentRegistrationStatus === 'NOT_REGISTERED') {
      // L'inscription se fait ici, place vérifiée par l'écriture elle-même : la
      // dernière a pu partir depuis la lecture de l'événement.
      const now = new Date();
      const joined =
        event.allowJoin === true &&
        canJoinDirectly(event, now) &&
        (await addParticipantToEvent(
          eventId,
          user._id.toString(),
          event.preRegistration ? "PRE_REGISTERED" : "REGISTERED",
          { onlyIfSeatFreeAt: now },
        ));
      if (event.allowJoin && !joined) {
        // Complet : la liste d'attente se rejoint sur Joutes, où l'offre d'une
        // place libérée arrive en notification.
        await rest.post(
          Routes.interactionCallback(interaction.id, interaction.token),
          {
            body: {
              type: 4,
              data: {
                content: `Bonjour ${user.displayName ?? 'utilisateur anonyme'}#${user.discriminator ?? ''} ! Cet évènement est complet. Vous pouvez rejoindre la liste d'attente sur Joutes : vous serez prévenu si une place se libère.`,
                flags: 64, // Ephemeral
                components: [
                  new ActionRowBuilder<ButtonBuilder>().addComponents(
                    new ButtonBuilder()
                      .setLabel("Rejoindre la liste d'attente")
                      .setURL(`https://joutes.app/events/${event.id}`)
                      .setStyle(ButtonStyle.Link),
                  ),
                ],
              },
            },
          },
        );
        return NextResponse.json({success: true}, {status: 200});
      }
      if (event.allowJoin) {
        if (event.preRegistration) {
          await rest.post(
            Routes.interactionCallback(interaction.id, interaction.token),
            {
              body: {
                type: 4,
                data: {
                  content: `Bonjour ${user.displayName ?? 'utilisateur anonyme'}#${user.discriminator ?? ''} ! Votre demande d'inscription est bien enregistrée et est en attente de la part de l'organisateur du tournoi.`,
                  flags: 64, // Ephemeral
                  components: [
                    new ActionRowBuilder<ButtonBuilder>().addComponents(
                      new ButtonBuilder()
                        .setLabel("Me désinscrire")
                        .setCustomId(`event-unregister-${event.id}`)
                        .setStyle(ButtonStyle.Danger),
                    ),
                  ],
                },
              },
            },
          );
          return NextResponse.json({success: true}, {status: 200});
        } else {
          await rest.post(
            Routes.interactionCallback(interaction.id, interaction.token),
            {
              body: {
                type: 4,
                data: {
                  content: `Bonjour ${user.displayName ?? 'utilisateur anonyme'}#${user.discriminator ?? ''} ! Vous êtes désormais enregistré pour cet évènement.`,
                  flags: 64, // Ephemeral
                  components: [
                    new ActionRowBuilder<ButtonBuilder>().addComponents(
                      new ButtonBuilder()
                        .setLabel("Me désinscrire")
                        .setCustomId(`event-unregister-${event.id}`)
                        .setStyle(ButtonStyle.Danger),
                    ),
                  ],
                },
              },
            },
          );
          return NextResponse.json({success: true}, {status: 200});
        }
      } else {
        await rest.post(
          Routes.interactionCallback(interaction.id, interaction.token),
          {
            body: {
              type: 4,
              data: {
                content: `Bonjour ${user.displayName ?? 'utilisateur anonyme'}#${user.discriminator ?? ''} ! Cet évènement ne semble pas accepter pas les inscriptions (pour les évènements privés, contactez plutôt l'organisateur afin de recevoir un code d'invitation).`,
                flags: 64, // Ephemeral
              },
            },
          },
        );
        return NextResponse.json({success: true}, {status: 200});
      }
    }
  } else if (interaction.data.custom_id.startsWith("event-unregister-")) {
    const discordUserId = interaction.user?.id || interaction.member?.user?.id;
    const user = await findLinkedJoutesUser(discordUserId);
    if (!user) {
      await rest.post(
        Routes.interactionCallback(interaction.id, interaction.token),
        {
          body: {
            type: 4,
            data: {
              content: "Votre compte Discord ne semble pas connecté à un compte Joutes.",
              flags: 64, // Ephemeral
              components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                  new ButtonBuilder()
                    .setLabel("Lier mon compte Joutes")
                    .setURL(`https://joutes.app/account/security`)
                    .setStyle(ButtonStyle.Link),
                ),
              ],
            },
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }

    const eventId = interaction.data.custom_id.split('event-unregister-')[1];
    const event = await getEventById(eventId);

    if (!event) {
      await rest.post(
        Routes.interactionCallback(interaction.id, interaction.token),
        {
          body: {
            type: 4,
            data: {
              content: "Cet évènement n'existe pas ou ne vous est pas accessible.",
              flags: 64, // Ephemeral
              components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                  new ButtonBuilder()
                    .setLabel("Voir sur Joutes")
                    .setURL(`https://joutes.app/events/${eventId}`)
                    .setStyle(ButtonStyle.Link),
                ),
              ],
            },
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }

    const currentRegistrationStatus: RegistrationStatus = (event.preRegistration ? event.participantRegistrations?.[user._id.toString()] : (event.participants?.includes(user._id.toString()) ? "REGISTERED" : "NOT_REGISTERED")) ?? 'NOT_REGISTERED';

    if (currentRegistrationStatus === 'REGISTERED' || currentRegistrationStatus === 'PRE_REGISTERED') {
      await removeParticipantFromEvent(eventId, user._id.toString());
      // Une place se libère : elle est offerte au premier de la liste d'attente.
      await advanceEventWaitlist(eventId);

      await rest.post(
        Routes.interactionCallback(interaction.id, interaction.token),
        {
          body: {
            type: 4,
            data: {
              content: `Bonjour ${user.displayName ?? 'utilisateur anonyme'}#${user.discriminator ?? ''} ! Vous êtes bien désinscrit de l'évènement !`,
              flags: 64, // Ephemeral
              components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                  new ButtonBuilder()
                    .setLabel("Me réinscrire")
                    .setCustomId(`event-register-${event.id}`)
                    .setStyle(ButtonStyle.Primary),
                ),
              ],
            },
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    } else {
      await rest.post(
        Routes.interactionCallback(interaction.id, interaction.token),
        {
          body: {
            type: 4,
            data: {
              content: `Bonjour ${user.displayName ?? 'utilisateur anonyme'}#${user.discriminator ?? ''} ! Actuellement vous n'êtes pas inscrit à cet évènement.`,
              flags: 64, // Ephemeral
              components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                  new ButtonBuilder()
                    .setLabel("M'inscrire")
                    .setCustomId(`event-register-${event.id}`)
                    .setStyle(ButtonStyle.Primary),
                ),
              ],
            },
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }
  } else if (interaction.data.custom_id.startsWith("modify-events-board-")) {
    const discordUserId = interaction.user?.id || interaction.member?.user?.id;
    const boardId = interaction.data.custom_id.split('modify-events-board-')[1];

    const board = await db.collection<DiscordBoard>('discord-boards').findOne({
      _id: new ObjectId(boardId),
      creatorDiscordId: discordUserId,
    });

    if (!board) {
      await rest.post(
        Routes.interactionCallback(interaction.id, interaction.token),
        {
          body: {
            type: 4,
            data: {
              content: "Commande inconnue.",
              flags: 64, // Ephemeral
            },
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }

    const games = await db.collection<GameDocument & { slug: string }>('games').find({
      slug: {$in: ['riftbound', 'mtg', 'swu', 'lorcana', 'op', 'dnp']},
    }, {projection: {_id: 1, slug: 1, name: 1, type: 1}}).toArray();

    const lairs = await db.collection<LairDocument>('lairs').find({
      _id: {$in: board.lairs},
    }, {projection: {_id: 1, name: 1}}).toArray();

    const modal = new ModalBuilder().setCustomId(`modify-events-board-${boardId}`).setTitle('Modification');

    const gamesSelectMenu = new StringSelectMenuBuilder()
      .setCustomId('games')
      .setPlaceholder('Riftbound')
      .setRequired(true)
      .addOptions(
        games.map(game => new StringSelectMenuOptionBuilder()
          .setLabel(game.name)
          .setDescription(game.type)
          .setValue(game.slug)
          .setDefault(board.games.some(g => g.equals(game._id)))
        ),
      )
      .setMinValues(1)
      .setMaxValues(games.length);

    const gamesLabel = new LabelBuilder()
      .setLabel("Jeux")
      .setDescription('Jeux à suivre sur ce tableau.')
      .setStringSelectMenuComponent(gamesSelectMenu);

    const lairsSelectMenu = new StringSelectMenuBuilder()
      .setCustomId('lairs')
      .setPlaceholder('Aucun lieu suivi')
      .addOptions(
        lairs.map(lair => new StringSelectMenuOptionBuilder()
          .setLabel(lair.name)
          .setValue(lair._id.toString())
          .setDefault(true)
        ),
      )
      .setRequired(false)
      .setMinValues(0)
      .setMaxValues(lairs.length);

    const lairsLabel = new LabelBuilder()
      .setLabel("Lieux")
      .setDescription('Lieux à suivre sur ce tableau (décocher pour retirer des lieux).')
      .setStringSelectMenuComponent(lairsSelectMenu);

    const addLairInput = new TextInputBuilder()
      .setCustomId('addLair')
      .setStyle(TextInputStyle.Short)
      .setRequired(false)
      .setMinLength(0)
      .setPlaceholder('https://joutes.app/lairs/...');
    const addLairLabel = new LabelBuilder()
      .setLabel("Ajouter un lieu")
      .setDescription("Copiez l'URL du lieu sur Joutes.")
      .setTextInputComponent(addLairInput);

    modal.addLabelComponents(gamesLabel, lairsLabel, addLairLabel);

    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: InteractionResponseType.Modal,
          data: modal.toJSON(),
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  } else if (interaction.data.custom_id.startsWith(REFRESH_AFFICHE_PREFIX)) {
    // Une nouvelle affiche, postée en réponse au clic : le message d'origine
    // reste ce qu'il était le jour où on l'a posté, et le fil garde la trace
    // des deux semaines plutôt que d'en réécrire une.
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Génération de l'affiche...",
          },
        },
      },
    );

    return replyWithAffiche(
      interaction,
      interaction.data.custom_id.slice(REFRESH_AFFICHE_PREFIX.length),
    );
  } else if (interaction.data.custom_id.startsWith('refresh-events-board-')) {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Génération du tableau...",
          },
        },
      },
    );

    const boardId = interaction.data.custom_id.split('refresh-events-board-')[1];
    const board = await db.collection<DiscordBoard>('discord-boards').findOne({
      _id: new ObjectId(boardId),
    });

    if (!board) {
      await rest.patch(
        Routes.webhookMessage(
          interaction.application_id,
          interaction.token,
          "@original",
        ),
        {
          body: {
            content: "Ce tableau n'existe plus.",
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }
    const currentDate = DateTime.utc();

    const events = await getEventsByLairIds(board.lairs.map(id => id.toString()), {
      gameIds: board.games.map(id => id.toString()),
      afterDate: currentDate.toISO(),
      beforeDate: currentDate.plus({weeks: 2}).toISO(),
    });

    const messages = makeEventsBoardDiscordMessages(board._id.toString(), currentDate, events);
    console.log(inspect(messages, false, 20));
    for (const [idx, message] of messages.entries()) {
      if (idx === 0) {
        await rest.patch(
          Routes.webhookMessage(
            interaction.application_id,
            interaction.token,
            "@original",
          ),
          {
            body: messages[0],
          }
        );
      } else {
        await rest.post(Routes.webhook(interaction.application_id, interaction.token),
          {
            body: message,
          });
      }
    }

    return NextResponse.json({success: true}, {status: 200});
  } else {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Commande inconnue.",
            flags: 64, // Ephemeral
          },
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }
}

function isApplicationCommandChatInputInteraction(body: APIApplicationCommandInteraction): body is APIChatInputApplicationCommandInteraction {
  return body.data.type === ApplicationCommandType.ChatInput;
}

function isApplicationCommandContextMenuInteraction(body: APIApplicationCommandInteraction): body is APIContextMenuInteraction {
  return body.data.type === ApplicationCommandType.Message;
}

async function handleApplicationCommand(
  body: APIApplicationCommandInteraction,
) {
  if (isApplicationCommandChatInputInteraction(body)) {
    switch (body.data.name) {
      case "ask":
        return handleAskCommand(body);
      case "card":
        return handleCardCommand(body);
      case "rules":
        return handleRulesCommand(body);
      case "events":
        return handleEventsCommand(body);
      case "policies":
        return handlePoliciesCommand(body);
      case "verify-deck":
        return handleVerifyDeckSlashCommand(body);
      case 'events-board':
        return handleEventsBoardCommand(body);
      case 'affiche':
        return handleAfficheCommand(body);
      case 'notifications':
        return handleNotificationsCommand(body);
    }
  } else if (isApplicationCommandContextMenuInteraction(body)) {
    return handleContextualMessageCommand(body);
  }
}

async function handleContextualMessageCommand(interaction: APIContextMenuInteraction) {
  switch (interaction.data.name) {
    case 'Verify Deck':
      return handleVerifyDeckCommand(interaction);
    default:
      await rest.post(
        Routes.interactionCallback(interaction.id, interaction.token),
        {
          body: {
            type: 4,
            data: {
              content: "Commande inconnue",
              flags: 64, // Ephemeral
            },
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
  }
}

function formatCardDetails(card: DeckListCard): string {
  const erratas = card.erratas?.filter(e => e.type === 'errata' && !e.deprecatedAt) ?? [];
  const others = card.erratas?.filter(e => e.type !== 'errata' && !e.deprecatedAt) ?? [];

  let notes = '(';
  if (erratas.length > 0 && others.length === 0) {
    notes += `${erratas.length} erratas`;
  } else if (others.length > 0 && erratas.length === 0) {
    notes += `${others.length} notes`;
  } else {
    notes += `${erratas.length} erratas & ${others.length} notes`;
  }
  notes += ')';

  let details = `- **[${card.name}](https://joutes.app/games/riftbound/cards/${card.cardId})** ${notes} :`;

  if (erratas.length > 0) {
    erratas.sort((a, b) => DateTime.fromJSDate(b.errataDate).toMillis() - DateTime.fromJSDate(a.errataDate).toMillis());
    details += `\n> Dernier errata:\n> ${erratas[0].details}`;
  }
  if (others.length > 0) {
    const maxPreviewLength = 200;
    const previewNotes = [...others]
      .sort((a, b) => DateTime.fromJSDate(b.errataDate).toMillis() - DateTime.fromJSDate(a.errataDate).toMillis())
      .slice(0, 2);

    details += "\n> Notes récentes :";
    for (const note of previewNotes) {
      const content = note.details.length > maxPreviewLength
        ? `${note.details.slice(0, maxPreviewLength - 3)}...`
        : note.details;
      details += `\n> - ${content} ${note.votes ? `(${note.votes.positive} vote${note.votes.positive > 1 ? 's' : ''} positif${note.votes.positive > 1 ? 's' : ''}, ${note.votes.negative} vote${note.votes.negative > 1 ? 's' : ''} négatif${note.votes.negative > 1 ? 's' : ''})` : ''}`;
    }
  }

  return details;
}

async function handleVerifyDeckCommand(interaction: APIContextMenuInteraction) {
  const messageContent = (interaction.data.resolved as APIMessageApplicationCommandInteractionDataResolved).messages[interaction.data.target_id]?.content;

  if (!messageContent) {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Ce message ne semble pas contenir de liste de deck ou de lien PiltoverArchive utilisable.",
            flags: 64, // Ephemeral
          },
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  await rest.post(
    Routes.interactionCallback(interaction.id, interaction.token),
    {
      body: {
        type: 4,
        data: {
          content: "Analyse du deck en cours...",
        },
      },
    },
  );

  try {
    let parsed: DeckList;
    if (messageContent.startsWith('https://piltoverarchive.com/decks/view/')) {
      const deckId = messageContent.split('/').at(-1)!;
      parsed = await getDeckFromPiltover(deckId);
    } else if (messageContent.includes("https://piltoverarchive.com/decks/view/")) {
      const regex = /https:\/\/piltoverarchive\.com\/decks\/view\/(?<id>[0-9a-z\-]+)/gi;
      const match = regex.exec(messageContent);
      if (match) {
        parsed = await getDeckFromPiltover(match[1]);
      } else {
        throw new Error('No deck found');
      }
    } else {
      parsed = parseDeckList(messageContent);
    }

    const validated = await validateDeckList(parsed);

    const cardsWithErratas = [
      ...validated.legends.filter(c => c.erratas?.length && c.erratas?.length > 0),
      ...validated.champions.filter(c => c.erratas?.length && c.erratas?.length > 0),
      ...validated.maindeck.filter(c => c.erratas?.length && c.erratas?.length > 0),
      ...validated.sideboard.filter(c => c.erratas?.length && c.erratas?.length > 0),
      ...validated.battlefields.filter(c => c.erratas?.length && c.erratas?.length > 0),
      ...validated.runes.filter(c => c.erratas?.length && c.erratas?.length > 0),
    ];

    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: "Analyse du deck terminée: voici les informations utiles à savoir à son sujet...",
          embeds: [
            new EmbedBuilder()
              .setTitle(`Notes sur le deck`)
              .setURL(`https://joutes.app/games/riftbound/deck-checker?input=${serializeDeckList(validated)}`)
              .setDescription(`Les cartes suivantes ont des notes les concernant :

${cardsWithErratas.map(formatCardDetails).join('\n\n')}`)
              .toJSON(),
          ],
          components: [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder()
                .setLabel("Voir le deck")
                .setURL(`https://joutes.app/games/riftbound/deck-checker?input=${serializeDeckList(validated)}`)
                .setStyle(ButtonStyle.Link),
            ),
          ],
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  } catch (error) {
    console.warn(error);
    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: "Impossible de vérifier ce deck ici. Vous pouvez essayer le vérificateur en ligne sur Joutes.",
          components: [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder()
                .setLabel("Vérificateur de Deck")
                .setURL(`https://joutes.app/games/riftbound/deck-checker`)
                .setStyle(ButtonStyle.Link),
            ),
          ],
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }
}

async function handleVerifyDeckSlashCommand(interaction: APIChatInputApplicationCommandInteraction) {
  await rest.post(
    Routes.interactionCallback(interaction.id, interaction.token),
    {
      body: {
        type: 4,
        data: {
          content: "Vérification du deck en cours...",
        },
      },
    },
  );

  const linkOrCode = interaction.data.options?.find(
    (option: { name: string; type: number }) => option.name === "link-or-code" && option.type === 3,
  ) as { value: string } | undefined;
  if (!linkOrCode?.value) {
    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: "Précisez une URL [PiltoverArchive](https://piltoverarchive.com/decks) ou un code de deck.\nVous pouvez aussi aller sur le [vérificateur de deck](https://joutes.app/games/riftbound/deck-checker) en ligne.",
          components: [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder()
                .setLabel("Vérificateur de deck")
                .setURL(`https://joutes.app/games/riftbound/deck-checker`)
                .setStyle(ButtonStyle.Link),
            ),
          ],
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  const gameName = interaction.data.options?.find(
    (option: { name: string; type: number }) => option.name === "game" && option.type === 3,
  ) as { value: string } | undefined;

  const game = await db.collection<Game>("games").findOne({$or: [{name: gameName?.value ?? 'riftbound'}, {slug: gameName?.value ?? 'riftbound'}]});
  if (!game || game.slug !== 'riftbound') {
    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: "Veuillez fournir un nom de jeu. Actuellement, seul le jeu **Riftbound** (par défaut) est supporté pour la vérification de deck.",
          components: [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder()
                .setLabel("Vérificateur de deck")
                .setURL(`https://joutes.app/games/riftbound/deck-checker`)
                .setStyle(ButtonStyle.Link),
            ),
          ],
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  if (!linkOrCode) {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Ce message ne semble pas contenir de liste de deck ou de lien PiltoverArchive utilisable.",
            flags: 64, // Ephemeral
          },
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  try {
    let parsed: DeckList;
    if (linkOrCode.value.startsWith('https://piltoverarchive.com/decks/view/')) {
      const deckId = linkOrCode.value.split('/').at(-1)!;
      parsed = await getDeckFromPiltover(deckId);
    } else if (linkOrCode.value.includes("https://piltoverarchive.com/decks/view/")) {
      const regex = /https:\/\/piltoverarchive\.com\/decks\/view\/(?<id>[0-9a-z\-]+)/gi;
      const match = regex.exec(linkOrCode.value);
      if (match) {
        parsed = await getDeckFromPiltover(match[1]);
      } else {
        throw new Error('No deck found');
      }
    } else if (!linkOrCode.value.includes(' ')) {
      parsed = await getDeckFromPiltoverCode(linkOrCode.value);
    } else {
      throw new Error('No deck found');
    }

    const validated = await validateDeckList(parsed);

    const cardsWithErratas = [
      ...validated.legends.filter(c => c.erratas?.length && c.erratas?.length > 0),
      ...validated.champions.filter(c => c.erratas?.length && c.erratas?.length > 0),
      ...validated.maindeck.filter(c => c.erratas?.length && c.erratas?.length > 0),
      ...validated.sideboard.filter(c => c.erratas?.length && c.erratas?.length > 0),
      ...validated.battlefields.filter(c => c.erratas?.length && c.erratas?.length > 0),
      ...validated.runes.filter(c => c.erratas?.length && c.erratas?.length > 0),
    ];

    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: "Analyse du deck terminée: voici les informations utiles à savoir à son sujet...",
          embeds: [
            new EmbedBuilder()
              .setTitle(`Notes sur le deck`)
              .setURL(`https://joutes.app/games/riftbound/deck-checker?input=${serializeDeckList(validated)}`)
              .setDescription(`Les cartes suivantes ont des notes les concernant :

${cardsWithErratas.map(formatCardDetails).join('\n\n')}`)
              .toJSON(),
          ],
          components: [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder()
                .setLabel("Voir le deck")
                .setURL(`https://joutes.app/games/riftbound/deck-checker?input=${serializeDeckList(validated)}`)
                .setStyle(ButtonStyle.Link),
            ),
          ],
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  } catch (error) {
    console.warn(error);
    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: "Impossible de vérifier ce deck ici. Vous pouvez essayer le vérificateur en ligne sur Joutes.",
          components: [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder()
                .setLabel("Vérificateur de Deck")
                .setURL(`https://joutes.app/games/riftbound/deck-checker`)
                .setStyle(ButtonStyle.Link),
            ),
          ],
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }
}

async function handleEventsBoardCommand(interaction: APIChatInputApplicationCommandInteraction) {
  if (!interaction.member?.user.id) {
    return NextResponse.json({success: true}, {status: 200});
  }
  await rest.post(
    Routes.interactionCallback(interaction.id, interaction.token),
    {
      body: {
        type: 4,
        data: {
          content: "Création du tableau...",
        },
      },
    },
  );

  const lairLink = interaction.data.options?.find(
    (option: { name: string; type: number }) => option.name === "lair" && option.type === 3,
  ) as { value: string } | undefined;
  if (!lairLink?.value) {
    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: "Précisez une URL d'un lieu à suivre en premier sur ce tableau.\nRendez-vous sur [Joutes](https://joutes.app/lairs) pour découvrir des lieux.",
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  const gameName = interaction.data.options?.find(
    (option: { name: string; type: number }) => option.name === "game" && option.type === 3,
  ) as { value: string } | undefined;
  if (!gameName?.value) {
    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: "Précisez un nom de jeu à suivre en premier sur ce tableau.",
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  const game = await getGameBySlugOrId(gameName.value);
  const lairUrl = new URL(lairLink.value);
  const lairId = lairUrl.pathname.split('/lairs/').pop();
  if (!lairId) {
    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: "Précisez une URL d'un lieu à suivre en premier sur ce tableau.\nRendez-vous sur [Joutes](https://joutes.app/lairs) pour découvrir des lieux.",
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  const lair = await readBoardLair(lairId, interaction.member?.user?.id ?? interaction.user?.id)
  if (!lair || !game) {
    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: "Le lieu et/ou le jeu précisés n'existe pas.",
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  const currentDate = DateTime.utc();

  const events = await getEventsByLairIds([lairId], {
    gameIds: [game.id],
    afterDate: currentDate.toISO(),
    beforeDate: currentDate.plus({weeks: 2}).toISO(),
  });

  const boardMessage: APIMessage = (await rest.patch(
    Routes.webhookMessage(
      interaction.application_id,
      interaction.token,
      "@original",
    ),
    {
      body: {
        embeds: [
          new EmbedBuilder()
            .setTitle(`Events - ${lair.name}`)
            .setDescription(`Voici les évènements à venir :\n\n${events.length > 0 ? events.map(e => `-${e.game?.slug ? ` <:${e.game.slug}:${DiscordEmojis[e.game.slug] ?? ''}>` : ''} [${e.name}](https://joutes.app/events/${e.id}) le ${DateTime.fromISO(e.startDateTime, {
              zone: 'Europe/Paris',
              locale: 'fr'
            }).toLocaleString(DateTime.DATETIME_MED)}`).join('\n') : 'Aucun évènement à venir.'}`)
            .setFooter({
              text: `Updated: ${currentDate.setZone('Europe/Paris').toLocaleString(DateTime.DATETIME_MED, {locale: 'fr'})}`,
            }),
        ],
        content: null,
      },
    },
  )) as APIMessage;

  const board = await db.collection<DiscordBoard>('discord-boards').insertOne({
    channelId: boardMessage.channel_id,
    messageId: boardMessage.id,
    creatorDiscordId: interaction.member?.user.id,
    lairs: [
      new ObjectId(lair.id),
    ],
    games: [
      new ObjectId(game.id),
    ],
  });

  await rest.patch(Routes.webhookMessage(
    interaction.application_id,
    interaction.token,
    "@original",
  ), {
    body: {
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setLabel("Actualiser")
            .setCustomId(`refresh-events-board-${board.insertedId.toString()}`)
            .setStyle(ButtonStyle.Primary),
          new ButtonBuilder()
            .setLabel("Modifier")
            .setCustomId(`modify-events-board-${board.insertedId.toString()}`)
            .setStyle(ButtonStyle.Secondary),
        ),
      ]
    },
  }).catch(err => {
    console.warn('Failed to update board message (might have been deleted)');
    console.warn(err);
  });

  return NextResponse.json({success: true}, {status: 200});
}

async function handleEventsCommand(interaction: APIChatInputApplicationCommandInteraction) {
  const subCommand = interaction.data.options?.find(o => o.type === 1);
  if (!subCommand) {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Commande inconnue.",
            flags: 64, // Ephemeral
          },
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  if (subCommand.name === 'info') {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Je cherche cet évènement...",
          },
        },
      },
    );

    const link = subCommand.options?.find(
      (option: { name: string; type: number }) => option.name === "link" && option.type === 3,
    ) as { value: string } | undefined;
    if (!link?.value) {
      await rest.patch(
        Routes.webhookMessage(
          interaction.application_id,
          interaction.token,
          "@original",
        ),
        {
          body: {
            content: "Veuillez indiquer l'ID ou l'URL de l'évènement sur [Joutes](https://joutes.app).",
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }

    const eventId = link.value.split('/').pop();
    if (!eventId) {
      await rest.patch(
        Routes.webhookMessage(
          interaction.application_id,
          interaction.token,
          "@original",
        ),
        {
          body: {
            content: "L'ID ou l'URL de l'évènement sur [Joutes](https://joutes.app) n'est pas correct.",
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }

    const event = await getEventById(eventId);
    if (!event || !event.lairId) {
      await rest.patch(
        Routes.webhookMessage(
          interaction.application_id,
          interaction.token,
          "@original",
        ),
        {
          body: {
            content: "L'évènement n'existe pas ou ne vous est pas accessible.",
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }

    const game = (event.gameName ? await db.collection<Pick<GameDocument, "_id" | "name" | "icon" | "banner" | "type">>('games').findOne({
      name: event.gameName,
    }, {
      projection: {
        _id: 1,
        name: 1,
        icon: 1,
        banner: 1,
        type: 1,
      }
    }) : undefined) || undefined;

    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: makeEventDiscordInfoMessage({
          ...event,
          game,
        }),
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  } else if (subCommand.name === 'board') {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Je prépare le tableau de cet évènement...",
          },
        },
      },
    );

    const link = subCommand.options?.find(
      (option: { name: string; type: number }) => option.name === "link" && option.type === 3,
    ) as { value: string } | undefined;
    if (!link?.value) {
      await rest.patch(
        Routes.webhookMessage(
          interaction.application_id,
          interaction.token,
          "@original",
        ),
        {
          body: {
            content: "Veuillez indiquer l'ID ou l'URL de l'évènement sur [Joutes](https://joutes.app).",
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }

    const eventId = link.value.split('/').pop();
    if (!eventId) {
      await rest.patch(
        Routes.webhookMessage(
          interaction.application_id,
          interaction.token,
          "@original",
        ),
        {
          body: {
            content: "L'ID ou l'URL de l'évènement sur [Joutes](https://joutes.app) n'est pas correct.",
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }

    const event = await getEventById(eventId);
    if (!event || !event.lairId) {
      await rest.patch(
        Routes.webhookMessage(
          interaction.application_id,
          interaction.token,
          "@original",
        ),
        {
          body: {
            content: "L'évènement n'existe pas ou ne vous est pas accessible.",
          },
        },
      );
      return NextResponse.json({success: true}, {status: 200});
    }

    const boardMessage: APIMessage = (await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: null,
          embeds: [
            new EmbedBuilder()
              .setTitle(event.name)
              .setURL(`https://joutes.app/events/${event.id}`)
              .setImage("https://www.joutes.app/joutes.png")
              .setDescription(event.description || "-")
              .addFields([
                {
                  inline: true,
                  name: "Début",
                  value: DateTime.fromISO(event.startDateTime, {zone: "Europe/Paris"}).setLocale('fr').toLocaleString(DateTime.DATETIME_FULL),
                },
                {
                  inline: true,
                  name: "Fin",
                  value: DateTime.fromISO(event.endDateTime, {zone: "Europe/Paris"}).setLocale('fr').toLocaleString(DateTime.DATETIME_FULL),
                },
                {
                  inline: true,
                  name: "Participants",
                  value: `${event.participants?.length.toString() ?? "Aucun"}${event.maxParticipants ? `/ ${event.maxParticipants}` : ""}`,
                },
                {
                  inline: true,
                  name: "Prix",
                  value: event.price ? `${event.price.toString()} €` : "Gratuit/Non précisé",
                },
              ])
              .toJSON(),
          ],
          components: [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder()
                .setLabel("Voir l'évènement")
                .setURL(event.url ?? `https://joutes.app/events/${event.id}`)
                .setStyle(ButtonStyle.Link),
              new ButtonBuilder()
                .setLabel("S'inscrire")
                .setCustomId(`event-registration-${event.id}`)
                .setStyle(ButtonStyle.Primary),
            ),
          ],
        },
      },
    )) as APIMessage;

    // @TODO: Allow multiple boards messages. Currently max one per event.
    await db.collection<EventDocument>("events").updateOne({
      id: event.id,
    }, {
      $set: {
        discordBoards: [
          {
            channelId: boardMessage.channel_id,
            messageId: boardMessage.id,
          }
        ],
      },
    });
    return NextResponse.json({success: true}, {status: 200});
  } else {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Commande inconnue.",
            flags: 64, // Ephemeral
          },
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }
}

async function handleCardCommand(
  interaction: APIChatInputApplicationCommandInteraction,
) {
  await rest.post(
    Routes.interactionCallback(interaction.id, interaction.token),
    {
      body: {
        type: 4,
        data: {
          content: "Je cherche cette carte !",
        },
      },
    },
  );

  const name = interaction.data.options?.find(
    (option: { name: string; type: number }) => option.name === "name" && option.type === 3,
  ) as { value: string } | undefined;
  if (!name?.value) {
    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: "Veuillez préciser un nom de carte.",
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  const gameName = interaction.data.options?.find(
    (option: { name: string; type: number }) => option.name === "game" && option.type === 3,
  ) as { value: string } | undefined;

  const game = await db.collection<Game>("games").findOne({$or: [{name: gameName?.value ?? 'riftbound'}, {slug: gameName?.value ?? 'riftbound'}]});
  if (!game) {
    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: "Veuillez fournir un nom de jeu.",
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  const card = await db.collection<BoosterCard>("cards").findOne({name: name.value, gameId: game?._id});

  if (!card) {
    await rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {
        body: {
          content: "Cette carte n'a pas été trouvée",
        },
      },
    );

    return NextResponse.json({success: true}, {status: 200});
  }

  const erratas = await getErratasByCardId(card.id);

  await rest.patch(
    Routes.webhookMessage(
      interaction.application_id,
      interaction.token,
      "@original",
    ),
    {
      body: {
        embeds: [
          new EmbedBuilder()
            .setTitle(card.name)
            .setURL(`https://tools.joutes.app/${game.slug}/cards/${card.cardId ?? ""}`)
            .setImage(card.image ?? undefined)
            .setDescription(`This card has ${erratas.length} erratas.\n\nErratas details:\n${erratas.map((e, index) => `\n${index + 1}. Type: ${e.type}, Details: ${e.details}, Source: ${e.source}, Errata ID: ${e.id}`).join("\n")}`)
            .toJSON(),
        ],
      },
    },
  );
}

async function handleRulesCommand(
  interaction: APIChatInputApplicationCommandInteraction,
) {
  const query = interaction.data.options?.find(
    (option: { name: string; type: number }) => option.name === "query" && option.type === 3,
  ) as { value: string } | undefined;
  if (!query?.value) {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Veuillez fournir une recherche",
            flags: 64, // Ephemeral
          },
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  await rest.post(
    Routes.interactionCallback(interaction.id, interaction.token),
    {
      body: {
        type: 4,
        data: {
          content: "I'm looking into it...",
        },
      },
    },
  );
}

async function handlePoliciesCommand(
  interaction: APIChatInputApplicationCommandInteraction,
) {
  const query = interaction.data.options?.find(
    (option: { name: string; type: number }) => option.name === "query" && option.type === 3,
  ) as { value: string } | undefined;
  if (!query?.value) {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Veuillez fournir une recherche",
            flags: 64, // Ephemeral
          },
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  await rest.post(
    Routes.interactionCallback(interaction.id, interaction.token),
    {
      body: {
        type: 4,
        data: {
          content: "I'm looking into it...",
        },
      },
    },
  );
}

async function handleAskCommand(
  interaction: APIChatInputApplicationCommandInteraction,
) {
  const message = interaction.data.options?.find(
    (option: { name: string; type: number }) => option.name === "message" && option.type === 3,
  ) as { value: string } | undefined;
  if (!message?.value) {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Veuillez fournir un message.",
            flags: 64, // Ephemeral
          },
        },
      },
    );

    return NextResponse.json({success: true}, {status: 200});
  }

  const userDiscordId = interaction.user?.id ?? interaction.member?.user?.id;
  if (!userDiscordId) {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content: "Impossible de récupérer votre ID Discord.",
            flags: 64, // Ephemeral
          },
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }
  if (!aiAllowedDiscordIds.includes(userDiscordId)) {
    await rest.post(
      Routes.interactionCallback(interaction.id, interaction.token),
      {
        body: {
          type: 4,
          data: {
            content:
              "Votre compte Discord n'est pas autorisé à utiliser cette commande en langage naturel.",
            flags: 64, // Ephemeral
          },
        },
      },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  await rest.post(
    Routes.interactionCallback(interaction.id, interaction.token),
    {
      body: {
        type: 4,
        data: {
          content: "I'm looking into it...",
        },
      },
    },
  );

  const responseRaw = await fetch(
    `${process.env.BREIGN_ENDPOINT}/agents/${agentId}/prompts`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-KEY": process.env.BREIGN_API_KEY ?? "",
      },
      body: JSON.stringify({
        message: message.value,
        lang: "auto",
      }),
    },
  );
  const response = await responseRaw.json();

  await rest.patch(
    Routes.webhookMessage(
      interaction.application_id,
      interaction.token,
      "@original",
    ),
    {
      body: {
        content: response.text,
      },
    },
  );

  return NextResponse.json({success: true}, {status: 200});
}

/* --------------------------------------------------------------------------
 * /affiche — l'affiche d'un compte, en image, dans le salon
 * ------------------------------------------------------------------------ */

/** Le préfixe du bouton « Actualiser » ; ce qui suit est la référence. */
const REFRESH_AFFICHE_PREFIX = 'refresh-affiche-';

/** Comment l'autocomplétion qualifie ce qu'elle propose. */
const AFFICHE_KIND_LABELS: Record<PosterRefKind, string> = {
  poster: 'affiche',
  lair: 'lieu suivi',
};

/**
 * Le compte Joutes lié à cette identité Discord, ou `null`.
 *
 * La liaison est celle de better-auth : un document de `account` portant le
 * fournisseur et l'identifiant Discord. Cette requête est la seule du fichier
 * à la connaître — les boutons d'inscription à un évènement passent par ici
 * comme la commande `/affiche` —, ce qui évite qu'un changement de schéma ou
 * de fournisseur n'en corrige qu'une copie sur trois.
 */
async function findLinkedJoutesUserId(discordUserId: string | undefined): Promise<ObjectId | null> {
  if (!discordUserId) {
    return null;
  }

  const account = await db.collection<{ userId: ObjectId }>('account').findOne({
    providerId: 'discord',
    accountId: discordUserId,
  });

  return account?.userId ?? null;
}

/**
 * Le même compte, avec de quoi le saluer par son nom.
 *
 * Une lecture de plus que `findLinkedJoutesUserId`, et c'est pourquoi les deux
 * existent : les réponses qui écrivent « Bonjour untel » ont besoin du
 * document, l'affiche n'a besoin que de l'identifiant.
 */
async function findLinkedJoutesUser(discordUserId: string | undefined) {
  const userId = await findLinkedJoutesUserId(discordUserId);

  if (!userId) {
    return null;
  }

  return db.collection<{ displayName?: string; discriminator?: string }>('user').findOne({
    _id: userId,
  });
}

/** Un choix de l'autocomplétion : « Ma semaine · affiche ». Cent caractères au plus. */
function afficheChoiceName(choice: PosterChoice): string {
  const suffix = ` · ${AFFICHE_KIND_LABELS[choice.kind]}`;
  const room = 100 - suffix.length;
  const name = choice.name.length > room ? `${choice.name.slice(0, room - 1)}…` : choice.name;

  return `${name}${suffix}`;
}

/**
 * Un nom de fichier lisible dans le fil, et sans surprise pour Discord.
 *
 * Le nom de l'affiche y passe : c'est ce qu'on lit sous l'image et ce qu'on
 * retrouve dans ses téléchargements.
 */
function afficheFileName(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

  return `affiche-${slug || 'joutes'}.png`;
}

function autocompleteResponse(choices: { name: string; value: string }[]) {
  return NextResponse.json(
    {
      type: InteractionResponseType.ApplicationCommandAutocompleteResult,
      data: {choices},
    },
    {status: 200},
  );
}

/**
 * Ce que `/affiche` propose : les affiches gardées du compte, puis les lieux
 * qu'il suit.
 *
 * Une liste vide est la bonne réponse à tout ce qui cloche — compte non lié,
 * commande inconnue, option qui n'est pas celle qu'on croit : l'autocomplétion
 * n'a pas d'endroit où dire une erreur, et la commande, elle, le dira.
 */
async function handleAutocompleteInteraction(interaction: APIApplicationCommandAutocompleteInteraction) {
  const focused = interaction.data.options?.find(
    (option: { type: number; focused?: boolean }) => option.type === 3 && option.focused,
  ) as { name: string; value: string } | undefined;

  if (interaction.data.name !== 'affiche' || focused?.name !== 'affiche') {
    return autocompleteResponse([]);
  }

  const userId = await findLinkedJoutesUserId(interaction.user?.id ?? interaction.member?.user?.id);
  if (!userId) {
    return autocompleteResponse([]);
  }

  const choices = matchPosterChoices(await listAccountPosters(userId.toString()), focused.value ?? '');

  return autocompleteResponse(
    choices.map(choice => ({name: afficheChoiceName(choice), value: formatPosterRef(choice)})),
  );
}

async function handleAfficheCommand(interaction: APIChatInputApplicationCommandInteraction) {
  await rest.post(
    Routes.interactionCallback(interaction.id, interaction.token),
    {
      body: {
        type: 4,
        data: {
          content: "Génération de l'affiche...",
        },
      },
    },
  );

  const asked = interaction.data.options?.find(
    (option: { name: string; type: number }) => option.name === 'affiche' && option.type === 3,
  ) as { value: string } | undefined;

  return replyWithAffiche(interaction, asked?.value ?? '');
}

/**
 * L'affiche demandée, dessinée puis jointe à la réponse.
 *
 * La même fonction sert la commande et le bouton « Actualiser » : les deux ont
 * déjà répondu « génération en cours » et n'ont plus qu'à remplacer ce message
 * par l'image. Rien n'est enregistré entre les deux — le bouton porte la
 * référence de l'affiche, et l'affiche se recompose de la base à chaque fois,
 * ce qui est exactement ce qu'on attend d'un « actualiser ».
 *
 * L'image part en pièce jointe, et non par une adresse que Discord irait
 * chercher : une affiche peut réunir des lieux privés, et une URL publique
 * poserait une question — « qui a le droit de voir ceci ? » — à laquelle
 * personne ne saurait répondre hors session. La pièce jointe, elle, ne va
 * qu'au salon où la commande a été tapée.
 */
async function replyWithAffiche(
  interaction: APIChatInputApplicationCommandInteraction | APIMessageComponentButtonInteraction,
  asked: string,
) {
  const patch = (body: Record<string, unknown>, files?: RawFile[]) =>
    rest.patch(
      Routes.webhookMessage(
        interaction.application_id,
        interaction.token,
        "@original",
      ),
      {body, files},
    );

  const userId = await findLinkedJoutesUserId(interaction.user?.id ?? interaction.member?.user?.id);
  if (!userId) {
    await patch({
      content: "Liez votre compte Discord à votre compte Joutes pour afficher vos affiches.",
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setLabel("Lier mon compte")
            .setURL(`https://joutes.app/account/security`)
            .setStyle(ButtonStyle.Link),
        ),
      ],
    });
    return NextResponse.json({success: true}, {status: 200});
  }

  const t = posterStrings();
  const resolved = await resolveAccountPoster(userId.toString(), asked, posterVenueStrings(t));

  if (resolved === 'unknown') {
    await patch({
      content: "Aucune affiche de ce nom parmi vos affiches et les lieux que vous suivez.",
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setLabel("Mes affiches")
            .setURL(`https://joutes.app/affiches`)
            .setStyle(ButtonStyle.Link),
        ),
      ],
    });
    return NextResponse.json({success: true}, {status: 200});
  }

  if (resolved === 'empty') {
    await patch({
      content: "Cette affiche ne réunit plus aucun lieu que vous pouvez voir.",
    });
    return NextResponse.json({success: true}, {status: 200});
  }

  try {
    const image = await renderPosterImage({
      subject: resolved.subject,
      events: resolved.events,
      games: resolved.games,
      range: resolved.range,
      options: resolved.options,
      locale: POSTER_BOT_LOCALE,
      t,
    });

    await patch(
      {
        content: `Voici l'affiche **${resolved.name}**.`,
        components: [
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder()
              .setLabel("Actualiser")
              .setCustomId(`${REFRESH_AFFICHE_PREFIX}${formatPosterRef(resolved.ref)}`)
              .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
              .setLabel("Ouvrir l'affiche")
              .setURL(resolved.url)
              .setStyle(ButtonStyle.Link),
          ),
        ],
      },
      [
        {
          name: afficheFileName(resolved.name),
          data: Buffer.from(image),
          contentType: "image/png",
        },
      ],
    );
  } catch (error) {
    console.error("Impossible de générer l'affiche:", inspect(error, false, 20));

    await patch({
      content: "Impossible de générer cette affiche pour le moment. Vous pouvez l'ouvrir sur Joutes.",
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setLabel("Ouvrir l'affiche")
            .setURL(resolved.url)
            .setStyle(ButtonStyle.Link),
        ),
      ],
    });
  }

  return NextResponse.json({success: true}, {status: 200});
}

/**
 * `/notifications activer` et `/notifications désactiver` : les notifications
 * Joutes, aussi en message privé.
 *
 * Même chemin que la page Notifications du compte (`lib/notifications/
 * discord-optin.ts`) : l'activation envoie un premier MP, et échoue en le
 * disant si le bot ne peut pas écrire au joueur. La réponse est différée — ce
 * premier MP fait deux appels à Discord, qui peuvent dépasser les trois
 * secondes laissées à une interaction.
 */
async function handleNotificationsCommand(interaction: APIChatInputApplicationCommandInteraction) {
  const subCommand = interaction.data.options?.find(o => o.type === 1);
  const reply = async (content: string, linkButton?: { label: string; url: string }) => {
    await rest.patch(
      Routes.webhookMessage(interaction.application_id, interaction.token, "@original"),
      {
        body: {
          content,
          components: linkButton
            ? [
              new ActionRowBuilder<ButtonBuilder>().addComponents(
                new ButtonBuilder().setLabel(linkButton.label).setURL(linkButton.url).setStyle(ButtonStyle.Link),
              ),
            ]
            : [],
        },
      },
    );
  };

  await rest.post(
    Routes.interactionCallback(interaction.id, interaction.token),
    { body: { type: 5, data: { flags: 64 } } }, // Réponse différée, éphémère
  );

  const discordUserId = interaction.user?.id || interaction.member?.user?.id;
  const joutesUserId = discordUserId ? await findUserIdByDiscordId(discordUserId) : null;
  if (!joutesUserId) {
    await reply(
      "Votre compte Discord ne semble pas connecté à un compte Joutes.",
      { label: "Lier mon compte Joutes", url: `${joutesBaseUrl().replace(/\/+$/, "")}/account/security` },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  if (subCommand?.name === 'off') {
    await disableDiscordDm(joutesUserId);
    await reply("C'est noté : vous ne recevrez plus vos notifications Joutes en message privé. Elles restent disponibles sur le site et l'application.");
    return NextResponse.json({success: true}, {status: 200});
  }

  if (subCommand?.name === 'on') {
    const result = await enableDiscordDm(joutesUserId);
    await reply(
      result.ok
        ? "C'est activé : vos notifications Joutes arriveront aussi en message privé. Je viens de vous en envoyer un premier."
        : discordOptInErrorMessage(result.reason),
      result.ok || result.reason !== "not-linked"
        ? undefined
        : { label: "Lier mon compte Joutes", url: `${joutesBaseUrl().replace(/\/+$/, "")}/account/security` },
    );
    return NextResponse.json({success: true}, {status: 200});
  }

  await reply("Commande inconnue.");
  return NextResponse.json({success: true}, {status: 200});
}
