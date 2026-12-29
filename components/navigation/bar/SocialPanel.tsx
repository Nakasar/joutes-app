"use client";

import { useTranslations } from "next-intl";
import { Users } from "lucide-react";

import { QuietLink } from "@/components/navigation/QuietLink";
import { readPlayGroupAccent } from "@/lib/play-groups/theme";
import { PLAY_TOGETHER } from "./entries";
import { PanelColumn, PanelLink, PanelTitle, panelRowStyle } from "./pieces";
import type { BarPlayGroup } from "./use-bar-data";

/** Un groupe de jeu se reconnaît à son blason, pointu en bas, dans sa couleur. */
function GroupShield({ group }: { group: BarPlayGroup }) {
  return (
    <span
      aria-hidden
      style={readPlayGroupAccent(group).style}
      className="play-group-theme grid h-7 w-6 shrink-0 place-items-center bg-(--group-accent) pb-1.5 text-xs font-extrabold text-(--group-accent-foreground) [clip-path:polygon(0_0,100%_0,100%_58%,50%_100%,0_58%)]"
    >
      {group.name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function SocialPanel({
  groups,
  sheet = false,
  onNavigate,
}: {
  groups: BarPlayGroup[];
  sheet?: boolean;
  onNavigate: () => void;
}) {
  const t = useTranslations("Header");
  return (
    <div className="grid grid-cols-2 gap-1.5">
      <div className="min-w-0">
        <PanelTitle>{t("menu.PlayGroups")}</PanelTitle>
        <ul>
          {groups.map((group) => (
            <li key={group.id}>
              <QuietLink href={`/play-groups/${group.id}`} onClick={onNavigate} className={panelRowStyle}>
                <GroupShield group={group} />
                <span className="min-w-0 truncate">{group.name}</span>
              </QuietLink>
            </li>
          ))}
          <li>
            <PanelLink href="/play-groups" icon={Users} onNavigate={onNavigate}>
              {t("nav.allPlayGroups")}
            </PanelLink>
          </li>
        </ul>
      </div>
      <PanelColumn column={PLAY_TOGETHER} sheet={sheet} onNavigate={onNavigate} />
    </div>
  );
}
