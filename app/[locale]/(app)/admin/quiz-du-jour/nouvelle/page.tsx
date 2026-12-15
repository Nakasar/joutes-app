import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/middleware/admin.ts";
import { getAllGames } from "@/lib/db/games";
import { AdminPage } from "../../_components/AdminPage.tsx";
import QuestionEditor from "../QuestionEditor";
import { nanoid } from "nanoid";

/** Écrire une question à la main, pour un jeu (`?jeu=`). */
export default async function NewDailyQuestionPage({ searchParams }: { searchParams: Promise<{ jeu?: string }> }) {
  await requireAdmin();
  const { jeu } = await searchParams;
  const games = (await getAllGames()).filter((game) => game.features?.quizz);
  const game = games.find((entry) => entry.slug === jeu || entry.id === jeu) ?? games[0];
  if (!game) redirect("/admin/quiz-du-jour");

  return (
    <AdminPage title="Nouvelle question du jour" back={{ href: `/admin/quiz-du-jour?jeu=${game.slug ?? game.id}`, label: "Banque de questions" }} width="wide">
      <QuestionEditor
        questionId={null}
        gameSlug={game.slug ?? game.id}
        gameName={game.name}
        cards={{}}
        initial={{
          gameId: game.id,
          status: "draft",
          source: { kind: "manual" },
          title: "",
          situation: "",
          parts: [{ id: nanoid(10), type: "boolean", prompt: "", correctBoolean: true }],
          explanation: "",
          ruleRefs: [],
          difficulty: 2,
          expertOnly: false,
          originalLang: "fr",
          translations: [],
          scheduledFor: "",
        }}
      />
    </AdminPage>
  );
}
