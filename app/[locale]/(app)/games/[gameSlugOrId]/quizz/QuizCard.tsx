import { Link } from "@/i18n/navigation.ts";
import { getTranslations } from "next-intl/server";
import { Quiz } from "@/lib/types/Quiz.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { QuizCoverImage } from "@/components/quizzes/QuizCoverImage.tsx";
import { resolveQuizCover } from "@/lib/quizzes/cover.ts";
import { ArrowRight, HelpCircle, ListChecks } from "lucide-react";

function countQuestions(quiz: Quiz): number {
  return quiz.blocks.reduce((sum, block) => (block.type === "form" ? sum + block.questions.length : sum), 0);
}

export default async function QuizCard({ quiz }: { quiz: Quiz }) {
  const t = await getTranslations("Games.quizz");
  const cover = resolveQuizCover(quiz);
  const questionsTotal = countQuestions(quiz);

  return (
    <Link
      href={`/quizz/${quiz.id}`}
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border/80 bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/45 hover:shadow-lg"
    >
      {/* Zone visuelle harmonisée (même ratio 16/7 avec ou sans image de couverture) */}
      <div className="relative aspect-[16/7] w-full overflow-hidden border-b border-border/50 bg-muted/30">
        {cover.image ? (
          <>
            <QuizCoverImage
              cover={cover}
              title={quiz.title}
              className="size-full transition-transform duration-300 group-hover:scale-[1.03]"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent"
            />
          </>
        ) : (
          <div
            aria-hidden
            className="relative flex size-full items-center justify-center bg-gradient-to-br from-primary/12 via-muted/40 to-card"
            style={{
              backgroundImage:
                "radial-gradient(circle at 1px 1px, color-mix(in oklab, var(--foreground) 10%, transparent) 1px, transparent 0)",
              backgroundSize: "18px 18px",
            }}
          >
            <div className="flex size-12 items-center justify-center rounded-2xl border border-primary/25 bg-card/85 text-primary shadow-sm backdrop-blur-sm transition-transform duration-200 group-hover:scale-105">
              <HelpCircle className="size-6" />
            </div>
          </div>
        )}

        <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-2">
          <Badge
            variant="secondary"
            className={
              cover.image
                ? "gap-1.5 border border-white/15 bg-black/65 text-xs font-medium text-white backdrop-blur-md"
                : "gap-1.5 border border-border/80 bg-background/85 text-xs font-medium text-foreground backdrop-blur-sm"
            }
          >
            <ListChecks className="size-3.5" aria-hidden />
            {t("questionsCount", { count: questionsTotal })}
          </Badge>
        </div>
      </div>

      {/* Contenu et pied de carte ancré en bas */}
      <div className="flex flex-1 flex-col p-5">
        <h3 className="line-clamp-2 text-lg font-bold leading-snug text-foreground transition-colors group-hover:text-primary">
          {quiz.title}
        </h3>

        <div className="mt-auto flex items-center justify-between pt-5 text-sm font-medium text-primary">
          <span>{t("play")}</span>
          <ArrowRight
            className="size-4 transition-transform duration-200 group-hover:translate-x-1"
            aria-hidden
          />
        </div>
      </div>
    </Link>
  );
}
