"use client";

import * as React from "react";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { matchesOption, type SearchableSelectOption } from "@/lib/searchable-options";

export type { SearchableSelectOption };

/**
 * Sur téléphone, la liste s'ouvre en feuille depuis le bas de l'écran : un menu
 * déroulant n'y laisse pas la place du clavier et de la recherche.
 */
function usePhone(): boolean {
  const [phone, setPhone] = React.useState(false);
  React.useEffect(() => {
    const query = window.matchMedia("(max-width: 639px)");
    const sync = () => setPhone(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return phone;
}

type CommonProps = {
  options: SearchableSelectOption[];
  /** Intitulé du champ : nom accessible du bouton et titre de la feuille sur téléphone. */
  label: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  /** Codes (extensions…) en chasse fixe, pour qu'ils s'alignent. */
  mono?: boolean;
  disabled?: boolean;
  className?: string;
  id?: string;
};

type SingleProps = CommonProps & {
  multiple?: false;
  value: string;
  onValueChange: (value: string) => void;
  /**
   * Première ligne « tout » (« Toutes les éditions ») et sa valeur, `all` par
   * défaut : c'est la convention des filtres qui l'emploient déjà avec `Select`.
   */
  allLabel?: string;
  allValue?: string;
};

type MultipleProps = CommonProps & {
  multiple: true;
  value: string[];
  onValueChange: (value: string[]) => void;
  allLabel?: never;
  allValue?: never;
};

/**
 * Liste déroulante avec recherche, pour remplacer un `Select` dont la liste est
 * longue (extensions, types, traits…). Même contrat que `Select` côté valeur,
 * pour s'y substituer sans toucher aux filtres qui l'emploient ; en mode
 * `multiple`, la liste reste ouverte et coche plusieurs valeurs.
 */
export function SearchableSelect(props: SingleProps | MultipleProps) {
  const { options, label, placeholder, searchPlaceholder, emptyMessage, mono = false, disabled, className, id } = props;
  const t = useTranslations("SearchableSelect");
  const phone = usePhone();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");

  const setOpenAndReset = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };

  const selectedValues = props.multiple ? props.value : [props.value];
  const isSelected = (value: string) => selectedValues.includes(value);
  const allValue = props.multiple ? undefined : (props.allValue ?? "all");
  const allOption: SearchableSelectOption | null =
    !props.multiple && props.allLabel ? { value: allValue!, label: props.allLabel } : null;

  const filtered = options.filter((option) => matchesOption(option, query));
  const showAll = allOption !== null && !query.trim();

  const choose = (value: string) => {
    if (props.multiple) {
      props.onValueChange(
        props.value.includes(value) ? props.value.filter((v) => v !== value) : [...props.value, value],
      );
      return;
    }
    props.onValueChange(value);
    setOpenAndReset(false);
  };

  const selectedOption = props.multiple ? undefined : options.find((option) => option.value === props.value);

  let triggerText: React.ReactNode;
  if (props.multiple) {
    triggerText =
      props.value.length === 0 ? (
        <span className="truncate text-muted-foreground">{placeholder ?? t("placeholder")}</span>
      ) : (
        <span className="truncate">
          {props.value.length <= 2
            ? props.value.map((v) => options.find((o) => o.value === v)?.label ?? v).join(", ")
            : t("selected", { count: props.value.length })}
        </span>
      );
  } else if (selectedOption) {
    triggerText = (
      <span className="flex min-w-0 items-baseline gap-2">
        <span className={cn("shrink-0", mono && "font-mono")}>{selectedOption.label}</span>
        {selectedOption.hint ? (
          <span className="truncate text-xs text-muted-foreground">{selectedOption.hint}</span>
        ) : null}
      </span>
    );
  } else if (allOption && props.value === allValue) {
    triggerText = <span className="truncate">{allOption.label}</span>;
  } else {
    triggerText = (
      <span className={cn("truncate", props.value ? (mono ? "font-mono" : undefined) : "text-muted-foreground")}>
        {props.value || placeholder || t("placeholder")}
      </span>
    );
  }

  const row = (option: SearchableSelectOption, key: string) => (
    <CommandItem key={key} value={key} onSelect={() => choose(option.value)} className="gap-2">
      <Check className={cn("size-4 shrink-0", isSelected(option.value) ? "opacity-100" : "opacity-0")} />
      <span className={cn("shrink-0", mono && option !== allOption && "font-mono")}>{option.label}</span>
      {option.hint ? <span className="truncate text-xs text-muted-foreground">{option.hint}</span> : null}
    </CommandItem>
  );

  const list = (
    <Command shouldFilter={false}>
      <CommandInput value={query} onValueChange={setQuery} placeholder={searchPlaceholder ?? t("search")} />
      <CommandList className="max-h-[min(22rem,60dvh)]">
        <CommandEmpty>{emptyMessage ?? t("empty")}</CommandEmpty>
        {showAll || filtered.length > 0 ? (
          <CommandGroup>
            {showAll ? row(allOption!, "__all__") : null}
            {filtered.map((option) => row(option, `option:${option.value}`))}
          </CommandGroup>
        ) : null}
      </CommandList>
      {props.multiple && props.value.length > 0 ? (
        <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
          <span>{t("selected", { count: props.value.length })}</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 hover:text-foreground"
            onClick={() => props.onValueChange([])}
          >
            <X className="size-3" />
            {t("clear")}
          </button>
        </div>
      ) : null}
    </Command>
  );

  const trigger = (
    <Button
      id={id}
      type="button"
      variant="outline"
      role="combobox"
      aria-expanded={open}
      aria-label={label}
      disabled={disabled}
      className={cn("w-full min-w-0 justify-between gap-2 font-normal", className)}
    >
      {triggerText}
      <ChevronsUpDown className="size-4 shrink-0 opacity-50" aria-hidden />
    </Button>
  );

  return (
    <>
      {/* Modal comme un `Select` : le défilement de la liste marche aussi dans une boîte de dialogue. */}
      <Popover modal open={open && !phone} onOpenChange={setOpenAndReset}>
        <PopoverTrigger asChild>
          {trigger}
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[min(24rem,calc(100vw-2rem))] min-w-(--radix-popover-trigger-width) p-0"
        >
          {list}
        </PopoverContent>
      </Popover>
      <Dialog open={open && phone} onOpenChange={setOpenAndReset}>
        <DialogContent className="top-auto bottom-0 max-h-[85dvh] max-w-none translate-y-0 gap-0 rounded-b-none p-0 pt-10 sm:max-w-none">
          <DialogTitle className="absolute left-4 top-3 text-base">{label}</DialogTitle>
          {list}
        </DialogContent>
      </Dialog>
    </>
  );
}
