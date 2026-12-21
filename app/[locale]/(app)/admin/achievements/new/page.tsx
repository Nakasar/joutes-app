import { checkAdmin } from "@/lib/middleware/admin.ts";
import { AchievementForm } from "../AchievementForm.tsx";
import { AdminPage } from "../../_components/AdminPage.tsx";

export default async function NewAchievementPage() {
  // Next rend la page même quand le layout redirige : chacune vérifie elle-même.
  if (!(await checkAdmin())) return null;
  return (
    <AdminPage
      title="Nouveau Succès"
      back={{ href: "/admin/achievements", label: "Succès" }}
      width="narrow"
    >
      <AchievementForm />
    </AdminPage>
  );
}

