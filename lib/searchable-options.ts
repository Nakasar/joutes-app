export type SearchableSelectOption = {
  value: string;
  /** Ce que la ligne affiche : un code d'extension, un type, une langue… */
  label: string;
  /** Précision en clair à côté du libellé : le nom complet de l'extension derrière son code. */
  hint?: string;
  /** Mots qui retrouvent l'option sans être affichés. */
  keywords?: string;
};

/** Sans accents ni casse : « eclat » retrouve « Éclat ». */
function fold(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function matchesOption(option: SearchableSelectOption, query: string): boolean {
  const needle = fold(query.trim());
  if (!needle) return true;
  return fold([option.label, option.hint, option.keywords, option.value].filter(Boolean).join(" ")).includes(needle);
}
