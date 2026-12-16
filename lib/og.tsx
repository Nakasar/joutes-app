import { ImageResponse } from "next/og";

export const ogImageSize = { width: 1200, height: 630 };
export const ogImageContentType = "image/png";

const ACCENTS = {
  home: ["#6366f1", "#9333ea"],
  games: ["#3b82f6", "#06b6d4"],
  cards: ["#8b5cf6", "#d946ef"],
  collection: ["#10b981", "#14b8a6"],
  decks: ["#6366f1", "#3b82f6"],
  wishlists: ["#f43f5e", "#ec4899"],
  lairs: ["#06b6d4", "#0ea5e9"],
  leagues: ["#f97316", "#ef4444"],
  playGroups: ["#f59e0b", "#f97316"],
  events: ["#6366f1", "#8b5cf6"],
  news: ["#0ea5e9", "#6366f1"],
  integrations: ["#64748b", "#334155"],
  users: ["#ec4899", "#8b5cf6"],
  gameMatches: ["#a855f7", "#6366f1"],
  quiz: ["#f59e0b", "#ef4444"],
  library: ["#14b8a6", "#6366f1"],
  characters: ["#a855f7", "#ec4899"],
  tournaments: ["#eab308", "#f97316"],
  play: ["#22c55e", "#06b6d4"],
  trade: ["#0ea5e9", "#10b981"],
} as const;

export type OgVariant = keyof typeof ACCENTS;

function Swatch({ from, to, width }: { from: string; to: string; width: number }) {
  return (
    <div
      style={{
        display: "flex",
        width,
        height: (width * 4) / 3,
        borderRadius: 14,
        backgroundImage: `linear-gradient(135deg, ${from}, ${to})`,
      }}
    />
  );
}

function Bar({ color, widthPct }: { color: string; widthPct: number }) {
  return (
    <div
      style={{
        display: "flex",
        height: 16,
        width: `${widthPct}%`,
        borderRadius: 999,
        backgroundImage: `linear-gradient(90deg, ${color}, ${color}aa)`,
      }}
    />
  );
}

function Pill({ children, tone }: { children: string; tone: string }) {
  return (
    <div
      style={{
        display: "flex",
        padding: "8px 18px",
        borderRadius: 999,
        fontSize: 20,
        fontWeight: 600,
        color: tone,
        backgroundColor: `${tone}22`,
      }}
    >
      {children}
    </div>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "14px 20px",
        borderRadius: 14,
        border: "2px solid rgba(255,255,255,0.08)",
        fontSize: 22,
        color: "#e2e8f0",
        width: "100%",
      }}
    >
      {children}
    </div>
  );
}

function MockupContent({ variant, from, to }: { variant: OgVariant; from: string; to: string }) {
  switch (variant) {
    case "games":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 16, width: "100%" }}>
          <div style={{ display: "flex", gap: 12 }}>
            <Pill tone={from}>Riftbound</Pill>
            <Pill tone="#94a3b8">Lorcana</Pill>
            <Pill tone="#94a3b8">Altered</Pill>
          </div>
          <div style={{ display: "flex", gap: 14 }}>
            <Swatch from={from} to={to} width={92} />
            <Swatch from={to} to={from} width={92} />
            <Swatch from={from} to="#0ea5e9" width={92} />
            <Swatch from="#0ea5e9" to={to} width={92} />
          </div>
        </div>
      );
    case "cards":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 18, width: "100%" }}>
          <div style={{ display: "flex", gap: 22 }}>
            <Swatch from={from} to={to} width={140} />
            <div style={{ display: "flex", flexDirection: "column", gap: 12, flex: 1, justifyContent: "center" }}>
              <Bar color="#e2e8f0" widthPct={70} />
              <div style={{ display: "flex", gap: 10 }}>
                <Pill tone={from}>Domain</Pill>
                <Pill tone={to}>Cost 3</Pill>
              </div>
            </div>
          </div>
          <Row>
            <span>12 rulings à jour</span>
            <span style={{ color: "#34d399", fontWeight: 700 }}>OK</span>
          </Row>
        </div>
      );
    case "collection":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 18, width: "100%" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <Bar color={from} widthPct={92} />
            <Bar color={to} widthPct={68} />
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <Swatch from={from} to={to} width={80} />
            <Swatch from={to} to={from} width={80} />
            <Swatch from={from} to={to} width={80} />
            <div style={{ display: "flex", width: 80, height: (80 * 4) / 3, borderRadius: 14, backgroundColor: "#334155" }} />
          </div>
        </div>
      );
    case "decks":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 16, width: "100%" }}>
          <Row>
            <span>Deck Ashe/Sett</span>
            <span style={{ color: "#34d399" }}>Légal</span>
          </Row>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 10, height: 120 }}>
            {[30, 55, 90, 120, 80, 45, 20].map((h, i) => (
              <div
                key={i}
                style={{
                  display: "flex",
                  width: 40,
                  height: h,
                  borderRadius: 8,
                  backgroundImage: `linear-gradient(180deg, ${from}, ${to})`,
                }}
              />
            ))}
          </div>
        </div>
      );
    case "wishlists":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 14, width: "100%" }}>
          <Row>
            <span>Card Alpha</span>
            <span style={{ color: "#34d399" }}>Possédée</span>
          </Row>
          <Row>
            <span>Card Beta</span>
            <span style={{ color: "#94a3b8" }}>Recherchée x1</span>
          </Row>
        </div>
      );
    case "lairs":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 16, width: "100%" }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", width: 340 }}>
            {Array.from({ length: 21 }, (_, i) =>
              [4, 11, 16].includes(i) ? (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    width: 40,
                    height: 40,
                    borderRadius: 8,
                    backgroundImage: `linear-gradient(135deg, ${from}, ${to})`,
                  }}
                />
              ) : (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    width: 40,
                    height: 40,
                    borderRadius: 8,
                    backgroundColor: "#334155",
                  }}
                />
              )
            )}
          </div>
          <Row>
            <span>Prochain tournoi vendredi</span>
          </Row>
        </div>
      );
    case "leagues":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, width: "100%" }}>
          {[
            { pos: 1, name: "Alex", pts: 42 },
            { pos: 2, name: "Sam", pts: 37 },
            { pos: 3, name: "Lou", pts: 33 },
          ].map((r) => (
            <Row key={r.pos}>
              <span style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <span
                  style={{
                    display: "flex",
                    width: 32,
                    height: 32,
                    borderRadius: 999,
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 16,
                    fontWeight: 700,
                    color: "#0f172a",
                    backgroundColor: r.pos === 1 ? "#f59e0b" : r.pos === 2 ? "#94a3b8" : "#c2410c",
                  }}
                >
                  {r.pos}
                </span>
                {r.name}
              </span>
              <span>{r.pts} pts</span>
            </Row>
          ))}
        </div>
      );
    case "playGroups":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 16, width: "100%" }}>
          <div style={{ display: "flex" }}>
            {["A", "B", "C"].map((l) => (
              <div
                key={l}
                style={{
                  display: "flex",
                  width: 56,
                  height: 56,
                  marginLeft: -14,
                  borderRadius: 999,
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 22,
                  fontWeight: 700,
                  color: "white",
                  border: "3px solid #0f172a",
                  backgroundImage: `linear-gradient(135deg, ${from}, ${to})`,
                }}
              >
                {l}
              </div>
            ))}
          </div>
          <Row>
            <span>Collection partagée</span>
            <span style={{ color: "#94a3b8" }}>3 membres</span>
          </Row>
        </div>
      );
    case "events":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 14, width: "100%" }}>
          <Row>
            <span>Tournoi Riftbound - Samedi 14h</span>
          </Row>
          <Row>
            <span>12 participants inscrits</span>
            <span style={{ color: from }}>Places dispo</span>
          </Row>
        </div>
      );
    case "news":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 14, width: "100%" }}>
          <Bar color="#e2e8f0" widthPct={80} />
          <Bar color="#94a3b8" widthPct={60} />
          <Row>
            <span>Nouvelle extension annoncée</span>
          </Row>
        </div>
      );
    case "integrations":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 14, width: "100%" }}>
          <Row>
            <span>API REST</span>
            <span style={{ color: "#34d399" }}>Connecté</span>
          </Row>
          <Row>
            <span>Bot Discord</span>
            <span style={{ color: "#34d399" }}>Connecté</span>
          </Row>
          <Row>
            <span>Serveur MCP</span>
            <span style={{ color: "#94a3b8" }}>Disponible</span>
          </Row>
        </div>
      );
    case "users":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 16, width: "100%" }}>
          <div style={{ display: "flex", gap: 14 }}>
            {["A", "B", "C", "D"].map((l, i) => (
              <div
                key={l}
                style={{
                  display: "flex",
                  width: 70,
                  height: 70,
                  borderRadius: 999,
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 26,
                  fontWeight: 700,
                  color: "white",
                  backgroundImage: `linear-gradient(135deg, ${i % 2 === 0 ? from : to}, ${i % 2 === 0 ? to : from})`,
                }}
              >
                {l}
              </div>
            ))}
          </div>
          <Row>
            <span>Rejoignez la communauté</span>
          </Row>
        </div>
      );
    case "gameMatches":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 14, width: "100%" }}>
          <Row>
            <span>Alex</span>
            <span style={{ color: from, fontWeight: 700 }}>2 - 1</span>
            <span>Sam</span>
          </Row>
          <Row>
            <span>Historique des matchs enregistré</span>
          </Row>
        </div>
      );
    case "quiz":
      return <QuizPanel from={from} to={to} />;
    case "library":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 14, width: "100%" }}>
          {[
            { w: 78, tag: "PDF" },
            { w: 64, tag: "PDF" },
            { w: 70, tag: "IMG" },
          ].map((row, i) => (
            <Row key={i}>
              <span style={{ display: "flex", alignItems: "center", gap: 14, flex: 1 }}>
                <span
                  style={{
                    display: "flex",
                    width: 34,
                    height: 44,
                    borderRadius: 6,
                    backgroundImage: `linear-gradient(135deg, ${i % 2 ? to : from}, ${i % 2 ? from : to})`,
                  }}
                />
                <span style={{ display: "flex", flex: 1 }}>
                  <Bar color="#e2e8f0" widthPct={row.w} />
                </span>
              </span>
              <span style={{ color: "#94a3b8", fontSize: 18 }}>{row.tag}</span>
            </Row>
          ))}
        </div>
      );
    case "characters":
      return (
        <div style={{ display: "flex", gap: 18, width: "100%" }}>
          <div
            style={{
              display: "flex",
              width: 110,
              height: 140,
              borderRadius: 14,
              backgroundImage: `linear-gradient(160deg, ${from}, ${to})`,
            }}
          />
          <div style={{ display: "flex", flexDirection: "column", gap: 12, flex: 1 }}>
            <Bar color="#e2e8f0" widthPct={80} />
            <div style={{ display: "flex", gap: 10 }}>
              {["FOR", "DEX", "INT"].map((stat, i) => (
                <div
                  key={stat}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    padding: "8px 12px",
                    borderRadius: 12,
                    border: "2px solid rgba(255,255,255,0.1)",
                    color: "#e2e8f0",
                    fontSize: 16,
                  }}
                >
                  <span style={{ color: "#94a3b8" }}>{stat}</span>
                  <span style={{ fontSize: 26, fontWeight: 800, color: i === 0 ? from : "#f8fafc" }}>{[16, 12, 14][i]}</span>
                </div>
              ))}
            </div>
            <Bar color={from} widthPct={60} />
          </div>
        </div>
      );
    case "tournaments":
      return (
        <div style={{ display: "flex", alignItems: "center", gap: 18, width: "100%" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {["Alex", "Sam", "Lou", "Max"].map((name, i) => (
              <div
                key={name}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  width: 150,
                  padding: "8px 14px",
                  borderRadius: 10,
                  fontSize: 18,
                  color: "#e2e8f0",
                  border: `2px solid ${i % 2 === 0 ? from : "rgba(255,255,255,0.1)"}`,
                }}
              >
                <span>{name}</span>
                <span style={{ color: i % 2 === 0 ? from : "#64748b" }}>{i % 2 === 0 ? 2 : 1}</span>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 54 }}>
            {["Alex", "Lou"].map((name) => (
              <div
                key={name}
                style={{
                  display: "flex",
                  width: 120,
                  padding: "8px 14px",
                  borderRadius: 10,
                  fontSize: 18,
                  color: "#0f172a",
                  fontWeight: 700,
                  backgroundImage: `linear-gradient(135deg, ${from}, ${to})`,
                }}
              >
                {name}
              </div>
            ))}
          </div>
        </div>
      );
    case "play":
      return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 22, width: "100%" }}>
          <div style={{ display: "flex", gap: 10 }}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} style={{ display: "flex", width: 54, height: 72, borderRadius: 8, backgroundColor: "#334155" }} />
            ))}
          </div>
          <div style={{ display: "flex", gap: 14 }}>
            <Swatch from={from} to={to} width={70} />
            <Swatch from={to} to={from} width={70} />
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            {[0, 1, 2, 3, 4].map((i) => (
              <Swatch key={i} from={i % 2 ? from : to} to={i % 2 ? to : from} width={54} />
            ))}
          </div>
        </div>
      );
    case "trade":
      return (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
          <div style={{ display: "flex", gap: 8 }}>
            <Swatch from={from} to={to} width={70} />
            <Swatch from={to} to={from} width={70} />
          </div>
          <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke={from} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="m16 3 4 4-4 4" />
            <path d="M20 7H4" />
            <path d="m8 21-4-4 4-4" />
            <path d="M4 17h16" />
          </svg>
          <div style={{ display: "flex", gap: 8 }}>
            <Swatch from="#64748b" to="#334155" width={70} />
            <Swatch from={to} to="#0ea5e9" width={70} />
          </div>
        </div>
      );
    case "home":
    default:
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 16, width: "100%" }}>
          <div style={{ display: "flex", gap: 12 }}>
            <Swatch from="#3b82f6" to="#06b6d4" width={100} />
            <Swatch from="#8b5cf6" to="#d946ef" width={100} />
            <Swatch from="#10b981" to="#14b8a6" width={100} />
          </div>
          <Bar color={from} widthPct={66} />
        </div>
      );
  }
}

/**
 * Stylized device-frame chrome used as the base for all OG/Twitter preview
 * images, matching the illustrative style already used on the /features
 * page (see app/features/Mockups.tsx) rather than real screenshots.
 */
function DeviceFrame({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 480,
        borderRadius: 24,
        overflow: "hidden",
        border: "2px solid rgba(255,255,255,0.1)",
        backgroundColor: "#111827",
        boxShadow: "0 30px 60px rgba(0,0,0,0.45)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "14px 18px",
          backgroundColor: "rgba(255,255,255,0.04)",
          borderBottom: "1px solid rgba(255,255,255,0.08)",
        }}
      >
        <div style={{ display: "flex", width: 12, height: 12, borderRadius: 999, backgroundColor: "#f87171" }} />
        <div style={{ display: "flex", width: 12, height: 12, borderRadius: 999, backgroundColor: "#fbbf24" }} />
        <div style={{ display: "flex", width: 12, height: 12, borderRadius: 999, backgroundColor: "#4ade80" }} />
      </div>
      <div style={{ display: "flex", padding: 24 }}>{children}</div>
    </div>
  );
}

function OgShell({
  from,
  to,
  eyebrow = "Joutes",
  eyebrowIcon,
  title,
  subtitle,
  panel,
  background,
}: {
  from: string;
  to: string;
  eyebrow?: string;
  /** Remplace le petit carré de couleur devant le surtitre (icône du jeu). */
  eyebrowIcon?: string;
  title: string;
  subtitle: string;
  panel: React.ReactNode;
  /** Image de fond (bannière du jeu), voilée pour garder le texte lisible. */
  background?: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        backgroundColor: "#0b1120",
        backgroundImage: "linear-gradient(135deg, #0b1120 0%, #111827 60%, #0b1120 100%)",
        position: "relative",
      }}
    >
      {background && (
        <img
          src={background}
          alt=""
          width={1200}
          height={630}
          style={{ position: "absolute", top: 0, left: 0, width: 1200, height: 630, objectFit: "cover", opacity: 0.22 }}
        />
      )}
      {background && (
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: 1200,
            height: 630,
            backgroundImage: "linear-gradient(90deg, rgba(11,17,32,0.96) 0%, rgba(11,17,32,0.75) 55%, rgba(11,17,32,0.35) 100%)",
          }}
        />
      )}
      <div
        style={{
          position: "absolute",
          top: -160,
          right: -120,
          width: 560,
          height: 560,
          borderRadius: 999,
          backgroundImage: `linear-gradient(135deg, ${from}, ${to})`,
          opacity: 0.25,
          filter: "blur(40px)",
        }}
      />
      <div
        style={{
          display: "flex",
          flex: 1,
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 72px",
          gap: 48,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 22, maxWidth: 560 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              fontSize: 28,
              fontWeight: 700,
              color: "#f8fafc",
            }}
          >
            {eyebrowIcon ? (
              <img src={eyebrowIcon} alt="" width={40} height={40} style={{ borderRadius: 10, objectFit: "contain" }} />
            ) : (
              <div
                style={{
                  display: "flex",
                  width: 14,
                  height: 14,
                  borderRadius: 4,
                  backgroundImage: `linear-gradient(135deg, ${from}, ${to})`,
                }}
              />
            )}
            {eyebrow}
          </div>
          <div style={{ display: "flex", fontSize: 56, fontWeight: 800, color: "#f8fafc", lineHeight: 1.1 }}>
            {title}
          </div>
          <div style={{ display: "flex", fontSize: 26, color: "#94a3b8", lineHeight: 1.4 }}>{subtitle}</div>
        </div>
        <div style={{ display: "flex" }}>{panel}</div>
      </div>
    </div>
  );
}

export function buildOgImage({
  eyebrow = "Joutes",
  title,
  subtitle,
  variant,
}: {
  eyebrow?: string;
  title: string;
  subtitle: string;
  variant: OgVariant;
}) {
  const [from, to] = ACCENTS[variant];

  return new ImageResponse(
    (
      <OgShell
        from={from}
        to={to}
        eyebrow={eyebrow}
        title={title}
        subtitle={subtitle}
        panel={
          <DeviceFrame>
            <MockupContent variant={variant} from={from} to={to} />
          </DeviceFrame>
        }
      />
    ),
    ogImageSize
  );
}

export type QuizPanelLabels = { badge: string; streak: string };

const QUIZ_LABELS_FR: QuizPanelLabels = { badge: "Question du jour", streak: "jours d'affilée" };

/** Le quiz du jour en miniature : une question, trois réponses, la série en cours. */
function QuizPanel({ from, to, labels = QUIZ_LABELS_FR }: { from: string; to: string; labels?: QuizPanelLabels }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, width: "100%" }}>
      <div style={{ display: "flex" }}>
        <Pill tone={from}>{labels.badge}</Pill>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <Bar color="#e2e8f0" widthPct={92} />
        <Bar color="#94a3b8" widthPct={64} />
      </div>
      {["A", "B", "C"].map((letter) => {
        const right = letter === "B";
        return (
          <div
            key={letter}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 14,
              padding: "10px 16px",
              borderRadius: 14,
              border: `2px solid ${right ? "#34d399" : "rgba(255,255,255,0.08)"}`,
              backgroundColor: right ? "rgba(52,211,153,0.12)" : "transparent",
            }}
          >
            <span
              style={{
                display: "flex",
                width: 30,
                height: 30,
                borderRadius: 999,
                alignItems: "center",
                justifyContent: "center",
                fontSize: 16,
                fontWeight: 700,
                color: right ? "#0f172a" : "#e2e8f0",
                backgroundColor: right ? "#34d399" : "#334155",
              }}
            >
              {letter}
            </span>
            <span style={{ display: "flex", flex: 1 }}>
              <Bar color={right ? "#34d399" : "#475569"} widthPct={letter === "A" ? 70 : letter === "B" ? 84 : 58} />
            </span>
            {right && (
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            )}
          </div>
        );
      })}
      <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 24, fontWeight: 700, color: "#f8fafc" }}>
        <svg width="34" height="34" viewBox="0 0 24 24" fill={to} stroke={from} strokeWidth="1.5" strokeLinejoin="round">
          <path d="M12 2c1 3.5 5 6 5 11a5 5 0 0 1-10 0c0-2.2 1-3.8 2.2-5 .2 1.8 1 2.8 2.3 3.2C11 8.5 11 5 12 2Z" />
        </svg>
        <span style={{ color: from }}>12</span>
        <span style={{ color: "#94a3b8", fontWeight: 600 }}>{labels.streak}</span>
      </div>
    </div>
  );
}

// Petits mots ignorés pour les initiales d'un jeu (« Te Deum pour un Massacre » → TD).
const OG_STOPWORDS = new Set(["a", "à", "de", "des", "du", "en", "et", "l", "la", "le", "les", "of", "pour", "the", "un", "une"]);

/**
 * L'aperçu d'une page propre à un jeu : le texte à gauche (avec l'icône du jeu
 * en surtitre), sa bannière en fond voilé, et à droite soit la maquette d'une
 * section (`variant`), soit la bannière en vignette, soit son icône.
 */
export function buildGameOgImage({
  eyebrow = "Joutes",
  title,
  subtitle,
  banner,
  icon,
  variant,
  quizLabels,
}: {
  eyebrow?: string;
  title: string;
  subtitle: string;
  banner?: string | null;
  icon?: string | null;
  variant?: OgVariant;
  quizLabels?: QuizPanelLabels;
}) {
  const [from, to] = ACCENTS[variant ?? "games"];

  let panel: React.ReactNode;
  if (variant === "quiz") {
    panel = (
      <DeviceFrame>
        <QuizPanel from={from} to={to} labels={quizLabels} />
      </DeviceFrame>
    );
  } else if (variant) {
    panel = (
      <DeviceFrame>
        <MockupContent variant={variant} from={from} to={to} />
      </DeviceFrame>
    );
  } else if (banner) {
    panel = (
      <img
        src={banner}
        alt=""
        width={480}
        height={300}
        style={{
          width: 480,
          height: 300,
          objectFit: "cover",
          borderRadius: 24,
          border: "2px solid rgba(255,255,255,0.15)",
          boxShadow: "0 30px 60px rgba(0,0,0,0.45)",
        }}
      />
    );
  } else if (icon) {
    panel = <img src={icon} alt="" width={260} height={260} style={{ objectFit: "contain", borderRadius: 32 }} />;
  } else {
    // Ni bannière ni icône : les initiales du jeu plutôt qu'une maquette qui
    // citerait d'autres jeux.
    const initials = title
      .split(/[\s:'’-]+/)
      .filter((word) => /^[A-Za-zÀ-ÿ0-9]/.test(word) && !OG_STOPWORDS.has(word.toLowerCase()))
      .slice(0, 2)
      .map((word) => word[0].toUpperCase())
      .join("") || title.slice(0, 1).toUpperCase();
    panel = (
      <div
        style={{
          display: "flex",
          width: 300,
          height: 300,
          borderRadius: 48,
          alignItems: "center",
          justifyContent: "center",
          fontSize: 130,
          fontWeight: 800,
          color: "#f8fafc",
          backgroundImage: `linear-gradient(135deg, ${from}, ${to})`,
          boxShadow: "0 30px 60px rgba(0,0,0,0.45)",
        }}
      >
        {initials}
      </div>
    );
  }

  return new ImageResponse(
    (
      <OgShell
        from={from}
        to={to}
        eyebrow={eyebrow}
        eyebrowIcon={icon ?? undefined}
        title={title}
        subtitle={subtitle}
        panel={panel}
        background={banner ?? undefined}
      />
    ),
    ogImageSize
  );
}

export type CardGridItem = {
  name: string;
  image: string;
  quantity: number;
  /** Shows a small warning badge (top-left) — used for cards with active rulings/errata. */
  hasNote?: boolean;
};

/** @deprecated kept as an alias — use {@link CardGridItem}. */
export type WishlistOgItem = CardGridItem;

// Grille plein cadre : dimensionnée pour tenir sous l'en-tête compact tout en
// affichant le plus grand nombre de cartes possible (10 colonnes x 3 lignes).
const CARD_GRID_COLUMNS = 10;
export const CARD_GRID_MAX_ITEMS = 30;
const CARD_GRID_GAP = 12;
const CARD_GRID_ITEM_WIDTH = 102;
const CARD_GRID_ITEM_HEIGHT = 143;

function NoteBadge() {
  return (
    <div
      style={{
        display: "flex",
        position: "absolute",
        top: 4,
        left: 4,
        width: 22,
        height: 22,
        borderRadius: 999,
        backgroundColor: "#f59e0b",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#111827" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 9v4" />
        <path d="M12 17h.01" />
        <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
      </svg>
    </div>
  );
}

function CardGrid({ items, accent }: { items: CardGridItem[]; accent: string }) {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignContent: "flex-start",
        gap: CARD_GRID_GAP,
        width: CARD_GRID_COLUMNS * CARD_GRID_ITEM_WIDTH + (CARD_GRID_COLUMNS - 1) * CARD_GRID_GAP,
      }}
    >
      {items.slice(0, CARD_GRID_MAX_ITEMS).map((item, index) => (
        <div
          key={index}
          style={{ display: "flex", position: "relative", width: CARD_GRID_ITEM_WIDTH, height: CARD_GRID_ITEM_HEIGHT }}
        >
          <img
            src={item.image}
            alt={item.name}
            width={CARD_GRID_ITEM_WIDTH}
            height={CARD_GRID_ITEM_HEIGHT}
            style={{
              borderRadius: 8,
              objectFit: "cover",
              border: "1px solid rgba(255,255,255,0.15)",
            }}
          />
          {item.hasNote && <NoteBadge />}
          {item.quantity > 1 && (
            <div
              style={{
                display: "flex",
                position: "absolute",
                bottom: 4,
                right: 4,
                backgroundColor: accent,
                color: "white",
                fontSize: 12,
                fontWeight: 700,
                padding: "1px 6px",
                borderRadius: 999,
              }}
            >
              x{item.quantity}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function CardGridOgImage({
  accent,
  eyebrow = "Joutes",
  title,
  subtitleLine,
  countLabel,
  items,
}: {
  accent: readonly [string, string];
  eyebrow?: string;
  title: string;
  subtitleLine?: string;
  countLabel: string;
  items: CardGridItem[];
}) {
  const [from, to] = accent;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        position: "relative",
        width: "100%",
        height: "100%",
        padding: 32,
        backgroundColor: "#0b1120",
        backgroundImage: "linear-gradient(135deg, #0b1120 0%, #111827 60%, #0b1120 100%)",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: -140,
          right: -140,
          width: 420,
          height: 420,
          borderRadius: 999,
          backgroundImage: `linear-gradient(135deg, ${from}, ${to})`,
          opacity: 0.18,
          filter: "blur(40px)",
        }}
      />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 20,
              fontWeight: 700,
              color: "#f8fafc",
            }}
          >
            <div
              style={{
                display: "flex",
                width: 12,
                height: 12,
                borderRadius: 4,
                backgroundImage: `linear-gradient(135deg, ${from}, ${to})`,
              }}
            />
            {eyebrow}
          </div>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 800, color: "#f8fafc" }}>{title}</div>
          {subtitleLine && <div style={{ display: "flex", fontSize: 20, color: "#94a3b8" }}>{subtitleLine}</div>}
        </div>
        <div
          style={{
            display: "flex",
            padding: "10px 20px",
            borderRadius: 999,
            fontSize: 20,
            fontWeight: 700,
            color: from,
            backgroundColor: `${from}22`,
          }}
        >
          {countLabel}
        </div>
      </div>
      <div style={{ display: "flex", marginTop: 24 }}>
        <CardGrid items={items} accent={from} />
      </div>
    </div>
  );
}

export function buildWishlistOgImage({
  wishlistName,
  ownerLabel,
  totalCount,
  items,
}: {
  wishlistName: string;
  ownerLabel?: string;
  totalCount: number;
  items: CardGridItem[];
}) {
  const cardWord = totalCount > 1 ? "cartes" : "carte";
  const wantedWord = totalCount > 1 ? "recherchées" : "recherchée";

  if (items.length === 0) {
    const subtitle = ownerLabel
      ? `Liste de souhaits de ${ownerLabel} - ${totalCount} ${cardWord} ${wantedWord} sur Joutes.`
      : `${totalCount} ${cardWord} ${wantedWord} sur Joutes.`;

    return buildOgImage({ title: wishlistName, subtitle, variant: "wishlists" });
  }

  return new ImageResponse(
    (
      <CardGridOgImage
        accent={ACCENTS.wishlists}
        title={wishlistName}
        subtitleLine={ownerLabel ? `Liste de ${ownerLabel}` : undefined}
        countLabel={`${totalCount} ${cardWord} ${wantedWord}`}
        items={items}
      />
    ),
    ogImageSize
  );
}

export function buildDeckOgImage({
  deckName,
  gameName,
  ownerLabel,
  items,
}: {
  deckName: string;
  gameName?: string;
  ownerLabel?: string;
  items: CardGridItem[];
}) {
  const subtitleLine = [ownerLabel ? `Deck de ${ownerLabel}` : null, gameName].filter(Boolean).join(" · ") || undefined;

  if (items.length === 0) {
    return buildOgImage({
      title: deckName,
      subtitle: subtitleLine ?? "Construisez et partagez vos decks de jeux de cartes à collectionner sur Joutes.",
      variant: "decks",
    });
  }

  const totalCards = items.reduce((sum, item) => sum + item.quantity, 0);

  return new ImageResponse(
    (
      <CardGridOgImage
        accent={ACCENTS.decks}
        title={deckName}
        subtitleLine={subtitleLine}
        countLabel={`${totalCards} carte${totalCards > 1 ? "s" : ""}`}
        items={items}
      />
    ),
    ogImageSize
  );
}

export function buildDeckCheckerOgImage({
  championName,
  items,
}: {
  championName?: string;
  items: CardGridItem[];
}) {
  const title = championName ? `Deck ${championName}` : "Vérification de deck";

  if (items.length === 0) {
    return buildOgImage({
      title,
      subtitle: "Vérifiez la légalité de votre deck Riftbound sur Joutes.",
      variant: "decks",
    });
  }

  const totalCards = items.reduce((sum, item) => sum + item.quantity, 0);

  return new ImageResponse(
    (
      <CardGridOgImage
        accent={ACCENTS.decks}
        title={title}
        subtitleLine="Deck Riftbound vérifié sur Joutes"
        countLabel={`${totalCards} carte${totalCards > 1 ? "s" : ""}`}
        items={items}
      />
    ),
    ogImageSize
  );
}
