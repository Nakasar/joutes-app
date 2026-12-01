# Collection de produits — figurines et jeux de rôle

Ouverture de la collection aux jeux qui ne se jouent pas avec des cartes. Un
joueur de figurines ne collectionne pas des numéros de collection : il achète
des **produits** — boîtes, blisters, coffrets — dont certains **en contiennent
d'autres**, et ce qu'il suit vraiment, c'est sa gamme de figurines.

Le chemin des cartes n'est pas forké : deux collections Mongo neuves s'ajoutent
à côté, et `lib/db/collection.ts` ne change qu'en un point.

## Principes

- **Le contenu fait le contenant, pas le type.** `kind` (boîte, figurine,
  accessoire…) n'est qu'une facette d'affichage et de filtre. Ce qui décide
  qu'un produit en contient d'autres, c'est `contents` — sinon une boîte dont
  le contenu n'est pas encore saisi se comporterait comme un contenant vide, et
  un blister de trois figurines comme une figurine seule.
- **Un seul niveau d'imbrication.** Un produit qui a un contenu ne peut pas
  figurer dans le contenu d'un autre. Une boîte d'armée contient des figurines,
  pas des boîtes.
- **Ajouter une boîte ajoute ses figurines**, chacune sachant de quelle boîte
  elle est sortie. Retirer la boîte retire ce qu'elle a apporté ; une figurine
  détachée y survit.
- **La complétude se compte en références**, pas en unités.

## Le catalogue — `products`

| Champ | Rôle |
| --- | --- |
| `gameId` | Jeu propriétaire du catalogue |
| `id` | Identifiant **unique par jeu**, figé après création |
| `name`, `kind`, `image` | Identité et présentation |
| `setCode` | Gamme ou vague — l'équivalent du `setCode` d'une carte |
| `contents` | `[{ productId, quantity }]` ; absent = produit feuille |
| `attributes` | Attributs propres au jeu (faction, socle, points…) |

Deux différences avec `cards`, l'une et l'autre délibérées :

- **`id` est unique par jeu**, garanti par un index. `cards.id` ne l'est pas (le
  catalogue porte une ligne par langue), ce qui oblige toutes les agrégations de
  `lib/db/collection.ts` à un `$arrayElemAt` défensif. On ne reproduit pas ce
  défaut.
- **`attributes` est imbriqué**, là où ceux d'une carte sont écrits à la racine
  du document. Sur un catalogue neuf, plus de liste de champs réservés à
  défendre, et leur relevé se réduit à un `$objectToArray: "$attributes"`.

**L'identifiant est figé après création.** Il est référencé par les exemplaires
en collection *et* par le contenu des autres produits : le renommer demanderait
une cascade sur deux collections. Le formulaire le verrouille en édition, et
l'action serveur ignore celui qu'on lui passe.

### Composition

`lib/products/contents.ts` tranche, sans toucher à la base :

| Cas | Résultat |
| --- | --- |
| Le produit se cite lui-même | refusé |
| Une référence n'existe pas dans ce jeu | refusée, l'identifiant est rendu tel quel |
| La référence a elle-même un contenu | refusée, en la nommant |
| Le produit édité gagne un contenu alors qu'il est déjà cité ailleurs | refusé |
| Le même identifiant figure deux fois | fusionné, quantités additionnées |

Les messages **nomment le produit fautif** : coller une liste et lire « données
invalides » ne dit pas quoi corriger.

## La possession — `collection-products`

**Un document par exemplaire physique**, comme `collection-cards` : pas de champ
quantité, le nombre d'exemplaires est un `count()`. Propriétaire `userId` **ou**
`playGroupId`, jamais les deux.

Deux champs portent la particularité du modèle :

- **`gameId` est écrit sur l'exemplaire.** `collection-cards` ne le porte pas :
  le jeu n'y est atteignable que par jointure vers `cards`, si bien que la vue
  d'ensemble énumère les jeux depuis le catalogue de cartes. Sans ce champ, un
  jeu de figurines — qui n'a aucune carte — n'apparaîtrait jamais dans
  `/collection`.
- **`fromProductEntryId` désigne un exemplaire**, pas un produit du catalogue.
  Différence avec le `fromBoosterId` des boosters, qui vise un objet personnel :
  `products` est un catalogue partagé. Deux boîtes identiques restent deux
  objets distincts, et chaque figurine sait de laquelle elle est sortie.

### Attributs par exemplaire

`paintState` est une **échelle ordonnée** — non montée, montée, sous-couchée, en
cours, peinte, socle terminé — et non plusieurs booléens : une figurine progresse
de façon monotone, et un axe unique donne une statistique lisible. `sealed`
marque un produit encore sous blister ; il n'est écrit que lorsqu'il vaut `true`,
comme le `foil` d'une carte. `obtainedAt`, `acquisitionPrice` et
`acquisitionCurrency` sont ceux des cartes, réutilisés tels quels.

## Ajouter une boîte

1. L'exemplaire de boîte est inséré.
2. Une entrée est insérée **par unité** du contenu retenu, portant
   `fromProductEntryId`.

**L'ordre compte.** Aucune session Mongo n'est ouverte — le dépôt n'en utilise
nulle part, et le replica set n'est pas garanti. Un incident entre les deux
écritures laisse donc une boîte sans contenu, que l'interface sait montrer et
réparer. L'ordre inverse laisserait des figurines orphelines, impossibles à
rattacher.

**Ce qui s'hérite, et ce qui ne s'hérite pas :**

| Attribut | Hérité ? | Pourquoi |
| --- | --- | --- |
| `obtainedAt` | oui | tout est entré dans la collection le même jour |
| `sealed` | oui | une boîte scellée n'a pas de figurines montées |
| `paintState` | oui, « non montée » par défaut | elles sortent de la boîte |
| `acquisitionPrice` | **non** | recopier le prix de la boîte sur chacune de ses figurines doublerait la valeur de la collection |

L'utilisateur peut **décocher** une partie du contenu à l'ajout : une boîte
d'occasion arrive rarement complète.

### Retirer, détacher

- **Retirer un exemplaire de conteneur** retire ce qu'il a apporté et qui y est
  encore rattaché, en un seul `deleteMany`. Le bouton annonce le nombre avant
  confirmation.
- **Détacher** (`PATCH { detach: true }`) retire `fromProductEntryId` : « je l'ai
  sortie de la boîte », elle survivra à son retrait. **À sens unique** — il
  n'existe pas de rattachement, la provenance décrit d'où une figurine est
  sortie, pas où elle est rangée.
- **Desceller un conteneur** descelle ce qu'il a apporté et qui l'était encore :
  « j'ai ouvert la boîte » vaut pour tout ce qu'elle contenait.

## Les deux complétudes

Elles sont distinctes, toutes deux utiles, et portent des noms différents.

| | Portée | Question |
| --- | --- | --- |
| `contentCompletion` | un produit du **catalogue**, toutes provenances confondues | « ai-je déjà tout ce qu'il y a dedans ? » |
| `boxCompletion` | un **exemplaire** possédé | « rien n'est sorti de cette boîte-là ? » |

La première a un sens **même pour une boîte qu'on ne possède pas** — inutile de
l'acheter, j'ai déjà tout dedans — et c'est elle que porte la grille. La seconde
n'apparaît que sur la fiche d'un exemplaire.

Les deux se comptent en **références** : une boîte de huit figurines dont deux
sont jumelles affiche « 7/7 ». Compter les unités ferait dépendre l'indicateur du
nombre d'exemplaires, ce qu'aucun joueur ne lit ainsi.

## Complétion d'un jeu

« Master Set » et « Game Set » ne veulent rien dire pour une gamme de figurines.
Trois axes les remplacent :

| Axe | Numérateur / dénominateur |
| --- | --- |
| **Catalogue** | produits distincts possédés / produits du jeu |
| **Figurines** | produits **feuilles** distincts possédés / total |
| **Peinture** | exemplaires peints ou terminés / exemplaires de produits feuilles |

C'est le deuxième qui compte pour un joueur : les boîtes sont un moyen, la gamme
est la fin. Seules les feuilles entrent au dénominateur de la peinture — une
boîte y plafonnerait le taux sous les 100 %, pour toujours.

`ProductCollectionStats` est un type **parallèle** à `GameCollectionStats`, et
non un champ optionnel de celui-ci : ce dernier est lu par les écrans de
collection, ceux des groupes de jeu, l'application mobile et `openapi.yaml`, et
tous ses champs parlent de cartes. La fusion par jeu se fait dans la vue.

Pour la même raison, **`CollectionOverview.totalCopies` garde son sens** — les
exemplaires de cartes. Les produits ont leurs propres champs
(`productGames`, `totalProductCopies`, `productsOwned`, `productsTotal`).

**Les trois axes ne comptent qu'une édition à la fois** — celle en cours du jeu,
sauf demande contraire. Une gamme qui change d'édition ne se collectionne pas en
repartant de zéro : compter la première avec la seconde ferait tomber la
complétion d'un joueur à jour sans qu'il ait rien perdu, et le catalogue d'un jeu
qui en compte trois ne serait plus complétable par personne.

Le périmètre est un paramètre de `getProductGamesStats`, pas une chaîne :

| Périmètre | Ce qui est compté | Qui le demande |
| --- | --- | --- |
| `current` (défaut) | l'édition en cours de **chaque** jeu | la vue d'ensemble, qui calcule pour tous les jeux d'un coup |
| `edition` | une édition nommée | l'écran de collection, qui suit son sélecteur |
| `all` | tout le catalogue | le même écran, sur « toutes les éditions » |

Ce troisième cas est ce qui interdisait de se contenter d'une édition résolue :
la vue d'ensemble n'a pas d'écran où choisir, et chaque jeu y a la sienne. Le
relevé se fait donc en une requête, avec un `$or` par jeu plutôt qu'un `$in`.

Les statistiques rendues portent l'édition qu'elles couvrent
(`ProductCollectionStats.edition`, absente pour « toutes ») : une complétion qui
ne compte qu'une partie du catalogue doit dire laquelle, sur le site comme dans
l'application mobile.

## À l'écran

Trois états se lisent sur une tuile, et ils ne disent pas la même chose :

| État | Rendu |
| --- | --- |
| Possédé | anneau émeraude, pastille `×n` — comme une carte |
| Non possédé | visuel atténué et désaturé |
| Contenu partiel | pastille « 5/8 » |
| Contenu complet | pastille émeraude « 8/8 » |
| **Contenu complet sans posséder le produit** | **anneau ambre** |

L'anneau ambre est le seul indicateur qui change une décision d'achat ; il ne
s'allume donc que là, jamais sur une boîte déjà possédée.

L'image d'un produit est **carrée**, quand celle d'une carte est en 3/4 : la
différence de gabarit dit à elle seule qu'on ne regarde pas des cartes.

Le choix « j'ai la boîte » ou « j'ai juste cette figurine » ne pose jamais de
question : il se joue à l'endroit du clic. Ajouter depuis l'en-tête ajoute le
produit, avec la case « ajouter aussi le contenu » cochée d'avance et chiffrée ;
ajouter depuis une ligne du contenu n'ajoute que cette figurine.

## Chercher et filtrer

Le catalogue se parcourt **comme la galerie de cartes** : une colonne de filtres
à demeure sur la gauche, et une barre de recherche qui accepte la même syntaxe
(`faction:Rebelles points<=8 commando`). Ce n'est pas une ressemblance de façade
— c'est le même code : `CardSearchInput`, `CardFacetFilters` et
`parseSearchSyntax` servent les deux écrans. Deux choses seulement diffèrent, et
elles tiennent dans `lib/products/search.ts` :

| | Cartes | Produits |
| --- | --- | --- |
| Vocabulaire commun | `set`, `type`, `lang` | `set`, `kind` |
| Traduction des critères | expression Meilisearch | filtre Mongo sur `attributes.<clé>` |

**Les facettes sont relevées, jamais déclarées.** `getGameProductFacets` compte
les attributs que les produits d'un jeu portent vraiment : plage min–max pour
ceux qui sont numériques, liste de valeurs pour les autres. Aucun jeu n'est
nommé dans le code — Legion obtient une facette `faction` parce que son import
en pose une, et en obtiendrait une de plus le jour où un administrateur saisit
des points.

Trois familles restent dehors, faute d'un contrôle qui les servirait :
l'**édition**, qui a son propre sélecteur et décide en plus du périmètre des
statistiques ; les **booléens**, qu'une pastille à cocher rendrait ambigus ; les
attributs à plus de quarante valeurs distinctes ou à une seule — un filtre qui ne
retire jamais rien n'en est pas un.

**Rien n'est construit à partir de ce que l'appelant envoie.** Une clé qui n'est
pas une facette du jeu et une valeur que la facette ne déclare pas sont écartées,
par `parseCardSearchCriteria` puis à nouveau par `productFacetMatch` : les
critères d'un agent ne décident pas de ce sur quoi on interroge la base.

**La saisie est relue côté serveur**, comme pour les cartes : un rendu serveur et
un appel d'API filtrent donc comme l'écran, sans que le navigateur ait à traduire
quoi que ce soit. Un token l'emporte sur la liste déroulante correspondante —
`set:LEG` filtre la gamme même si la liste dit « toutes » —, tandis que les
critères d'attributs de la colonne et de la saisie se cumulent.

**Les deux routes de catalogue lisent la même fonction.** `getProductCollection`
prend un propriétaire `null` pour le catalogue public : il n'y a alors ni
possession ni statistiques, mais filtres, éditions et syntaxe se comportent à
l'identique — une correction sur l'un profite à l'autre.

## Activer un jeu

1. Cocher **Produits** dans les fonctionnalités du jeu, depuis `/admin/games`.
2. Créer les index : `npm run indexes`. **À faire avant
   tout import** — l'unicité de `{gameId, id}` est ce qui évite de reproduire le
   défaut de `cards.id`.
3. Saisir le catalogue depuis `/admin/products`, figurines d'abord, boîtes
   ensuite : une boîte ne peut référencer que des produits déjà créés.

### Importer un catalogue

Quand la gamme est publiée quelque part, un script vaut mieux qu'une saisie :

```bash
node --conditions=react-server --import ./scripts/ts-paths-hook.mjs \
  scripts/games/shatterpoint/import-products.ts --dry-run
```

| Jeu | Script | Source |
| --- | --- | --- |
| Star Wars: Shatterpoint | `scripts/games/shatterpoint/import-products.ts` | l'API de shatterpoint-miniatures.eu |
| Star Wars: Legion | `scripts/games/legion/import-products.ts` | les pages galerie et notices de montage d'atomicmassgames.com |
| Star Wars: Legion — contenu des boîtes | `scripts/games/legion/import-contents.ts` | les fiches produit d'atomicmassgames.com et le wiki Fandom |
| Star Wars, jeu de rôle (FFG/Edge) | `scripts/games/rpg/import-star-wars.ts` | le catalogue d'Edge Studio, sites français et anglais |
| La Légende des Cinq Anneaux, 5e édition | `scripts/games/rpg/import-l5r.ts` | le catalogue d'Edge Studio, sites français et anglais |
| Dungeons & Dragons, révision 2024 | `scripts/games/rpg/import-dnd.ts` | les fiches des livres d'AideDD |
| L'Appel de Cthulhu, 7e édition (Chaosium/Edge), VF | `scripts/games/rpg/import-cthulhu.ts` | le catalogue d'Edge Studio (`CTH`, `CMT`, `CTMT`) |
| L'Anneau Unique, 2e édition, VF | `scripts/games/rpg/import-one-ring.ts` | le catalogue d'Edge Studio (`OR2`) |
| The Witcher, VF | `scripts/games/rpg/import-witcher.ts` | la page de gamme de la boutique d'Arkhane Asylum |

Chacun ne fait que **bâtir sa liste de produits** ; le reste — recopie des
images, protection de la saisie manuelle, écriture, bilan — vit une seule fois
dans `scripts/games/product-import.ts`. Un troisième jeu n'a que sa source à
écrire.

Trois points rendent un import rejouable, et valent pour tous :

- **Les images sont recopiées sur Vercel Blob.** `next.config.ts` n'autorise
  `next/image` qu'à charger depuis ce domaine ; un lien vers le site source ne
  s'afficherait pas. Le chemin de destination est déterministe, si bien qu'une
  seconde exécution n'envoie rien.
- **`attributes` n'est jamais remplacé en bloc.** Chaque attribut connu de la
  source est écrit sous sa propre clé (`attributes.faction`), si bien que ce
  qu'un administrateur a saisi à côté — points, mission, ce que la source ignore
  — survit aux imports suivants.
- **Les produits retouchés à la main sont épargnés** — ceux qui portent un
  `manuallyEditedAt` — sauf `--force`. L'import corrige le reste : c'est ainsi
  que « Yub Nub », saisi en figurine, redevient une boîte.

### Les factions de Legion

La galerie d'AMG range chaque produit sous une ou plusieurs factions, et
l'import les pose en attribut `faction` — d'où la facette qui apparaît dans la
colonne de filtres, et le `faction:"Rebel Alliance"` que la barre de recherche
accepte.

**Les libellés sont lus sur la page**, en regard des classes du thème (« Star
Wars: Legion Rebel Alliance » pour `star-wars-legion-rebel-alliance`), et non
inscrits dans le script : Legion a gagné deux factions depuis sa sortie, la
prochaine entrera au catalogue sans qu'on touche au code.

**La valeur est toujours une liste**, même à une seule faction — un paquet de
cartes en couvre six, et une clé tantôt chaîne tantôt tableau se filtrerait mal
et se saisirait plus mal encore.

**Seule la galerie classe par faction** : les produits qui n'y sont plus — l'ère
FFG pour l'essentiel, mais aussi des références AMG épuisées — n'en portent
aucune, 89 sur 152 aujourd'hui. Le bilan de fin d'exécution les compte, et une
faction saisie à la main survit aux imports suivants.

## Les éditions

Certaines gammes traversent plusieurs **éditions** — des versions du jeu qui ne
sont pas toujours compatibles. Star Wars: Legion en compte deux : une boîte de la
première ne se joue pas avec les règles de la seconde, et un joueur a besoin de
le savoir avant d'acheter.

| | Où | Quoi |
| --- | --- | --- |
| L'édition d'un produit | attribut `edition` | une valeur libre, saisie ou posée par un import |
| L'édition **en cours** | `games.currentProductEdition` | réglée depuis `/admin/products` |

**L'édition est un attribut, pas un champ.** La plupart des jeux n'en ont pas :
un champ de plus sur tous les produits de la plateforme pour deux gammes serait
mal placé. En attribut, elle hérite sans une ligne de la saisie, du relevé et de
l'autocomplétion de `/admin/products` — et une correction manuelle survit aux
imports suivants, qui n'écrivent que les attributs qu'ils connaissent, chacun
sous sa propre clé.

**Un produit sans édition n'appartient à aucune.** Il ne ressort d'aucun filtre
d'édition, seulement de « toutes ». C'est ce qui donne son sens au réglage —
« dernière édition » veut dire ce qu'il dit —, et c'est aussi le piège : une
gamme mal étiquetée disparaît des écrans. L'administration affiche donc, sous le
réglage, combien de produits portent quelle édition et combien n'en portent
aucune, avec ce que le choix rendra visible.

**Le défaut est posé côté serveur**, dans les deux routes de catalogue, et non
dans chaque écran : le site, l'application mobile et les agents lisent les mêmes
routes, et « par défaut, la dernière édition » doit valoir pour tous. Un client
qui veut tout le catalogue le demande, avec `edition=all`.

Sur une tuile, l'édition ne s'affiche **que lorsqu'elle n'est pas celle en
cours** : c'est l'exception qu'il faut signaler, pas la règle.

**Un catalogue sans contenu reste un catalogue.** Shatterpoint publie l'unité par
unité ce que contient chaque boîte, Legion non — Atomic Mass Games n'en dit rien
d'exploitable. L'import de catalogue écrit donc 152 feuilles, sans une seule
ligne de `contents`, et c'est déjà ce qu'il faut pour suivre une collection. Le
contenu s'ajoute ensuite, sans toucher aux identifiants, qui eux sont figés :
c'est ce que fait `import-contents.ts`.

### Les figurines des boîtes Legion

`scripts/games/legion/import-contents.ts` remplit le `contents` des boîtes en
croisant deux sources incomplètes :

| Source | Ce qu'elle publie | Portée mesurée |
| --- | --- | --- |
| Fiche produit d'AMG, « WHAT'S INCLUDED » | un **nombre** de figurines, jamais lesquelles | 25 des 64 produits encore au catalogue |
| Wiki Fandom, `Included Components / Miniatures` | une **liste** quantifiée | 75 pages, l'ère FFG surtout |

**L'éditeur a raison sur les nombres, le wiki sur les noms.** Quand les deux
s'accordent, la liste du wiki est reprise telle quelle ; quand la boîte ne
contient qu'une sorte de figurine, la liste est recalée sur le compte d'AMG — le
wiki décrit la boîte FFG de 7 Rebel Troopers là où AMG en met 11 dans la sienne ;
quand plusieurs sortes cohabitent et que les totaux divergent, on ne sait pas
répartir l'écart et une figurine générique prend le compte d'AMG. Chaque
désaccord est nommé dans le bilan.

**Une feuille par boîte, jamais partagée.** « Range Troopers » existe en `SWL117`
et en `SWQ89` : deux sculpts, deux comptes, deux éditions. Une figurine partagée
ferait dépendre la complétion d'une édition des boîtes de l'autre. L'identifiant
dérive donc de la boîte — `SWQ15-rebel-trooper` — et la figurine hérite de son
édition et de ses factions, mais d'aucune image : celle de la boîte montrerait la
boîte.

**Le script ne devine pas.** Sur 134 boîtes, 60 sont décrites et 74 restent des
feuilles, que le bilan nomme une à une — à saisir depuis `/admin/products`, où la
saisie survit aux exécutions suivantes. Le wiki étant une source communautaire
(CC BY-SA), ce qu'il propose se relit : `--dry-run` montre boîte par boîte ce qui
serait écrit et d'où ça vient.

## Les gammes de jeu de rôle

Un jeu de type **« Jeu de Rôle »** (`RolePlaying`) a le **profil « livres »**
(`productProfileOf`, `lib/products/profile.ts`) ; tous les autres gardent le
profil « figurines ». Le catalogue et la possession sont les mêmes ; seuls
changent ce que l'on note sur un exemplaire et ce que l'on compte.

**Un exemplaire de livre** porte un `format` (`print`, `pdf`, `printAndPdf`,
« Papier » par défaut) et, s'il existe sur papier, un `condition` (Neuf, Très
bon, Bon, Abîmé). Jamais d'état de peinture. Il peut être **prêté** : c'est le
`borrowedBy` déjà présent, saisi depuis la fiche produit.

**Les attributs** sont ceux de `RPG_ATTRIBUTES` (`lib/constants/rpg-products.ts`) :

| Clé | Contenu |
| --- | --- |
| `language` | `FR` ou `EN` : la langue de l'impression |
| `category` | Livre de base, Supplément, Aventure, Écran, Boîte d'initiation, Dés… |
| `work` | le **titre commun** à une VF et à sa VO |
| `isbn` | l'ISBN-13 (code-barres `978`/`979`) |
| `ean` | le code-barres EAN-13 d'un produit sans ISBN (Edge imprime des EAN maison `3558380…`, `8435407…`) |
| `sku`, `releaseDate`, `pages`, `publisher` | ce que la source en dit |
| `variant` | la variante d'impression (« Collector », « Édition limitée »…) ; absente pour l'impression standard |

`work`, `sku`, `isbn`, `ean`, `releaseDate` et `pages` identifient un produit plus
qu'ils ne le classent (`IDENTITY_ATTRIBUTES`) : ils sont relevés comme facettes
`hidden`, si bien qu'ils restent des champs de la recherche (`sku:ESSWE07FR`)
sans devenir des pastilles de la colonne de filtres.

Un exemplaire porte les champs de son monde, jamais ceux de l'autre : le
`PATCH` refuse (400) un état de peinture sur un livre, un format ou un état sur
une figurine, et un état sur un exemplaire en PDF seul
(`entryPatchError`, `lib/products/entry-fields.ts`).

Dans la vue d'ensemble de la collection, les jeux à produits se rangent en
trois sections : figurines (type « Jeu de Figurines »), jeux de rôle, et les
autres jeux qui auraient des produits, sans barre de peinture. La collection
d'un groupe de jeu ne les montre pas encore : elle n'a pas de page produits.

**La complétion se compte en titres** (`bookCompletion`,
`lib/collection/book-completion.ts`) : un titre est possédé dès qu'une de ses
impressions l'est, si bien qu'un livre eu en VF et en VO ne compte qu'une fois.
La page de collection montre trois barres — titres, livres de base,
impressions — et une par ligne quand la gamme en a plusieurs (les trois lignes
de Star Wars). La fiche d'un livre liste ses autres langues.

**Les variantes** (collector, édition limitée, couverture alternative) sont
des produits à part : chacune a son propre code-barres, se possède et se
scanne à part, mais partage le `work` de l'impression standard et compte donc
pour le même titre. L'attribut `variant` les nomme ; ce n'est pas `edition`,
qui règle l'édition en cours du jeu. La tuile porte un badge violet, la
colonne de filtres une facette « Variante » dont la valeur **Standard**
désigne les produits sans variante (`withStandardVariant`, traduit en
`$in: [..., null]` par `productFacetMatch`). La fiche range les autres
impressions du titre en « Autres versions » (même langue) et « Traductions »
(`splitPrintings`, `lib/products/printings.ts`).

Dans `/admin/products`, **Variante de** choisit l'impression standard et en
reprend le nom, la ligne, le type et les attributs, sauf code-barres,
référence, date et variante (`variantDraft`, `lib/products/variants.ts`) ;
l'identifiant proposé est celui du standard suffixé (`ESOR202FR-collector`).
Un standard qui n'avait pas de `work` reçoit son propre identifiant comme
ouvrage. Les collectors vendus par Kickstarter (L'Anneau Unique) ne sont dans
aucun catalogue : ils se saisissent ainsi.

**Les imports.** Edge Studio numérote chaque livre une fois et ne change que le
suffixe de langue (`ESSWE07EN` / `ESSWE07FR`) : la référence relie la VF et la
VO, et la référence sans langue (`SWE07`) devient le `work`. La catégorie est
lue sur la VO, Edge France rangeant ses aventures parmi les suppléments. Pour
D&D, AideDD donne sur chaque fiche la sortie VO, la sortie VF et le titre
français ; est retenu ce qui est sorti en VO depuis le 17 septembre 2024
(Player's Handbook 2024), et une VF n'est créée qu'une fois parue. Les livres
annoncés sont nommés dans le bilan et entrent à l'exécution qui suit leur
sortie. *Aventures à Rokugan* (L5A sur les règles de D&D 5e) est un autre jeu
et n'est pas importé.

Edge ne publie que la VF de L'Appel de Cthulhu et de L'Anneau Unique : leurs
VO (Chaosium, Free League) n'ont pas de catalogue lisible en ligne. Une gamme
Edge peut avoir plusieurs préfixes de référence (`skuPrefixes`) ; Edge écrit
parfois un tiret avant la langue (`ESCTH20-FR`), oublie la langue d'un livre
(`ESOR204`, rangé alors dans la langue du site) ou marque `ML` un produit sans
langue (`ESOR200ML`, des dés).

Arkhane Asylum ne publie que des VF ; un produit y prend le numéro de sa fiche
(`arkhane-177`), et les fiches « PDF » ne font pas un produit de plus.

**Les codes-barres.** Ni Edge ni AideDD ne donnent d'ISBN, et la BnF ne
catalogue pas ces livres. Les imports Edge et D&D les lisent dans le plan du
site de Philibert (`scripts/games/rpg/philibert-barcodes.ts`), qui termine
l'adresse de chaque fiche par le code-barres imprimé. L'appariement se fait
par titre, dans les rayons de la gamme et la langue du produit : une fiche
n'est retenue que si elle ressemble franchement au titre et qu'aucune autre
n'en est aussi proche (deux tirages du même livre, 2014 et 2024 sous le même
nom) ; sinon le produit est nommé dans le bilan, et son code se saisit à la
main. Philibert ne vend plus la plupart des VO d'Edge : elles restent souvent
sans code. `--skip-barcodes` saute cette étape.

Les fiches Philibert d'une **variante** (`variants` de la gamme : `limited
edition`, `collector s edition` pour D&D) ne donnent pas leur code au
standard : `addVariants` en fait des produits à part, rattachés au standard
dont le titre leur ressemble selon la même règle, sans couverture (celle du
standard n'est pas la leur). Une variante sans standard dans l'import (un
livre 2014, ou un titre que Philibert allonge) est nommée dans le bilan. Les
coffrets VO de Cthulhu (*Masks of Nyarlathotep*, *Malleus Monstrorum*) n'ont
pas de standard importé : ils se saisissent dans l'admin.

Les gammes sans catalogue lisible en ligne (Sans Détour v6 et v7, les VO de
Chaosium, Free League et R. Talsorian, Te Deum pour un Massacre, Alien, Dune,
Trudvang Chronicles) se saisissent depuis `/admin/products`, comme tout
produit : c'est le choix de Kevin (2026-11-30).

Pour les activer en production :

1. Mettre le jeu générique « Jeu de Role » et les jeux des gammes dans le
   type « Jeu de Rôle » depuis `/admin/games`, en cochant **Produits** pour ces
   derniers. Les scripts cherchent les slugs `sw-rpg`, `l5r`, `dnd`,
   `cthulhu`, `one-ring` et `witcher-rpg` (ou celui passé par `--game`) et ne
   créent jamais de jeu.
2. `npm run indexes`.
3. Lancer chaque import avec `--dry-run`, lire le bilan, puis sans.

## Infos de l'éditeur et suivi des livres (issues #457 et #460)

**Ce que dit l'éditeur** est fait d'attributs du produit, saisis dans la
section « Infos de l'éditeur » de `/admin/products` pour une gamme de jeu de
rôle (`ProductEditorInfoFields`) et relus par `readEditorInfo`
(`lib/products/editor-info.ts`) :

| Clé | Contenu |
| --- | --- |
| `summary` | l'accroche, visible de tous ; reprise de la fiche Edge à l'import (`<p class="p-game">`, `edgeSummary`) |
| `gmSummary` | le résumé pour le MJ ; plié derrière « Afficher » sur la fiche |
| `sessionsMin`, `sessionsMax` | la durée annoncée en séances (une seule borne = valeur fixe) |
| `hoursMin`, `hoursMax` | la durée annoncée en heures au total |
| `playersMin`, `playersMax` | le nombre de joueurs |
| `level` | Initiation, Tous niveaux ou Confirmé (`RPG_LEVELS`) |
| `era`, `themes`, `authors` | l'époque, les thèmes, les auteurs |
| `scenarios` | les scénarios d'un recueil, cochés un à un dans le suivi |

`summary` et `gmSummary` ne deviennent jamais des facettes (`TEXT_ATTRIBUTES`) ;
`authors` et `scenarios` sont des facettes cachées, cherchables
(`authors:"Sandy Petersen"`). Les fourchettes de séances, d'heures et de
joueurs deviennent des filtres « de… à… » comme tout attribut numérique.

**Le suivi** est personnel, par titre et non par exemplaire : collection
`product-tracking`, un document par utilisateur, jeu et `key` (le `work`,
sinon l'identifiant du produit), si bien que la VF et la VO partagent leur
suivi et qu'on suit un livre sans le posséder (`lib/db/product-tracking.ts`).
Il porte un statut (`toPlay`, `inProgress`, `done` — « Joué » pour une
aventure, « Lu » sinon —, `abandoned`), des notes, les scénarios cochés d'un
recueil et des parties (`plays`, 200 au plus). Une partie dit le rôle (joueur
ou MJ), avec qui (un groupe de jeu de l'utilisateur, dont le nom est recopié,
ou un texte libre), les dates, les séances, la durée réelle en minutes, les
joueurs, l'issue, un avis rapide (1 à 5 étoiles et des étiquettes, seulement
une fois la partie finie ou abandonnée) et une note privée. Le statut suit
les parties et les scénarios cochés (`statusAfterPlay`, `statusFromParts`) et
reste modifiable à la main ; un suivi vidé de tout est supprimé.

Routes, toutes sous session : `PATCH …/products/[productId]/tracking`
(statut, notes, scénarios), `POST …/tracking/plays`,
`PUT`/`DELETE …/tracking/plays/[playId]`, sous
`/api/collection/games/[gameSlug]`. Outils MCP : `get_product_tracking`,
`update_product_tracking`, `log_product_play`.

**« Sur Joutes »** se calcule à la lecture, sans rien stocker
(`communityStats`, `lib/products/tracking.ts`) : les membres qui ont joué ou
lu le titre (statut « Joué » ou une partie terminée), dont ceux qui l'ont
mené, la durée moyenne des parties terminées (moyenne tronquée de 10 % de
chaque côté dès dix valeurs), l'avis moyen (la dernière note de chaque
membre) et les trois étiquettes les plus citées. La durée et l'avis ne
s'affichent qu'à partir de trois parties et de trois avis. Rien de nominatif
n'en sort.

**À l'écran** : la fiche montre « À propos » (connecté ou non : sans compte,
le catalogue ouvre la fiche publique `GET /api/games/[gameId]/products/[productId]`),
puis « Mon suivi » depuis sa propre collection. La tuile porte le statut, la
durée annoncée, l'avis moyen et le nombre de membres ; la colonne de filtres
un filtre « Mon suivi » (`?suivi=`, paramètre d'API `tracking`, avec « Sans
statut ») ; la page de collection un carnet de jeu (aventures jouées, en
cours, menées en MJ, temps de jeu, livres lus).

## Scanner un code-barres

Le bouton **Scanner** du catalogue (`/games/:jeu/products`) et de la
collection (`/collection/:jeu/products`) lit à la caméra le code-barres d'un
produit, ou le QR code d'une fiche Joutes (issue #456).

- **Codes lus** : EAN-13 (ISBN compris), UPC-A et EAN-8, normalisés par
  `lib/products/barcode.ts` (tirets retirés, UPC-A → EAN-13, ISBN-10 →
  ISBN-13, clé de contrôle vérifiée). Un QR code ne compte que s'il pointe vers
  une fiche Joutes (`?product=`).
- **Recherche** : `GET /api/products/by-code/:code?game=<slug>`, publique,
  cherche `attributes.isbn` et `attributes.ean` sur **tous** les jeux dont le
  catalogue est ouvert (index `attributes_isbn` et `attributes_ean`). Elle
  rend le code normalisé, les produits (jeu, profil, exemplaires possédés si
  connecté) et `canCreate` (admin).
- **Fiche adressable** : `?product=<id>` ouvre la fiche dès le rendu (lien
  partageable) ; le scanner y ajoute `code` (mis en évidence) et `from` quand
  le produit est dans un autre jeu (bandeau « Revenir à … »).
- **Rafale** : « Ajouter directement à ma collection » garde la caméra ouverte
  et ajoute un exemplaire par code (format Papier par défaut, réglable pour la
  série), avec « Annuler ». Un même code relu dans les 3 secondes est ignoré.
- **Code inconnu** : saisie manuelle, recherche par titre, et pour un admin
  `/admin/products?gameId=…&barcode=…` qui crée le produit avec le code
  rempli.
- **Lecture** : `BarcodeDetector` du navigateur quand il lit les EAN (Chrome
  Android, macOS), sinon le ponyfill `barcode-detector` (zxing-wasm). Son
  `.wasm` est servi par le site, `/vendor/zxing_reader.wasm`, recopié du paquet
  installé par `scripts/copy-zxing-wasm.mjs` (predev, prebuild ; hors git), et
  chargé à la première lecture. La saisie manuelle sert aux douchettes USB :
  un code valide vide le champ pour le suivant.

## Ce qui n'est pas branché

Les produits ne sont **pas** dans les wishlists, les listes de vente ni les
échanges. Ces trois fonctionnalités référencent des `_id` de `collection-cards`
et supposent partout un document de forme carte
(`cardId`/`setCode`/`collectorNumber`). L'absence est un choix, pas un oubli.

La collection partagée d'un groupe de jeu n'expose pas encore de routes pour les
produits, mais tout le module d'accès prend déjà un `CollectionOwner` : ce ne
sera qu'un ajout de routes.

La recherche de produits est un motif Mongo insensible aux accents
(`productSearchFilter`), sans index Meilisearch — `lib/meilisearch.ts` est une
table de slugs en dur, réservée aux cartes. Le texte libre ne cherche donc que le
nom et l'identifiant : les filtres d'attributs, eux, sont des conditions Mongo et
n'en dépendent pas.

Les critères de filtre ne sont pas repris dans l'URL comme ceux de la galerie de
cartes : un catalogue de produits se partage encore par son adresse de jeu, pas
par sa recherche.
