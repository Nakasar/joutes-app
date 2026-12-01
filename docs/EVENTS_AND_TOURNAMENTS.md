# Événements et tournois

## Qui fait quoi

| | Événement | Tournoi |
| --- | --- | --- |
| Rôle | Le rendez-vous : un repère dans l'agenda | Le déroulé de la session |
| Porte | Date, lieu, prix, lien vers le site du lieu | Phases, rondes, appariements |
| | Inscriptions, pré-inscriptions, places | Joueurs et leur statut |
| | Liste d'attente et offres de place | Résultats, classements, départages |
| | Annonces aux inscrits | Minuteur, écran de salle, annonces de salle |
| Page | `/events/:eventId` | `/tournaments/:tournamentId/...` |

Un événement déclare **au plus un** tournoi, par `Tournament.eventId`. Un
tournoi peut exister sans événement (tournoi improvisé, ligue).

## La page d'un événement

Tout clic sur un événement mène à `/events/:eventId` : agenda (grille et
liste), agenda d'un lieu, vue « salle » d'un lieu. La fenêtre de détails de
l'agenda a disparu, et le site externe du lieu n'est plus la destination du
clic : il figure en encart « Voir sur le site du lieu » sur la page.

La page se lit de haut en bas :

1. **En-tête** — repère de calendrier, jeu, statut, nom, date, horaires, lieu.
2. **Inscription** (colonne de droite, en tête sur mobile) — prix, remplissage,
   inscription / liste d'attente, favori, puis l'encart vers le site du lieu.
3. **À propos** — la description.
4. **Tournoi** — visible de tous. Sans tournoi, l'organisation le crée ou en
   lie un existant. Avec, chacun y trouve sa porte : espace joueur pour les
   joueurs du tournoi, pilotage pour son staff, écran de salle pendant qu'il
   se joue.
5. **Annonces** — pour les inscrits et l'organisation, qui les publie.
6. **Événements liés** — voir plus bas.
7. **Organisation** — inscrits, accueil (pointage), liste d'attente,
   intéressés (favoris).

## Billets et accueil

Chaque inscrit (et pré-inscrit) a un billet : un code de huit caractères
(alphabet de Crockford) dont le QR porte l'adresse `/b/<code>`. Il apparaît
dans la carte « Inscription » et s'ouvre en grand (`?billet=1`). Le billet est
créé au premier affichage, rangé dans `event-tickets` avec le pointage, et sa
validité se relit toujours sur l'événement : un désinscrit, un exclu ou un
joueur en liste d'attente n'a pas de billet valable. « Régénérer » change le
code ; l'ancien QR ne vaut plus rien.

L'onglet « Accueil » de l'organisation scanne les billets (caméra, ou code
tapé) et pointe les joueurs ; un pré-inscrit se valide et se pointe d'un
geste. Ouvrir `/b/<code>` avec l'appareil photo d'un téléphone pointe aussi le
joueur, pour qui peut pointer : créateur, organisateurs et juges du staff,
propriétaires du lieu. Un pointage est recopié sur le joueur du tournoi lié
(`checkedInAt`). API : `/api/events/{id}/ticket` et `/api/events/{id}/check-in`
(aussi utilisées par l'app mobile). Règles dans `lib/events/tickets.ts`.

## Événements liés

La section « Événements liés » montre, dans cet ordre :

- **les liens posés par l'organisation** (`Event.linkedEventIds`). Un lien est
  stocké d'un seul côté, mais s'affiche sur les deux pages ; l'organisation de
  l'un ou l'autre événement peut le retirer. On lie en collant le lien (ou
  l'identifiant) d'un autre événement, ou d'un clic sur une suggestion ;
- **jusqu'à 3 événements au titre proche** : à venir, du même lieu, non
  annulés, du plus proche au plus lointain. Deux titres sont proches quand ils
  partagent au moins 75 % de leurs mots une fois retirés accents, ponctuation,
  ce qui est entre parenthèses ou crochets et les jours de la semaine :
  « Avant Première - Homeworlds (Samedi) » et « Avant Première - Homeworlds
  (Dimanche) » se retrouvent ainsi. Un titre est aussi proche d'un titre qui
  le prolonge, s'il compte au moins 4 mots distinctifs et au moins la moitié
  des mots de l'autre : « Avant-Première - Réalité Fracturée » et « … - Troll
  à 2 Têtes ». Articles et mots génériques (tournoi, soirée, card game…) ne
  comptent pas : « Soirée Star Wars Unlimited » n'attire donc pas toutes les
  soirées du jeu. Voir `lib/events/related-events.ts`.

Un événement privé lié ne s'affiche qu'à qui peut l'ouvrir, et ne peut être lié
que par qui le voit. Un événement privé ne reçoit pas de suggestions.

## Créer le tournoi d'un événement

« Créer le tournoi » ouvre le tunnel de création avec `?eventId=`. Le tunnel :

- pré-remplit le nom et, quand il est au catalogue, le jeu de l'événement ;
- crée le tournoi associé (`eventId`), qui reprend lieu, date et capacité ;
- transfère les inscrits comme joueurs, puis ramène à l'événement.

`POST /api/tournaments` avec un `eventId` exige les droits d'organisation sur
l'événement (créateur ou staff organisateur, `canManageEvent`) et refuse un
second tournoi pour le même événement — les mêmes règles qu'au rattachement
d'un tournoi existant par `PATCH`.

## Transfert des inscrits

Le transfert (`/api/tournaments/:id/import-event-players`) recopie les inscrits
de l'événement dans les joueurs du tournoi :

| Inscription | Joueur |
| --- | --- |
| Inscrit (ou sans statut) | `registered` |
| Pré-inscrit | `pre-registered` |
| Exclu | `dropped` |
| Non inscrit, liste d'attente | non transféré |

Il se rejoue sans risque : il n'ajoute que les absents et aligne le statut des
présents. La section Tournoi indique à l'organisation combien de changements
un nouveau transfert appliquerait.

## L'ancien portail d'événement

Avant les tournois, un événement portait lui-même ses phases, ses matchs et son
classement (`/events/:eventId/portal`, collections `event-portal-settings` et
`matches`). Le tournoi associé a repris ce rôle.

Le portail n'est plus proposé qu'aux événements qui l'ont déjà utilisé
(`hasLegacyEventPortal`), dans un encart « Ancien portail » : leurs données
restent consultables. **Rien n'est migré ni supprimé.** Les annonces
(`event-announcements`) restent celles de l'événement et s'affichent
désormais sur sa page.
