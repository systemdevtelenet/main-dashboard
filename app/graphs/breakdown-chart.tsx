import { ChartPie } from "lucide-react";

type BreakdownProps = {
  title: string;
  subtitle?: string;
  unit: string;
  rows: { name: string; count: number; color: string }[];
};

export default function BreakdownChart({
  title,
  subtitle,
  unit,
  rows,
}: BreakdownProps) {
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  // Accumulate percentage boundaries so adjacent slices meet at the same angle.
  let end = 0;
  const segments: string[] = [];
  for (const { color, count } of rows) {
    const start = end;
    end += (count / total) * 100;
    segments.push(`${color} ${start}% ${end}%`);
  }

  return (
    <article className="panel flex flex-col p-5 max-sm:p-4">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <ChartPie size={18} className="text-blue-600" aria-hidden="true" />
        {title}
      </h2>
      {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
      {/* Skip the percentage table when there is no denominator. */}
      {!total ? (
        <p className="grid flex-1 min-h-36 place-items-center text-sm text-slate-500">
          No records for this period
        </p>
      ) : (
        <div className="breakdown">
          {/* The center count and the slice sizes share the same total. */}
          <div
            className="donut"
            style={{ background: `conic-gradient(${segments.join(",")})` }}
          >
            <div className="grid size-[74%] place-content-center rounded-full bg-white text-center">
              <strong className="text-[clamp(24px,4.5cqw,40px)] tracking-tight">
                {total}
              </strong>
              <span className="text-[11px] text-slate-500">{unit}</span>
            </div>
          </div>
          {/* Provide exact counts and shares alongside the color-based visualization. */}
          <table aria-label={title}>
            <thead>
              <tr>
                <th scope="col">Status</th>
                <th scope="col">Count</th>
                <th scope="col">Share</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ name, count, color }) => (
                <tr key={name}>
                  <th scope="row">
                    <span
                      className="mr-2 inline-block size-2 rounded-full"
                      style={{ background: color }}
                    />
                    {name}
                  </th>
                  <td>{count}</td>
                  <td>{((count / total) * 100).toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}
