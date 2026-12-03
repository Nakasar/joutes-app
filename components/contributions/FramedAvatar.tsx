import { ProfileAvatar } from "@/components/users/ProfileAvatar";
import type { SubscriptionPlanKey } from "@/lib/constants/subscription-plans";
import type { ContributorRank } from "@/lib/contributions/reputation";
import { RANK_STYLES } from "@/lib/contributions/rank-styles";
import { cn } from "@/lib/utils";

/** L'avatar d'un contributeur dans le cadre de son palier. */
export function FramedAvatar({
  rank,
  name,
  src,
  size,
  plan = null,
  className,
}: {
  rank: ContributorRank;
  name: string;
  src?: string;
  size: number;
  /** Le palier d'abonnement : son contour reste, dans le cadre. */
  plan?: SubscriptionPlanKey | null;
  className?: string;
}) {
  const ring = RANK_STYLES[rank].ring;
  const pad = Math.max(4, Math.round(size / 9));
  const crowned = rank === "knight" || rank === "banneret" || rank === "herald" || rank === "constable";
  return (
    <span className={cn("relative inline-flex shrink-0", className)} style={{ width: size + pad * 2, height: size + pad * 2 }}>
      <span className="absolute" style={{ inset: pad }}>
        <ProfileAvatar src={src} name={name} plan={plan} size={size} className={plan ? undefined : "ring-0 ring-offset-0"} />
      </span>
      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full" aria-hidden>
        <circle cx="50" cy="50" r="45.5" fill="none" stroke={ring} strokeWidth="4" />
        <circle cx="50" cy="50" r="48.6" fill="none" stroke={ring} strokeOpacity=".45" strokeWidth="1" />
        {crowned ? (
          <>
            <path d="M50 0 56 8 50 12 44 8z" fill={ring} />
            <path d="M3 50l6-4v8zM97 50l-6-4v8z" fill={ring} />
          </>
        ) : (
          <path d="M50 1l4 7h-8z" fill={ring} />
        )}
      </svg>
    </span>
  );
}

