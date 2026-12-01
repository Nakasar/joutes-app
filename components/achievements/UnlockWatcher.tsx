"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { usePathname, useRouter } from "@/i18n/navigation";
import { useSession } from "@/lib/auth-client";
import type { AchievementRank } from "@/lib/achievements/model";
import { Medal, RANK_TEXT_CLASS } from "./Medal";

/**
 * Annonce les succès gagnés : un toast pour le bronze et l'argent, une
 * célébration pour l'or et le légendaire (décision du 2026-12-01). Les mêmes
 * rangs partent en notification push depuis le serveur.
 *
 * Interroge `/api/achievements/unseen` à l'ouverture d'une page, puis quand
 * l'onglet revient au premier plan — pas plus d'une fois par minute. Ne rend
 * rien tant qu'il n'y a rien à fêter, et rien du tout pour un visiteur.
 */

type Unlock = {
  id: string;
  name: string;
  description: string;
  emblem?: string;
  icon?: string;
  iconImage?: string;
  color: string;
  rank: AchievementRank;
  major: boolean;
  points: number;
  scopeLabel?: string;
};

const EVERY_MS = 60_000;

export function UnlockWatcher() {
  const { data: session } = useSession();
  const userId = session?.user?.id;
  const t = useTranslations("Achievements");
  const router = useRouter();
  const pathname = usePathname();
  const [celebrating, setCelebrating] = useState<Unlock | null>(null);
  const lastCheck = useRef(0);

  const check = useCallback(async () => {
    if (Date.now() - lastCheck.current < EVERY_MS) return;
    lastCheck.current = Date.now();
    try {
      const response = await fetch("/api/achievements/unseen", { cache: "no-store" });
      if (!response.ok) return;
      const { unlocks } = (await response.json()) as { unlocks: Unlock[] };
      if (!unlocks?.length) return;

      const major = unlocks.filter((unlock) => unlock.major);
      const minor = unlocks.filter((unlock) => !unlock.major);
      if (major[0]) setCelebrating(major[0]);
      // Au-delà de la célébration, un seul toast résume le reste.
      const rest = [...major.slice(1), ...minor];
      if (rest.length === 1) {
        const [unlock] = rest;
        toast(
          <div className="flex items-center gap-3">
            <Medal rank={unlock.rank} color={unlock.color} emblem={unlock.emblem} iconImage={unlock.iconImage} icon={unlock.icon} size={36} />
            <div className="flex min-w-0 flex-col">
              <span className={`font-mono text-[10.5px] tracking-[0.08em] uppercase ${RANK_TEXT_CLASS[unlock.rank]}`}>
                {t("unlock.eyebrow", { rank: t(`ranks.${unlock.rank}`).toLowerCase() })}
              </span>
              <span className="truncate text-[14px] font-semibold">{unlock.name}</span>
              <span className="text-[12px] text-muted-foreground">
                {unlock.scopeLabel ? `${unlock.scopeLabel} · ` : ""}
                {t("unlock.renown", { points: unlock.points })}
              </span>
            </div>
          </div>,
          { action: { label: t("unlock.see"), onClick: () => router.push("/account?tab=achievements") } },
        );
      } else if (rest.length > 1) {
        toast(t("unlock.many", { count: rest.length }), {
          description: t("unlock.renown", { points: rest.reduce((sum, unlock) => sum + unlock.points, 0) }),
          action: { label: t("unlock.see"), onClick: () => router.push("/account?tab=achievements") },
        });
      }

      await fetch("/api/achievements/unseen", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: unlocks.map((unlock) => unlock.id) }),
      });
    } catch {
      // Une annonce manquée revient à la prochaine page : rien à signaler.
    }
  }, [router, t]);

  // Chaque page ouverte relance la question, au plus une fois par minute.
  useEffect(() => {
    if (!userId) return;
    const timer = window.setTimeout(() => void check(), 0);
    return () => window.clearTimeout(timer);
  }, [userId, pathname, check]);

  useEffect(() => {
    if (!userId) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [userId, check]);

  if (!celebrating) return null;

  return (
    <Dialog open onOpenChange={(open) => !open && setCelebrating(null)}>
      <DialogContent className="overflow-hidden text-center sm:max-w-sm" showCloseButton={false}>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-24 h-64"
          style={{
            background: `radial-gradient(circle, color-mix(in oklab, ${celebrating.rank === "legendary" ? "#5fd6f5" : "#e8c053"} 30%, transparent), transparent 65%)`,
          }}
        />
        <div className="relative flex flex-col items-center gap-3 pt-2">
          <span className={`font-mono text-[11px] tracking-[0.1em] uppercase ${RANK_TEXT_CLASS[celebrating.rank]}`}>
            {t("unlock.celebrate")}
          </span>
          <Medal
            rank={celebrating.rank}
            color={celebrating.color}
            emblem={celebrating.emblem}
            iconImage={celebrating.iconImage}
            icon={celebrating.icon}
            size={112}
            className="drop-shadow-lg motion-safe:animate-in motion-safe:zoom-in-75 motion-safe:duration-500"
          />
          <DialogTitle className="text-2xl">{celebrating.name}</DialogTitle>
          <span className={`font-mono text-[12px] uppercase ${RANK_TEXT_CLASS[celebrating.rank]}`}>
            {t(`ranks.${celebrating.rank}`)}
            {celebrating.scopeLabel ? ` · ${celebrating.scopeLabel}` : ""}
          </span>
          <DialogDescription className="text-pretty">{celebrating.description}</DialogDescription>
          <span className="font-mono text-[13px] font-semibold">{t("unlock.renown", { points: celebrating.points })}</span>
        </div>
        <DialogFooter className="relative mt-2 gap-2 sm:justify-center">
          <Button
            variant="outline"
            onClick={() => {
              setCelebrating(null);
              router.push("/account?tab=achievements");
            }}
          >
            {t("unlock.see")}
          </Button>
          <Button onClick={() => setCelebrating(null)}>{t("unlock.continue")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
