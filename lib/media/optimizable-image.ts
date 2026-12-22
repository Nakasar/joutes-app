/**
 * Le seul hôte que `next/image` a le droit de redimensionner. Doit rester celui
 * de `images.remotePatterns` (next.config.ts) : au-delà, l'image fait planter la
 * page qui l'affiche.
 */
const OPTIMIZABLE_HOST = "uiez8a3cxaj4q4wl.public.blob.vercel-storage.com";

/** L'image est-elle sur notre stockage, donc redimensionnable ? Une adresse saisie à la main peut pointer ailleurs. */
export function isOptimizableImage(src: string | undefined): boolean {
  return src?.startsWith(`https://${OPTIMIZABLE_HOST}/`) ?? false;
}
