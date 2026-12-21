"use client";

import { QuizQuestion } from "@/lib/types/Quiz.ts";
import type { CardNameMatch } from "@/lib/db/cards.ts";
import AnnotatedMarkdown from "@/components/AnnotatedMarkdown.tsx";
import { Input } from "@/components/ui/input.tsx";
import { CheckCircle2, XCircle } from "lucide-react";
import { cn } from "@/lib/utils.ts";

export type QuizAnswerValue = string | string[] | number | undefined;

export default function QuizQuestionPlayer({
  number,
  question,
  answer,
  onAnswerChange,
  result,
  cardIdByName,
  cardsById,
  gameSlug,
}: {
  number?: number;
  question: QuizQuestion;
  answer: QuizAnswerValue;
  onAnswerChange: (value: QuizAnswerValue) => void;
  /** undefined = not validated yet. */
  result?: boolean;
  cardIdByName: Record<string, string>;
  cardsById: Record<string, CardNameMatch>;
  gameSlug: string;
}) {
  const annotated = (content: string) => (
    <AnnotatedMarkdown
      content={content}
      cardIdByName={cardIdByName}
      cardsById={cardsById}
      gameSlug={gameSlug}
      ruleLang="fr"
    />
  );

  return (
    <div
      className={cn(
        "space-y-4 rounded-2xl border bg-card p-5 shadow-sm transition-colors",
        result === true
          ? "border-emerald-500/35"
          : result === false
            ? "border-destructive/35"
            : "border-border/80",
      )}
    >
      <div className="flex items-start gap-3">
        {number !== undefined && (
          <span
            className={cn(
              "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold",
              result === true
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                : result === false
                  ? "border-destructive/40 bg-destructive/15 text-destructive"
                  : "border-border/80 bg-muted/60 text-muted-foreground",
            )}
          >
            Q{number}
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="prose prose-sm dark:prose-invert max-w-none font-medium text-foreground">
            {annotated(question.prompt)}
          </div>
          {question.type === "multiple" && (
            <p className="text-xs text-muted-foreground">Plusieurs réponses possibles.</p>
          )}
        </div>
      </div>

      {(question.type === "single" || question.type === "multiple") && (
        <div className="grid gap-2.5">
          {(question.options ?? []).map((option, optionIndex) => {
            const checked =
              question.type === "single"
                ? answer === option.id
                : Array.isArray(answer) && answer.includes(option.id);
            const letter = String.fromCharCode(65 + (optionIndex % 26));

            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={checked}
                onClick={() => {
                  if (question.type === "single") {
                    onAnswerChange(option.id);
                  } else {
                    const current = Array.isArray(answer) ? answer : [];
                    onAnswerChange(
                      current.includes(option.id)
                        ? current.filter((id) => id !== option.id)
                        : [...current, option.id],
                    );
                  }
                }}
                className={cn(
                  "flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-all",
                  checked
                    ? "border-primary bg-primary/10"
                    : "border-border/80 bg-background/40 hover:border-border hover:bg-accent/50",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold transition-colors",
                    checked
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border/80 bg-muted/60 text-muted-foreground",
                  )}
                >
                  {letter}
                </span>
                <div className="prose prose-sm dark:prose-invert max-w-none min-w-0 flex-1">
                  {annotated(option.text)}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {question.type === "text" && (
        <Input aria-label="Votre réponse"
          value={typeof answer === "string" ? answer : ""}
          onChange={(e) => onAnswerChange(e.target.value)}
          placeholder="Votre réponse"
          className="max-w-md"
        />
      )}

      {question.type === "number" && (
        <Input aria-label="Votre réponse"
          type="number"
          value={typeof answer === "number" ? answer : ""}
          onChange={(e) => onAnswerChange(e.target.value === "" ? undefined : Number(e.target.value))}
          placeholder="Votre réponse"
          className="max-w-xs"
        />
      )}

      {result !== undefined && (
        <div
          className={cn(
            "flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm",
            result
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
              : "border-destructive/30 bg-destructive/10 text-red-800 dark:text-red-300",
          )}
        >
          {result ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
          ) : (
            <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          )}
          <div className="prose prose-sm dark:prose-invert max-w-none min-w-0">
            {annotated(
              (result ? question.correctFeedback : question.incorrectFeedback) ||
                (result ? "Bonne réponse !" : "Mauvaise réponse."),
            )}
          </div>
        </div>
      )}
    </div>
  );
}
