import { notFound } from "next/navigation";

/**
 * Toute adresse qu'aucune route ne sert. Sans elle, Next répondait par sa page
 * 404 brute, en anglais et sans le cadre du site ; `notFound()` rend à la place
 * `../not-found.tsx`, dans le layout, avec l'en-tête et la langue du visiteur.
 */
export default function CatchAllPage() {
  notFound();
}
