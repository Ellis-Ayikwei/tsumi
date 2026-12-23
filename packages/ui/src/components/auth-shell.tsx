import { Street } from "./street";

/** Sign-in pages: the form, and from tablet width up a street scene filling the other side. */
export function AuthShell({ time = "day", children }: { time?: "day" | "night"; children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh md:grid-cols-[minmax(24rem,1fr)_minmax(0,1.15fr)]">
      <div className="flex flex-col">{children}</div>
      <div className="sticky top-0 hidden h-dvh md:block">
        <Street time={time} className="block h-full w-full" />
      </div>
    </div>
  );
}
