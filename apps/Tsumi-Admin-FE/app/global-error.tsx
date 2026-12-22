"use client";

// Replaces the root layout when it fails, so it carries its own html, body and styles.
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <head>
        <title>Something went wrong</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style>{`
          body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px;
                 box-sizing: border-box; text-align: center; font-family: system-ui, sans-serif; background: #fff; color: #18181b; }
          h1 { margin: 0 0 8px; font-size: 1.5rem; font-weight: 700; }
          p { margin: 0 0 24px; }
          button { min-height: 48px; padding: 0 24px; border: 0; border-radius: 12px; font: inherit; font-weight: 600;
                   cursor: pointer; background: #18181b; color: #fff; }
          @media (prefers-color-scheme: dark) {
            body { background: #09090b; color: #fafafa; }
            button { background: #fafafa; color: #18181b; }
          }
        `}</style>
      </head>
      <body>
        <main>
          <h1>Something went wrong</h1>
          <p>The admin console could not load.</p>
          <button type="button" onClick={reset}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
