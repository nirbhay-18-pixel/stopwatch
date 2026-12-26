import { useMemo } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState } from "../../components/ui";
import { useEntertainment } from "../EntertainmentContext";
import { entDayKey, fmtEntDate, fmtEntDur, fmtEntHours, splitSessionAcrossLocalDays } from "../utils";

const PIE_COLORS = ["#155c4a", "#bc6c18", "#117a6e", "#56c9a7", "#e9a352", "#b83c2e"];

function StatTile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="card p-4">
      <p className="tick-label">{label}</p>
      <p className="mt-1.5 font-mono font-extrabold text-[20px] tabular text-ink leading-none truncate">{value}</p>
      {sub && <p className="mt-1 text-[11.5px] text-mut truncate">{sub}</p>}
    </div>
  );
}

export function EntertainmentAnalyticsView() {
  const { items, episodes, sessions } = useEntertainment();

  const analytics = useMemo(() => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();

    let lifetimeMs = 0;
    let monthlyMs = 0;
    let yearlyMs = 0;
    let longestSession: (typeof sessions)[number] | null = null;

    const dayTotals = new Map<string, number>();
    const monthTotals = new Map<string, number>();
    const yearTotals = new Map<number, number>();
    const itemTotals = new Map<string, number>();
    let moviesMs = 0;
    let seriesMs = 0;
    let customMs = 0;

    for (const s of sessions) {
      lifetimeMs += s.durationMs;
      const dt = new Date(s.startedAt);
      if (dt.getFullYear() === curYear) {
        yearlyMs += s.durationMs;
        if (dt.getMonth() === curMonth) monthlyMs += s.durationMs;
      }
      if (!longestSession || s.durationMs > longestSession.durationMs) longestSession = s;

      if (s.sessionKind === "movie") moviesMs += s.durationMs;
      else if (s.sessionKind === "series" || s.sessionKind === "episode") seriesMs += s.durationMs;
      else customMs += s.durationMs;

      if (s.itemId) itemTotals.set(s.itemId, (itemTotals.get(s.itemId) ?? 0) + s.durationMs);

      const slices = splitSessionAcrossLocalDays(s);
      for (const [key, ms] of slices.entries()) {
        dayTotals.set(key, (dayTotals.get(key) ?? 0) + ms);
        const [yStr, mStr] = key.split("-");
        const y = Number(yStr);
        yearTotals.set(y, (yearTotals.get(y) ?? 0) + ms);
        const ym = `${yStr}-${mStr}`;
        monthTotals.set(ym, (monthTotals.get(ym) ?? 0) + ms);
      }
    }

    const activeDayCount = dayTotals.size;
    const avgDailyMs = activeDayCount > 0 ? lifetimeMs / activeDayCount : 0;

    let mostActiveDayKey = "";
    let mostActiveDayMs = 0;
    for (const [k, ms] of dayTotals.entries()) {
      if (ms > mostActiveDayMs) {
        mostActiveDayMs = ms;
        mostActiveDayKey = k;
      }
    }

    let mostWatchedMovie: { title: string; ms: number } | null = null;
    let mostWatchedSeries: { title: string; ms: number } | null = null;
    const genreTotals = new Map<string, number>();

    for (const item of items) {
      const ms = itemTotals.get(item.id) ?? 0;
      if (item.kind === "movie" && ms > 0 && (!mostWatchedMovie || ms > mostWatchedMovie.ms)) {
        mostWatchedMovie = { title: item.title, ms };
      }
      if (item.kind === "series" && ms > 0 && (!mostWatchedSeries || ms > mostWatchedSeries.ms)) {
        mostWatchedSeries = { title: item.title, ms };
      }
      if (ms > 0 && item.genre) {
        for (const g of item.genre.split(",").map((x) => x.trim()).filter(Boolean)) {
          genreTotals.set(g, (genreTotals.get(g) ?? 0) + ms);
        }
      }
    }

    const genreData = Array.from(genreTotals.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, ms]) => ({ name, hours: Number((ms / 3_600_000).toFixed(2)) }));

    const mostWatchedGenre = genreData[0]?.name ?? "—";

    // Last 14 days daily chart
    const dailyData = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = entDayKey(d.getTime());
      dailyData.push({
        day: d.toLocaleDateString([], { month: "short", day: "numeric" }),
        minutes: Math.round((dayTotals.get(key) ?? 0) / 60_000),
      });
    }

    // Current year monthly chart
    const monthlyData = [];
    for (let m = 0; m < 12; m++) {
      const ym = `${curYear}-${String(m + 1).padStart(2, "0")}`;
      monthlyData.push({
        month: new Date(curYear, m, 1).toLocaleDateString([], { month: "short" }),
        hours: Number(((monthTotals.get(ym) ?? 0) / 3_600_000).toFixed(2)),
      });
    }

    // Yearly chart
    const yearlyData = Array.from(yearTotals.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([year, ms]) => ({ year: String(year), hours: Number((ms / 3_600_000).toFixed(2)) }));

    const splitData = [
      { name: "Movies", hours: Number((moviesMs / 3_600_000).toFixed(2)) },
      { name: "Series & Episodes", hours: Number((seriesMs / 3_600_000).toFixed(2)) },
      { name: "Custom", hours: Number((customMs / 3_600_000).toFixed(2)) },
    ].filter((x) => x.hours > 0);

    const totalMoviesCompleted = items.filter((i) => i.kind === "movie" && i.status === "completed").length;
    const totalSeriesCompleted = items.filter((i) => i.kind === "series" && i.status === "completed").length;
    const totalEpisodesCompleted = episodes.filter((e) => e.status === "completed").length;
    const totalRewatches =
      items.reduce((acc, i) => acc + i.rewatchCount, 0) +
      episodes.reduce((acc, e) => acc + Math.max(0, e.watchCount - 1), 0);

    return {
      lifetimeMs,
      monthlyMs,
      yearlyMs,
      avgDailyMs,
      longestSession,
      mostWatchedMovie,
      mostWatchedSeries,
      mostWatchedGenre,
      mostActiveDayKey,
      mostActiveDayMs,
      totalMoviesCompleted,
      totalSeriesCompleted,
      totalEpisodesCompleted,
      totalRewatches,
      dailyData,
      monthlyData,
      yearlyData,
      splitData,
      genreData,
    };
  }, [items, episodes, sessions]);

  if (sessions.length === 0) {
    return (
      <div className="card">
        <EmptyState
          icon="chart"
          title="No entertainment analytics yet"
          body="Start watching movies or episodes to generate real daily, monthly, yearly, and genre analytics."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatTile label="Lifetime Hours" value={fmtEntHours(analytics.lifetimeMs)} sub={fmtEntDur(analytics.lifetimeMs)} />
        <StatTile label="Monthly Watch" value={fmtEntHours(analytics.monthlyMs)} />
        <StatTile label="Yearly Watch" value={fmtEntHours(analytics.yearlyMs)} />
        <StatTile label="Avg Active Day" value={fmtEntDur(analytics.avgDailyMs)} />
        <StatTile
          label="Longest Session"
          value={analytics.longestSession ? fmtEntDur(analytics.longestSession.durationMs) : "—"}
          sub={analytics.longestSession?.titleSnapshot}
        />
        <StatTile
          label="Most Watched Movie"
          value={analytics.mostWatchedMovie?.title ?? "—"}
          sub={analytics.mostWatchedMovie ? fmtEntDur(analytics.mostWatchedMovie.ms) : undefined}
        />
        <StatTile
          label="Most Watched Series"
          value={analytics.mostWatchedSeries?.title ?? "—"}
          sub={analytics.mostWatchedSeries ? fmtEntDur(analytics.mostWatchedSeries.ms) : undefined}
        />
        <StatTile label="Top Genre" value={analytics.mostWatchedGenre} />
        <StatTile
          label="Most Active Day"
          value={analytics.mostActiveDayKey ? fmtEntDate(new Date(`${analytics.mostActiveDayKey}T12:00:00`).getTime()) : "—"}
          sub={analytics.mostActiveDayMs > 0 ? fmtEntDur(analytics.mostActiveDayMs) : undefined}
        />
        <StatTile label="Movies Completed" value={analytics.totalMoviesCompleted} />
        <StatTile label="Episodes Completed" value={analytics.totalEpisodesCompleted} />
        <StatTile label="Series / Rewatches" value={`${analytics.totalSeriesCompleted} / ${analytics.totalRewatches}`} />
      </div>

      {/* Charts grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Daily watch time */}
        <div className="card p-4">
          <p className="tick-label mb-3">Daily Watch Time (Last 14 Days · Minutes)</p>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.dailyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="minutes" fill="rgb(var(--pine))" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Monthly watch time */}
        <div className="card p-4">
          <p className="tick-label mb-3">Monthly Watch Time (Hours)</p>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={analytics.monthlyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="hours"
                  stroke="rgb(var(--pine))"
                  fill="rgb(var(--pine) / 0.18)"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Yearly watch time */}
        <div className="card p-4">
          <p className="tick-label mb-3">Yearly Watch Time (Hours)</p>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.yearlyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" />
                <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="hours" fill="rgb(var(--study))" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Movies vs Series */}
        <div className="card p-4">
          <p className="tick-label mb-3">Movies vs Series vs Custom (Hours)</p>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={analytics.splitData}
                  dataKey="hours"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={48}
                  outerRadius={78}
                  paddingAngle={3}
                  label={(entry) => `${entry.name}: ${entry.hours}h`}
                >
                  {analytics.splitData.map((_, i) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Genre distribution */}
        {analytics.genreData.length > 0 && (
          <div className="card p-4 lg:col-span-2">
            <p className="tick-label mb-3">Genre Distribution (Hours)</p>
            <div className="h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.genreData} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="hours" fill="rgb(var(--other))" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
