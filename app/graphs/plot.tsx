import { useId, useState, type PointerEvent } from "react";

const colors = [
  "#8878ee",
  "#16b69d",
  "#fb8e89",
  "#edaa48",
  "#648fe0",
  "#b178d9",
  "#37a7cc",
  "#d75c90",
];
export type Series = {
  name: string;
  values: (number | null)[];
  color?: string;
};
const ink = (item: Series, i: number) =>
  item.color ?? colors[i % colors.length];
// Store visibility by series name so legend choices survive a reorder.
export function useVisibleSeries(series: Series[], target?: number) {
  const [hidden, setHidden] = useState<string[]>([]);
  const visible = series.filter((s) => !hidden.includes(s.name));
  function toggle(name: string) {
    setHidden((previous) =>
      previous.includes(name)
        ? previous.filter((n) => n !== name)
        : [...previous, name],
    );
  }

  // Build the legend from all series, including those the user may want to restore.
  const legend = series.length ? (
    <div className="ml-auto flex flex-wrap items-center gap-x-2 self-center text-xs text-slate-600">
      {target !== undefined && (
        <span className="inline-flex items-center gap-1">
          <i className="w-4 border-t border-dashed border-slate-500" />
          Target {target}%
        </span>
      )}
      {series.map((s) => (
        <button
          type="button"
          key={s.name}
          aria-pressed={!hidden.includes(s.name)}
          onClick={() => toggle(s.name)}
          className="inline-flex min-h-8 items-center gap-1 rounded px-1 hover:bg-slate-100 aria-[pressed=false]:opacity-50 aria-[pressed=false]:line-through"
        >
          <i className="h-0.5 w-3" style={{ backgroundColor: s.color }} />
          {s.name}
        </button>
      ))}
    </div>
  ) : null;
  return { visible, legend };
}

export function Plot({
  title,
  labels,
  series,
  bars = false,
  gridOpacity = 0.4,
  connectGaps = false,
  area = false,
  target,
  percent = false,
  dailyMonth,
  paddingBelowMin,
  empty = "Select a series above to show its values",
}: {
  title: string;
  labels: string[];
  series: Series[];
  bars?: boolean;
  gridOpacity?: number;
  connectGaps?: boolean;
  area?: boolean;
  target?: number;
  percent?: boolean;
  dailyMonth?: string;
  paddingBelowMin?: number;
  empty?: string;
}) {
  // Scope SVG references to this plot when several charts share the page.
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const values = series.flatMap((s) =>
    s.values.filter((v): v is number => v !== null),
  );
  if (!values.length)
    return (
      <div className="grid min-h-36 flex-1 place-items-center text-center text-sm text-slate-500">
        {empty}
      </div>
    );
  // A padded lower bound magnifies small score changes without extending below zero.
  const min =
    paddingBelowMin === undefined
      ? 0
      : Math.max(0, Math.min(...values) - paddingBelowMin);
  const max = Math.ceil(Math.max(...values, percent ? 100 : 5) / 5) * 5;
  const ticks = Array.from(
    { length: 6 },
    (_, i) => min + ((max - min) * i) / 5,
  );
  const y = (v: number) => 175 - ((v - min) * 150) / (max - min);
  // Bars occupy bucket centers. Lines span the first and last positions of the axis.
  const width = 455 / labels.length;
  const x = (i: number) =>
    bars || labels.length === 1
      ? 38 + width * (i + 0.5)
      : 38 + (i * 455) / (labels.length - 1);
  const barWidth = (width * 0.8) / series.length;
  // Thin long labels more aggressively while keeping all buckets available for inspection.
  const skip = Math.ceil(
    labels.length / (labels.some((label) => label.length > 5) ? 7 : 12),
  );
  const unit = percent ? "%" : "";
  const plotWidth = dailyMonth || min > 0 ? 530 : 520;
  const plotHeight = dailyMonth ? 198 : 185;
  const plot = (
    <svg
      className="qa-plot"
      viewBox={`${520 - plotWidth} 16 ${plotWidth} ${plotHeight}`}
      role="img"
      aria-label={title}
    >
      {/* Describe missing buckets even when the line connects across gaps. */}
      <desc>
        {series
          .map(
            (s) =>
              s.name +
              " " +
              s.values
                .map(
                  (v, i) =>
                    labels[i] + " " + (v === null ? "unavailable" : v + unit),
                )
                .join(", "),
          )
          .join(". ")}
      </desc>
      {/* Draw the horizontal grid before the data so the series remain legible. */}
      {ticks.map((tick, i) => (
        <g key={i}>
          <line
            x1="38"
            x2="493"
            y1={y(tick)}
            y2={y(tick)}
            stroke="#dce3ea"
            strokeOpacity={gridOpacity}
          />
          <text x="32" y={y(tick) + 3} textAnchor="end">
            {Number(tick.toFixed(2))}
            {unit}
          </text>
        </g>
      ))}
      {/* Reserve space for the last label even when intermediate labels are skipped. */}
      {labels.map((label, i) => {
        const major =
          i === labels.length - 1 ||
          (i % skip === 0 && labels.length - 1 - i >= skip);
        if (!major && !dailyMonth) return null;
        return (
          <g key={label}>
            {major && (
              <line
                x1={x(i)}
                x2={x(i)}
                y1={25}
                y2={175}
                stroke="#e4eaf2"
                strokeOpacity={gridOpacity}
              />
            )}
            <text
              className={
                dailyMonth ? (i % 2 ? "qa-day alternate" : "qa-day") : undefined
              }
              x={x(i)}
              y="193"
              textAnchor="middle"
            >
              {label}
            </text>
          </g>
        );
      })}
      {/* Each series builds its own path and color within the shared coordinate system. */}
      {series.map((s, j) => {
        const color = ink(s, j);
        const points = s.values.flatMap((value, index) =>
          value === null ? [] : [{ index, value }],
        );
        // Start a new path after missing values unless the caller explicitly connects gaps.
        const line = points
          .map(({ index, value }, i) => {
            const connected =
              i > 0 && (connectGaps || s.values[index - 1] != null);
            if (!connected) return `M${x(index)} ${y(value)}`;
            if (area) return `L${x(index)} ${y(value)}`;
            // Horizontal tangents keep the curve within the two measured scores.
            const previous = points[i - 1];
            const mid = (x(previous.index) + x(index)) / 2;
            return `C${mid} ${y(previous.value)} ${mid} ${y(value)} ${x(index)} ${y(value)}`;
          })
          .join(" ");
        return (
          <g key={s.name} className={bars ? "qa-bars" : "qa-line"}>
            {/* Limit the area fill to one series so overlapping fills cannot obscure comparisons. */}
            {!bars && area && series.length === 1 && (
              <>
                <defs>
                  <linearGradient id={id} x2="0" y2="1">
                    <stop stopColor={color} stopOpacity=".25" />
                    <stop offset="1" stopColor={color} stopOpacity=".03" />
                  </linearGradient>
                </defs>
                {points.map(({ index, value }, i) => {
                  const prev = points[i - 1];
                  if (!prev || (!connectGaps && prev.index !== index - 1))
                    return null;
                  return (
                    <path
                      key={index}
                      d={`M${x(prev.index)} 175 V${y(prev.value)} L${x(index)} ${y(value)} V175Z`}
                      fill={`url(#${id})`}
                    />
                  );
                })}
              </>
            )}
            {!bars && (
              <path
                d={line}
                fill="none"
                stroke={color}
                strokeWidth={area ? 1.6 : 2}
                strokeLinecap="round"
              />
            )}
            {/* Draw isolated scores as short marks so a lone observation remains visible. */}
            {s.values.map((v, i) => {
              if (
                v === null ||
                (!bars &&
                  (connectGaps
                    ? points.length > 1
                    : s.values[i - 1] != null || s.values[i + 1] != null))
              )
                return null;
              const hint = (
                <title>{`${s.name} · ${labels[i]} · ${v}${unit}`}</title>
              );
              return bars ? (
                <rect
                  key={i}
                  x={x(i) - width * 0.4 + j * barWidth}
                  style={{ animationDelay: `${i * 16}ms` }}
                  width={barWidth * 0.9}
                  y={y(v)}
                  height={175 - y(v)}
                  fill={color}
                >
                  {hint}
                </rect>
              ) : (
                <line
                  x1={x(i) - 4}
                  x2={x(i) + 4}
                  y1={y(v)}
                  y2={y(v)}
                  stroke={color}
                  strokeWidth={2}
                  key={i}
                >
                  {hint}
                </line>
              );
            })}
          </g>
        );
      })}
      {/* Only draw the benchmark when it falls inside the displayed scale. */}
      {target !== undefined && target >= min && target <= max && (
        <line
          x1="38"
          x2="493"
          y1={y(target)}
          y2={y(target)}
          stroke="#64748b"
          strokeDasharray="4 3"
          strokeWidth="1"
          pointerEvents="none"
        />
      )}
      {active !== null && (
        <line
          x1={x(active)}
          x2={x(active)}
          y1={25}
          y2={175}
          stroke="#475569"
          strokeDasharray="3 3"
        />
      )}
    </svg>
  );

  // Convert screen coordinates to a bucket using the same spacing rules as the SVG.
  function selectBucket(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - bounds.left) / bounds.width;
    const bucketIndex = bars
      ? Math.floor(ratio * labels.length)
      : Math.round(ratio * (labels.length - 1));
    setActive(Math.max(0, Math.min(labels.length - 1, bucketIndex)));
  }
  // Clamp the previous selection when the next report has fewer buckets.
  const index = Math.min(active ?? 0, labels.length - 1);
  const heading = dailyMonth
    ? new Date(
        `${dailyMonth}-${String(index + 1).padStart(2, "0")}T00:00:00Z`,
      ).toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      })
    : labels[index];
  const unavailable = percent ? "No scores" : "No records";
  // Build both the tooltip and its accessible text from the selected bucket.
  const details = series.flatMap((s, j) => {
    const score = s.values[index];
    return score == null
      ? []
      : [
          {
            name: s.name,
            color: ink(s, j),
            score: percent
              ? score.toFixed(2) + "%"
              : score.toLocaleString("en-US"),
          },
        ];
  });
  const summary =
    details.map((d) => d.name + " " + d.score).join(", ") || unavailable;
  return (
    <div
      className={dailyMonth ? "qa-daily relative mt-auto" : "relative mt-auto"}
    >
      {plot}
      {/* A transparent slider handles keyboard, pointer and touch input over the plotting area. */}
      <div
        className="absolute cursor-crosshair rounded focus-visible:outline-blue-500"
        style={{
          left: `${((plotWidth - 482) / plotWidth) * 100}%`,
          width: `${(455 / plotWidth) * 100}%`,
          top: `${(9 / plotHeight) * 100}%`,
          bottom: 0,
        }}
        role="slider"
        tabIndex={0}
        aria-label={title}
        aria-valuemin={1}
        aria-valuemax={labels.length}
        aria-valuenow={index + 1}
        aria-valuetext={heading + ", " + summary}
        onFocus={() => setActive((a) => a ?? 0)}
        onBlur={() => setActive(null)}
        onPointerMove={selectBucket}
        onPointerDown={selectBucket}
        onPointerLeave={(e) => {
          if (e.pointerType !== "touch") setActive(null);
        }}
        onKeyDown={(e) => {
          const keys: Record<string, number> = {
            ArrowLeft: index - 1,
            ArrowDown: index - 1,
            ArrowRight: index + 1,
            ArrowUp: index + 1,
            Home: 0,
            End: labels.length - 1,
          };
          if (e.key === "Escape") setActive(null);
          if (Object.hasOwn(keys, e.key)) {
            e.preventDefault();
            setActive(Math.max(0, Math.min(labels.length - 1, keys[e.key])));
          }
        }}
      >
        {/* Place the tooltip opposite the selected point to keep the data visible. */}
        {active !== null && (
          <div
            className="pointer-events-none absolute top-1 z-10 min-w-36 rounded-lg bg-slate-900/95 px-3 py-2 text-xs text-white shadow-lg"
            style={index < labels.length / 2 ? { right: 0 } : { left: 0 }}
          >
            <strong>{heading}</strong>
            {details.length ? (
              details.map((d) => (
                <div key={d.name} className="mt-1 flex items-center gap-2">
                  <i className="h-0.5 w-3" style={{ background: d.color }} />
                  {d.name}
                  <span className="ml-auto tabular-nums">{d.score}</span>
                </div>
              ))
            ) : (
              <div className="mt-1">{unavailable}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
