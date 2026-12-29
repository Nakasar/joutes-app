import { Alegreya, Alegreya_Sans_SC, Alegreya_SC, Bodoni_Moda, Cabin, Cinzel, Cormorant_Garamond, Courier_Prime, EB_Garamond, Fira_Sans_Condensed, IM_Fell_English, IM_Fell_English_SC, Montserrat, Rajdhani, Share_Tech_Mono, Special_Elite, Uncial_Antiqua } from "next/font/google";
import type { TemplateBody } from "@/lib/sheets/template";
import "./sheet-themes.css";

/**
 * L'habillage d'une fiche. Les modèles officiels portent celui de leur jeu
 * (cadres métalliques de Star Wars, parchemin de D&D, vieux dossier de
 * Cthulhu, encre rouge de L'Anneau Unique, gravure de Te Deum, papier de riz
 * de L5A, carte marine de 7e Mer, console de bord d'Alien,
 * papier ivoire et filets rouges de Vampire), écrit en CSS dans `sheet-themes.css` : pas d'illustration ni de
 * logo d'éditeur. Un modèle de joueur garde Joutes, avec son accent et son
 * style de titres.
 */
const rajdhani = Rajdhani({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-sheet-sw", display: "swap" });
const cinzel = Cinzel({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-sheet-dnd-title", display: "swap" });
const garamond = EB_Garamond({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--font-sheet-dnd", display: "swap" });
const specialElite = Special_Elite({ subsets: ["latin"], weight: "400", variable: "--font-sheet-coc-title", display: "swap" });
const courier = Courier_Prime({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-sheet-coc", display: "swap" });

const uncial = Uncial_Antiqua({ subsets: ["latin"], weight: "400", variable: "--font-sheet-tor-title", display: "swap" });
const alegreya = Alegreya({ subsets: ["latin"], weight: ["400", "600", "700"], style: ["normal", "italic"], variable: "--font-sheet-tor", display: "swap" });
const alegreyaSc = Alegreya_SC({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-sheet-tor-sc", display: "swap" });
const fell = IM_Fell_English({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-sheet-td", display: "swap" });
const fellSc = IM_Fell_English_SC({ subsets: ["latin"], weight: "400", variable: "--font-sheet-td-sc", display: "swap" });
const cormorant = Cormorant_Garamond({ subsets: ["latin"], weight: ["500", "600", "700"], style: ["normal", "italic"], variable: "--font-sheet-l5r", display: "swap" });
const firaCondensed = Fira_Sans_Condensed({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-sheet-l5r-band", display: "swap" });
const alegreyaSansSc = Alegreya_Sans_SC({ subsets: ["latin"], weight: ["700", "800"], variable: "--font-sheet-7m-title", display: "swap" });
const shareTechMono = Share_Tech_Mono({ subsets: ["latin"], weight: "400", variable: "--font-sheet-alien-title", display: "swap" });
const montserrat = Montserrat({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-sheet-alien", display: "swap" });
const bodoni = Bodoni_Moda({ subsets: ["latin"], weight: ["500", "600"], style: ["normal", "italic"], variable: "--font-sheet-vampire-title", display: "swap" });
const cabin = Cabin({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-sheet-vampire-label", display: "swap" });

export const FONTS: Record<string, string> = {
  onering: `${uncial.variable} ${alegreya.variable} ${alegreyaSc.variable}`,
  tedeum: `${fell.variable} ${fellSc.variable}`,
  l5r: `${cormorant.variable} ${firaCondensed.variable}`,
  septmer: `${garamond.variable} ${alegreyaSansSc.variable}`,
  alien: `${shareTechMono.variable} ${montserrat.variable}`,
  vampire: `${bodoni.variable} ${cabin.variable} ${cormorant.variable}`,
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
