import Link from "next/link";
import { Logo } from "@tsumi/ui/components/logo";

import styles from "@/app/home.module.css";

import { ThemeToggle } from "./theme-toggle";

/** The top of a page about one thing: the way home and the light/dark switch. */
export function SiteHeader() {
  return (
    <header className={`${styles.header} sticky top-0 z-40 border-b border-[var(--line)] backdrop-blur-md`}>
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-5">
        <Link href="/" className="flex min-h-11 items-center">
          <Logo className="h-5 w-auto" />
        </Link>
        <ThemeToggle />
      </nav>
    </header>
  );
}
