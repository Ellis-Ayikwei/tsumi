"use client";

import { Button } from "@tsumi/ui/components/button";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-2xl font-bold tracking-tight">Something went wrong</h1>
      <p className="text-sm text-muted-foreground">This page could not load.</p>
      <Button size="xl" onClick={reset}>
        Try again
      </Button>
    </main>
  );
}
