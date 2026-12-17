import { cn } from "@/lib/utils";

const SIZES = { xs: "size-5 text-[9px]", sm: "size-7 text-[11px]", md: "size-9 text-xs", lg: "size-12 text-sm" } as const;

/** L'avatar rond d'un joueur, ou ses initiales. */
export function UserAvatar({ name, src, size = "md", className }: { name: string; src?: string; size?: keyof typeof SIZES; className?: string }) {
  const initials =
    name
      .replace(/#\d+$/, "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?";
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={cn("shrink-0 rounded-full object-cover ring-2 ring-background", SIZES[size], className)} />
  ) : (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-secondary font-semibold text-secondary-foreground ring-2 ring-background", SIZES[size], className)} aria-hidden>
      {initials}
    </span>
  );
}
