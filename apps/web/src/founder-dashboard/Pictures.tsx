import { T, useGT } from "gt-react";
import { Badge } from "~/components/ui/badge";
import { capitalize, planDate } from "./board";
import type { Mover, Picture } from "./decisions";

const number = (value: number) => value.toLocaleString("en");

/** Whose move it is, in the one colour that means "you" everywhere on the board. */
export function MoverBadge({ mover }: { mover: Mover }) {
  return (
    <Badge variant={mover === "you" ? "warning" : "secondary"}>
      {mover === "you" ? <T>You</T> : mover === "others" ? <T>Others</T> : <T>Agents</T>}
    </Badge>
  );
}

/** From done to far off: filled in his accent, filled, outlined. */
const UNIT_FILL = ["bg-primary", "bg-foreground/80", "border border-foreground/45"] as const;

function Units({
  picture,
  compact,
}: {
  picture: Extract<Picture, { kind: "units" }>;
  compact: boolean;
}) {
  return (
    <div className="space-y-2">
      <ul className={compact ? "space-y-1.5" : "divide-y divide-border/70"}>
        {picture.rows.map((row) => (
          <li
            key={row.label}
            className={`grid items-center gap-x-4 ${
              compact
                ? "grid-cols-[6.5rem_minmax(0,1fr)_auto]"
                : "grid-cols-[minmax(0,1fr)_auto] gap-y-1 py-2 first:pt-0 @3xl:grid-cols-[10rem_21rem_minmax(0,1fr)_auto]"
            }`}
          >
            <span className={compact ? "truncate text-xs" : "font-medium"}>{row.label}</span>
            <span
              role="img"
              aria-label={row.counts.map((n, i) => `${picture.states[i]}: ${n}`).join(", ")}
              className={`flex min-w-0 flex-wrap ${compact ? "gap-0.5" : "order-last col-span-full gap-1 @3xl:order-none @3xl:col-auto"}`}
            >
              {row.counts.flatMap((count, state) =>
                Array.from({ length: count }, (_, i) => (
                  <span
                    // oxlint-disable-next-line react/no-array-index-key -- identical squares, never reordered
                    key={`${state}:${i}`}
                    className={`${compact ? "size-2.5" : "size-3.5"} rounded-xs ${UNIT_FILL[state] ?? UNIT_FILL[2]}`}
                  />
                )),
              )}
            </span>
            {!compact && (
              <span className="order-last col-span-full min-w-0 leading-snug text-muted-foreground @3xl:order-none @3xl:col-auto">
                {capitalize(row.waits)}
              </span>
            )}
            <span className="w-14">{row.mover && <MoverBadge mover={row.mover} />}</span>
          </li>
        ))}
      </ul>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {picture.states.map((state, i) => (
          <span key={state} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={`size-2.5 rounded-xs ${UNIT_FILL[i] ?? UNIT_FILL[2]}`} />
            {state}
          </span>
        ))}
      </p>
    </div>
  );
}

const W = 520;
const H = 130;

function Trend({ picture }: { picture: Extract<Picture, { kind: "trend" }> }) {
  const { rows } = picture;
  // Real distance between the days when every one of them is a date, else one step each. The year is
  // not written, so each day is the nearest one to the day before it.
  const dates: number[] = [];
  for (const row of rows) {
    const day = planDate(row.date, dates.at(-1) ?? Date.UTC(2026, 6, 1));
    if (day !== null) dates.push(day);
  }
  const at = dates.length === rows.length ? dates : rows.map((_, i) => i);
  const [from, to] = [Math.min(...at), Math.max(...at)];
  const most = Math.max(...rows.map((row) => row.value));
  const top = most || 1;
  const x = (i: number) => 10 + ((at[i]! - from) / (to - from || 1)) * (W - 20);
  const y = (value: number) => 22 + (1 - value / top) * (H - 26);
  const peak = rows.findIndex((row) => row.value === most);
  const last = rows.length - 1;
  const named = [...new Set([0, peak, last])];
  const anchor = (i: number) => (x(i) < 50 ? "start" : x(i) > W - 50 ? "end" : "middle");
  const dotted = rows.some((row) => row.dots > 0);
  const bottom = H + 18 + (dotted ? 8 * Math.max(...rows.map((row) => row.dots)) : 0);
  return (
    <figure className="space-y-1">
      <svg
        viewBox={`0 0 ${W} ${bottom}`}
        role="img"
        aria-label={`${picture.name}: ${rows.map((row) => `${row.date} ${number(row.value)}`).join(", ")}`}
        className="block h-auto w-full"
      >
        <line x1={0} x2={W} y1={H} y2={H} className="stroke-foreground/20" />
        <polyline
          points={rows.map((row, i) => `${x(i)},${y(row.value)}`).join(" ")}
          fill="none"
          strokeWidth={2}
          strokeLinejoin="round"
          className="stroke-primary"
        />
        {named.map((i) => (
          <g key={rows[i]!.date}>
            <circle cx={x(i)} cy={y(rows[i]!.value)} r={3} className="fill-primary" />
            <text
              x={x(i)}
              y={y(rows[i]!.value) - 8}
              textAnchor={anchor(i)}
              className="fill-foreground text-xs font-semibold"
            >
              {number(rows[i]!.value)}
            </text>
          </g>
        ))}
        {rows.flatMap((row, i) =>
          Array.from({ length: row.dots }, (_, n) => (
            <circle
              key={`${row.date}:${n}`}
              cx={x(i)}
              cy={H + 9 + n * 8}
              r={2.5}
              className="fill-foreground"
            />
          )),
        )}
        {[0, last].map((i) => (
          <text
            key={rows[i]!.date}
            x={x(i)}
            y={bottom - 3}
            textAnchor={i ? "end" : "start"}
            className="fill-muted-foreground text-xs"
          >
            {rows[i]!.date}
          </text>
        ))}
      </svg>
      <figcaption className="text-xs text-muted-foreground">
        {picture.name}
        {picture.dots && (
          <>
            {". "}
            {dotted ? <T>Each dot:</T> : <T>None yet:</T>} {picture.dots}
          </>
        )}
      </figcaption>
    </figure>
  );
}

function Funnel({ picture }: { picture: Extract<Picture, { kind: "funnel" }> }) {
  const first = picture.rows[0]!.value;
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5">
      {picture.rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="text-sm">{row.label}</dt>
          <dd className="col-start-2 h-3.5 bg-foreground/10">
            <span
              aria-hidden
              className="block h-full bg-primary"
              style={{ width: row.value ? `max(2px, ${(row.value / first) * 100}%)` : 0 }}
            />
          </dd>
          <dd className="text-right font-semibold tabular-nums">{number(row.value)}</dd>
          {row.note && (
            <dd className="col-start-2 col-end-4 -mt-1 text-xs text-warning">{row.note}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}

function Budget({ picture }: { picture: Extract<Picture, { kind: "budget" }> }) {
  const gt = useGT();
  const { have, unit } = picture;
  const top = Math.max(have.value, ...picture.rows.map((row) => row.value), 1);
  const share = (value: number) => `${(value / top) * 100}%`;
  // Kroner are written the Danish way, as in the sentences beside them.
  const written = (value: number) =>
    /^kr\b/i.test(unit) ? value.toLocaleString("da-DK") : number(value);
  const amount = (value: number) => [written(value), unit].filter(Boolean).join(" ");
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2">
      <dt className="text-sm">{have.label}</dt>
      <dd className="h-4 bg-foreground/10">
        <span
          aria-hidden
          className="block h-full bg-primary"
          style={{ width: share(have.value) }}
        />
      </dd>
      <dd className="text-right font-semibold tabular-nums">{amount(have.value)}</dd>
      {picture.rows.map((row) => {
        const short = row.value - have.value;
        return (
          <div key={row.label} className="contents">
            <dt className="text-sm">{row.label}</dt>
            <dd className="relative flex h-4 bg-foreground/10">
              <span
                aria-hidden
                className="h-full bg-foreground/80"
                style={{ width: share(Math.min(row.value, have.value)) }}
              />
              {short > 0 && (
                <span aria-hidden className="h-full bg-warning" style={{ width: share(short) }} />
              )}
              {/* Where the money ends. */}
              <span
                aria-hidden
                className="absolute -inset-y-1 border-l border-dashed border-foreground/60"
                style={{ left: share(have.value) }}
              />
            </dd>
            <dd className="text-right tabular-nums">
              <span className="font-semibold">{amount(row.value)}</span>
              <span className={`block text-xs ${short > 0 ? "text-warning" : "text-success"}`}>
                {short > 0 ? gt`${{ missing: amount(short) }} short` : gt`covered`}
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function PictureView({
  picture,
  compact = false,
}: {
  picture: Picture;
  /** Beside others on the front page, where the words that explain it are one click away. */
  compact?: boolean;
}) {
  switch (picture.kind) {
    case "units":
      return <Units picture={picture} compact={compact} />;
    case "trend":
      return <Trend picture={picture} />;
    case "funnel":
      return <Funnel picture={picture} />;
    case "budget":
      return <Budget picture={picture} />;
  }
}
