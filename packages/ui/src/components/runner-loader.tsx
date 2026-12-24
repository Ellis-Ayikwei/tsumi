import { cn } from "../lib/utils";

/*
 * The runner from the logo, running in place. Drawn with SVG animation so it moves before
 * the page's JavaScript has loaded. Same stride as paintRunner in packages/tsumi_kit.
 * Units match logo.tsx: the ground is y = 0 and up is negative.
 */
const FRAMES = 20;
const STRIDE = 1000;
const ON_GROUND = 0.42; // share of the stride each foot spends on the ground
const SHIN = 232;
const HIP_X = 206;
const STILL = 0.4; // the open stride shown when motion is reduced

const bob = (phase: number) => Math.cos(phase * 4 * Math.PI - 0.6) * 20 - 62;

function leg(phase: number) {
  const u = phase % 1;
  const reach = (STRIDE * ON_GROUND) / 2;
  const hip = -350 + bob(phase);
  let footX: number;
  let footY = 0;
  if (u < ON_GROUND) {
    // Moves back exactly as fast as the road, so the foot never slides.
    footX = HIP_X - 25 + reach - (2 * reach * u) / ON_GROUND;
  } else {
    const s = (u - ON_GROUND) / (1 - ON_GROUND);
    footX = HIP_X - 25 - reach + 2 * reach * s * s * (3 - 2 * s) + Math.sin(s * Math.PI) * 30;
    footY = -215 * Math.sin(Math.PI * s ** 0.7);
  }
  const dx = footX - HIP_X;
  const dy = footY - hip;
  const length = Math.hypot(dx, dy);
  const bend = Math.sqrt(Math.max(0, SHIN ** 2 - length ** 2 / 4));
  const kneeX = HIP_X + dx / 2 + (dy / length) * bend;
  const kneeY = hip + dy / 2 - (dx / length) * bend;
  // A planted foot runs past the ground line, where the clip cuts it flat.
  const past = (60 * Math.max(0, 1 + footY / 40)) / Math.hypot(footX - kneeX, footY - kneeY);
  const toeX = footX + (footX - kneeX) * past;
  const toeY = footY + (footY - kneeY) * past;
  return `M${HIP_X} ${hip.toFixed(1)}L${kneeX.toFixed(1)} ${kneeY.toFixed(1)}L${toeX.toFixed(1)} ${toeY.toFixed(1)}`;
}

function torso(phase: number) {
  const hip = hipY(phase);
  const top = (-496 + bob(phase)).toFixed(1);
  return `M234 ${top}H366L${HIP_X + 52} ${hip}H${HIP_X - 52}Z`;
}

const hipY = (phase: number) => (-350 + bob(phase)).toFixed(1);
const headY = (phase: number) => (-650 + bob(phase) * 1.15).toFixed(1);

const phases = Array.from({ length: FRAMES + 1 }, (_, i) => i / FRAMES);
const stride = { dur: "0.6s", repeatCount: "indefinite" };

function Runner({ moving }: { moving: boolean }) {
  const parts = [
    { key: "back", d: (p: number) => leg(p + 0.5), fill: "none", stroke: "currentColor" },
    { key: "front", d: leg, fill: "none", stroke: "currentColor" },
    { key: "torso", d: torso, fill: "currentColor", stroke: "none" },
  ];
  return (
    <>
      {/* A nested svg clips to its own box, which ends at the ground. */}
      <svg x="-200" y="-840" width="820" height="840" viewBox="-200 -840 820 840">
        {parts.map(({ key, d, fill, stroke }) => (
          <path key={key} d={d(STILL)} fill={fill} stroke={stroke} strokeWidth="100" strokeLinejoin="round">
            {moving && <animate attributeName="d" values={phases.map(d).join(";")} {...stride} />}
          </path>
        ))}
        <circle cx={HIP_X} cy={hipY(STILL)} r="50" fill="currentColor">
          {moving && <animate attributeName="cy" values={phases.map(hipY).join(";")} {...stride} />}
        </circle>
        <circle cx="378" cy={headY(STILL)} r="90" fill="#1fa065">
          {moving && <animate attributeName="cy" values={phases.map(headY).join(";")} {...stride} />}
        </circle>
      </svg>
      <path d="M-200 45H620" stroke="currentColor" strokeOpacity="0.25" strokeWidth="22" strokeDasharray="210 290">
        {moving && <animate attributeName="stroke-dashoffset" values={`0;${STRIDE}`} {...stride} />}
      </path>
    </>
  );
}

/** Decorative: put the words that say what is happening next to it. Set the height; width follows. */
export function RunnerLoader({ className }: { className?: string }) {
  return (
    <svg viewBox="-200 -840 820 900" className={cn("w-auto shrink-0", className)} aria-hidden>
      <g className="motion-reduce:hidden">
        <Runner moving />
      </g>
      <g className="hidden motion-reduce:inline">
        <Runner moving={false} />
      </g>
    </svg>
  );
}
