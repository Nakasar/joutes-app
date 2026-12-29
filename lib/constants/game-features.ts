/**
 * Fonctionnalités qu'un jeu peut activer.
 *
 * Ces fanions décidaient jusqu'ici de tout ce qu'un jeu expose — onglets,
 * tuiles du portail, routes d'API — sans être éditables nulle part : les poser
 * demandait un accès à la base. Cette table les rend saisissables, et évite
 * d'écrire trois fois la même liste (le type, le schéma, le formulaire).
 *
 * L'ordre de déclaration est celui du formulaire d'administration.
 */
export const GAME_FEATURES = {
  cards: {
    label: "Cartes",
    description: "Galerie des cartes, loupe et scanner. Commande aussi l'onglet « collection » de la barre d'outils.",
  },
  collection: {
    label: "Collection",
    description: "Tuile « ma collection » sur la fiche du jeu.",
  },
  products: {
    label: "Produits",
    description: "Catalogue des produits du jeu (boîtes, figurines, livres d'une gamme de jeu de rôle), et la collection qui va avec. Pour les jeux sans cartes.",
  },
  characters: {
    label: "Personnages",
    description:
      "Fiches de personnage du jeu : section « Ma table » et « Fiches de personnage » sur la fiche du jeu, et la page Personnages (/games/<jeu>/characters). Le modèle officiel vient du code quand il existe. Pour les jeux de rôle.",
  },
  campaigns: {
    label: "Campagnes",
    description:
      "Campagnes des groupes de jeu sur ce jeu (journal, séances, tablée) : section « Ma table » et page Campagnes (/games/<jeu>/campaigns). Pour les jeux de rôle.",
  },
  library: {
    label: "Librairie",
    description:
      "Ressources de la communauté pour ce jeu (scénarios, aides de jeu, guides, pré-tirés…) : section sur la fiche du jeu et page Librairie du jeu (/games/<jeu>/library).",
  },
  rules: {
    label: "Règles",
    description: "Corpus de règles consultable et recherchable.",
  },
  policies: {
    label: "Politiques",
    description: "Documents de politique de jeu, soumis au vote de la communauté.",
  },
  tournaments: {
    label: "Tournois",
    description: "Tuile « tournois » sur la fiche du jeu.",
  },
  deckChecker: {
    label: "Vérificateur de deck",
    description: "Contrôle de légalité d'une liste au regard des formats du jeu.",
  },
  decks: {
    label: "Decks",
    description:
      "Explorateur des decks publiés du jeu, et l'entrée dans l'éditeur qui va avec. Ne ferme pas la création d'un deck depuis « Mes decks », qui reste ouverte à tous les jeux.",
  },
  meta: {
    label: "Méta",
    description:
      "Statistiques des decks de tournoi relevés pour le jeu : cartes et staples, légendes, extensions et page de chaque tournoi. Les decks s'importent depuis « Gérer la méta » (/decks/meta/manage).",
  },
  play: {
    label: "Jouer",
    description:
      "Table de jeu : parties contre l'IA dans le navigateur, et parties en ligne si un serveur de parties est configuré (JOUTES_ENGINE_URL). Réservé aux jeux que le moteur sait jouer : Riftbound aujourd'hui.",
  },
  news: {
    label: "Actualités",
    description: "Fil d'actualités du jeu, sur sa fiche et sur sa propre page.",
  },
  quizz: {
    label: "Quizz",
    description: "Quizz de la communauté sur les règles, les rulings et les politiques du jeu.",
  },
  cubes: {
    label: "Cubes",
    description: "Création et draft de cubes.",
  },
  timers: {
    label: "Minuteurs",
    description:
      "Page de minuteurs du jeu (/games/<jeu>/timers) : un minuteur libre pour tous, et ceux propres au jeu quand le code en prévoit (draft de Star Wars: Unlimited, phase par phase).",
  },
  battleReports: {
    label: "Rapports de bataille",
    description:
      "Les parties de ce jeu se saisissent en rapport de bataille : listes d'armée, scénario et notes. Pour les jeux de figurines.",
  },
  socialFeed: {
    label: "Réseaux de l'éditeur",
    description:
      "Publie automatiquement les dernières publications des comptes déclarés dans l'onglet « Liens et réseaux » — sur la fiche du jeu et sur sa page « Réseaux ». Le fanion est l'autorisation de republier, les liens sont les sources : sans eux, la case ne fait rien.",
  },
} as const;

export type GameFeatureKey = keyof typeof GAME_FEATURES;

export const GAME_FEATURE_KEYS = Object.keys(GAME_FEATURES) as GameFeatureKey[];

export const GAME_FEATURE_OPTIONS = Object.entries(GAME_FEATURES).map(([value, feature]) => ({
  value: value as GameFeatureKey,
  ...feature,
}));

export function isGameFeatureKey(key: string): key is GameFeatureKey {
  return Object.hasOwn(GAME_FEATURES, key);
}

/**
 * Fanions à écrire en base à partir d'une saisie de formulaire.
 *
 * Trois règles, toutes pour que le document reste lisible et qu'un
 * enregistrement ne détruise rien :
 *
 *  - **une saisie absente ne touche à rien.** `undefined` et l'objet vide ne
 *    disent pas la même chose : le premier est « ce formulaire ne parle pas des
 *    fonctionnalités », le second « l'utilisateur les a toutes décochées ». Les
 *    confondre laisserait un client qui n'envoie pas le champ — un onglet resté
 *    ouvert sur la version précédente pendant un déploiement — effacer en
 *    silence tout ce qu'un jeu expose.
 *  - **seuls les fanions activés sont écrits.** Un fanion décoché disparaît du
 *    document plutôt que d'y rester en `false` — c'est déjà la convention du
 *    dépôt (`foil` sur une carte, `sealed` sur un exemplaire), et tout le code
 *    lit ces fanions par vérité.
 *  - **les clés inconnues de la table sont conservées.** Un fanion posé à la
 *    main en base pour une expérimentation ne doit pas être effacé par un
 *    simple passage dans le formulaire, qui ne sait pas qu'il existe.
 */
export function mergeGameFeatures(
  submitted: Partial<Record<GameFeatureKey, boolean>> | undefined,
  existing: Record<string, boolean | undefined> | undefined
): Record<string, boolean> {
  const enabledExisting = Object.entries(existing ?? {}).filter(
    ([, value]) => value === true
  ) as [string, boolean][];

  if (submitted === undefined) {
    return Object.fromEntries(enabledExisting);
  }

  const preserved = enabledExisting.filter(([key]) => !isGameFeatureKey(key));
  const enabled = GAME_FEATURE_KEYS.filter((key) => submitted[key]).map(
    (key) => [key, true] as [string, boolean]
  );

  return Object.fromEntries([...preserved, ...enabled]);
}

/**
 * Groupes de fonctionnalités : ce dont un genre de jeu a besoin, à cocher d'un
 * coup depuis l'administration ou le panneau « Configurer le jeu ».
 *
 * Un groupe n'est pas enregistré : il se lit à partir des fanions. Il est donc
 * « actif » quand toutes ses fonctionnalités le sont, « partiel » quand
 * certaines seulement le sont — ce qui arrive dès qu'on en coupe une à la main.
 * Le type du jeu ne coche rien tout seul : c'est l'admin qui décide.
 *
 * Une fonctionnalité peut appartenir à plusieurs groupes (Produits, Tournois).
 * Celles qu'aucun groupe ne nomme vont dans « Hors groupe ».
 */
export const GAME_FEATURE_GROUPS = [
  {
    id: "rolePlaying",
    label: "Jeu de rôle",
    features: ["characters", "campaigns", "library", "products"],
  },
  {
    id: "cardGame",
    label: "Jeu de cartes",
    features: ["cards", "collection", "decks", "deckChecker", "meta", "tournaments", "cubes"],
  },
  {
    id: "miniatures",
    label: "Figurines",
    features: ["products", "battleReports", "tournaments"],
  },
  {
    id: "rules",
    label: "Règles",
    features: ["rules", "policies", "quizz"],
  },
  {
    id: "news",
    label: "Actualités",
    features: ["news", "socialFeed"],
  },
] as const satisfies readonly { id: string; label: string; features: readonly GameFeatureKey[] }[];

export type GameFeatureGroupId = (typeof GAME_FEATURE_GROUPS)[number]["id"];

export type GameFeatureGroup = {
  id: GameFeatureGroupId | "other";
  label: string;
  features: readonly GameFeatureKey[];
};

/** Les groupes, suivis de « Hors groupe » pour ce qu'aucun ne nomme (Jouer, Minuteurs). */
export function gameFeatureGroups(): GameFeatureGroup[] {
  const grouped = new Set<GameFeatureKey>(GAME_FEATURE_GROUPS.flatMap((group) => group.features));
  const others = GAME_FEATURE_KEYS.filter((key) => !grouped.has(key));
  return [
    ...GAME_FEATURE_GROUPS,
    ...(others.length > 0 ? [{ id: "other" as const, label: "Hors groupe", features: others }] : []),
  ];
}

/** Le groupe qu'on propose d'activer quand un jeu prend ce type. */
export const GROUP_FOR_GAME_TYPE: Partial<Record<string, GameFeatureGroupId>> = {
  RolePlaying: "rolePlaying",
  TCG: "cardGame",
  Miniatures: "miniatures",
};

export type GameFeatureFlags = Partial<Record<GameFeatureKey, boolean>>;

export type GroupState = "on" | "partial" | "off";

/** Combien de fonctionnalités du groupe sont actives, et ce que cela donne. */
export function groupState(
  group: Pick<GameFeatureGroup, "features">,
  features: GameFeatureFlags
): { enabled: number; total: number; state: GroupState } {
  const enabled = group.features.filter((key) => features[key] === true).length;
  const total = group.features.length;
  return { enabled, total, state: enabled === total ? "on" : enabled === 0 ? "off" : "partial" };
}

/**
 * Les fanions après un clic sur l'interrupteur d'un groupe.
 *
 * Un groupe partiel ou éteint s'allume en entier : c'est le « tout d'un coup »
 * demandé. Un groupe entièrement actif s'éteint, sauf les fonctionnalités
 * qu'un autre groupe entièrement actif utilise aussi : couper « Figurines » ne
 * doit pas retirer les Produits d'un jeu de rôle.
 */
export function toggleGroup(
  group: GameFeatureGroup,
  features: GameFeatureFlags,
  groups: GameFeatureGroup[] = gameFeatureGroups()
): GameFeatureFlags {
  const next: GameFeatureFlags = { ...features };

  if (groupState(group, features).state !== "on") {
    for (const key of group.features) next[key] = true;
    return next;
  }

  const kept = new Set<GameFeatureKey>(
    groups
      .filter((other) => other.id !== group.id && groupState(other, features).state === "on")
      .flatMap((other) => other.features)
  );
  for (const key of group.features) {
    if (!kept.has(key)) next[key] = false;
  }
  return next;
}
