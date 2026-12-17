"use client";

import { useState, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { DateTime } from "luxon";
import { toast } from "sonner";
import { Copy, Flag, Link2, Loader2, LogOut, MoreHorizontal, RefreshCw, Trash2 } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { sheetFetch } from "@/components/characters/api";
import { UserAvatar } from "@/components/campaigns/UserAvatar";
import { InvitePicker, useRefusedLine, type Invitee } from "@/components/campaigns/InvitePicker";
import type { TableCharacter } from "@/lib/campaigns/table";
import type { Campaign, CampaignInvitation, CampaignRole } from "@/lib/types/Character";

const noSubscribe = () => () => {};

/** Une date de la campagne, au fuseau de Paris des deux côtés : le rendu serveur et le navigateur disent la même chose. */
const dayOf = (iso: string, locale: string) => DateTime.fromISO(iso).setZone("Europe/Paris").setLocale(locale).toLocaleString(DateTime.DATE_MED);

type Confirm = { kind: "remove"; userId: string; name: string } | { kind: "gm"; userId: string; name: string } | { kind: "leave" } | { kind: "delete" } | null;

/** L'onglet Joueurs d'une campagne entre amis : qui joue, qui est invité, le lien, et ce que le MJ peut y faire. */
export function PlayersPanel({
  campaign,
  role,
  userId,
  table,
  invitations,
  link,
  seats,
}: {
  campaign: Campaign;
  role: CampaignRole;
  userId: string;
  table: TableCharacter[];
  invitations: CampaignInvitation[];
  link: { token: string; expiresAt: string; uses: number } | null;
  seats: { taken: number; limit: number } | null;
}) {
  const t = useTranslations("Campaigns.players");
  const locale = useLocale();
  const router = useRouter();
  const [invitees, setInvitees] = useState<Invitee[]>([]);
  const refusedLine = useRefusedLine(invitees);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const members = campaign.members ?? [];
  const sheetOf = (memberId: string) =>
    table
      .filter((entry) => entry.summary.ownerId === memberId)
      .map((entry) => entry.summary.name)
      .join(", ");
  const room = seats ? Math.max(0, seats.limit - seats.taken) : 0;
  // L'adresse du site n'est connue que dans le navigateur : vide au rendu serveur, sans écart à l'hydratation.
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
  const linkUrl = link ? `${origin}/campaigns/join/${link.token}` : null;

  async function act(key: string, run: () => Promise<unknown>, done?: string) {
    setBusy(key);
    try {
      await run();
      if (done) toast.success(done);
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function invite() {
    await act("invite", async () => {
      const result = await sheetFetch<{ invited: CampaignInvitation[]; refused: { identifier: string; reason: string }[] }>(`/api/campaigns/${campaign.id}/invitations`, {
        method: "POST",
        json: { invitees: invitees.map((item) => item.key), ...(message.trim() ? { message: message.trim() } : {}) },
      });
      for (const refused of result.refused) toast.warning(refusedLine(refused));
      if (result.invited.length) toast.success(t("invited", { count: result.invited.length }));
      setInvitees([]);
      setMessage("");
    });
  }

  async function runConfirm() {
    const current = confirm;
    setConfirm(null);
    if (!current) return;
    if (current.kind === "remove") await act("remove", () => sheetFetch(`/api/campaigns/${campaign.id}/members/${current.userId}`, { method: "DELETE" }), t("removed", { name: current.name }));
    if (current.kind === "gm") await act("gm", () => sheetFetch(`/api/campaigns/${campaign.id}`, { method: "PUT", json: { gmUserId: current.userId } }), t("gmPassed", { name: current.name }));
    if (current.kind === "leave") {
      setBusy("leave");
      try {
        await sheetFetch(`/api/campaigns/${campaign.id}/members/me`, { method: "DELETE" });
        router.push("/campaigns");
      } catch (error) {
        toast.error((error as Error).message);
        setBusy(null);
      }
    }
    if (current.kind === "delete") {
      setBusy("delete");
      try {
        await sheetFetch(`/api/campaigns/${campaign.id}`, { method: "DELETE" });
        router.push("/campaigns");
      } catch (error) {
        toast.error((error as Error).message);
        setBusy(null);
      }
    }
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.35fr_1fr]">
      <div className="space-y-4">
        <section className="rounded-xl border bg-card p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{t("atTable", { count: members.length })}</h2>
            {seats && <span className="text-xs text-muted-foreground">{t("seats", { taken: seats.taken, limit: seats.limit })}</span>}
          </div>
          <ul className="divide-y">
            {members.map((member) => {
              const sheet = sheetOf(member.userId);
              return (
                <li key={member.userId} className="flex items-center gap-3 py-2.5">
                  <UserAvatar name={member.name} src={member.avatar} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {member.userId === userId ? t("you") : member.name}
                      {member.tag && <span className="text-xs font-normal text-muted-foreground"> · {member.tag}</span>}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{sheet || t("noSheet")}</span>
                  </span>
                  {member.isGm && <Badge>{t("gm")}</Badge>}
                  {role.isGm && !member.isGm && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label={t("actions", { name: member.name })}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setConfirm({ kind: "gm", userId: member.userId, name: member.name })}>{t("passGm")}</DropdownMenuItem>
                        <DropdownMenuItem className="text-destructive" onSelect={() => setConfirm({ kind: "remove", userId: member.userId, name: member.name })}>
                          {t("remove")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {invitations.length > 0 && (
          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-2 font-semibold">{t("pending", { count: invitations.length })}</h2>
            <ul className="divide-y">
              {invitations.map((invitation) => (
                <li key={invitation.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <UserAvatar name={invitation.name} src={invitation.avatar} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{invitation.tag ?? invitation.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{t("invitedByOn", { name: invitation.invitedByName, date: dayOf(invitation.createdAt, locale) })}</span>
                  </span>
                  {role.canInvite && (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => act(`remind-${invitation.id}`, () => sheetFetch(`/api/campaigns/${campaign.id}/invitations/${invitation.id}/remind`, { method: "POST" }), t("reminded"))}>
                        {t("remind")}
                      </Button>
                      {(role.isGm || invitation.invitedById === userId) && (
                        <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => act(`cancel-${invitation.id}`, () => sheetFetch(`/api/campaigns/${campaign.id}/invitations/${invitation.id}`, { method: "DELETE" }))}>
                          {t("cancel")}
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {role.canInvite && (
          <section className="space-y-3 rounded-xl border bg-card p-4">
            <h2 className="font-semibold">{t("invite")}</h2>
            <InvitePicker value={invitees} onChange={setInvitees} exclude={[...members.map((member) => member.userId), ...invitations.map((invitation) => invitation.userId)]} max={room} />
            {room === 0 && seats && <p className="text-xs text-muted-foreground">{seats.limit < 20 ? t("fullExpert", { limit: seats.limit }) : t("full", { limit: seats.limit })}</p>}
            {invitees.length > 0 && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="campaign-invite-message">{t("message")}</Label>
                  <Textarea id="campaign-invite-message" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={300} rows={2} />
                </div>
                <Button disabled={busy !== null} onClick={invite}>
                  {busy === "invite" && <Loader2 className="animate-spin" />} {t("send", { count: invitees.length })}
                </Button>
              </>
            )}
          </section>
        )}
      </div>

      <div className="space-y-4">
        {role.canInvite && (
          <section className="space-y-3 rounded-xl border bg-card p-4">
            <h2 className="flex items-center gap-2 font-semibold">
              <Link2 className="size-4" aria-hidden /> {t("link")}
            </h2>
            {link && linkUrl ? (
              <>
                <div className="flex gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-md border bg-background px-2 py-2 text-xs">{linkUrl}</code>
                  <Button size="sm" onClick={() => navigator.clipboard.writeText(linkUrl).then(() => toast.success(t("copied")))}>
                    <Copy /> {t("copy")}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">{t("linkInfo", { date: dayOf(link.expiresAt, locale), uses: link.uses })}</p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{t("noLink")}</p>
            )}
            {role.isGm && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => act("link", () => sheetFetch(`/api/campaigns/${campaign.id}/link`, { method: "POST" }))}>
                  <RefreshCw /> {link ? t("newLink") : t("createLink")}
                </Button>
                {link && (
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => act("unlink", () => sheetFetch(`/api/campaigns/${campaign.id}/link`, { method: "DELETE" }))}>
                    {t("disableLink")}
                  </Button>
                )}
              </div>
            )}
            {role.isGm && (
              <label className="flex items-center gap-2 border-t pt-3 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={campaign.invitesByPlayers === true}
                  disabled={busy !== null}
                  onChange={(event) => act("open", () => sheetFetch(`/api/campaigns/${campaign.id}`, { method: "PUT", json: { invitesByPlayers: event.target.checked } }))}
                />
                {t("playersInvite")}
              </label>
            )}
          </section>
        )}

        <section className="space-y-3 rounded-xl border bg-card p-4">
          <h2 className="font-semibold">{t("campaign")}</h2>
          {role.isGm ? (
            <>
              <div className="flex flex-wrap items-start gap-3">
                <Flag className="mt-0.5 size-4 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">{campaign.status === "active" ? t("end") : t("reopen")}</p>
                  <p className="text-muted-foreground">{campaign.status === "active" ? t("endHelp") : t("reopenHelp")}</p>
                </div>
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => act("status", () => sheetFetch(`/api/campaigns/${campaign.id}`, { method: "PUT", json: { status: campaign.status === "active" ? "ended" : "active" } }))}>
                  {campaign.status === "active" ? t("endButton") : t("reopenButton")}
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-3 border-t pt-3">
                <Trash2 className="size-4 text-destructive" aria-hidden />
                <p className="min-w-0 flex-1 text-sm font-medium text-destructive">{t("delete")}</p>
                <Button size="sm" variant="outline" className="text-destructive" disabled={busy !== null} onClick={() => setConfirm({ kind: "delete" })}>
                  {t("deleteButton")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <Button variant="outline" className="text-destructive" disabled={busy !== null} onClick={() => setConfirm({ kind: "leave" })}>
                <LogOut /> {t("leave")}
              </Button>
              <p className="text-xs text-muted-foreground">{t("leaveHelp")}</p>
            </>
          )}
        </section>
      </div>

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.kind === "remove" && t("confirmRemove", { name: confirm.name })}
              {confirm?.kind === "gm" && t("confirmGm", { name: confirm.name })}
              {confirm?.kind === "leave" && t("confirmLeave")}
              {confirm?.kind === "delete" && t("confirmDelete")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === "remove" && t("confirmRemoveHelp")}
              {confirm?.kind === "gm" && t("confirmGmHelp")}
              {confirm?.kind === "leave" && t("leaveHelp")}
              {confirm?.kind === "delete" && t("confirmDeleteHelp")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("back")}</AlertDialogCancel>
            <AlertDialogAction onClick={runConfirm}>{t("confirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
