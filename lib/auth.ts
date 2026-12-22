import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { customSession, emailOTP, jwt, oneTimeToken } from "better-auth/plugins";
import { APP_LOGIN_CODE_TTL_MINUTES, generateAppLoginCode } from "@/lib/users/app-login-code";
import { genericOAuth, patreon } from "better-auth/plugins/generic-oauth";
import { Resend } from "resend";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { passkey } from "@better-auth/passkey";
import { oauthProvider } from "@better-auth/oauth-provider";
import db from "@/lib/mongodb";
import { getOwnBadges, NO_BADGES } from "@/lib/db/user-badges";
import { ensureUserTag, getUserDisplayAvatar, refreshDiscordImage } from "@/lib/db/users";
import {customAlphabet} from "nanoid";
import { isAdmin } from "@/lib/config/admins";
import { mustUsePasskeyFirst } from "@/lib/admin/second-factor";
import { queueAchievementCheck } from "@/lib/achievements/queue";

const generateOTP = customAlphabet("0123456789", 6);

const resend = new Resend(process.env.RESEND_API_KEY);

/**
 * Le code fixe du compte de vérification des magasins d'applications.
 *
 * Apple et Google testent l'application avec un compte qu'on leur confie ; ils
 * ne lisent pas sa boîte aux lettres, d'où un code qui ne change pas. L'adresse
 * et le code vivent dans l'environnement (`APP_REVIEW_EMAIL`,
 * `APP_REVIEW_OTP`), et non dans le code source : un code écrit ici ouvre ce
 * compte à quiconque lit le dépôt, et y reste dans l'historique. Ils se
 * changent ainsi sans toucher au code, et il suffit de les retirer pour
 * fermer la porte entre deux revues.
 *
 * Sans les deux variables, il n'y a pas de code fixe — pour personne.
 */
function reviewAccountOtp(email: string): string | undefined {
  const reviewEmail = process.env.APP_REVIEW_EMAIL?.trim().toLowerCase();
  const reviewOtp = process.env.APP_REVIEW_OTP?.trim();

  if (!reviewEmail || !reviewOtp || !/^\d{6}$/.test(reviewOtp)) {
    return undefined;
  }

  return email.trim().toLowerCase() === reviewEmail ? reviewOtp : undefined;
}

/**
 * Patreon, en fournisseur de **liaison uniquement**.
 *
 * La liste rendue est vide quand la configuration manque — un aperçu sans
 * secrets fonctionne alors normalement, la liaison s'affichant désactivée. En
 * revanche le plugin lui-même est toujours monté : le retirer changerait le type
 * inféré de `authClient`, et le client ne saurait plus quoi appeler.
 *
 * Deux options ne sont pas négociables :
 *
 * - `disableSignUp` — sans elle, n'importe qui se crée un compte Joutes via
 *   Patreon. On lie un compte existant, on n'en ouvre pas.
 * - `overrideUserInfo` laissé à son défaut (`false`) — l'adresse Patreon ne doit
 *   pas écraser celle du compte. `allowDifferentEmails` est déjà posé plus bas,
 *   une divergence est donc normale et sans conséquence.
 *
 * Le scope `identity.memberships` est délibérément **absent** : sans lui,
 * Patreon ne rend que l'adhésion à notre campagne, ce qui est exactement ce
 * qu'il nous faut. L'ajouter exposerait les adhésions du mécène à tous les
 * autres créateurs, sans rien nous apporter.
 *
 * Les deux variables sont relues ici plutôt qu'empruntées à
 * `lib/patreon/config.ts` : la configuration de l'authentification se lit au
 * chargement du module et doit rester lisible seule, sans dépendre du reste de
 * la mécanique d'abonnement. C'est deux lignes dupliquées contre une dépendance
 * en moins sur le chemin critique de la connexion.
 */
function patreonOAuthConfigs() {
  const clientId = process.env.PATREON_CLIENT_ID?.trim();
  const clientSecret = process.env.PATREON_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret) {
    return [];
  }

  return [
    patreon({
      clientId,
      clientSecret,
      scopes: ["identity", "identity[email]"],
      disableSignUp: true,
    }),
  ];
}

/**
 * Twitch et YouTube, en fournisseurs de **liaison d'abord**.
 *
 * Les deux ouvrent la connexion à Joutes comme Discord, mais seulement à qui a
 * déjà lié son compte : `disableSignUp` refuse la création d'un compte Joutes
 * par ce chemin. C'est la règle de la fonctionnalité, et elle a une raison —
 * une chaîne ne prouve rien sur l'identité de son propriétaire tant que
 * personne ne l'a revendiquée depuis un compte existant. La revendication passe
 * par « Connexions et comptes », qui appelle `linkSocial` sur une session
 * ouverte.
 *
 * Chaque bloc est rendu vide quand ses secrets manquent : un aperçu sans
 * configuration fonctionne alors normalement, la liaison s'affichant désactivée.
 *
 * `overrideUserInfo` reste à son défaut (`false`) : l'adresse Twitch ou Google
 * ne doit pas écraser celle du compte. `allowDifferentEmails` est déjà posé plus
 * bas, une divergence est donc normale et sans conséquence.
 */
function streamSocialProviders() {
  const providers: NonNullable<Parameters<typeof betterAuth>[0]["socialProviders"]> = {};

  const twitchClientId = process.env.TWITCH_CLIENT_ID?.trim();
  const twitchClientSecret = process.env.TWITCH_CLIENT_SECRET?.trim();

  if (twitchClientId && twitchClientSecret) {
    providers.twitch = {
      clientId: twitchClientId,
      clientSecret: twitchClientSecret,
      disableSignUp: true,
      // Twitch ne rend l'adresse que si le compte en a une vérifiée ; une
      // adresse de repli garde la liaison possible dans le cas contraire, comme
      // pour Discord juste au-dessus.
      mapProfileToUser: (profile) => ({
        email: profile.email ?? `${profile.sub}@twitch.placeholder.local`,
      }),
    };
  }

  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();

  if (googleClientId && googleClientSecret) {
    providers.google = {
      clientId: googleClientId,
      clientSecret: googleClientSecret,
      disableSignUp: true,
      /**
       * Le périmètre YouTube en lecture, et rien d'autre.
       *
       * Il sert à une seule question, posée une fois à la liaison : « quelle
       * chaîne appartient à ce compte ? ». Tout le reste de la surveillance
       * passe ensuite par des données publiques — le hub WebSub et une clé
       * d'API — et ne touche plus jamais au compte de l'utilisateur.
       *
       * `accessType: "offline"` avec `prompt: "consent"` obtient un jeton de
       * rafraîchissement : sans lui, le jeton expire en une heure et
       * resynchroniser le nom d'une chaîne exigerait de refaire la liaison.
       */
      scope: ["https://www.googleapis.com/auth/youtube.readonly"],
      accessType: "offline",
      prompt: "consent",
    };
  }

  return providers;
}

/**
 * Les badges et l'avatar du compte connecté, ajoutés à sa session.
 *
 * L'en-tête est un composant client : il ne tient que la session, et n'a aucun
 * moyen d'aller lire un abonnement ni un document de compte. Sans cela, l'avatar
 * du compte connecté serait le seul de l'application à porter le contour d'un
 * compte sans abonnement — y compris pour qui en paie un, sur le seul écran
 * qu'il regarde tout le temps —, et à ignorer l'image de profil que son
 * propriétaire a téléversée.
 *
 * `avatar` et non `image` : better-auth écrit `user.image` à la connexion, et
 * l'écraser ferait mentir le champ que le fournisseur d'identité renseigne.
 * C'est aussi le nom que le reste de l'application donne déjà à l'avatar
 * affiché (`PublicUser.avatar`).
 *
 * **Le coût est réel** : tout cela se relit à chaque lecture de session, soit
 * quatre requêtes de plus (abonnements, catalogue des statuts, déblocages, et
 * les champs d'image du compte). Les deux lectures partent ensemble, et
 * `getBadgesForUser` est mémoïsé le temps d'une requête : un rendu qui lit la
 * session plusieurs fois ne les paie qu'une.
 *
 * Une lecture qui échoue est une décoration en moins, jamais une session
 * perdue : un incident de base de données déconnecterait sinon toute
 * l'application.
 */
async function accountDecorations(userId: string) {
  const [badges, avatar] = await Promise.all([
    getOwnBadges(userId).catch((error) => {
      console.error("Erreur lors de la lecture des badges de session:", error);
      return NO_BADGES;
    }),
    getUserDisplayAvatar(userId).catch((error) => {
      console.error("Erreur lors de la lecture de l'avatar de session:", error);
      return undefined;
    }),
  ]);

  return { badges, avatar };
}

const PASSKEY_FIRST = new Set([
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/delete-passkey",
  // Autoriser un assistant lui ouvre `/mcp`, outils d'administration compris.
  "/oauth2/authorize",
  "/oauth2/consent",
]);

export const auth = betterAuth({
  database: mongodbAdapter(db),
  emailAndPassword: {
    enabled: false, // Désactivé car on utilise uniquement emailOTP
  },
  socialProviders: {
    discord: {
      clientId: process.env.DISCORD_CLIENT_ID!,
      clientSecret: process.env.DISCORD_CLIENT_SECRET!,
      mapProfileToUser: async (profile) => {
        // Appelé à chaque connexion avec le profil Discord frais : c'est le
        // seul moment où l'on connaît le nouvel avatar. better-auth ne le
        // recopie pas sur un compte existant (voir lib/users/discord-avatar.ts),
        // et une photo changée sur Discord laissait une image cassée.
        // Un échec ici ne doit jamais empêcher la connexion.
        await refreshDiscordImage(profile.id, profile.image_url).catch((error) => {
          console.error("Erreur lors de la mise à jour de l'avatar Discord:", error);
        });

        return {
          email: profile.email ?? `${profile.id}@discord.placeholder.local`,
        };
      },
    },
    ...streamSocialProviders(),
  },
  plugins: [
    jwt(),
    emailOTP({
      generateOTP({ email }) {
        return reviewAccountOtp(email) ?? generateOTP();
      },
      async sendVerificationOTP({ email, otp }: { email: string; otp: string }) {
        if (reviewAccountOtp(email)) {
          // Rien à envoyer, et rien à journaliser : le code est connu de ceux
          // qui doivent le connaître.
          return;
        }

        if (process.env.RESEND_API_KEY === "CONSOLE") {
          console.log(`Envoi OTP à ${email}: ${otp}`);
          return;
        }

        try {
          await resend.emails.send({
            from: process.env.EMAIL_FROM || "onboarding@resend.dev",
            to: email,
            subject: "Votre code de connexion - Joutes",
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <h1 style="color: #333;">Connexion à Joutes</h1>
                <p>Votre code de connexion est :</p>
                <div style="background-color: #f4f4f4; padding: 20px; text-align: center; font-size: 32px; font-weight: bold; letter-spacing: 5px; margin: 20px 0;">
                  ${otp}
                </div>
                <p style="color: #666;">Ce code expire dans 10 minutes.</p>
                <p style="color: #666; font-size: 12px;">Si vous n'avez pas demandé ce code, ignorez cet email.</p>
              </div>
            `,
          });
        } catch (error) {
          console.error("Erreur lors de l'envoi de l'email OTP:", error);
          throw error;
        }
      },
      expiresIn: 600, // 10 minutes
    }),
    passkey(),
    // Connexion de l'app mobile par un compte Discord (ou tout autre fournisseur
    // du site) : la page /app-login, ouverte dans le navigateur du téléphone,
    // affiche un code court à usage unique, que l'app échange contre une
    // session (`POST /api/auth/one-time-token/verify`). Le code ne se génère
    // que côté serveur, et il est stocké haché.
    oneTimeToken({
      expiresIn: APP_LOGIN_CODE_TTL_MINUTES,
      generateToken: async () => generateAppLoginCode(),
      storeToken: "hashed",
      disableClientRequest: true,
    }),
    genericOAuth({ config: patreonOAuthConfigs() }),
    oauthProvider({
      loginPage: "/login",
      consentPage: "/oauth/consent",
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      // Depuis better-auth 1.7, un client qui s'enregistre sans dire son type
      // est tenu pour une application web, à qui `http://localhost` et les
      // schémas propres (`cursor://…`) sont refusés. Or c'est exactement ce
      // qu'envoient les clients MCP de bureau, sans `application_type`.
      // « infer » les classe comme applications natives d'après leurs adresses
      // de retour, et laisse les clients web (https) inchangés.
      clientRegistrationDefaultApplicationType: "infer",
      // La ressource pour laquelle les jetons sont émis : le serveur MCP, que
      // ses clients nomment dans le paramètre `resource`. better-auth 1.7 en
      // fait une entité enregistrée (collection `oauthResource`, semée au
      // démarrage) là où la 1.6 se contentait d'une liste `validAudiences`.
      resources: [`${process.env.NEXT_PUBLIC_BASE_URL || process.env.BETTER_AUTH_URL || "http://localhost:3000"}/`],
      // Tout client enregistré peut demander cette ressource, comme avant :
      // par défaut la 1.7 exige un lien client ↔ ressource que les clients
      // déjà enregistrés n'ont pas, et ils seraient tous refusés.
      enforcePerClientResources: false,
      silenceWarnings: {
        oauthAuthServerConfig: true,
      },
    }),
    /**
     * Ce que la session porte en plus du compte : de quoi dessiner son avatar.
     *
     * **En dernier de la liste** : `customSession` enveloppe la session que les
     * autres greffons ont fini de composer, et se placer avant eux perdrait ce
     * qu'ils y ajoutent.
     */
    customSession(async ({ user, session }) => ({
      // Le type du greffon ignore les champs ajoutés plus bas (`additionalFields`).
      session: { ...session, withPasskey: (session as { withPasskey?: boolean | null }).withPasskey === true },
      user: { ...user, ...(await accountDecorations(user.id)), isAdmin: isAdmin(user.email) },
    })),
  ],
  /**
   * Limite de débit tenue **en base**.
   *
   * Par défaut, better-auth compte en mémoire : sur un hébergement sans
   * serveur, chaque instance a son propre compteur, et il suffit de tomber sur
   * une autre pour repartir de zéro. Or un code à six chiffres ne résiste que
   * si l'on ne peut pas en essayer beaucoup — et le compte administrateur se
   * reconnaît à son adresse.
   *
   * Les deux règles visent la connexion par code : demander un code (chaque
   * demande invalide le précédent et envoie un e-mail) et en proposer un.
   * Elles comptent par adresse IP ; le plafond d'essais par code (trois) reste
   * celui du greffon.
   */
  rateLimit: {
    storage: "database",
    customRules: {
      "/email-otp/send-verification-otp": { window: 60, max: 5 },
      "/sign-in/email-otp": { window: 60, max: 10 },
      // Un code de 8 caractères ne se devine pas en dix essais par minute.
      "/one-time-token/verify": { window: 60, max: 10 },
    },
  },
  hooks: {
    /**
     * Ajouter ou retirer une clé à un compte d'administration, ou lui relier un
     * assistant, demande d'être
     * entré avec une clé : sinon un code volé suffirait à s'en fabriquer une.
     */
    before: createAuthMiddleware(async (ctx) => {
      if (!PASSKEY_FIRST.has(ctx.path)) return;
      const current = await getSessionFromCtx(ctx);
      if (current && (await mustUsePasskeyFirst({ user: current.user, session: { withPasskey: current.session.withPasskey } }))) {
        throw new APIError("FORBIDDEN", { message: "Connectez-vous d'abord avec votre clé de connexion" });
      }
    }),
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session, context) => ({
          data: { ...session, withPasskey: context?.path === "/passkey/verify-authentication" },
        }),
        /**
         * Le tag (pseudo#1234) du compte, posé à sa première session s'il n'en
         * a pas : un compte créé par Discord ou par code e-mail n'en recevait
         * aucun (voir lib/users/tag.ts). La session est le passage commun à
         * toutes les connexions, et elle répare aussi un ancien compte resté
         * sans tag. Une seule lecture quand le compte en a déjà un.
         *
         * Un échec ici ne doit jamais empêcher la connexion.
         */
        after: async (session) => {
          await ensureUserTag(session.userId).catch((error) => {
            console.error("Erreur lors de l'attribution du tag du compte:", error);
          });
          // L'ancienneté (1 an, 2 ans…) se fête à la connexion.
          queueAchievementCheck(session.userId, "account");
        },
      },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 jours
    updateAge: 60 * 60 * 24, // 1 jour
    storeSessionInDatabase: true,
    additionalFields: {
      // Vrai quand la session s'est ouverte avec une clé de connexion : la
      // seconde preuve des comptes d'administration (`lib/admin/second-factor.ts`).
      withPasskey: { type: "boolean", required: false, input: false },
    },
  },
  account: {
    accountLinking: {
      allowDifferentEmails: true,
      allowUnlinkingAll: true,
    },
  },
  trustedOrigins: process.env.NEXT_PUBLIC_BASE_URL ? [process.env.NEXT_PUBLIC_BASE_URL, "http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"] : ["http://localhost:3000", "https://localhost:3000", "http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"],
  baseURL: {
    allowedHosts: [
			"joutes.app",
			"*.joutes.app",
			// Les aperçus Vercel : l'hôte de ce déploiement et celui de sa branche,
			// pas « *.vercel.app », qui admettait n'importe quel projet Vercel.
			...[process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL].filter((host): host is string => Boolean(host)),
      process.env.BETTER_AUTH_URL ?? 'joutes.app',
      process.env.NEXT_PUBLIC_BASE_URL ?? 'joutes.app',
		],
		protocol: process.env.NODE_ENV === "development" ? "http" : "https",
		fallback: "https://www.joutes.app",
  },
});

export type Session = typeof auth.$Infer.Session.session;
export type User = typeof auth.$Infer.Session.user;
