"use client";

import { useMemo, useState } from "react";
import { Quiz } from "@/lib/types/Quiz.ts";
import type { CardNameMatch } from "@/lib/db/cards.ts";
import { CheckCircle2, Gamepad2, ListChecks, Trophy } from "lucide-react";
import AnnotatedMarkdown from "@/components/AnnotatedMarkdown.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import LanguagePicker from "@/components/LanguagePicker.tsx";
import StaleTranslationWarning from "@/components/StaleTranslationWarning.tsx";
import { Button } from "@/components/ui/button.tsx";
import { availableQuizLangs, isTranslationStale, localizeQuiz } from "@/lib/quizzes/translate.ts";
import { isCorrect, questionsValidatedBy, toAnswerPayload } from "@/lib/quizzes/grade.ts";
import type { Locale } from "@/i18n/config.ts";
import { cn } from "@/lib/utils.ts";
import QuizQuestionPlayer, { type QuizAnswerValue } from "./QuizQuestionPlayer.tsx";

/** Score d'une section, tel qu'affiché à côté de son bouton de validation. */
type SectionScore = { correct: number; total: number };

export default function QuizPlayer({
  quiz,
  interfaceLocale,
  gameName,
  cardIdByName,
  cardsById,
  gameSlug,
  isSignedIn,
}: {
  quiz: Quiz;
  /** Langue de l'utilisateur : le quizz s'y affiche s'il y est traduit. */
  interfaceLocale: Locale;
  gameName?: string;
  cardIdByName: Record<string, string>;
  cardsById: Record<string, CardNameMatch>;
  gameSlug: string;
  /** Un score n'est enregistré que s'il y a un profil où le ranger. */
  isSignedIn: boolean;
}) {
  const availableLangs = availableQuizLangs(quiz);
  const [selectedLang, setSelectedLang] = useState<Locale>(
    availableLangs.includes(interfaceLocale) ? interfaceLocale : quiz.originalLang
  );

  // Les identifiants ne changent pas d'une langue à l'autre : les réponses
  // déjà données et leur correction survivent donc au changement de langue.
  const localized = useMemo(() => localizeQuiz(quiz, selectedLang), [quiz, selectedLang]);
  const blocks = localized.blocks;
  const translation = quiz.translations?.find((tr) => tr.lang === selectedLang);
  const isStale = !!translation && isTranslationStale(translation, quiz.updatedAt);

  const totalQuestions = useMemo(
    () => blocks.reduce((sum, block) => (block.type === "form" ? sum + block.questions.length : sum), 0),
    [blocks],
  );

  const [answers, setAnswers] = useState<Record<string, QuizAnswerValue>>({});
  const [results, setResults] = useState<Record<string, boolean>>({});
  /** Score de chaque section validée, indexé par l'identifiant de son bloc. */
  const [scores, setScores] = useState<Record<string, SectionScore>>({});

  // La correction se fait ici, pour répondre sans attendre le réseau. Le score
  // enregistré est en revanche celui que le serveur recalcule : lui seul ne
  // dépend pas de ce que le navigateur veut bien annoncer.
  const validateBlock = (blockIndex: number) => {
    const questions = questionsValidatedBy(blocks, blockIndex);
    const nextResults = { ...results };
    let correct = 0;

    for (const question of questions) {
      const result = isCorrect(question, answers[question.id]);
      nextResults[question.id] = result;
      if (result) correct += 1;
    }

    const block = blocks[blockIndex];
    setResults(nextResults);
    setScores((previous) => ({ ...previous, [block.id]: { correct, total: questions.length } }));

    if (isSignedIn) {
      // L'enregistrement ne conditionne pas l'affichage : un score qui ne part
      // pas ne doit pas priver le joueur de sa correction.
      fetch(`/api/quizzes/${quiz.id}/scores`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ blockId: block.id, answers: toAnswerPayload(answers) }),
      })
        .then((response) => {
          // `fetch` ne rejette que sur une panne réseau : un refus du serveur
          // passerait sans bruit sans ce contrôle.
          if (!response.ok) {
            console.error("Score de quizz refusé par le serveur:", response.status);
          }
        })
        .catch((error) => {
          console.error("Score de quizz non enregistré:", error);
        });
    }
  };

  let runningQuestionIndex = 0;

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {gameName && (
              <Badge variant="secondary" className="gap-1.5 border border-primary/20 bg-primary/10 text-primary">
                <Gamepad2 className="size-3.5" aria-hidden />
                {gameName}
              </Badge>
            )}
            {totalQuestions > 0 && (
              <Badge variant="outline" className="gap-1.5 text-muted-foreground">
                <ListChecks className="size-3.5" aria-hidden />
                {totalQuestions} {totalQuestions > 1 ? "questions" : "question"}
              </Badge>
            )}
          </div>

          {availableLangs.length > 1 && (
            <LanguagePicker
              availableLangs={availableLangs}
              originalLang={quiz.originalLang}
              value={selectedLang}
              onChange={setSelectedLang}
              originalLabel="VO"
              ariaLabel="Langue du quizz"
            />
          )}
        </div>

        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
          {localized.title}
        </h1>
      </header>

      {isStale && (
        <StaleTranslationWarning message="Le quizz a été modifié depuis cette traduction : certains textes peuvent être en version originale ou dépassés." />
      )}

      {blocks.map((block, index) => {
        if (block.type === "markdown") {
          return (
            <div
              key={block.id}
              className="rounded-2xl border border-border/70 bg-muted/25 px-5 py-4 prose prose-neutral dark:prose-invert max-w-none"
            >
              <AnnotatedMarkdown
                content={block.content}
                cardIdByName={cardIdByName}
                cardsById={cardsById}
                gameSlug={gameSlug}
                ruleLang="fr"
              />
            </div>
          );
        }

        const sectionScore = scores[block.id];
        const ratio = sectionScore && sectionScore.total > 0 ? sectionScore.correct / sectionScore.total : null;

        return (
          <div key={block.id} className="space-y-4">
            {block.questions.map((question) => {
              runningQuestionIndex += 1;
              return (
                <QuizQuestionPlayer
                  key={question.id}
                  number={runningQuestionIndex}
                  question={question}
                  answer={answers[question.id]}
                  onAnswerChange={(value) => setAnswers((prev) => ({ ...prev, [question.id]: value }))}
                  result={results[question.id]}
                  cardIdByName={cardIdByName}
                  cardsById={cardsById}
                  gameSlug={gameSlug}
                />
              );
            })}

            {block.showSubmitButton && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border/80 bg-card/80 p-4 shadow-sm">
                <Button type="button" size="lg" onClick={() => validateBlock(index)}>
                  <CheckCircle2 className="mr-2 size-4" aria-hidden />
                  Valider
                </Button>

                {sectionScore && (
                  <div
                    aria-live="polite"
                    className={cn(
                      "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold",
                      ratio === 1
                        ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400"
                        : ratio !== null && ratio >= 0.5
                          ? "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-400"
                          : "border-border bg-muted/60 text-foreground",
                    )}
                  >
                    <Trophy className="size-4 shrink-0" aria-hidden />
                    <span>
                      {sectionScore.correct} / {sectionScore.total}{" "}
                      <span className="font-normal opacity-80">
                        {sectionScore.total > 1 ? "bonnes réponses" : "bonne réponse"}
                      </span>
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
