import "server-only";

import { Resend } from "resend";
import { parseAdminEmails } from "@/lib/admin/list";
import db from "@/lib/mongodb";
import { incidentKey, QUIET_MS, scrub, shouldNotify, WINDOW_MS, type Incident } from "./policy";

type Report = { kind: "cron" | "page"; where: string; message: string; threshold: number };
type StoredIncident = Incident & { _id: string; windowStart: Date; lastAt: Date };

/** Sans base de données, chaque instance retient ce qu'elle a déjà signalé. */
const notifiedHere = new Map<string, number>();

/**
 * Compte une panne et prévient quand elle se répète. Ne lève jamais : signaler
 * une erreur ne doit pas en créer une autre.
 */
export async function reportIncident({ kind, where, message, threshold }: Report): Promise<void> {
  const key = incidentKey(kind, where, message);
  const now = new Date();
  let count = threshold;
  try {
    const incident = await countIncident(key, now);
    if (!shouldNotify(incident, threshold, now)) return;
    // Un seul gagnant : deux instances qui franchissent le seuil ensemble
    // n'envoient qu'un message.
    const claim = await db.collection<StoredIncident>("alert-incidents").updateOne(
      { _id: key, $or: [{ notifiedAt: null }, { notifiedAt: { $lte: new Date(now.getTime() - QUIET_MS) } }] },
      { $set: { notifiedAt: now } },
    );
    if (claim.modifiedCount === 0) return;
    count = incident.count;
  } catch {
    // Base injoignable : seules les tâches planifiées préviennent encore, une
    // page en erreur le ferait depuis chaque instance.
    if (kind !== "cron" || now.getTime() - (notifiedHere.get(key) ?? 0) < QUIET_MS) return;
    notifiedHere.set(key, now.getTime());
  }

  const title = kind === "cron" ? `Tâche planifiée en échec : ${where}` : `Erreur répétée : ${where}`;
  const times = count > 1 ? `${count} fois en une heure.\n` : "";
  await notify(title, `${times}${scrub(message)}`).catch((error) => console.warn("Alerte non envoyée :", error));
}

async function countIncident(key: string, now: Date): Promise<Incident> {
  const expired = { $lt: [{ $ifNull: ["$windowStart", new Date(0)] }, new Date(now.getTime() - WINDOW_MS)] };
  const incident = await db.collection<StoredIncident>("alert-incidents").findOneAndUpdate(
    { _id: key },
    [
      {
        $set: {
          count: { $cond: [expired, 1, { $add: ["$count", 1] }] },
          windowStart: { $cond: [expired, now, "$windowStart"] },
          notifiedAt: { $ifNull: ["$notifiedAt", null] },
          lastAt: now,
        },
      },
    ],
    { upsert: true, returnDocument: "after" },
  );
  return incident ?? { count: 1 };
}

async function notify(title: string, detail: string): Promise<void> {
  // Un aperçu ou un poste de développement ne dérange personne.
  if (process.env.VERCEL_ENV !== "production" && process.env.ALERTS_FORCE !== "1") return;

  const webhook = process.env.ALERTS_DISCORD_WEBHOOK;
  if (webhook) {
    const response = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "Joutes", content: `**${title}**\n${detail}`, allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) return;
    console.warn("Webhook d'alerte refusé :", response.status);
  }

  const to = parseAdminEmails(process.env.ADMIN_EMAILS);
  if (to.length === 0 || !process.env.RESEND_API_KEY) return;
  const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: process.env.EMAIL_FROM || "onboarding@resend.dev",
    to,
    subject: `[Joutes] ${title}`,
    text: detail,
  });
  if (error) console.warn("E-mail d'alerte refusé :", error.message);
}
