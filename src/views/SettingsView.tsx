import { useRef, useState, useEffect } from "react";
import { useApp, useExporters } from "../state/AppContext";
import { Btn, Confirm, I, Modal, Segmented, type IconName } from "../components/ui";
import { CloudAccountPanel } from "../components/CloudAccount";
import { isAudioSupported, playTestSound } from "../lib/sound";
import { fmtDate, fmtDur, parseBackup, type BackupPayload } from "../lib/core";
import {
  DAY_LABELS,
  HOUR_MS,
  activeDaysPerWeek,
  fmtGoalDuration,
  suggestedWeeklyTarget,
} from "../lib/goals";
import { POMODORO_PRESETS, configFromPreset, presetForConfig } from "../lib/pomodoro";
import { MAX_PLANTS, type GardenQuality, type TimeMode } from "../lib/garden";

type Strategy = "merge" | "replace";

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function countPlants(raw: unknown): number | null {
  if (!raw || typeof raw !== "object") return null;
  const plants = (raw as { plants?: unknown }).plants;
  return Array.isArray(plants) ? plants.length : null;
}

function HoursField({
  id,
  label,
  ms,
  minHours,
  maxHours,
  step = 0.5,
  onCommit,
  hint,
  disabled = false,
}: {
  id: string;
  label: string;
  ms: number;
  minHours: number;
  maxHours: number;
  step?: number;
  onCommit: (nextMs: number) => void;
  hint?: string;
  disabled?: boolean;
}) {
  const hours = Math.round((ms / HOUR_MS) * 100) / 100;
  const [val, setVal] = useState(String(hours));
  useEffect(() => {
    setVal(String(hours));
  }, [hours]);
  const commit = () => {
    if (disabled) {
      setVal(String(hours));
      return;
    }
    const parsed = Number(val);
    const clamped = Math.min(
      maxHours,
      Math.max(minHours, Number.isFinite(parsed) && val.trim() !== "" ? parsed : hours),
    );
    const rounded = Math.round(clamped * 100) / 100;
    setVal(String(rounded));
    if (Math.round(rounded * HOUR_MS) !== ms) onCommit(Math.round(rounded * HOUR_MS));
  };
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={minHours}
        max={maxHours}
        step={step}
        disabled={disabled}
        className="input font-mono font-bold disabled:opacity-55 disabled:cursor-not-allowed"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      {hint && <p className="mt-1 text-[11px] text-mut leading-snug">{hint}</p>}
    </div>
  );
}

function Row({
  icon,
  title,
  desc,
  children,
}: {
  icon: IconName;
  title: string;
  desc: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap sm:flex-nowrap items-center gap-3.5 py-3.5 first:pt-0 last:pb-0">
      <span className="h-10 w-10 rounded-lg bg-raise text-mut grid place-items-center shrink-0">
        <I n={icon} className="h-[18px] w-[18px]" />
      </span>
      <div className="flex-1 min-w-[160px]">
        <p className="font-semibold text-[14px] leading-tight">{title}</p>
        <p className="text-[12.5px] text-mut mt-0.5 leading-snug">{desc}</p>
      </div>
      <div className="shrink-0 w-full sm:w-auto flex justify-end">{children}</div>
    </div>
  );
}

export function SettingsView() {
  const app = useApp();
  const { exportJSON, exportCSV } = useExporters();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ name: string; payload: BackupPayload } | null>(null);
  const [strategy, setStrategy] = useState<Strategy>("merge");
  const [confirmClear, setConfirmClear] = useState(false);
  const [importing, setImporting] = useState(false);
  const goalLock = app.goalLock;
  const lockKeeper = goalLock.keepers[0];

  const onFile = async (f: File | undefined | null) => {
    if (!f) return;
    try {
      const text = await f.text();
      const payload = parseBackup(text);
      setStrategy("merge");
      setPending({ name: f.name, payload });
    } catch (err) {
      app.toast("error", err instanceof Error ? err.message : "Couldn't read that file.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const runImport = async () => {
    if (!pending) return;
    setImporting(true);
    try {
      const res = await app.importData(pending.payload, strategy);
      app.toast(
        "success",
        `Imported ${res.added} session${res.added === 1 ? "" : "s"} · ${res.skipped} duplicate${res.skipped === 1 ? "" : "s"} skipped · ${res.catsAdded} categor${res.catsAdded === 1 ? "y" : "ies"} added${res.tasksAdded ? ` · ${res.tasksAdded} task${res.tasksAdded === 1 ? "" : "s"}` : ""}.`,
      );
      setPending(null);
    } catch {
      app.toast("error", "Import failed — the file may be corrupted.");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5 max-w-2xl">
      <header>
        <h1 className="font-display font-bold text-[22px] tracking-tight leading-none">Settings</h1>
        <p className="text-[13px] text-mut mt-1.5">Preferences, defaults and your data.</p>
      </header>

      {/* appearance */}
      <section className="card p-5" aria-label="Appearance">
        <h2 className="font-display font-bold text-[16px] tracking-tight mb-4">Appearance</h2>
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-3.5">
          <span className="h-10 w-10 rounded-lg bg-raise text-mut grid place-items-center shrink-0">
            <I n={app.settings.theme === "dark" ? "moon" : app.settings.theme === "light" ? "sun" : "monitor"} className="h-[18px] w-[18px]" />
          </span>
          <div className="flex-1 min-w-[160px]">
            <p className="font-semibold text-[14px] leading-tight">Theme</p>
            <p className="text-[12.5px] text-mut mt-0.5">Light, dark, or follow your system.</p>
          </div>
          <div className="w-full sm:w-[240px]">
            <Segmented
              size="sm"
              ariaLabel="Theme"
              value={app.settings.theme}
              onChange={(v) => app.updateSettings({ theme: v })}
              options={[
                { value: "light", label: "Light", icon: "sun" },
                { value: "system", label: "Auto", icon: "monitor" },
                { value: "dark", label: "Dark", icon: "moon" },
              ]}
            />
          </div>
        </div>
      </section>

      {/* account & sync */}
      <AccountSection />

      {/* defaults */}
      <section className="card p-5" aria-label="Defaults">
        <h2 className="font-display font-bold text-[16px] tracking-tight mb-2">Defaults for new sessions</h2>
        <div className="divide-y divide-line">
          <Row icon="book" title="Default mode" desc="Preselected when you open the timer.">
            <div className="w-full sm:w-[190px]">
              <Segmented
                size="sm"
                ariaLabel="Default mode"
                value={app.settings.defaultMode}
                onChange={(v) => app.updateSettings({ defaultMode: v })}
                options={[
                  { value: "study", label: "Study" },
                  { value: "other", label: "Other" },
                ]}
              />
            </div>
          </Row>
          <Row icon="timer" title="Default timer" desc="Stopwatch counts up, countdown ends on its own.">
            <div className="w-full sm:w-[230px]">
              <Segmented
                size="sm"
                ariaLabel="Default timer type"
                value={app.settings.defaultTimerType}
                onChange={(v) => app.updateSettings({ defaultTimerType: v })}
                options={[
                  { value: "stopwatch", label: "Stopwatch", icon: "timer" },
                  { value: "countdown", label: "Countdown", icon: "hourglass" },
                ]}
              />
            </div>
          </Row>
        </div>
      </section>

      {/* sound */}
      <section className="card p-5" aria-label="Sound">
        <h2 className="font-display font-bold text-[16px] tracking-tight mb-2">Sound</h2>
        <div className="divide-y divide-line">
          <Row
            icon="bell"
            title="Completion sound"
            desc="Play a chime when a countdown or Pomodoro phase finishes. It is scheduled on the audio clock, so it still fires while the tab is in the background unless the browser or device mutes or suspends audio."
          >
            <div className="flex items-center gap-3">
              <Btn
                size="sm"
                variant="soft"
                icon="play"
                onClick={() => playTestSound()}
                disabled={!isAudioSupported()}
              >
                Test sound
              </Btn>
              <input
                type="checkbox"
                className="h-4 w-4 accent-[rgb(var(--pine))]"
                aria-label="Play a chime when a countdown or Pomodoro phase finishes"
                checked={app.settings.timerSound}
                onChange={(e) => app.updateSettings({ timerSound: e.target.checked })}
              />
            </div>
          </Row>
        </div>
        {!isAudioSupported() && (
          <p className="mt-3 text-[11.5px] text-mut leading-snug">
            This browser doesn&rsquo;t support Web Audio, so completion sounds are unavailable.
          </p>
        )}
      </section>

      {/* goal & recovery */}
      <section className="card p-5" aria-label="Goal and recovery">
        <div className="flex items-start justify-between gap-3 mb-1">
          <h2 className="font-display font-bold text-[16px] tracking-tight">Goal &amp; recovery</h2>
          <span className="chip-off pointer-events-none">single source of truth</span>
        </div>
        <p className="text-[12.5px] text-mut mb-4 leading-snug">
          Your daily requirement is recalculated from the weekly target and the active days left in the week. A missed
          day can be recovered by later surplus within the grace window.
        </p>

        {goalLock.locked && lockKeeper && (
          <div className="mb-4 rounded-xl border border-study/35 bg-study/8 p-3.5 flex items-start gap-3" role="status">
            <span className="h-9 w-9 rounded-lg bg-study/15 text-study grid place-items-center shrink-0">
              <I n="lock" className="h-[18px] w-[18px]" />
            </span>
            <div className="min-w-0">
              <p className="font-bold text-[13.5px] leading-tight">Goal hours are locked until your plant grows</p>
              <p className="text-[12.5px] text-mut mt-1 leading-snug">
                <strong className="text-ink">{lockKeeper.name}</strong> ({lockKeeper.species.name}) is still growing —{" "}
                {lockKeeper.remainingMonths} virtual month{lockKeeper.remainingMonths === 1 ? "" : "s"} to maturity.
                Daily &amp; weekly hours, active days, recovery and grace settings can&rsquo;t be changed until then.
              </p>
              {goalLock.keepers.length > 1 && (
                <p className="text-[11.5px] text-mut mt-1.5 leading-snug">
                  Also holding the lock:{" "}
                  {goalLock.keepers
                    .slice(1)
                    .map((k) => `${k.name} (${k.remainingMonths} mo)`)
                    .join(", ")}
                  .
                </p>
              )}
            </div>
          </div>
        )}

        <div className="grid sm:grid-cols-2 gap-4">
          <HoursField
            id="goal-daily"
            label="Daily target (hours)"
            ms={app.goalConfig.dailyTargetMs}
            minHours={0.5}
            maxHours={24}
            disabled={goalLock.locked}
            onCommit={(v) => app.updateGoalConfig({ dailyTargetMs: v })}
            hint={`Default ${fmtGoalDuration(app.goalConfig.dailyTargetMs)} per active day.`}
          />
          <HoursField
            id="goal-weekly"
            label="Weekly target (hours)"
            ms={app.goalConfig.weeklyTargetMs}
            minHours={0.5}
            maxHours={168}
            disabled={goalLock.locked}
            onCommit={(v) => app.updateGoalConfig({ weeklyTargetMs: v })}
            hint={`${activeDaysPerWeek(app.goalConfig)} active days × daily = ${fmtGoalDuration(
              suggestedWeeklyTarget(app.goalConfig),
            )}.`}
          />
        </div>

        <div className="mt-4">
          <span className="label">Active study days</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Active study days">
            {DAY_ORDER.map((d) => {
              const on = app.goalConfig.activeDays.includes(d);
              const onlyOne = on && app.goalConfig.activeDays.length <= 1;
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  disabled={onlyOne || goalLock.locked}
                  title={
                    goalLock.locked
                      ? `Locked until ${lockKeeper?.name ?? "your plant"} matures`
                      : onlyOne
                        ? "At least one active day is required"
                        : on
                          ? `${DAY_LABELS[d]} is an active day`
                          : `${DAY_LABELS[d]} is a rest day`
                  }
                  onClick={() => {
                    const next = on
                      ? app.goalConfig.activeDays.filter((x) => x !== d)
                      : [...app.goalConfig.activeDays, d];
                    app.updateGoalConfig({ activeDays: next });
                  }}
                  className={`h-9 min-w-[52px] px-3 rounded-lg text-[12.5px] font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    on ? "bg-pine text-bg dark:text-[#08130f]" : "bg-raise text-mut hover:text-ink"
                  }`}
                >
                  {DAY_LABELS[d]}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11.5px] text-mut leading-snug">
            Rest days are neutral: they never break your streak, never grow the garden and never create a recovery
            deficit.
          </p>
        </div>

        <div className="mt-4 pt-4 border-t border-line space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-[14px] leading-tight">Recovery system</p>
              <p className="text-[12px] text-mut mt-0.5 leading-snug">
                When on, a missed day freezes your streak and pauses garden growth while later surplus can recover it.
                When off, the streak resets on the first missed past day.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 shrink-0 cursor-pointer select-none">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[rgb(var(--pine))] disabled:opacity-50"
                checked={app.goalConfig.recoveryEnabled}
                disabled={goalLock.locked}
                onChange={(e) => app.updateGoalConfig({ recoveryEnabled: e.target.checked })}
              />
              <span className="text-[12.5px] font-semibold">{app.goalConfig.recoveryEnabled ? "Enabled" : "Disabled"}</span>
            </label>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="goal-grace" className="label">
                Grace window (days)
              </label>
              <input
                id="goal-grace"
                type="number"
                min={1}
                max={14}
                step={1}
                className="input font-mono font-bold disabled:opacity-55 disabled:cursor-not-allowed"
                value={app.goalConfig.graceDays}
                disabled={!app.goalConfig.recoveryEnabled || goalLock.locked}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value));
                  if (Number.isFinite(n) && n >= 1 && n <= 14) app.updateGoalConfig({ graceDays: n });
                }}
              />
              <p className="mt-1 text-[11px] text-mut">
                A missed day stays recoverable through day {app.goalConfig.graceDays} after it. Default 7.
              </p>
            </div>
            <HoursField
              id="goal-cap"
              label="Recovery soft cap (hours / day)"
              ms={app.goalConfig.maxRecoveryPerDayMs}
              minHours={1}
              maxHours={24}
              disabled={goalLock.locked}
              onCommit={(v) => app.updateGoalConfig({ maxRecoveryPerDayMs: v })}
              hint="Warns when the adjusted daily requirement exceeds this cap. It never silently changes your target."
            />
          </div>

          <div className="rounded-xl border border-line bg-raise/40 p-3.5 flex flex-wrap items-center gap-x-5 gap-y-2">
            <div>
              <p className="tick-label">Recovered days</p>
              <p className="mt-1 font-mono font-bold text-[15px] tabular">
                {app.goalTimeline.days.filter((d) => d.status === "recovered").length}
              </p>
            </div>
            <div>
              <p className="tick-label">Complete days</p>
              <p className="mt-1 font-mono font-bold text-[15px] tabular">{app.goalTimeline.creditsEarned}</p>
            </div>
            <div>
              <p className="tick-label">Current streak</p>
              <p className="mt-1 font-mono font-bold text-[15px] tabular">
                {app.goalTimeline.streak.current} day{app.goalTimeline.streak.current === 1 ? "" : "s"}
                {app.goalTimeline.streak.frozen ? " · frozen" : ""}
              </p>
            </div>
            <div>
              <p className="tick-label">Longest streak</p>
              <p className="mt-1 font-mono font-bold text-[15px] tabular">
                {Math.max(app.goalTimeline.streak.longest, app.streakRecord?.longest ?? 0)} days
              </p>
            </div>
            {!app.goalTimeline.week.attainable && (
              <p className="w-full text-[12px] font-semibold text-danger flex items-start gap-1.5">
                <I n="alert" className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  {app.goalTimeline.week.statusLabel}. Weekly goal: {fmtGoalDuration(app.goalTimeline.week.targetMs)} ·
                  Remaining: {fmtGoalDuration(app.goalTimeline.week.remainingMs)} · Max achievable:{" "}
                  {fmtGoalDuration(app.goalTimeline.week.remainingAchievableMs)} (
                  {fmtGoalDuration(app.goalTimeline.week.dailyCapMs)}/day cap). Adjust weekly goal or extend the
                  deadline.
                </span>
              </p>
            )}
            {app.goalTimeline.week.attainable && app.goalTimeline.warning && (
              <p className="w-full text-[12px] font-semibold text-study flex items-start gap-1.5">
                <I n="alert" className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  {app.goalTimeline.warning.title} — {app.goalTimeline.warning.body}
                </span>
              </p>
            )}
          </div>
        </div>
      </section>

      {/* pomodoro */}
      <section className="card p-5" aria-label="Pomodoro preferences">
        <h2 className="font-display font-bold text-[16px] tracking-tight mb-1">Pomodoro</h2>
        <p className="text-[12.5px] text-mut mb-4 leading-snug">
          Pick a preset here, or fine-tune custom durations and cycles on the Timer page.
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4" role="group" aria-label="Default Pomodoro preset">
          {POMODORO_PRESETS.map((p) => {
            const on = presetForConfig(app.pomodoroConfig) === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={on}
                onClick={() => app.updatePomodoroConfig(configFromPreset(p, app.pomodoroConfig))}
                className={`rounded-xl border p-3 text-left transition-all active:scale-[0.98] ${
                  on ? "border-study/60 bg-study/8 shadow-sm" : "border-line bg-surface hover:border-mut/50"
                }`}
              >
                <span className="block font-bold text-[13px] leading-none">{p.label}</span>
                <span className="block text-[11px] text-mut mt-1 leading-snug">{p.description}</span>
              </button>
            );
          })}
          <div
            className={`rounded-xl border p-3 ${
              presetForConfig(app.pomodoroConfig) === "custom"
                ? "border-study/60 bg-study/8 shadow-sm"
                : "border-line bg-surface/60"
            }`}
          >
            <span className="block font-bold text-[13px] leading-none">Custom</span>
            <span className="block text-[11px] text-mut mt-1 leading-snug">
              {fmtDur(app.pomodoroConfig.focusMs)} / {fmtDur(app.pomodoroConfig.shortBreakMs)} ·{" "}
              {app.pomodoroConfig.cyclesBeforeLong} cycles
            </span>
          </div>
        </div>
        <div className="divide-y divide-line">
          <Row icon="hourglass" title="Auto-transition" desc="Start the next focus or break phase automatically when one finishes.">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[rgb(var(--pine))]"
              aria-label="Auto-transition between Pomodoro phases"
              checked={app.pomodoroConfig.autoStart}
              onChange={(e) => app.updatePomodoroConfig({ autoStart: e.target.checked })}
            />
          </Row>
          <Row icon="bell" title="Chime" desc="Play a soft chime when a Pomodoro phase ends. Also needs Completion sound on above.">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[rgb(var(--pine))]"
              aria-label="Play a chime at phase end"
              checked={app.pomodoroConfig.sound}
              onChange={(e) => app.updatePomodoroConfig({ sound: e.target.checked })}
            />
          </Row>
          <Row icon="bell" title="Browser notifications" desc="Show a notification at phase end. Asks for permission the first time.">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[rgb(var(--pine))]"
              aria-label="Browser notifications at phase end"
              checked={app.pomodoroConfig.notifications}
              onChange={(e) => app.updatePomodoroConfig({ notifications: e.target.checked })}
            />
          </Row>
        </div>
      </section>

      {/* garden */}
      <section className="card p-5" aria-label="Garden preferences">
        <h2 className="font-display font-bold text-[16px] tracking-tight mb-1">Garden</h2>
        <p className="text-[12.5px] text-mut mb-4 leading-snug">
          {app.garden.plants.length} plant{app.garden.plants.length === 1 ? "" : "s"} of {MAX_PLANTS} ·{" "}
          {app.garden.creditsApplied} growth credit{app.garden.creditsApplied === 1 ? "" : "s"} applied. Progress is
          permanent and never decreases.
        </p>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="garden-time" className="label">
              Time of day
            </label>
            <select
              id="garden-time"
              className="input"
              value={app.garden.settings.timeMode}
              onChange={(e) => app.updateGardenSettings({ timeMode: e.target.value as TimeMode })}
            >
              <option value="auto">Auto — follows your local clock</option>
              <option value="sunrise">Sunrise</option>
              <option value="day">Day</option>
              <option value="sunset">Sunset</option>
              <option value="night">Night</option>
            </select>
          </div>
          <div>
            <label htmlFor="garden-quality" className="label">
              Render quality
            </label>
            <select
              id="garden-quality"
              className="input"
              value={app.garden.settings.quality}
              onChange={(e) => app.updateGardenSettings({ quality: e.target.value as GardenQuality })}
            >
              <option value="auto">Auto — adapts to your device</option>
              <option value="high">High — extra detail &amp; sharpest canvas</option>
              <option value="medium">Medium — balanced</option>
              <option value="low">Low — lightest, best for older phones</option>
            </select>
          </div>
        </div>
        <div className="mt-4 pt-4 border-t border-line">
          <Row icon="leaf" title="Expanded plot" desc="Double the garden field from an 18×18 to a 28×28 world-unit plot.">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[rgb(var(--pine))]"
              aria-label="Expand garden plot"
              checked={app.garden.settings.expanded}
              onChange={(e) => app.updateGardenSettings({ expanded: e.target.checked })}
            />
          </Row>
        </div>
      </section>

      {/* data */}
      <section className="card p-5" aria-label="Data">
        <h2 className="font-display font-bold text-[16px] tracking-tight mb-2">Data</h2>
        <div className="divide-y divide-line">
          <Row icon="download" title="Export backup (JSON)" desc="Everything — sessions, tasks, garden, goals, Pomodoro settings and history — in one portable file.">
            <Btn size="sm" variant="soft" icon="download" onClick={exportJSON}>
              Export
            </Btn>
          </Row>
          <Row icon="chart" title="Export history (CSV)" desc={`${app.sessions.length} session${app.sessions.length === 1 ? "" : "s"} as a spreadsheet-friendly table.`}>
            <Btn size="sm" variant="soft" icon="download" onClick={exportCSV} disabled={app.sessions.length === 0}>
              Export
            </Btn>
          </Row>
          <Row icon="upload" title="Import backup" desc="Restore or merge a JSON backup. Merge never duplicates sessions and keeps the most garden progress.">
            <>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                aria-label="Choose a backup file"
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
              <Btn size="sm" variant="soft" icon="upload" onClick={() => fileRef.current?.click()}>
                Import
              </Btn>
            </>
          </Row>
        </div>
        <p className="mt-3 text-[12px] text-mut flex items-start gap-2 leading-relaxed">
          <I n="database" className="h-4 w-4 shrink-0 mt-0.5" />
          All data lives offline-first in your browser&rsquo;s IndexedDB (v2) on this device — sessions, tasks, garden
          progress, goal config and Pomodoro logs. Nothing is uploaded unless you configure cloud sync, and everything
          survives refreshes, restarts and schema upgrades without resetting.
        </p>
      </section>

      {/* danger */}
      <section className="card p-5 border-danger/35" aria-label="Danger zone">
        <h2 className="font-display font-bold text-[16px] tracking-tight mb-2 text-danger">Danger zone</h2>
        <Row icon="trash" title="Clear all data" desc="Deletes every session, task, plant and custom category, and resets goals and Pomodoro settings. Export first if you care.">
          <Btn size="sm" variant="dangersoft" icon="trash" onClick={() => setConfirmClear(true)}>
            Clear all
          </Btn>
        </Row>
      </section>

      {/* about */}
      <section className="card p-5" aria-label="About">
        <div className="flex items-center gap-3">
          <span className="h-10 w-10 rounded-lg bg-pine/12 text-pine grid place-items-center shrink-0">
            <I n="timer" className="h-5 w-5" />
          </span>
          <div>
            <p className="font-display font-bold text-[15px] leading-tight">
              MyTimer <span className="font-mono text-[11px] text-mut font-semibold ml-1">v2.0 · study platform · offline</span>
            </p>
            <p className="text-[12.5px] text-mut mt-0.5 leading-snug">
              Works fully offline — install it to your home screen from the browser menu for an app-like experience.
            </p>
          </div>
        </div>
      </section>

      {/* import modal */}
      <Modal
        open={pending !== null}
        onClose={() => (importing ? null : setPending(null))}
        title="Import backup"
        footer={
          <>
            <Btn variant="ghost" onClick={() => setPending(null)} disabled={importing}>
              Cancel
            </Btn>
            <Btn
              variant={strategy === "replace" ? "danger" : "primary"}
              icon="upload"
              disabled={importing}
              onClick={() => void runImport()}
            >
              {strategy === "replace" ? "Replace everything" : `Merge ${pending?.payload.sessions.length ?? 0} sessions`}
            </Btn>
          </>
        }
      >
        {pending && (
          <div className="space-y-4">
            <div className="rounded-lg border border-line bg-raise/50 px-4 py-3">
              <p className="font-mono text-[12.5px] font-bold truncate">{pending.name}</p>
              <p className="text-[12.5px] text-mut mt-1">
                Contains <strong className="text-ink">{pending.payload.sessions.length}</strong> session
                {pending.payload.sessions.length === 1 ? "" : "s"} and{" "}
                <strong className="text-ink">{pending.payload.categories.length}</strong> categor
                {pending.payload.categories.length === 1 ? "y" : "ies"}
                {pending.payload.tasks && pending.payload.tasks.length > 0 && (
                  <>
                    {" "}
                    · <strong className="text-ink">{pending.payload.tasks.length}</strong> task
                    {pending.payload.tasks.length === 1 ? "" : "s"}
                  </>
                )}
                {countPlants(pending.payload.garden) != null && (
                  <>
                    {" "}
                    · <strong className="text-ink">{countPlants(pending.payload.garden)}</strong> garden plant
                    {countPlants(pending.payload.garden) === 1 ? "" : "s"}
                  </>
                )}
                {pending.payload.exportedAt && <> · exported {fmtDate(new Date(pending.payload.exportedAt).getTime())}</>}.
              </p>
            </div>
            <fieldset>
              <legend className="label">What should happen?</legend>
              <div className="space-y-2">
                <label
                  className={`flex gap-3 rounded-lg border p-3.5 cursor-pointer transition-colors ${
                    strategy === "merge" ? "border-pine/50 bg-pine/6" : "border-line hover:border-mut/50"
                  }`}
                >
                  <input
                    type="radio"
                    name="import-strategy"
                    className="mt-1 accent-[rgb(var(--pine))]"
                    checked={strategy === "merge"}
                    onChange={() => setStrategy("merge")}
                  />
                  <span>
                    <span className="block font-semibold text-[13.5px]">Merge — recommended</span>
                    <span className="block text-[12.5px] text-mut mt-0.5 leading-snug">
                      Adds sessions and categories you don&rsquo;t have yet. Duplicates (same start, stop, duration and subject) are
                      skipped. Your current data is untouched.
                    </span>
                  </span>
                </label>
                <label
                  className={`flex gap-3 rounded-lg border p-3.5 cursor-pointer transition-colors ${
                    strategy === "replace" ? "border-danger/55 bg-danger/6" : "border-line hover:border-mut/50"
                  }`}
                >
                  <input
                    type="radio"
                    name="import-strategy"
                    className="mt-1 accent-[rgb(var(--danger))]"
                    checked={strategy === "replace"}
                    onChange={() => setStrategy("replace")}
                  />
                  <span>
                    <span className="block font-semibold text-[13.5px] text-danger">Replace everything</span>
                    <span className="block text-[12.5px] text-mut mt-0.5 leading-snug">
                      Deletes all current sessions, tasks, garden progress, Pomodoro logs and categories first, then loads
                      the file. This can&rsquo;t be undone.
                    </span>
                  </span>
                </label>
              </div>
            </fieldset>
          </div>
        )}
      </Modal>

      <Confirm
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={() => void app.clearAll()}
        title="Clear all data?"
        requireText="DELETE"
        confirmLabel="Erase everything"
        body={
          <>
            This permanently deletes <strong className="text-ink">{app.sessions.length} session{app.sessions.length === 1 ? "" : "s"}</strong>,{" "}
            <strong className="text-ink">{app.tasks.length} task{app.tasks.length === 1 ? "" : "s"}</strong>,{" "}
            <strong className="text-ink">{app.garden.plants.length} garden plant{app.garden.plants.length === 1 ? "" : "s"}</strong>,
            all Pomodoro logs, goal settings and custom categories from this device, and stops any running timer. Consider
            exporting a JSON backup first — this cannot be undone.
          </>
        }
      />
    </div>
  );
}

function AccountSection() {
  return (
    <section className="card p-5" aria-label="Cloud sync">
      <h2 className="font-display font-bold text-[16px] tracking-tight mb-3">Cloud Sync</h2>
      <CloudAccountPanel />
    </section>
  );
}
