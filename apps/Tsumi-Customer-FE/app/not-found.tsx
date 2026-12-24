import Link from "next/link";

import { Button } from "@tsumi/ui/components/button";
import { Logo } from "@tsumi/ui/components/logo";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <Logo className="mb-4 h-6 w-auto" />
      <h1 className="text-2xl font-bold tracking-tight">Page not found</h1>
      <p className="text-sm text-muted-foreground">This page does not exist or has moved.</p>
      <Button asChild size="xl">
        <Link href="/">Go home</Link>
      </Button>
    </main>
  );
}
