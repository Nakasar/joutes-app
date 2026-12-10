"use client";

import { useEffect, useState } from "react";
import { DateTime } from "luxon";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { HandHelping, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { cn } from "@/lib/utils.ts";
import type { Loan, LoanItemType } from "@/lib/types/Loan.ts";

type Person = { id: string; name: string; avatar?: string; relation: "friend" | "member"; groups: string[] };

/** Durées proposées en un clic pour le retour prévu. */
const DURATIONS = [
  { key: "twoWeeks", days: 14 },
  { key: "oneMonth", days: 30 },
  { key: "threeMonths", days: 90 },
] as const;

export type LendDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemType: LoanItemType;
  entryId: string;
  name: string;
  image?: string;
  /** « Papier · Très bon », « OGN-202 · Foil » */
  detail?: string;
  gameSlug?: string;
  /** Exemplaire d'un groupe de jeu. */
  playGroupId?: string;
  onLent: (loan: Loan) => void;
};

/**
 * Prêter un exemplaire : à un ami ou un membre de groupe (il le verra dans ses
 * emprunts), ou à quelqu'un sans compte Joutes, par son nom.
 */
export default function LendDialog({
  open,
  onOpenChange,
  itemType,
  entryId,
  name,
  image,
  detail,
  gameSlug,
  playGroupId,
  onLent,
}: LendDialogProps) {
  const t = useTranslations("Loans");
  const today = DateTime.now().toISODate()!;
  const [mode, setMode] = useState<"user" | "free">("user");
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Person[] | null>(null);
  const [picked, setPicked] = useState<Person | null>(null);
  const [freeName, setFreeName] = useState("");
  const [lentAt, setLentAt] = useState(today);
  const [dueAt, setDueAt] = useState("");
  const [note, setNote] = useState("");
  const [remind, setRemind] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode("user");
    setQuery("");
    setPicked(null);
    setFreeName("");
    setLentAt(DateTime.now().toISODate()!);
    setDueAt("");
    setNote("");
    setRemind(true);
  }, [open]);

  useEffect(() => {
    if (!open || mode !== "user") return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/loans/borrowers?q=${encodeURIComponent(query)}${playGroupId ? `&playGroupId=${encodeURIComponent(playGroupId)}` : ""}`, { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : { people: [] }))
        .then((data: { people: Person[] }) => setPeople(data.people))
        .catch(() => undefined);
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, mode, query, playGroupId]);

  const borrowerLabel = mode === "user" ? picked?.name : freeName.trim();

  async function submit() {
    if (!borrowerLabel) return;
    setSaving(true);
    try {
      const res = await fetch("/api/loans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemType,
          entryId,
          ...(playGroupId ? { playGroupId } : {}),
          ...(gameSlug ? { gameSlug } : {}),
          ...(mode === "user" && picked ? { borrowerUserId: picked.id } : { borrowerName: freeName.trim() }),
          lentAt,
          ...(dueAt ? { dueAt, remind } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? t("errors.lend"));
        return;
      }
      toast.success(t("lent", { name: borrowerLabel }));
      onLent(data as Loan);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-3">
            {image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={image} alt="" className="h-16 w-11 shrink-0 rounded object-cover" />
            ) : null}
            <div className="min-w-0">
              <DialogTitle>{t("lendTitle")}</DialogTitle>
              <DialogDescription className="truncate">
                {name}
                {detail ? ` · ${detail}` : ""}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{t("toWhom")}</Label>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant={mode === "user" ? "default" : "outline"} onClick={() => setMode("user")}>
                {t("modeUser")}
              </Button>
              <Button type="button" variant={mode === "free" ? "default" : "outline"} onClick={() => setMode("free")}>
                {t("modeFree")}
              </Button>
            </div>
          </div>

          {mode === "user" ? (
            <div className="space-y-2">
              <Label htmlFor="lend-search">{t("search")}</Label>
              <Input
                id="lend-search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPicked(null);
                }}
                placeholder={t("searchPlaceholder")}
                autoComplete="off"
              />
              <div className="max-h-48 divide-y overflow-y-auto rounded-md border">
                {people === null ? (
                  <p className="p-3 text-sm text-muted-foreground">
                    <Loader2 className="mr-2 inline size-4 animate-spin" />
                    {t("loading")}
                  </p>
                ) : people.length === 0 ? (
                  <p className="p-3 text-sm text-muted-foreground">{t("noPeople")}</p>
                ) : (
                  people.map((person) => (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => setPicked(person)}
                      className={cn(
                        "flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-secondary/60",
                        picked?.id === person.id && "bg-secondary"
                      )}
                    >
                      <Avatar name={person.name} avatar={person.avatar} />
                      <span className="min-w-0 flex-1 truncate">{person.name}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {person.relation === "friend" ? t("friend") : person.groups.join(", ")}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="lend-name">{t("freeName")}</Label>
              <Input
                id="lend-name"
                value={freeName}
                onChange={(event) => setFreeName(event.target.value)}
                maxLength={100}
                placeholder={t("freeNamePlaceholder")}
              />
              <p className="text-xs text-muted-foreground">{t("freeNameHint")}</p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="lend-at">{t("lentAt")}</Label>
              <Input id="lend-at" type="date" value={lentAt} max={today} onChange={(event) => setLentAt(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lend-due">{t("dueAt")}</Label>
              <Input id="lend-due" type="date" value={dueAt} min={lentAt} onChange={(event) => setDueAt(event.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {DURATIONS.map((duration) => {
              const value = DateTime.fromISO(lentAt).plus({ days: duration.days }).toISODate()!;
              return (
                <Button
                  key={duration.key}
                  type="button"
                  size="sm"
                  variant={dueAt === value ? "default" : "outline"}
                  onClick={() => setDueAt(value)}
                >
                  {t(`durations.${duration.key}`)}
                </Button>
              );
            })}
            <Button type="button" size="sm" variant={dueAt === "" ? "default" : "outline"} onClick={() => setDueAt("")}>
              {t("durations.none")}
            </Button>
          </div>

          <div className="space-y-2">
            <Label htmlFor="lend-note">{mode === "user" ? t("noteShared") : t("note")}</Label>
            <Input id="lend-note" value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} />
          </div>

          {dueAt ? (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={remind} onCheckedChange={(checked) => setRemind(checked === true)} />
              {mode === "user" ? t("remindBoth") : t("remindMe")}
            </label>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("cancel")}
            </Button>
            <Button type="button" onClick={submit} disabled={!borrowerLabel || saving}>
              {saving ? <Loader2 className="animate-spin" /> : <HandHelping />}
              {borrowerLabel ? t("lendTo", { name: borrowerLabel }) : t("lend")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function Avatar({ name, avatar, size = 28 }: { name: string; avatar?: string; size?: number }) {
  if (avatar) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={avatar} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-full object-cover" />
    );
  }
  return (
    <span
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold"
      aria-hidden="true"
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}
