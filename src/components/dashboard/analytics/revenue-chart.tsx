"use client";

import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { formatPaise } from "@/lib/money";

export function RevenueChart({ series }: { series: { date: string; revenueInPaise: number }[] }) {
  const data = series.map((point) => ({
    ...point,
    label: new Date(point.date).toLocaleDateString("en-IN", { month: "short", day: "numeric", timeZone: "UTC" }),
  }));

  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
        <defs>
          <linearGradient id="revenueGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#171717" stopOpacity={0.15} />
            <stop offset="100%" stopColor="#171717" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e5e5" />
        <XAxis
          dataKey="label"
          tick={{ fontSize: 11, fill: "#525252" }}
          axisLine={false}
          tickLine={false}
          interval="preserveStartEnd"
        />
        <YAxis
          tickFormatter={(value) => `₹${Math.round(value / 100)}`}
          tick={{ fontSize: 11, fill: "#525252" }}
          axisLine={false}
          tickLine={false}
          width={56}
        />
        <Tooltip
          formatter={(value) => formatPaise(Number(value))}
          labelStyle={{ fontSize: 12 }}
          contentStyle={{ borderRadius: 12, border: "1px solid #e5e5e5", fontSize: 12 }}
        />
        <Area
          type="monotone"
          dataKey="revenueInPaise"
          stroke="#171717"
          strokeWidth={2}
          fill="url(#revenueGradient)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
