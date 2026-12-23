import handover from "../images/handover.webp";
import runnerNight from "../images/runner-night.webp";

const SCENES = {
  day: { image: handover, focus: "object-[50%_40%]" },
  night: { image: runnerNight, focus: "object-[38%_100%]" },
};

/** Sign-in pages: the form, and from tablet width up a street scene filling the other side. */
export function AuthShell({ time = "day", children }: { time?: "day" | "night"; children: React.ReactNode }) {
  const { image, focus } = SCENES[time];
  return (
    <div className="grid min-h-dvh md:grid-cols-[minmax(24rem,1fr)_minmax(0,1.15fr)]">
      <div className="flex flex-col">{children}</div>
      <div className="sticky top-0 hidden h-dvh md:block">
        {/* Lazy, so phones, where this side is hidden, never download it. */}
        <img src={image.src} width={image.width} height={image.height} loading="lazy" alt="" className={`block h-full w-full object-cover ${focus}`} />
      </div>
    </div>
  );
}
