import { Cinzel, Courier_Prime, EB_Garamond, Rajdhani, Special_Elite } from "next/font/google";
import type { TemplateBody } from "@/lib/sheets/template";
import "./sheet-themes.css";

/**
 * L'habillage d'une fiche. Les modèles officiels portent celui de leur jeu
 * (cadres métalliques de Star Wars, parchemin de D&D, vieux dossier de
 * Cthulhu), écrit en CSS dans `sheet-themes.css` : pas d'illustration ni de
 * logo d'éditeur. Un modèle de joueur garde Joutes, avec son accent et son
 * style de titres.
 */
const rajdhani = Rajdhani({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-sheet-sw", display: "swap" });
const cinzel = Cinzel({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-sheet-dnd-title", display: "swap" });
const garamond = EB_Garamond({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--font-sheet-dnd", display: "swap" });
const specialElite = Special_Elite({ subsets: ["latin"], weight: "400", variable: "--font-sheet-coc-title", display: "swap" });
const courier = Courier_Prime({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-sheet-coc", display: "swap" });

const FONTS: Record<string, string> = {
  starwars: rajdhani.variable,
  dnd: `${cinzel.variable} ${garamond.variable}`,
  cthulhu: `${specialElite.variable} ${courier.variable}`,
};

/** Les attributs de la racine d'une fiche : thème, style de titres, accent et polices. */
export function sheetThemeProps(body: Pick<TemplateBody, "theme" | "headings" | "accent">): {
  className: string;
  "data-sheet-theme": string;
  "data-headings"?: string;
  style?: React.CSSProperties;
} {
  const theme = body.theme ?? "joutes";
  return {
    className: `sheet-root ${FONTS[theme] ?? ""}`.trim(),
    "data-sheet-theme": theme,
    ...(body.headings ? { "data-headings": body.headings } : {}),
    ...(body.accent ? { style: { "--sheet-accent": body.accent } as React.CSSProperties } : {}),
  };
}
