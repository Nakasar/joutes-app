import Image from "next/image";
import { cn } from "@/lib/utils";

const theme = process.env.NEXT_PUBLIC_THEME;

/**
 * Le logo de la barre, sans lien : l'en-tête et sa silhouette le partagent. Le
 * nom s'efface sur tablette, où les cinq rubriques ont besoin de la place.
 */
export function BarLogo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2 text-2xl font-bold", className)}>
      <Image
        src={`/logo/joutes_logo${!theme || theme === "default" ? "" : theme}.png`}
        alt=""
        width={120}
        height={120}
        className="size-7 rounded-full"
      />
      <span className="bg-gradient-to-r from-primary to-purple-600 bg-clip-text text-transparent max-[23rem]:hidden md:max-lg:hidden">
        Joutes
      </span>
    </span>
  );
}
