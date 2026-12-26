import { useMemo, useState } from "react";
import { Segmented } from "../../components/ui";
import { Modal } from "./EntModal";
import { useEntertainment } from "../EntertainmentContext";
import type { EntertainmentWatchSession } from "../types";
import {
  entDayKey,
  fmtEntDate,
  fmtEntDur,
  getHeatmapLevel,
  parseDayKey,
  splitSessionAcrossLocalDays,
} from "../utils";

interface DayBucket {
  key: string;
  dateMs: number;
  totalMs: number;
  moviesCount: number;
  episodesCount: number;
  sessionCount: number;
  items: Array<{ title: string; subtitle?: string; ms: number; kind: EntertainmentWatchSession["sessionKind"] }>;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Distinct cinema/amber-teal palette using existing design tokens (no redesign)
const LEVEL_COLORS = [
  "bg-raise border-line/60",
  "bg-study/20 border-study/30",
  "bg-study/40 border-study/50",
  "bg-other/55 border-other/65",
  "bg-pine/75 border-pine/85",
  "bg-pine border-pine",
];

export function EntertainmentHeatmapView() {
  const { sessions, settings } = useEntertainment();
  const thresholds = settings.heatmapThresholds;

  const availableYears = useMemo(() => {
    const years = new Set<number>([new Date().getFullYear()]);
    for (const s of sessions) {
      years.add(new Date(s.startedAt).getFullYear());
      if (s.endedAt) years.add(new Date(s.endedAt).getFullYear());
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [sessions]);

  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(new Date().getMonth());
  const [mode, setMode] = useState<"year" | "month">("year");
  const [selectedDay, setSelectedDay] = useState<DayBucket | null>(null);

  // Build complete lifetime day map across midnight boundaries
  const dayMap = useMemo(() => {
    const map = new Map<string, DayBucket>();
    for (const s of sessions) {
      const slices = splitSessionAcrossLocalDays(s);
      for (const [key, ms] of slices.entries()) {
        if (ms <= 0) continue;
        let bucket = map.get(key);
        if (!bucket) {
          bucket = {
            key,
            dateMs: parseDayKey(key).getTime(),
            totalMs: 0,
            moviesCount: 0,
            episodesCount: 0,
            sessionCount: 0,
            items: [],
          };
          map.set(key, bucket);
        }
        bucket.totalMs += ms;
        bucket.sessionCount += 1;
        if (s.sessionKind === "movie") bucket.moviesCount += 1;
        if (s.sessionKind === "episode") bucket.episodesCount += 1;
        bucket.items.push({
          title: s.titleSnapshot,
          subtitle: s.subtitleSnapshot,
          ms,
          kind: s.sessionKind,
        });
      }
    }
    return map;
  }, [sessions]);

  // Year weeks grid (GitHub contribution style)
  const yearGrid = useMemo(() => {
    const jan1 = new Date(selectedYear, 0, 1);
    const dec31 = new Date(selectedYear, 11, 31);
    const start = new Date(jan1);
    start.setDate(start.getDate() - start.getDay()); // align to Sunday

    const weeks: Array<Array<{ key: string; date: Date; inYear: boolean; bucket: DayBucket | undefined }>> = [];
    const cursor = new Date(start);
    while (cursor <= dec31 || cursor.getDay() !== 0) {
      const week = [];
      for (let d = 0; d < 7; d++) {
        const dt = new Date(cursor);
        const key = entDayKey(dt.getTime());
        week.push({
          key,
          date: dt,
          inYear: dt.getFullYear() === selectedYear,
          bucket: dayMap.get(key),
        });
        cursor.setDate(cursor.getDate() + 1);
      }
      weeks.push(week);
      if (weeks.length > 55) break;
    }
    return weeks;
  }, [selectedYear, dayMap]);

  const yearSummary = useMemo(() => {
    let totalMs = 0;
    let activeDays = 0;
    let totalSessions = 0;
    let bestDay: DayBucket | null = null;
    for (const [key, b] of dayMap.entries()) {
      if (!key.startsWith(`${selectedYear}-`)) continue;
      totalMs += b.totalMs;
      activeDays += 1;
      totalSessions += b.sessionCount;
      if (!bestDay || b.totalMs > bestDay.totalMs) bestDay = b;
    }
    return { totalMs, activeDays, totalSessions, bestDay };
  }, [dayMap, selectedYear]);

  // Monthly calendar cells
  const monthCells = useMemo(() => {
    const first = new Date(selectedYear, selectedMonth, 1);
    const last = new Date(selectedYear, selectedMonth + 1, 0);
    const leadingBlanks = first.getDay();
    const cells: Array<{ dayNum: number; key: string; bucket?: DayBucket } | null> = [];
    for (let i = 0; i < leadingBlanks; i++) cells.push(null);
    for (let d = 1; d <= last.getDate(); d++) {
      const dt = new Date(selectedYear, selectedMonth, d);
      const key = entDayKey(dt.getTime());
      cells.push({ dayNum: d, key, bucket: dayMap.get(key) });
    }
    return cells;
  }, [selectedYear, selectedMonth, dayMap]);

  return (
    <div className="space-y-5">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <select
            className="input h-10 w-auto font-mono font-bold"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            aria-label="Select year"
          >
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn-outline h-10 px-3 text-[13px]"
            onClick={() => setSelectedYear((y) => y - 1)}
            aria-label="Previous year"
          >
            ← {selectedYear - 1}
          </button>
          {selectedYear < new Date().getFullYear() && (
            <button
              type="button"
              className="btn-outline h-10 px-3 text-[13px]"
              onClick={() => setSelectedYear((y) => y + 1)}
              aria-label="Next year"
            >
              {selectedYear + 1} →
            </button>
          )}
        </div>

        <div className="w-[220px]">
          <Segmented<"year" | "month">
            size="sm"
            ariaLabel="Heatmap view mode"
            value={mode}
            onChange={setMode}
            options={[
              { value: "year", label: "Yearly Grid" },
              { value: "month", label: "Monthly" },
            ]}
          />
        </div>
      </div>

      {/* Yearly stats strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card p-3.5">
          <p className="tick-label">{selectedYear} Watch Time</p>
          <p className="mt-1 font-mono font-extrabold text-[20px] text-pine tabular">
            {fmtEntDur(yearSummary.totalMs)}
          </p>
        </div>
        <div className="card p-3.5">
          <p className="tick-label">Active Days</p>
          <p className="mt-1 font-mono font-extrabold text-[20px] tabular">{yearSummary.activeDays}</p>
        </div>
        <div className="card p-3.5">
          <p className="tick-label">Sessions</p>
          <p className="mt-1 font-mono font-extrabold text-[20px] tabular">{yearSummary.totalSessions}</p>
        </div>
        <div className="card p-3.5">
          <p className="tick-label">Peak Day</p>
          <p className="mt-1 font-mono font-extrabold text-[16px] tabular truncate">
            {yearSummary.bestDay ? fmtEntDur(yearSummary.bestDay.totalMs) : "—"}
          </p>
          {yearSummary.bestDay && (
            <p className="text-[11px] text-mut">{fmtEntDate(yearSummary.bestDay.dateMs)}</p>
          )}
        </div>
      </div>

      {mode === "year" ? (
        <div className="card p-5 space-y-4 overflow-x-auto">
          <div className="flex items-center justify-between gap-2 min-w-[680px]">
            <h2 className="font-display font-bold text-[16px]">
              Entertainment Contribution Heatmap · {selectedYear}
            </h2>
            <div className="flex items-center gap-1.5 text-[11px] text-mut">
              <span>Less</span>
              {LEVEL_COLORS.map((c, idx) => (
                <span key={idx} className={`h-3 w-3 rounded-[3px] border ${c}`} />
              ))}
              <span>More</span>
            </div>
          </div>

          <div className="min-w-[680px]">
            <div className="grid grid-flow-col gap-[3px] w-fit">
              <div className="grid grid-rows-7 gap-[3px] pr-2 text-[10px] text-mut font-mono items-center">
                <span></span>
                <span>Mon</span>
                <span></span>
                <span>Wed</span>
                <span></span>
                <span>Fri</span>
                <span></span>
              </div>
              {yearGrid.map((week, wi) => (
                <div key={wi} className="grid grid-rows-7 gap-[3px]">
                  {week.map((cell) => {
                    if (!cell.inYear) {
                      return <span key={cell.key} className="h-[13px] w-[13px]" />;
                    }
                    const ms = cell.bucket?.totalMs ?? 0;
                    const level = getHeatmapLevel(ms, thresholds);
                    const tip = `${fmtEntDate(cell.date.getTime())}: ${ms > 0 ? fmtEntDur(ms) : "No activity"}`;
                    return (
                      <button
                        key={cell.key}
                        type="button"
                        title={tip}
                        aria-label={tip}
                        onClick={() => {
                          setSelectedDay(
                            cell.bucket ?? {
                              key: cell.key,
                              dateMs: cell.date.getTime(),
                              totalMs: 0,
                              moviesCount: 0,
                              episodesCount: 0,
                              sessionCount: 0,
                              items: [],
                            },
                          );
                        }}
                        className={`h-[13px] w-[13px] rounded-[3px] border transition-transform hover:scale-125 ${LEVEL_COLORS[level]}`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-mut pt-1 border-t border-line">
            <span>L0: 0m</span>
            <span>L1: 1–{thresholds.level1MaxMin}m</span>
            <span>L2: {thresholds.level1MaxMin + 1}–{thresholds.level2MaxMin}m</span>
            <span>L3: {thresholds.level2MaxMin + 1}–{thresholds.level3MaxMin}m</span>
            <span>L4: {thresholds.level3MaxMin + 1}–{thresholds.level4MaxMin}m</span>
            <span>L5: &gt;{thresholds.level4MaxMin}m</span>
          </div>

          {/* Monthly quick bar breakdown */}
          <div className="pt-3 border-t border-line grid grid-cols-6 sm:grid-cols-12 gap-2">
            {MONTH_SHORT.map((mName, mIdx) => {
              const prefix = `${selectedYear}-${String(mIdx + 1).padStart(2, "0")}-`;
              let ms = 0;
              for (const [k, b] of dayMap.entries()) {
                if (k.startsWith(prefix)) ms += b.totalMs;
              }
              return (
                <button
                  key={mName}
                  type="button"
                  onClick={() => {
                    setSelectedMonth(mIdx);
                    setMode("month");
                  }}
                  className="rounded-lg border border-line bg-raise/40 p-2 text-center hover:border-pine/50 transition-colors"
                >
                  <p className="text-[10.5px] font-bold text-mut">{mName}</p>
                  <p className="mt-1 font-mono text-[11px] font-bold tabular text-ink">
                    {ms > 0 ? `${(ms / 3_600_000).toFixed(1)}h` : "0"}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              className="btn-outline h-9 px-3 text-[13px]"
              onClick={() => {
                if (selectedMonth === 0) {
                  setSelectedMonth(11);
                  setSelectedYear((y) => y - 1);
                } else {
                  setSelectedMonth((m) => m - 1);
                }
              }}
            >
              ← Prev
            </button>
            <h2 className="font-display font-bold text-[18px]">
              {MONTH_NAMES[selectedMonth]} {selectedYear}
            </h2>
            <button
              type="button"
              className="btn-outline h-9 px-3 text-[13px]"
              onClick={() => {
                if (selectedMonth === 11) {
                  setSelectedMonth(0);
                  setSelectedYear((y) => y + 1);
                } else {
                  setSelectedMonth((m) => m + 1);
                }
              }}
            >
              Next →
            </button>
          </div>

          <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-bold text-mut">
            {DAY_SHORT.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-2">
            {monthCells.map((cell, i) => {
              if (!cell) return <span key={`blank-${i}`} />;
              const ms = cell.bucket?.totalMs ?? 0;
              const level = getHeatmapLevel(ms, thresholds);
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() =>
                    setSelectedDay(
                      cell.bucket ?? {
                        key: cell.key,
                        dateMs: parseDayKey(cell.key).getTime(),
                        totalMs: 0,
                        moviesCount: 0,
                        episodesCount: 0,
                        sessionCount: 0,
                        items: [],
                      },
                    )
                  }
                  className={`min-h-[68px] rounded-lg border p-2 flex flex-col justify-between text-left transition-transform hover:scale-[1.03] ${LEVEL_COLORS[level]}`}
                >
                  <span className={`font-mono text-[12px] font-bold ${level >= 4 ? "text-bg dark:text-[#08130f]" : "text-ink"}`}>
                    {cell.dayNum}
                  </span>
                  {ms > 0 && (
                    <span className={`font-mono text-[10.5px] font-bold tabular ${level >= 4 ? "text-bg/90 dark:text-[#08130f]/90" : "text-ink/80"}`}>
                      {fmtEntDur(ms)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Day breakdown modal */}
      <Modal
        open={Boolean(selectedDay)}
        onClose={() => setSelectedDay(null)}
        title={selectedDay ? fmtEntDate(selectedDay.dateMs) : "Day Details"}
      >
        {selectedDay && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-lg border border-line bg-raise/40 p-2.5">
                <p className="tick-label">Total</p>
                <p className="font-mono font-extrabold text-[15px] text-pine mt-1">{fmtEntDur(selectedDay.totalMs)}</p>
              </div>
              <div className="rounded-lg border border-line bg-raise/40 p-2.5">
                <p className="tick-label">Movies</p>
                <p className="font-mono font-extrabold text-[15px] mt-1">{selectedDay.moviesCount}</p>
              </div>
              <div className="rounded-lg border border-line bg-raise/40 p-2.5">
                <p className="tick-label">Episodes</p>
                <p className="font-mono font-extrabold text-[15px] mt-1">{selectedDay.episodesCount}</p>
              </div>
            </div>

            {selectedDay.items.length === 0 ? (
              <p className="text-[13px] text-mut text-center py-4">No entertainment activity recorded on this day.</p>
            ) : (
              <div className="divide-y divide-line rounded-lg border border-line overflow-hidden">
                {selectedDay.items.map((it, idx) => (
                  <div key={idx} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-bold truncate">{it.title}</p>
                      {it.subtitle && <p className="text-[11.5px] text-mut truncate">{it.subtitle}</p>}
                    </div>
                    <span className="font-mono text-[13px] font-bold text-pine tabular shrink-0">
                      {fmtEntDur(it.ms)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
