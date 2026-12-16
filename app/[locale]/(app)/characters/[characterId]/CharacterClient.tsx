"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Archive, ArchiveRestore, ArrowLeft, Check, CopyPlus, Loader2, Maximize2, MoreHorizontal, Moon, Play, Plus, Share2, Square, Sun, Trash2, TriangleAlert } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { CharacterView } from "@/lib/db/characters";
import { templateFields } from "@/lib/sheets/template";
import { computeSheet, displayValue } from "@/lib/sheets/compute";
import { SessionView, SheetView, sessionFields } from "@/components/characters/SheetView";
import { FullscreenSheet, useSheetFullscreen, type SessionSummaryItem } from "@/components/characters/FullscreenSheet";
import { useSheetState } from "@/components/characters/useSheetState";
import { AddFieldDialog, HistoryPanel, ShareDialog, TemplateUpdateBanner } from "@/components/characters/CharacterPanels";
import { Portrait, type CampaignOption, type GroupOption } from "@/components/characters/CreateCharacterDialog";
import { sheetFetch } from "@/components/characters/api";
import { JournalProvider } from "@/components/characters/journal/JournalContext";
import { JournalView } from "@/components/characters/journal/Journal";

/** Les champs rappelés sur le tiroir Séance fermé : des valeurs courtes. */
const SUMMARY_TYPES = new Set(["gauge", "number", "stat", "dots", "track", "percent", "select"]);

function Sheet({ view, session, fullscreen, onExitFullscreen, onReload }: { view: CharacterView; session: boolean; fullscreen: boolean; onExitFullscreen: () => void; onReload: () => void }) {
  const t = useTranslations("Characters.sheet");
  const { character, body, access } = view;
  const writer = access.isOwner ? "owner" : "gm";
  const editable = access.isOwner || (access.isGm && character.gmCanEdit);
  const editableKeys = useMemo(
    () => (access.isOwner ? undefined : new Set([...templateFields(body), ...character.extraFields.map((extra) => extra.field)].filter((field) => field.gmEdit).map((field) => field.key))),
    [access.isOwner, body, character.extraFields],
  );
  const { state, status, apply } = useSheetState(character.id, body, { values: character.values, overrides: character.overrides }, { writer, extra: character.extraFields });
  const former = Object.entries(character.former ?? {});

  const rests = access.isOwner && (body.rests ?? []).length > 0 && (
    <div className="flex flex-wrap items-center gap-2">
      {(body.rests ?? []).map((rest) => (
        <Button key={rest.key} type="button" variant="outline" size="sm" onClick={() => apply([{ op: "rest", rest: rest.key }])}>
          {rest.key.includes("long") ? <Moon /> : <Sun />} {rest.label}
        </Button>
      ))}
    </div>
  );
  const saving = (
    <>
      {status === "saving" && <Loader2 className="size-3 animate-spin" />}
      {status === "saved" && <Check className="size-3" />}
      {status === "error" && <TriangleAlert className="size-3 text-destructive" />}
      {status !== "idle" && t(`status.${status}`)}
    </>
  );
  const sheet = (
        <SheetView
          body={body}
          values={state.values}
          overrides={state.overrides}
          extraFields={character.extraFields}
          editable={editable}
          editableKeys={editableKeys}
          onOps={apply}
          extraTabs={[
            ...(former.length && access.isOwner
              ? [{
                  key: "__former",
                  title: t("former"),
                  content: (
                    <div className="rounded-xl border bg-card p-4">
                      <p className="mb-3 text-sm text-muted-foreground">{t("formerHelp")}</p>
                      <ul className="space-y-1 text-sm">
                        {former.map(([key, item]) => (
                          <li key={key}>
                            <span className="text-muted-foreground">{item.label} :</span> {typeof item.value === "object" ? JSON.stringify(item.value) : String(item.value)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ),
                }]
              : []),
            ...(access.isOwner && !fullscreen ? [{ key: "__journal", title: t("journal"), content: <JournalView /> }] : []),
            ...(access.isOwner ? [{ key: "__history", title: t("history"), content: <HistoryPanel characterId={character.id} onRestored={onReload} /> }] : []),
          ]}
        />
  );

  // Le carnet et le journal ne sont qu'au propriétaire de la fiche.
  const withJournal = (node: ReactNode) =>
    access.isOwner ? (
      <JournalProvider characterId={character.id} campaignId={character.campaignId}>
        {node}
      </JournalProvider>
    ) : (
      node
    );

  if (fullscreen) {
    const fields = sessionFields(body, character.extraFields);
    const computed = computeSheet(body, state.values, state.overrides, character.extraFields);
    const summary: SessionSummaryItem[] = fields
      .filter((field) => SUMMARY_TYPES.has(field.type))
      .slice(0, 3)
      .map((field) => ({ key: field.key, label: field.label, value: displayValue(computed, field, state.values) }))
      .filter((item) => item.value !== "");
    return withJournal(
      <FullscreenSheet
        name={character.name || t("unnamed")}
        subtitle={character.subtitle}
        portrait={character.portrait}
        status={saving}
        summary={summary}
        onExit={onExitFullscreen}
        session={
          fields.length > 0 || rests ? (
            <div className="space-y-3">
              {rests}
              <SessionView compact body={body} values={state.values} overrides={state.overrides} extraFields={character.extraFields} editable={editable} editableKeys={editableKeys} onOps={apply} />
            </div>
          ) : null
        }
      >
        {sheet}
      </FullscreenSheet>,
    );
  }

  return withJournal(
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {rests}
        <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">{saving}</span>
      </div>
      {session ? (
        <SessionView body={body} values={state.values} overrides={state.overrides} extraFields={character.extraFields} editable={editable} editableKeys={editableKeys} onOps={apply} />
      ) : (
        sheet
      )}
    </div>,
  );
}

export default function CharacterClient({
  initialView,
  signedIn,
  linkToken,
  campaigns,
  groups,
}: {
  initialView: CharacterView;
  signedIn: boolean;
  linkToken: string | null;
  campaigns: CampaignOption[];
  groups: GroupOption[];
}) {
  const t = useTranslations("Characters.sheet");
  const tShare = useTranslations("Characters.share");
  const router = useRouter();
  const [view, setView] = useState(initialView);
  const [generation, setGeneration] = useState(0);
  const [session, setSession] = useState(false);
  const fullscreen = useSheetFullscreen();
  const [sharing, setSharing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const { character, access } = view;

  async function reload() {
    try {
      const next = await sheetFetch<CharacterView>(`/api/characters/${character.id}${linkToken ? `?token=${encodeURIComponent(linkToken)}` : ""}`);
      setView(next);
      setGeneration((value) => value + 1);
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  async function settings(json: Record<string, unknown>) {
    setBusy(true);
    try {
      await sheetFetch(`/api/characters/${character.id}`, { method: "PUT", json });
      await reload();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!signedIn) {
      router.push("/login");
      return;
    }
    setBusy(true);
    try {
      const { id } = await sheetFetch<{ id: string }>(`/api/characters/${character.id}/copy`, { method: "POST", json: linkToken ? { token: linkToken } : {} });
      toast.success(t("copied"));
      router.push(`/characters/${id}`);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(t("confirmDelete"))) return;
    setBusy(true);
    try {
      await sheetFetch(`/api/characters/${character.id}`, { method: "DELETE" });
      router.push("/characters");
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {signedIn && (
        <Link href="/characters" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> {t("back")}
        </Link>
      )}
      <header className="flex flex-wrap items-start gap-4">
        <Portrait src={character.portrait} name={character.name} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">{character.name || t("unnamed")}</h1>
          {character.subtitle && <p className="text-muted-foreground">{character.subtitle}</p>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Badge variant="outline">{view.templateName}</Badge>
            {character.campaignName && <Badge variant="secondary">{character.campaignName}</Badge>}
            {!character.campaignName && character.playGroupName && <Badge variant="secondary">{character.playGroupName}</Badge>}
            <Badge variant="outline">{tShare(`visibility.${character.visibility}`)}</Badge>
            {character.pregen && <Badge variant="outline">{t("pregen")}</Badge>}
            {character.archived && <Badge variant="outline">{t("archived")}</Badge>}
            {!access.isOwner && character.ownerName && <Badge variant="outline">{t("by", { name: character.ownerName })}</Badge>}
            {character.copiedFrom?.name && <Badge variant="outline">{t("copiedFrom", { name: character.copiedFrom.name })}</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant={session ? "default" : "outline"} onClick={() => setSession((value) => !value)}>
            {session ? <Square /> : <Play />} {session ? t("leaveSession") : t("session")}
          </Button>
          <Button type="button" variant="outline" onClick={fullscreen.enter} title={t("fullscreenHint")}>
            <Maximize2 /> {t("fullscreen")}
          </Button>
          {access.isOwner && (
            <Button type="button" variant="outline" onClick={() => setSharing(true)}>
              <Share2 /> {t("share")}
            </Button>
          )}
          {!access.isOwner && access.canCopy && (
            <Button type="button" variant="outline" disabled={busy} onClick={copy}>
              <CopyPlus /> {t("copy")}
            </Button>
          )}
          {access.isOwner && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon" aria-label={t("more")}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setAdding(true)}>
                  <Plus /> {t("addField")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={copy}>
                  <CopyPlus /> {t("duplicate")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => settings({ archived: !character.archived })}>
                  {character.archived ? <ArchiveRestore /> : <Archive />} {character.archived ? t("unarchive") : t("archive")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={remove} className="text-destructive">
                  <Trash2 /> {t("delete")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </header>

      {view.update && access.isOwner && <TemplateUpdateBanner characterId={character.id} update={view.update} onDone={reload} />}
      {!access.isOwner && access.isGm && <p className="rounded-lg border bg-card px-3 py-2 text-sm text-muted-foreground">{character.gmCanEdit ? t("gmEditing") : t("gmReading")}</p>}

      <Sheet key={generation} view={view} session={session} fullscreen={fullscreen.active} onExitFullscreen={fullscreen.exit} onReload={reload} />

      {access.isOwner && (
        <>
          <ShareDialog key={`share-${generation}`} open={sharing} onOpenChange={setSharing} character={character} campaigns={campaigns} groups={groups} onSaved={reload} />
          <AddFieldDialog open={adding} onOpenChange={setAdding} body={view.body} extraFields={character.extraFields} characterId={character.id} onSaved={reload} />
        </>
      )}
    </div>
  );
}
