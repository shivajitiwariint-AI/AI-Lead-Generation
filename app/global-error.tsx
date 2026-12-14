"use client";

/**
 * Root error boundary (Master Phase 14). It replaces the whole document when
 * the root layout itself fails, so it must render <html> and <body>.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          minHeight: "100vh",
          margin: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "hsl(var(--background, 0 0% 100%))",
          color: "hsl(var(--foreground, 0 0% 3%))",
          fontFamily:
            "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
          padding: "1rem",
        }}
      >
        <main
          style={{
            width: "100%",
            maxWidth: "28rem",
            borderRadius: "0.75rem",
            border: "1px solid hsl(var(--border, 0 0% 89%))",
            background: "hsl(var(--card, 0 0% 100%))",
            padding: "1.5rem",
            textAlign: "center",
            boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
          }}
        >
          <h1 style={{ fontSize: "1.25rem", fontWeight: 600, margin: 0 }}>
            Something went wrong
          </h1>
          <p style={{ marginTop: "0.5rem", fontSize: "0.875rem", color: "#666" }}>
            {error.message || "An unexpected error occurred."}
          </p>
          {error.digest && (
            <p style={{ marginTop: "0.25rem", fontSize: "0.75rem", color: "#888" }}>
              Reference: {error.digest}
            </p>
          )}
          <div
            style={{
              marginTop: "1.5rem",
              display: "flex",
              justifyContent: "center",
              gap: "0.5rem",
            }}
          >
            <button
              onClick={reset}
              style={{
                cursor: "pointer",
                borderRadius: "0.375rem",
                border: "none",
                background: "hsl(var(--primary, 221 83% 53%))",
                color: "hsl(var(--primary-foreground, 0 0% 100%))",
                padding: "0.5rem 1rem",
                fontSize: "0.875rem",
                fontWeight: 500,
              }}
            >
              Try again
            </button>
            <a
              href="/dashboard"
              style={{
                borderRadius: "0.375rem",
                border: "1px solid hsl(var(--border, 0 0% 89%))",
                color: "inherit",
                padding: "0.5rem 1rem",
                fontSize: "0.875rem",
                fontWeight: 500,
                textDecoration: "none",
              }}
            >
              Back to dashboard
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
