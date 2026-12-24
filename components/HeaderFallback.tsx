import { BarLogo } from "@/components/navigation/bar/BarLogo.tsx";

/**
 * Silhouette de l'en-tête, affichée le temps que le vrai en-tête arrive.
 *
 * L'en-tête est un composant client : ses liens lisent le chemin courant, que
 * le prérendu d'une route à segment dynamique ne connaît pas. Il attend donc
 * derrière une frontière, et c'est cette silhouette qui part dans la coquille
 * statique à sa place.
 *
 * Elle reprend exactement la hauteur, la bordure et le fond de l'original, et la
 * barre d'onglets du téléphone : sans ça, toute la page sauterait au moment du
 * remplacement. Le logo est repris tel quel — c'est ce qui rend l'attente
 * lisible plutôt que vide — mais sans lien : un `Link` localisé rappellerait le
 * chemin courant et rebloquerait ce que cette frontière vient de débloquer.
 */
export default function HeaderFallback() {
  return (
    <>
      <header
        data-site-header
        data-print-hidden
        className="sticky top-0 z-[45] w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80"
      >
        <div className="container mx-auto flex h-16 items-center px-4 sm:px-6 lg:px-8">
          <BarLogo />
        </div>
      </header>
      <div
        data-site-tabs
        data-print-hidden
        aria-hidden
        className="fixed inset-x-0 bottom-0 z-[45] h-(--nav-bottom) border-t bg-background/95 md:hidden"
      />
    </>
  );
}
