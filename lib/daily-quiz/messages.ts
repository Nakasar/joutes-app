import type { Locale } from "@/i18n/config";

/**
 * Les textes que le quiz du jour envoie hors des pages (notifications, push,
 * messages privés Discord), dans la langue retenue par l'abonnement du joueur.
 * Module pur : le cron et le robot Discord n'ont pas de requête next-intl.
 */

export type DailyQuizMessages = {
  yes: string;
  no: string;
  pushTitle: (gameName: string) => string;
  dmTitle: (gameName: string, title: string) => string;
  dmStreak: (days: number) => string;
  dmUnsubscribe: string;
  openOnJoutes: string;
  answerOnJoutes: string;
  seeExplanation: string;
  alreadyAnswered: string;
  rightAnswer: string;
  wrongAnswer: (correct: string) => string;
  streakLine: (days: number) => string;
  unknownButton: string;
  notLinked: string;
  questionGone: string;
  answerOnSite: string;
  maintainedTitle: string;
  maintainedBody: (title: string) => string;
  correctedTitle: (title: string) => string;
  contestUpheld: (reward: number) => string;
  nowRight: string;
  nowWrong: string;
  retiredTitle: (title: string) => string;
  /** La question du jour est retirée, une autre la remplace. */
  withdrawnReplaced: string;
  /** La question du jour est retirée, sans remplaçante. */
  withdrawnEmpty: string;
};

const plural = (n: number, one: string, other: string) => (n > 1 ? other : one);

const MESSAGES: Record<Locale, DailyQuizMessages> = {
  fr: {
    yes: "Oui",
    no: "Non",
    pushTitle: (game) => `Quiz du jour · ${game}`,
    dmTitle: (game, title) => `Quiz du jour · ${game} · ${title}`,
    dmStreak: (n) => `Série en cours : ${n} ${plural(n, "jour", "jours")} · réglages sur joutes.app`,
    dmUnsubscribe: "Désabonnement : Mon compte › Notifications sur joutes.app",
    openOnJoutes: "Ouvrir sur Joutes",
    answerOnJoutes: "Répondre sur Joutes",
    seeExplanation: "Voir l'explication et contester",
    alreadyAnswered: "Vous aviez déjà répondu à cette question.",
    rightAnswer: "✅ Bonne réponse !",
    wrongAnswer: (correct) => `❌ Raté. La bonne réponse : **${correct}**.`,
    streakLine: (n) => `Série : ${n} ${plural(n, "jour", "jours")}.`,
    unknownButton: "Bouton inconnu.",
    notLinked: "Votre compte Discord n'est pas lié à un compte Joutes. Liez-le dans Mon compte › Sécurité sur joutes.app.",
    questionGone: "Cette question n'existe plus.",
    answerOnSite: "Cette question a changé depuis l'envoi : répondez-y sur Joutes.",
    maintainedTitle: "Contestation examinée : réponse maintenue",
    maintainedBody: (title) => `La réponse de « ${title} » est confirmée par l'équipe.`,
    correctedTitle: (title) => `Réponse corrigée : ${title}`,
    contestUpheld: (reward) => `Merci : votre contestation est retenue (+${reward} Réputation).`,
    nowRight: "Votre réponse est désormais juste.",
    nowWrong: "Votre réponse n'est plus juste avec la correction.",
    retiredTitle: (title) => `Question retirée : ${title}`,
    withdrawnReplaced: "Votre réponse est annulée et votre série est gardée. Une autre question vous attend aujourd'hui.",
    withdrawnEmpty: "Votre réponse est annulée et votre série est gardée. Pas d'autre question aujourd'hui.",
  },
  en: {
    yes: "Yes",
    no: "No",
    pushTitle: (game) => `Daily quiz · ${game}`,
    dmTitle: (game, title) => `Daily quiz · ${game} · ${title}`,
    dmStreak: (n) => `Current streak: ${n} ${plural(n, "day", "days")} · settings on joutes.app`,
    dmUnsubscribe: "Unsubscribe: My account › Notifications on joutes.app",
    openOnJoutes: "Open on Joutes",
    answerOnJoutes: "Answer on Joutes",
    seeExplanation: "See the explanation and dispute",
    alreadyAnswered: "You had already answered this question.",
    rightAnswer: "✅ Correct!",
    wrongAnswer: (correct) => `❌ Missed. The right answer: **${correct}**.`,
    streakLine: (n) => `Streak: ${n} ${plural(n, "day", "days")}.`,
    unknownButton: "Unknown button.",
    notLinked: "Your Discord account is not linked to a Joutes account. Link it in My account › Security on joutes.app.",
    questionGone: "This question no longer exists.",
    answerOnSite: "This question has changed since it was sent: answer it on Joutes.",
    maintainedTitle: "Dispute reviewed: answer upheld",
    maintainedBody: (title) => `The team confirms the answer to “${title}”.`,
    correctedTitle: (title) => `Answer corrected: ${title}`,
    contestUpheld: (reward) => `Thank you: your dispute is upheld (+${reward} Reputation).`,
    nowRight: "Your answer is now correct.",
    nowWrong: "Your answer is no longer correct after the fix.",
    retiredTitle: (title) => `Question withdrawn: ${title}`,
    withdrawnReplaced: "Your answer is cancelled and your streak is kept. Another question is waiting for you today.",
    withdrawnEmpty: "Your answer is cancelled and your streak is kept. There is no other question today.",
  },
  de: {
    yes: "Ja",
    no: "Nein",
    pushTitle: (game) => `Quiz des Tages · ${game}`,
    dmTitle: (game, title) => `Quiz des Tages · ${game} · ${title}`,
    dmStreak: (n) => `Aktuelle Serie: ${n} ${plural(n, "Tag", "Tage")} · Einstellungen auf joutes.app`,
    dmUnsubscribe: "Abbestellen: Mein Konto › Benachrichtigungen auf joutes.app",
    openOnJoutes: "Auf Joutes öffnen",
    answerOnJoutes: "Auf Joutes antworten",
    seeExplanation: "Erklärung ansehen und anfechten",
    alreadyAnswered: "Du hattest diese Frage schon beantwortet.",
    rightAnswer: "✅ Richtig!",
    wrongAnswer: (correct) => `❌ Leider falsch. Die richtige Antwort: **${correct}**.`,
    streakLine: (n) => `Serie: ${n} ${plural(n, "Tag", "Tage")}.`,
    unknownButton: "Unbekannte Schaltfläche.",
    notLinked: "Dein Discord-Konto ist mit keinem Joutes-Konto verknüpft. Verknüpfe es unter Mein Konto › Sicherheit auf joutes.app.",
    questionGone: "Diese Frage gibt es nicht mehr.",
    answerOnSite: "Diese Frage hat sich seit dem Versand geändert: Beantworte sie auf Joutes.",
    maintainedTitle: "Einspruch geprüft: Antwort bleibt",
    maintainedBody: (title) => `Das Team bestätigt die Antwort auf „${title}“.`,
    correctedTitle: (title) => `Antwort korrigiert: ${title}`,
    contestUpheld: (reward) => `Danke: Dein Einspruch wurde angenommen (+${reward} Ansehen).`,
    nowRight: "Deine Antwort ist jetzt richtig.",
    nowWrong: "Deine Antwort ist nach der Korrektur nicht mehr richtig.",
    retiredTitle: (title) => `Frage zurückgezogen: ${title}`,
    withdrawnReplaced: "Deine Antwort wurde gestrichen, deine Serie bleibt erhalten. Heute wartet eine andere Frage auf dich.",
    withdrawnEmpty: "Deine Antwort wurde gestrichen, deine Serie bleibt erhalten. Heute gibt es keine andere Frage.",
  },
  it: {
    yes: "Sì",
    no: "No",
    pushTitle: (game) => `Quiz del giorno · ${game}`,
    dmTitle: (game, title) => `Quiz del giorno · ${game} · ${title}`,
    dmStreak: (n) => `Serie in corso: ${n} ${plural(n, "giorno", "giorni")} · impostazioni su joutes.app`,
    dmUnsubscribe: "Disiscrizione: Il mio account › Notifiche su joutes.app",
    openOnJoutes: "Apri su Joutes",
    answerOnJoutes: "Rispondi su Joutes",
    seeExplanation: "Vedi la spiegazione e contesta",
    alreadyAnswered: "Avevi già risposto a questa domanda.",
    rightAnswer: "✅ Risposta giusta!",
    wrongAnswer: (correct) => `❌ Sbagliato. La risposta giusta: **${correct}**.`,
    streakLine: (n) => `Serie: ${n} ${plural(n, "giorno", "giorni")}.`,
    unknownButton: "Pulsante sconosciuto.",
    notLinked: "Il tuo account Discord non è collegato a un account Joutes. Collegalo in Il mio account › Sicurezza su joutes.app.",
    questionGone: "Questa domanda non esiste più.",
    answerOnSite: "Questa domanda è cambiata dall'invio: rispondi su Joutes.",
    maintainedTitle: "Contestazione esaminata: risposta confermata",
    maintainedBody: (title) => `Il team conferma la risposta di «${title}».`,
    correctedTitle: (title) => `Risposta corretta: ${title}`,
    contestUpheld: (reward) => `Grazie: la tua contestazione è accolta (+${reward} Reputazione).`,
    nowRight: "La tua risposta ora è giusta.",
    nowWrong: "La tua risposta non è più giusta dopo la correzione.",
    retiredTitle: (title) => `Domanda ritirata: ${title}`,
    withdrawnReplaced: "La tua risposta è annullata e la tua serie è mantenuta. Oggi ti aspetta un'altra domanda.",
    withdrawnEmpty: "La tua risposta è annullata e la tua serie è mantenuta. Oggi non ci sono altre domande.",
  },
};

export function dailyQuizMessages(lang: Locale | undefined | null): DailyQuizMessages {
  return MESSAGES[lang ?? "fr"] ?? MESSAGES.fr;
}
