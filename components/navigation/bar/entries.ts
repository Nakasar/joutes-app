import {
  ArrowLeftRight,
  Boxes,
  Calendar,
  CalendarPlus,
  Compass,
  Gamepad2,
  Hammer,
  HandHelping,
  Heart,
  Library,
  MapPin,
  Medal,
  Plus,
  Printer,
  ScrollText,
  Store,
  Tag,
  Trophy,
  UserRound,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

/**
 * Ce que la barre propose, écrit une seule fois.
 *
 * L'en-tête d'ordinateur, celui de tablette et les onglets du téléphone lisent
 * tous cette table : une entrée ajoutée ici apparaît partout. `label` est une
 * clé de l'espace de noms `Header`.
 *
 * Le panneau « Jeux » n'y est pas : son contenu dépend des jeux de la personne
 * (`GamesPanel`).
 */

export type BarLink = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Seulement dans les volets du téléphone, où « Lieux » n'a pas d'onglet à lui. */
  sheetOnly?: boolean;
};

export type BarColumn = { title: string; links: BarLink[] };

export const EVENTS_COLUMNS: BarColumn[] = [
  {
    title: "nav.find",
    links: [
      { href: "/events", label: "menu.Calendrier", icon: Calendar },
      { href: "/lairs", label: "nav.lairs", icon: MapPin, sheetOnly: true },
      { href: "/tournaments", label: "menu.Tournois", icon: Trophy },
      { href: "/leagues", label: "menu.Ligues", icon: Medal },
      { href: "/game-matches", label: "menu.Parties", icon: Gamepad2 },
    ],
  },
  {
    title: "nav.organize",
    links: [
      { href: "/events/new", label: "nav.createEvent", icon: CalendarPlus },
      { href: "/tournaments/new", label: "nav.createTournament", icon: Plus },
      { href: "/affiches", label: "menu.Affiches", icon: Printer },
      { href: "/features/organizers", label: "menu.ForOrganizers", icon: Store },
    ],
  },
];

export const SPACE_COLUMNS: BarColumn[] = [
  {
    title: "nav.own",
    links: [
      { href: "/collection", label: "menu.Collection", icon: Library },
      { href: "/wishlists", label: "menu.Wishlists", icon: Heart },
      { href: "/collection/loans", label: "menu.Loans", icon: HandHelping },
    ],
  },
  {
    title: "nav.make",
    links: [
      { href: "/decks", label: "menu.MyDecks", icon: Hammer },
      { href: "/characters", label: "menu.Characters", icon: ScrollText },
      { href: "/cubes", label: "menu.Cubes", icon: Boxes },
    ],
  },
  {
    title: "nav.swap",
    links: [
      { href: "/sell-lists", label: "menu.SellLists", icon: Tag },
      { href: "/trade", label: "menu.Trade", icon: ArrowLeftRight },
    ],
  },
];

/** À droite des groupes de jeu, dans le panneau « Social ». */
export const PLAY_TOGETHER: BarColumn = {
  title: "nav.playTogether",
  links: [
    { href: "/friends", label: "menu.Amis", icon: UserRound },
    { href: "/campaigns", label: "menu.Campaigns", icon: UsersRound },
    { href: "/users", label: "nav.community", icon: Compass },
  ],
};

export const CREATE_COLUMNS: BarColumn[] = [
  {
    title: "nav.toPlay",
    links: [
      { href: "/events/new", label: "nav.anEvent", icon: CalendarPlus },
      { href: "/tournaments/new", label: "nav.aTournament", icon: Trophy },
      { href: "/leagues/new", label: "nav.aLeague", icon: Medal },
      { href: "/game-matches/new", label: "nav.aMatch", icon: Gamepad2 },
    ],
  },
  {
    title: "nav.forMe",
    links: [
      { href: "/decks?new=1", label: "nav.aDeck", icon: Hammer },
      { href: "/characters?new=1", label: "nav.aCharacter", icon: ScrollText },
      { href: "/play-groups/new", label: "nav.aPlayGroup", icon: Users },
    ],
  },
];
