import { checkAdmin } from "@/lib/middleware/admin.ts";
import { countAchievementHolders, getAllAchievements } from "@/lib/db/achievements.ts";
import { Medal } from "@/components/achievements/Medal.tsx";
import { ACHIEVEMENT_FAMILIES, ACHIEVEMENT_FAMILY_KEYS, RANK_LABELS, familyOf } from "@/lib/achievements/model.ts";
import { Button } from "@/components/ui/button.tsx";
import { Plus } from "lucide-react";
import { Link } from "@/i18n/navigation.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { DeleteAchievementButton } from "@/app/[locale]/(app)/admin/achievements/DeleteAchievementButton.tsx";
import { connection } from "next/server";
import { AdminPage } from "../_components/AdminPage.tsx";

export default async function AdminAchievementsPage() {
  // Le pilote Mongo touche à l'horloge en chemin, ce qu'un prérendu ne sait
  // pas figer. Vérifié en le retirant : la route redevient bloquante.
  await connection();
  // Next rend la page même quand le layout redirige : chacune vérifie elle-même.
  if (!(await checkAdmin())) return null;
  const [all, holders] = await Promise.all([getAllAchievements(), countAchievementHolders()]);
  // Par famille, puis les automatiques avant les manuels : l'ordre où on les cherche.
  const achievements = [...all].sort(
    (a, b) =>
      ACHIEVEMENT_FAMILY_KEYS.indexOf(familyOf(a)) - ACHIEVEMENT_FAMILY_KEYS.indexOf(familyOf(b)) ||
      Number(b.mode === "auto") - Number(a.mode === "auto") ||
      a.name.localeCompare(b.name),
  );

  return (
    <AdminPage
      title="Succès"
      actions={
        <Button asChild>
          <Link href="/admin/achievements/new">
            <Plus className="mr-2 h-4 w-4" />
            Nouveau Succès
          </Link>
        </Button>
      }
    >
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {achievements.map((achievement) => (
          <Card key={achievement.id}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">
                {achievement.name}
              </CardTitle>
              <Medal
                rank={achievement.tiers?.[achievement.tiers.length - 1]?.rank ?? achievement.rank ?? "bronze"}
                color={ACHIEVEMENT_FAMILIES[familyOf(achievement)].color}
                emblem={achievement.emblem}
                iconImage={achievement.iconImage}
                icon={achievement.icon}
                size={36}
              />
            </CardHeader>
            <CardContent>
              <p className="text-sm mb-4 h-10 overflow-hidden">{achievement.description}</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline">{ACHIEVEMENT_FAMILIES[familyOf(achievement)].label}</Badge>
                  {achievement.mode === "auto" && achievement.tiers ? (
                    <Badge variant="secondary" className="font-mono">
                      {achievement.tiers.map((tier) => tier.threshold).join(" / ")}
                    </Badge>
                  ) : (
                    <Badge variant="secondary">
                      {RANK_LABELS[achievement.rank ?? "bronze"]} · {achievement.points} pts
                    </Badge>
                  )}
                  {achievement.isHidden && <Badge variant="outline">caché</Badge>}
                  {achievement.retired && <Badge variant="outline">retiré</Badge>}
                  <Badge variant="outline" className="font-mono">
                    {holders.get(achievement.id) ?? 0} joueurs
                  </Badge>
                </div>
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" asChild>
                    <Link href={`/admin/achievements/${achievement.id}/edit`}>
                      Editer
                    </Link>
                  </Button>
                  <DeleteAchievementButton id={achievement.id} />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </AdminPage>
  );
}
