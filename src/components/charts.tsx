"use client";

import React from "react";

export function LineChart({
  series,
  labels,
  height = 200,
}: {
  series: Array<{ name: string; values: number[]; color: string }>;
  labels: string[];
  height?: number;
}) {
  const W = 660;
  const H = height;
  const pad = { l: 34, r: 12, t: 12, b: 24 };
  const n = labels.length;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const x = (i: number) => pad.l + (n <= 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const ticks = [0, max / 2, max];
  const labelEvery = Math.max(1, Math.ceil(n / 7));

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[420px]" role="img" aria-label="Graphique">
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#E2E8F0" strokeWidth="1" />
            <text x={pad.l - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="#64748B">
              {Math.round(t)}
            </text>
          </g>
        ))}
        {labels.map((l, i) =>
          i % labelEvery === 0 ? (
            <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fontSize="9" fill="#64748B">
              {l}
            </text>
          ) : null
        )}
        {series.map((s, si) => (
          <g key={si}>
            <polyline
              points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
              fill="none"
              stroke={s.color}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {s.values.map((v, i) =>
              i === s.values.length - 1 ? <circle key={i} cx={x(i)} cy={y(v)} r="3" fill={s.color} /> : null
            )}
          </g>
        ))}
      </svg>
      <div className="mt-1 flex flex-wrap gap-3 pl-8">
        {series.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5 text-[11px] text-muted">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} /> {s.name}
          </span>
        ))}
      </div>
    </div>
  );
}

export function BarList({ data, color = "#2563EB" }: { data: Array<{ label: string; value: number }>; color?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (data.length === 0) return <p className="py-4 text-center text-sm text-muted">Aucune donnée.</p>;
  return (
    <div className="space-y-2">
      {data.map((d) => (
        <div key={d.label} className="flex items-center gap-2">
          <span className="w-32 shrink-0 truncate text-[12px] text-slate-600" title={d.label}>
            {d.label}
          </span>
          <div className="h-4 flex-1 rounded-md bg-slate-100">
            <div className="h-4 rounded-md" style={{ width: `${(d.value / max) * 100}%`, backgroundColor: color, minWidth: d.value > 0 ? 4 : 0 }} />
          </div>
          <span className="w-10 shrink-0 text-right text-[12px] font-medium text-ink">{d.value}</span>
        </div>
      ))}
    </div>
  );
}

export function KpiCard({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <p className="text-[12px] font-medium text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold text-ink">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-muted">{hint}</p>}
    </div>
  );
}
