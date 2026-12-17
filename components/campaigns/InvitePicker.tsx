"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/campaigns/UserAvatar";

type Friend = { id: string; displayName?: string; username?: string; discriminator?: string; avatar?: string };

/** Un invité : un ami (son identifiant), ou un pseudo#1234 tapé à la main. */
export type Invitee = { key: string; label: string; avatar?: string };

const TAG = /^[^#\s]{2,40}#\d{4}$/;

/**
 * La ligne d'un refus d'invitation : le serveur renvoie la clé envoyée (l'identifiant
 * d'un ami, ou le pseudo#1234 tapé) ; on montre le nom que le joueur a choisi.
 */
export function useRefusedLine(invitees: Invitee[]): (refused: { identifier: string; reason: string }) => string {
  const t = useTranslations("Campaigns.invite");
  return (refused) => t("refused", { name: invitees.find((item) => item.key === refused.identifier)?.label ?? refused.identifier, reason: refused.reason });
}

function friendLabel(friend: Friend): string {
  return friend.displayName || friend.username || "?";
}

/**
 * Choisir qui inviter : ses amis Joutes en un clic, n'importe qui par
 * pseudo#1234. `exclude` retire ceux déjà dans la campagne ou déjà invités.
 */
export function InvitePicker({ value, onChange, exclude = [], max }: { value: Invitee[]; onChange: (next: Invitee[]) => void; exclude?: string[]; max?: number }) {
  const t = useTranslations("Campaigns.invite");
  const [friends, setFriends] = useState<Friend[]>([]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/friends")
      .then((response) => (response.ok ? response.json() : { friends: [] }))
      .then((data: { friends?: Friend[] }) => {
        if (!cancelled) setFriends(data.friends ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const chosen = useMemo(() => new Set(value.map((item) => item.key)), [value]);
  const hidden = useMemo(() => new Set(exclude), [exclude]);
  const needle = query.trim().toLowerCase();
  const matches = friends
    .filter((friend) => !chosen.has(friend.id) && !hidden.has(friend.id))
    .filter((friend) => !needle || friendLabel(friend).toLowerCase().includes(needle) || `${friend.displayName}#${friend.discriminator}`.toLowerCase().includes(needle))
    .slice(0, needle ? 6 : 8);
  const full = max !== undefined && value.length >= max;
  const typedTag = TAG.test(query.trim()) && !chosen.has(query.trim()) ? query.trim() : null;

  function add(item: Invitee) {
    if (full || chosen.has(item.key)) return;
    onChange([...value, item]);
    setQuery("");
  }

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={t("chosen")}>
          {value.map((item) => (
            <li key={item.key} className="flex items-center gap-1.5 rounded-full bg-primary/15 py-0.5 pr-1 pl-0.5 text-sm text-primary">
              <UserAvatar name={item.label} src={item.avatar} size="xs" />
              {item.label}
              <button type="button" className="rounded-full p-0.5 hover:bg-primary/20" aria-label={t("remove", { name: item.label })} onClick={() => onChange(value.filter((other) => other.key !== item.key))}>
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && typedTag) {
              event.preventDefault();
              add({ key: typedTag, label: typedTag });
            }
          }}
          placeholder={t("placeholder")}
          aria-label={t("placeholder")}
          className="pl-8"
          disabled={full}
        />
      </div>
      {full && <p className="text-xs text-amber-500">{t("full")}</p>}
      {!full && (matches.length > 0 || typedTag) && (
        <ul className="rounded-lg border bg-card p-1">
          {typedTag && (
            <li className="flex items-center gap-2 rounded-md px-2 py-1.5">
              <UserAvatar name={typedTag} size="sm" />
              <span className="min-w-0 flex-1 truncate text-sm">
                {typedTag} <span className="text-xs text-muted-foreground">· {t("byTag")}</span>
              </span>
              <Button size="sm" variant="outline" onClick={() => add({ key: typedTag, label: typedTag })}>
                {t("add")}
              </Button>
            </li>
          )}
          {matches.map((friend) => (
            <li key={friend.id} className="flex items-center gap-2 rounded-md px-2 py-1.5">
              <UserAvatar name={friendLabel(friend)} src={friend.avatar} size="sm" />
              <span className="min-w-0 flex-1 truncate text-sm">
                {friendLabel(friend)}
                {friend.discriminator && (
                  <span className="text-xs text-muted-foreground">
                    {" "}
                    · {friend.displayName}#{friend.discriminator}
                  </span>
                )}
              </span>
              <Button size="sm" variant="outline" onClick={() => add({ key: friend.id, label: friendLabel(friend), avatar: friend.avatar })}>
                {t("add")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {!needle && friends.length === 0 && <p className="text-xs text-muted-foreground">{t("noFriends")}</p>}
    </div>
  );
}
