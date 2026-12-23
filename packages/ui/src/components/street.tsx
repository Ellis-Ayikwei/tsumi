/*
 * Tsumi's illustrations: an Accra street drawn from the logo's own figure. Everyone is a
 * leaning body with a round head, and only the runner's head is green, so you can always
 * find the person you sent. Ghana's red, gold and black, plus the blue of a painted kiosk.
 * Colours are fixed: a scene brings its own daylight and looks the same in dark mode.
 */
const INK = "#141414";
const PAPER = "#fffdf7";
const RED = "#cf3a2b";
const BLUE = "#2a5da8";
const GOLD = "#f5b93d";
const GREEN = "#1fa065"; // the runner's head, and nothing else

// The day road is laterite, the red earth of the side streets.
const DAY = { sky: GOLD, far: "#e9a524", ground: "#d9921a", road: "#a8532f", wall: PAPER, glass: BLUE, lines: PAPER, shelf: INK, runner: INK };
const NIGHT = { sky: "#17223d", far: "#22305280", ground: "#2b395c", road: "#0e1528", wall: "#3a4a70", glass: GOLD, lines: "#5b6b91", shelf: GOLD, runner: PAPER };

type Point = [number, number];
const line = (points: Point[]) => "M" + points.map((p) => p.join(" ")).join("L");

/** Feet at the origin, about 100 units tall, y up is negative. */
interface Pose {
  hip: Point;
  neck: Point;
  head: Point;
  legs: Point[][]; // knee then foot
  arms: Point[][]; // elbow then hand, from the shoulder
}

const STAND: Pose = {
  hip: [0, -46], neck: [5, -72], head: [9, -90],
  legs: [[[-3, -23], [-5, 0]], [[4, -23], [5, 0]]],
  arms: [[[-1, -56], [2, -42]]],
};
const STRIDE: Pose = {
  hip: [0, -46], neck: [12, -72], head: [21, -89],
  legs: [[[-15, -28], [-36, -20]], [[18, -32], [20, 0]]],
  arms: [[[0, -56], [-10, -46]], [[21, -56], [33, -62]]],
};
const OFFER: Pose = {
  hip: [0, -46], neck: [6, -72], head: [12, -90],
  legs: [[[-8, -23], [-13, 0]], [[7, -24], [8, 0]]],
  arms: [[[17, -58], [32, -60]]],
};

function Person({ x, y, s = 1, flip, pose, limbs = INK, body = limbs, runner, children }: {
  x: number;
  y: number;
  s?: number;
  flip?: boolean;
  pose: Pose;
  limbs?: string;
  body?: string;
  runner?: boolean;
  children?: React.ReactNode; // drawn in the figure's own units, e.g. what it carries
}) {
  const shoulder: Point = [pose.neck[0] - 1, pose.neck[1] + 5];
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`} fill="none" stroke={limbs} strokeLinejoin="round">
      {pose.legs.map((leg, i) => (
        <path key={i} d={line([pose.hip, ...leg])} strokeWidth="11" />
      ))}
      <path d={line([[pose.hip[0], pose.hip[1] + 3], pose.neck])} stroke={body} strokeWidth="19" />
      {children}
      {pose.arms.map((arm, i) => (
        <path key={i} d={line([shoulder, ...arm])} strokeWidth="7.5" strokeLinecap="round" />
      ))}
      <circle cx={pose.head[0]} cy={pose.head[1]} r="10.5" fill={runner ? GREEN : INK} stroke="none" />
    </g>
  );
}

function Parcel({ x, y, w = 26, h = 20, fill = PAPER }: { x: number; y: number; w?: number; h?: number; fill?: string }) {
  return (
    <g stroke="none">
      <rect x={x} y={y} width={w} height={h} fill={fill} />
      <rect x={x + w * 0.42} y={y} width={w * 0.16} height={h} fill={RED} />
    </g>
  );
}

function Umbrella({ x, y, w, stripes }: { x: number; y: number; w: number; stripes: string[] }) {
  const n = 6;
  const at = (i: number) => x - w / 2 + (w * i) / n;
  // Ribs bow outwards, more towards the rim; the middle one is straight.
  const rib = (i: number) => at(i) + (i - n / 2) * 1.5;
  return (
    <g>
      <path d={`M${x} ${y - w * 0.34}V${y + w * 0.72}`} stroke={INK} strokeWidth="5" />
      {Array.from({ length: n }, (_, i) => (
        <path key={i} d={`M${x} ${y - w * 0.32}Q${rib(i)} ${y - w * 0.2} ${at(i)} ${y}H${at(i + 1)}Q${rib(i + 1)} ${y - w * 0.2} ${x} ${y - w * 0.32}Z`} fill={stripes[i % stripes.length]} />
      ))}
    </g>
  );
}

function Awning({ x, y, w, h = 26, n = 7 }: { x: number; y: number; w: number; h?: number; n?: number }) {
  const step = w / n;
  return (
    <g>
      {Array.from({ length: n }, (_, i) => (
        <path key={i} d={`M${x + i * step} ${y}h${step}v${h}a${step / 2} ${step / 2} 0 0 1 ${-step} 0Z`} fill={i % 2 ? PAPER : RED} />
      ))}
    </g>
  );
}

/**
 * The wide street. It fills its box and keeps the runner in view: the middle holds
 * everything that matters, so it can be cropped to a tall panel or a long strip.
 */
export function Street({ time = "day", className }: { time?: "day" | "night"; className?: string }) {
  const c = time === "day" ? DAY : NIGHT;
  const windows = (x: number, y: number, cols: number, rows: number, lit: (i: number) => boolean) =>
    Array.from({ length: cols * rows }, (_, i) => {
      const wx = x + (i % cols) * 58;
      const wy = y + Math.floor(i / cols) * 78;
      return (
        <g key={i}>
          <rect x={wx} y={wy} width="36" height="46" fill={time === "day" || lit(i) ? c.glass : c.sky} />
          <path d={`M${wx} ${wy + 15}h36M${wx} ${wy + 30}h36`} stroke={c.wall} strokeWidth="4" />
        </g>
      );
    });
  return (
    <svg viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMax slice" className={className} style={{ background: c.sky }} aria-hidden>
      <circle cx="1010" cy="424" r="74" fill={PAPER} />
      {/* far roofs */}
      <path d="M0 640L70 600L140 640V580H250V640L330 596L410 640V560H470V640H620L690 604L760 640V590H850V640L930 598L1010 640H1090V570H1160V640L1240 600L1320 640V588H1420V640L1510 602L1600 640V820H0Z" fill={c.far} />
      {/* storey building */}
      <g>
        <rect x="448" y="418" width="262" height="402" fill={c.wall} />
        <path d="M430 418L458 378H700L728 418Z" fill={RED} />
        {windows(472, 452, 4, 3, (i) => [0, 3, 5, 10].includes(i))}
        <rect x="448" y="676" width="262" height="10" fill={INK} fillOpacity="0.16" />
        <rect x="474" y="706" width="122" height="114" fill={BLUE} />
        <path d="M494 706v114M514 706v114M535 706v114M555 706v114M576 706v114" stroke={INK} strokeOpacity="0.28" strokeWidth="3" />
        <rect x="628" y="716" width="54" height="104" fill={INK} />
      </g>
      {/* neem tree */}
      <g fill={INK}>
        <path d="M326 820L334 660L300 610L312 602L340 642L372 586L386 594L356 664L362 820Z" />
        <path d="M206 604Q184 548 238 524Q240 466 304 470Q340 420 392 458Q452 456 452 514Q490 556 448 596Q420 628 372 610Q330 636 292 612Q240 640 206 604Z" />
      </g>
      {/* poles and wires */}
      <g stroke={INK} fill="none">
        <path d="M770 820V330M736 356H804M742 384H798M1392 820V330M1358 356H1426M1364 384H1420" strokeWidth="9" />
        <path d="M0 330Q380 440 740 352Q1080 470 1362 352Q1490 410 1600 372M0 366Q380 470 746 380Q1080 500 1368 380Q1490 436 1600 402" strokeWidth="3" />
      </g>
      {/* provisions kiosk */}
      <g>
        <rect x="858" y="600" width="236" height="220" fill={BLUE} />
        <rect x="878" y="652" width="196" height="92" fill={c.shelf} />
        <path d="M878 698h196" stroke={BLUE} strokeWidth="6" />
        {[888, 912, 936, 960, 984, 1008, 1032, 1052].map((x, i) => (
          <g key={x}>
            <rect x={x} y={672 - (i % 3) * 5} width="14" height={23 + (i % 3) * 5} fill={[PAPER, time === "day" ? GOLD : INK, RED][i % 3]} />
            <rect x={x} y={720 - ((i + 1) % 3) * 4} width="14" height={24 + ((i + 1) % 3) * 4} fill={[time === "day" ? GOLD : INK, RED, PAPER][i % 3]} />
          </g>
        ))}
        <Awning x={842} y={600} w={268} h={24} n={8} />
      </g>
      <g transform="translate(1210 786)">
        <Umbrella x={0} y={-108} w={210} stripes={[RED, PAPER]} />
        <rect x="-78" y="-34" width="156" height="12" fill={INK} />
        <path d="M-66 -22V34M66 -22V34" stroke={INK} strokeWidth="6" />
        {[-54, -34, -14, -44, -24, -34].map((x, i) => (
          <circle key={i} cx={x} cy={i < 3 ? -44 : i < 5 ? -60 : -76} r="10" fill={RED} />
        ))}
        {[20, 40, 60, 30, 50, 40].map((x, i) => (
          <circle key={i} cx={x} cy={i < 3 ? -44 : i < 5 ? -60 : -76} r="10" fill={BLUE} />
        ))}
      </g>
      <rect y="820" width="1600" height="26" fill={c.ground} />
      <Person x={1120} y={838} s={1.55} flip pose={STAND} body={PAPER} />
      <Person x={740} y={838} s={1.5} pose={STAND} body={RED} />
      <rect y="846" width="1600" height="154" fill={c.road} />
      <path d="M0 926H1600" stroke={c.lines} strokeWidth="7" strokeDasharray="74 52" />
      {/* taxi: the gold quarter panels are what makes it one */}
      <g transform="translate(232 822)">
        <path d="M0 62V26Q2 14 18 12L58 8L88 -30Q92 -36 102 -36H172Q182 -36 187 -29L210 8L236 14Q246 17 246 28V62Z" fill={PAPER} />
        <path d="M0 62V26Q2 14 18 12L56 8V62ZM194 62V6L236 14Q246 17 246 28V62Z" fill={time === "day" ? "#ef8f1c" : GOLD} />
        <path d="M74 6L96 -23H128V6ZM138 6V-23H170L190 6Z" fill={INK} />
        <circle cx="50" cy="62" r="23" fill={INK} /><circle cx="50" cy="62" r="9" fill={PAPER} />
        <circle cx="198" cy="62" r="23" fill={INK} /><circle cx="198" cy="62" r="9" fill={PAPER} />
        <path d="M236 32h10v12h-10z" fill={time === "day" ? RED : PAPER} />
      </g>
      {/* the runner */}
      <Person x={800} y={962} s={2.75} pose={{ ...STRIDE, arms: [[[2, -55], [18, -54]], [[24, -57], [38, -63]]] }} runner limbs={c.runner}>
        <Parcel x={17} y={-74} w={30} h={23} fill={time === "day" ? PAPER : GOLD} />
      </Person>
    </svg>
  );
}

const STOPS = {
  /** A runner hands a parcel over at a compound gate. */
  deliver: (
    <>
      <rect x="150" y="78" width="150" height="152" fill={PAPER} />
      <path d="M140 78H300V64H140Z" fill={RED} />
      <rect x="190" y="112" width="62" height="118" fill={BLUE} />
      <path d="M221 112v118" stroke={INK} strokeOpacity="0.35" strokeWidth="3" />
      <path d="M30 230V120L18 84M30 150L52 96" stroke={INK} strokeWidth="8" fill="none" />
      <path d="M-4 96Q-16 62 18 52Q36 24 64 48Q92 60 78 92Q60 112 34 102Q12 116 -4 96Z" fill={INK} />
      <Person x={176} y={230} s={1.12} flip pose={OFFER} body={RED} />
      <Person x={84} y={230} s={1.12} pose={OFFER} runner>
        <Parcel x={26} y={-82} />
      </Person>
    </>
  ),
  /** A runner collects a finished shirt from the tailor. */
  pickup: (
    <>
      <rect x="112" y="66" width="164" height="164" fill={BLUE} />
      <rect x="128" y="98" width="132" height="82" fill={INK} />
      <path d="M128 112H260" stroke={PAPER} strokeWidth="2.5" />
      {[PAPER, GOLD].map((shirt, i) => (
        <path key={shirt} d={`M${182 - i * 36} 114l-13 7 4 10 5-3v26h17v-26l5 3 4-10-13-7Z`} fill={shirt} />
      ))}
      <Awning x={102} y={62} w={184} h={18} n={7} />
      <rect x="146" y="180" width="124" height="9" fill={PAPER} />
      {/* sewing machine */}
      <path d="M238 180V156H216V170H208V148H248V180Z" fill={PAPER} />
      <circle cx="251" cy="158" r="7" fill="none" stroke={PAPER} strokeWidth="4" />
      <Person x={60} y={230} s={1.12} pose={{ ...OFFER, arms: [[[17, -62], [31, -72]]] }} runner>
        <path d="M31 -74l-14 8 4 11 6-3v28h18v-28l6 3 4-11-14-8Z" transform="translate(-4 2)" fill={RED} stroke="none" />
      </Person>
    </>
  ),
  /** A runner shops at a market table under an umbrella. */
  shop: (
    <>
      <Umbrella x={184} y={92} w={196} stripes={[RED, PAPER]} />
      <Person x={226} y={230} s={1.12} flip pose={STAND} body={BLUE} />
      <rect x="122" y="180" width="134" height="10" fill={INK} />
      <path d="M132 190V230M246 190V230" stroke={INK} strokeWidth="6" />
      {[136, 152, 168, 144, 160, 152].map((x, i) => (
        <circle key={i} cx={x} cy={i < 3 ? 172 : i < 5 ? 159 : 146} r="8" fill={RED} />
      ))}
      <path d="M192 180l4-26h16l4 26ZM222 180l4-20h14l4 20Z" fill={PAPER} />
      <Person x={66} y={230} s={1.12} pose={{ ...STAND, arms: [[[17, -58], [34, -58]], [[-8, -56], [-12, -40]]] }} runner>
        <path d="M-25 -36H1L-3 -8H-21Z" fill={PAPER} stroke="none" />
        <path d="M-19 -36Q-12 -50 -5 -36" stroke={PAPER} strokeWidth="3" />
      </Person>
    </>
  ),
  /** A runner waits in line so you don't have to. */
  queue: (
    <>
      <rect x="0" y="56" width="104" height="174" fill={PAPER} />
      <path d="M0 56H112V42H0Z" fill={BLUE} />
      <rect x="22" y="104" width="62" height="62" fill={INK} />
      <path d="M43 104v62M63 104v62" stroke={PAPER} strokeWidth="3" />
      <path d="M14 166H94V175H14Z" fill={RED} />
      <Person x={122} y={230} s={1.1} flip pose={{ ...OFFER, arms: [[[15, -62], [28, -64]]] }} body={BLUE} />
      <Person x={166} y={230} s={1.02} flip pose={STAND} body={RED} />
      <Person x={212} y={230} s={1.12} flip pose={{ ...STAND, arms: [[[10, -58], [18, -66]]] }} runner>
        <rect x="14" y="-80" width="13" height="17" fill={PAPER} stroke="none" />
      </Person>
      <Person x={256} y={230} s={1.06} flip pose={STAND} body={PAPER} />
    </>
  ),
};

/**
 * One stop on the errand street. Placed side by side in order, the stops join into a
 * single street with one route running through them.
 */
export function StreetStop({ stop, first, last, className }: { stop: keyof typeof STOPS; first?: boolean; last?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 300 280" className={className} style={{ background: DAY.sky }} aria-hidden>
      <path d="M0 176L40 156L84 176V148H128V176L176 154L224 176V144H262V176L300 158V230H0Z" fill={DAY.far} />
      {STOPS[stop]}
      <rect y="230" width="300" height="50" fill={DAY.road} />
      <path d={`M${first ? 150 : 0} 255H${last ? 150 : 300}`} stroke={PAPER} strokeWidth="4" />
      {last ? <rect x="141" y="246" width="18" height="18" fill={PAPER} /> : <circle cx="150" cy="255" r="10" fill={PAPER} />}
      {last ? <rect x="147" y="252" width="6" height="6" fill={DAY.road} /> : <circle cx="150" cy="255" r="3.5" fill={DAY.road} />}
    </svg>
  );
}
