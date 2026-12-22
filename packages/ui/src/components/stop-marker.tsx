import type { StopKind } from "../lib/types";
import { cn } from "../lib/utils";

/**
 * A stop on a route: circle for a pickup, square for a drop-off, with a line to the
 * stops before and after. It fills the height of its flex row, so rows must touch
 * (pad the text, not the row). `center` is the marker's distance from the top in px.
 */
export function StopMarker({ kind, center, first, last }: { kind: StopKind; center: number; first: boolean; last: boolean }) {
  return (
    <span aria-hidden className="relative w-3 shrink-0 self-stretch">
      {!first && <span className="absolute left-[5px] top-0 w-0.5 bg-foreground/25" style={{ height: center }} />}
      {!last && <span className="absolute bottom-0 left-[5px] w-0.5 bg-foreground/25" style={{ top: center }} />}
      <span
        className={cn(
          "absolute left-0 flex h-3 w-3 items-center justify-center bg-foreground",
          kind === "pickup" ? "rounded-full" : "rounded-[2px]"
        )}
        style={{ top: center - 6 }}
      >
        <span className={cn("h-1 w-1 bg-background", kind === "pickup" && "rounded-full")} />
      </span>
    </span>
  );
}
