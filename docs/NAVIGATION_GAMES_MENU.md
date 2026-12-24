# La barre de navigation et son menu « Jeux »

## La barre

Cinq rubriques : Jeux, Évènements, Lieux, Mon espace, Social. Un visiteur a « Découvrir
Joutes » à la place des deux dernières. À droite : la recherche, « Créer », les
notifications et le compte (langue, thème et administration compris).

- `components/Header.tsx` assemble la barre ; ses morceaux sont dans
  `components/navigation/bar/`.
- `components/navigation/bar/entries.ts` est la seule liste des liens. Ordinateur,
  tablette et téléphone la lisent : ajouter une entrée, c'est l'ajouter là.
- `lib/navigation/sections.ts` dit à quelle rubrique appartient une adresse. Une
  nouvelle section du site s'y déclare, sans quoi le fanion ne s'accroche nulle part.
- Le fanion prend l'accent du jeu sur ses pages (`HeaderWithGames` passe les accents).
- Sous 768 px, les rubriques sont des onglets en bas (`PhoneTabs`) et leurs panneaux des
  volets.

La barre reste en haut au défilement. Tout ce qui se colle à un bord de l'écran se place
donc avec `--nav-top` et `--nav-bottom` (`app/globals.css`) : `top-(--nav-top)`,
`bottom-(--nav-bottom)`, jamais `top-0`. Une page qui a ses propres onglets en bas les
marque `data-own-tabs` : ceux du site s'effacent.

# Le menu « Jeux »

## Le problème

Le menu déroulant « Jeux » proposait les jeux **suivis** par l'utilisateur, et à
défaut trois jeux de la plateforme. Suivre un jeu et le pratiquer ne sont
pourtant pas la même chose : on suit un jeu pour son actualité, ses événements,
la sortie d'une extension, sans forcément vouloir ses outils sous la main tous
les jours. Un joueur qui suit huit jeux se retrouvait donc avec un menu de huit
entrées — plus long à parcourir que la page « Tous les jeux ».

## Ce que le menu propose

Trois sources, de la plus personnelle à la plus générique. La règle vit dans
`lib/games/nav-menu.ts`, module pur testé par `lib/games/nav-menu.test.ts`.

| Situation | Ce que le menu montre |
| --- | --- |
| Des favoris | Les favoris |
| Pas de favori, des jeux suivis | Les jeux suivis |
| Ni l'un ni l'autre (visiteur compris) | Les jeux par défaut de la plateforme |

Un **favori** est un jeu mis en avant **parmi les jeux suivis** — le seul choix
explicite de l'utilisateur, il passe donc devant. Il se pose de deux endroits :
l'étoile de la fiche du jeu, à côté du bouton « Suivre » (elle n'y apparaît que
pour un jeu suivi), et la section « Mes jeux suivis » de `/account`.

L'engrenage du coin mène au choix des favoris (`/account?tab=games`). Un visiteur ne
le voit pas : il n'a pas de jeux à choisir.

Le plafond de cinq entrées s'applique **après** le choix de la source, jamais à
la lecture des jeux suivis : un favori posé sur le huitième jeu suivi
disparaîtrait sinon du menu qu'il est censé commander.

## Les outils du jeu désigné

Le panneau tient en deux colonnes : les jeux à gauche, à droite les outils les plus
utilisés de celui qu'on désigne (`menuToolLinks`), puis « Tous les outils… ». Aucun
sous-menu en cascade. À la souris, survoler un jeu le désigne et cliquer ouvre sa
fiche ; au clavier et au doigt, le premier geste ne fait que le désigner. Sur les
pages d'un jeu, le panneau s'ouvre sur lui.

## Structure technique

- `lib/games/nav-menu.ts` — `selectMenuGames`, `gameToolLinks`, `menuToolLinks`.
  Sans accès à la base ni à React, donc testable.
- `lib/types/User.ts` — `favoriteGames`, toujours un sous-ensemble de `games`.
- `lib/users/document.ts` — la conversion d'un document `user`. Elle est
  explicite champ par champ : un champ ajouté au type sans l'être ici est écrit
  en base et perdu à chaque lecture. C'est arrivé aux favoris ; un test le
  vérifie désormais sur le type entier.
- `lib/db/users.ts` — `addFavoriteGameToUser` (refusé si le jeu n'est pas suivi),
  `removeFavoriteGameFromUser`, et `removeGameFromUser` qui retire le favori avec
  le suivi : un favori orphelin resterait invisible et intouchable.
- `app/api/users/me/games` — rend `gameIds`, `games` (nom, slug, visuel et
  fanions des outils) et `favoriteGameIds`.
- `app/account/actions.ts` — `setFavoriteGameAction`.
- `app/account/GamesManager.tsx` et
  `app/games/[gameSlugOrId]/FavoriteGameButton.tsx` — l'étoile, en affichage
  optimiste : le serveur peut refuser, l'étoile revient alors en arrière. La
  fiche du jeu ne la rend que pour un jeu suivi, une action vouée à échouer
  n'ayant pas à être proposée.
- `components/navigation/bar/GamesPanel.tsx` — le panneau, et son volet de téléphone.
- `lib/games/games-changed.ts` — le signal `joutes:games-changed`. L'en-tête est
  un composant client : `router.refresh()` rejoue les composants serveur mais lui
  laisse son état, et le menu resterait en retard d'un suivi ou d'un favori
  jusqu'au prochain chargement complet. Tout ce qui modifie ces listes l'émet ;
  l'en-tête relit à ce moment-là.
