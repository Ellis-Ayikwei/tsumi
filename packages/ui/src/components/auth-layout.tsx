import { AuthShell } from "./auth-shell";
import { Logo } from "./logo";

/** Heading and form column shared by sign-in, sign-up and password reset. */
export function AuthLayout({
  time,
  heading,
  tagline,
  children,
}: {
  time?: "day" | "night";
  heading: string;
  tagline: string;
  children: React.ReactNode;
}) {
  return (
    <AuthShell time={time}>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-6 pb-safe pt-safe md:justify-center md:px-8">
        <div className="flex flex-1 flex-col justify-end pb-8 pt-16 md:flex-none md:pt-12">
          <Logo className="mb-8 h-7 w-auto self-start md:mb-12" />
          <h1 className="text-balance text-4xl font-bold tracking-tight">{heading}</h1>
          <p className="mt-2 text-muted-foreground">{tagline}</p>
        </div>
        {children}
      </div>
    </AuthShell>
  );
}
