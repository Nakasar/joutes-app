"use client";

import { useEffect } from "react";

/**
 * Le dernier recours, quand le layout lui-même échoue. Il remplace tout le
 * document : ni styles du site, ni textes traduits, donc tout est écrit ici,
 * en deux langues.
 */
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="fr">
      <body
        style={{
          colorScheme: "light dark",
          fontFamily: "system-ui, sans-serif",
          minHeight: "100vh",
          margin: 0,
          display: "grid",
          placeItems: "center",
          textAlign: "center",
          padding: "1.5rem",
          boxSizing: "border-box",
        }}
      >
        <title>Joutes</title>
        <main style={{ maxWidth: "32rem" }}>
          <h1 style={{ fontSize: "1.75rem" }}>Joutes ne répond pas</h1>
          <p>Un problème de notre côté empêche la page de s&apos;afficher. Réessayez dans un instant.</p>
          <p lang="en" style={{ opacity: 0.75 }}>
            Something went wrong on our side. Please try again in a moment.
          </p>
          <button type="button" onClick={() => retry()} style={{ font: "inherit", padding: "0.75rem 1.25rem", cursor: "pointer" }}>
            Réessayer / Try again
          </button>
          {error.digest && <p style={{ fontSize: "0.75rem", opacity: 0.6 }}>{error.digest}</p>}
        </main>
      </body>
    </html>
  );
}
