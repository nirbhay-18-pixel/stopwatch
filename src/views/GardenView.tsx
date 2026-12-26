import { useEffect, useMemo, useState } from "react";
import { useApp } from "../state/AppContext";
import { useNav } from "../state/nav";
import { Btn, Confirm, EmptyState, I } from "../components/ui";
import { RecoveryNotice } from "../components/goal";
import { GardenCanvas, type GardenTool } from "../components/GardenCanvas";
import {
  GROWTH_STAGES,
  MAX_PLANTS,
  SPECIES,
  SPECIES_GROUPS,
  canPlant,
  gardenBound,
  getSpecies,
  isSpeciesUnlocked,
  speciesGroup,
  stageFor,
  summarizeGarden,
  virtualAge,
  type GardenQuality,
  type SpeciesGroupId,
  type TimeMode,
} from "../lib/garden";
import { HOUR_MS, activeDaysPerWeek, fmtGoalDuration } from "../lib/goals";
import { fmtDate } from "../lib/core";

const TIME_OPTIONS: Array<{ value: TimeMode; label: string }> = [
  { value: "auto", label: "Auto" },
  { value: "sunrise", label: "Sunrise" },
  { value: "day", label: "Day" },
  { value: "sunset", label: "Sunset" },
  { value: "night", label: "Night" },
];

const QUALITY_OPTIONS: Array<{ value: GardenQuality; label: string }> = [
  { value: "auto", label: "Auto" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const KIND_LABEL: Record<string, string> = { tree: "Tree", flower: "Flower", small: "Small plant" };

/** Inline daily-hours editor shown in the garden while the goal is unlocked. */
function GoalHoursField({ ms, activeDays, onCommit }: { ms: number; activeDays: number; onCommit: (nextMs: number) => void }) {
  const hours = Math.round((ms / HOUR_MS) * 100) / 100;
  const [val, setVal] = useState(String(hours));
  useEffect(() => {
    setVal(String(hours));
  }, [hours]);
  const commit = () => {
    const parsed = Number(val);
    const clamped = Math.min(24, Math.max(0.5, Number.isFinite(parsed) && val.trim() !== "" ? parsed : hours));
    const rounded = Math.round(clamped * 100) / 100;
    setVal(String(rounded));
    const nextMs = Math.round(rounded * HOUR_MS);
    if (nextMs !== ms) onCommit(nextMs);
  };
  return (
    <div>
      <label htmlFor="garden-goal-hours" className="label">
        Daily streak hours
      </label>
      <div className="flex items-center gap-2">
        <input
          id="garden-goal-hours"
          type="number"
          inputMode="decimal"
          min={0.5}
          max={24}
          step={0.5}
          className="input font-mono font-extrabold text-[18px] tabular w-[120px]"
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
        <span className="text-[12.5px] text-mut leading-snug">
          hours on each of your {activeDays} active day{activeDays === 1 ? "" : "s"}
        </span>
      </div>
      <p className="mt-1.5 text-[11.5px] text-mut leading-snug">
        Studying this long completes the day, keeps your streak alive and grows every plant by one virtual month.
      </p>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card p-3.5 min-w-0">
      <p className="tick-label">{label}</p>
      <p className="mt-1.5 font-mono font-extrabold text-[21px] tabular leading-none truncate">{value}</p>
      {sub && <p className="text-[11px] text-mut mt-1 truncate">{sub}</p>}
    </div>
  );
}

export function GardenView() {
  const app = useApp();
  const nav = useNav();
  const {
    garden,
    goalConfig,
    goalLock,
    goalTimeline,
    growthBlocked,
    earnedCredits,
    themeDark,
    plant,
    movePlant,
    removePlant,
    updateGoalConfig,
    updateGardenSettings,
  } = app;

  const [tool, setTool] = useState<GardenTool>("inspect");
  const [speciesId, setSpeciesId] = useState<string>("sunflower");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [group, setGroup] = useState<SpeciesGroupId>("all");
  /** When on, the planted seedling holds the goal lock until it matures. */
  const [lockGoal, setLockGoal] = useState(true);

  const bound = useMemo(() => gardenBound(garden), [garden]);
  const summary = useMemo(() => summarizeGarden(garden), [garden]);
  const selected = selectedId ? garden.plants.find((p) => p.id === selectedId) ?? null : null;
  const selectedSpecies = selected ? getSpecies(selected.speciesId) : undefined;
  const selectedStage = selected && selectedSpecies ? stageFor(selectedSpecies, selected.monthsGrown) : null;

  const pendingCredits = Math.max(0, earnedCredits - garden.creditsApplied);
  const completeDays = goalTimeline.creditsEarned;
  const activeDays = activeDaysPerWeek(goalConfig);

  const unlockedCount = useMemo(() => SPECIES.filter((s) => isSpeciesUnlocked(garden, s.id)).length, [garden]);
  const visibleSpecies = useMemo(() => {
    return SPECIES.filter((s) => group === "all" || speciesGroup(s) === group).sort((a, b) => {
      const au = isSpeciesUnlocked(garden, a.id) ? 0 : 1;
      const bu = isSpeciesUnlocked(garden, b.id) ? 0 : 1;
      return au - bu || a.unlockCredits - b.unlockCredits;
    });
  }, [garden, group]);

  const chosenSpecies = getSpecies(speciesId);
  const keeper = goalLock.keepers[0];
  const selectedHoldsLock =
    selected && goalLock.keepers.some((k) => k.plantId === selected.id) ? true : false;
  const removingReleasesLock = Boolean(selectedHoldsLock && goalLock.keepers.length === 1);

  const pickSpecies = (id: string) => {
    const check = canPlant(garden, id);
    if (!check.ok) {
      app.toast("warn", check.reason ?? "That species is still locked.");
      return;
    }
    setSpeciesId(id);
    setTool("plant");
  };

  const handlePlantAt = (x: number, z: number) => {
    const res = plant(speciesId, x, z, lockGoal);
    if (res.ok && res.plant) setSelectedId(res.plant.id);
  };

  const handleMovePlant = (id: string, x: number, z: number) => {
    void movePlant(id, x, z);
  };

  const handleRemove = () => {
    if (!selected) return;
    void removePlant(selected.id);
    setSelectedId(null);
    setRemoving(false);
    if (tool === "move") setTool("inspect");
  };

  const commitDailyHours = (ms: number) => {
    // Keep the weekly plan in sync so the daily requirement really changes.
    const weeklyMs = Math.min(168 * HOUR_MS, Math.round((ms / HOUR_MS) * activeDays) * HOUR_MS);
    updateGoalConfig({ dailyTargetMs: ms, weeklyTargetMs: Math.max(HOUR_MS, weeklyMs) });
  };

  const recentEvents = useMemo(
    () => [...garden.growthEvents].sort((a, b) => b.creditIndex - a.creditIndex).slice(0, 6),
    [garden.growthEvents],
  );

  const atCapacity = garden.plants.length >= MAX_PLANTS;

  return (
    <div className="space-y-5">
      <header className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display font-bold text-[22px] tracking-tight leading-none">Garden</h1>
          <p className="text-[13px] text-mut mt-1.5">
            One qualifying study day = one virtual month of growth for every plant.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="chip-off pointer-events-none">
            <I n="sparkles" className="h-3.5 w-3.5" />
            {completeDays} qualifying day{completeDays === 1 ? "" : "s"}
          </span>
        </div>
      </header>

      {/* growth paused / recovery notice */}
      <RecoveryNotice compact />
      {growthBlocked && (
        <div className="rounded-xl border border-study/35 bg-study/8 p-3.5 flex items-start gap-3" role="status">
          <span className="h-9 w-9 rounded-lg bg-study/15 text-study grid place-items-center shrink-0">
            <I n="hourglass" className="h-[18px] w-[18px]" />
          </span>
          <div>
            <p className="font-bold text-[13.5px] leading-tight">Garden growth is paused</p>
            <p className="text-[12.5px] text-mut mt-1 leading-snug">
              A previous day is awaiting recovery. Existing plants and their progress are safe — new credits apply
              automatically as soon as the deficit is cleared. Planted progress never disappears.
            </p>
          </div>
        </div>
      )}
      {pendingCredits > 0 && !growthBlocked && (
        <div className="rounded-xl border border-pine/35 bg-pine/8 p-3.5 flex items-start gap-3" role="status">
          <span className="h-9 w-9 rounded-lg bg-pine/15 text-pine grid place-items-center shrink-0">
            <I n="leaf" className="h-[18px] w-[18px]" />
          </span>
          <p className="text-[13px] leading-snug">
            <strong>{pendingCredits}</strong> earned growth credit{pendingCredits === 1 ? "" : "s"} waiting to be
            applied{pendingCredits === 1 ? "" : " — plant or keep studying"}. They will be applied to every plant
            automatically.
          </p>
        </div>
      )}

      {/* stats */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-2.5" aria-label="Garden summary">
        <Stat
          label="Plants"
          value={`${summary.plants}/${MAX_PLANTS}`}
          sub={`${summary.byKind.tree} trees · ${summary.byKind.flower} flowers · ${summary.byKind.small} small`}
        />
        <Stat
          label="Mature"
          value={String(summary.mature)}
          sub={summary.plants > 0 ? `${Math.round(summary.averageProgress * 100)}% average growth` : "Plant your first seed"}
        />
        <Stat
          label="Growth credits"
          value={String(garden.creditsApplied)}
          sub={pendingCredits > 0 ? `+${pendingCredits} pending` : "applied to all plants"}
        />
        <Stat
          label="Species unlocked"
          value={`${unlockedCount}/${SPECIES.length}`}
          sub={atCapacity ? "Garden is at capacity" : `${SPECIES.length} varieties · ${garden.settings.expanded ? "expanded field" : "walled garden"}`}
        />
      </section>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
        {/* canvas column */}
        <div className="space-y-3 min-w-0">
          <div className="card p-3 sm:p-4 space-y-3">
            {/* tools + time + quality */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1" role="group" aria-label="Garden tool">
                {(
                  [
                    { id: "inspect", label: "Inspect", icon: "eye" },
                    { id: "plant", label: "Plant", icon: "leaf" },
                    { id: "move", label: "Move", icon: "move" },
                  ] as Array<{ id: GardenTool; label: string; icon: "eye" | "leaf" | "move" }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={tool === t.id}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 h-9 text-[12.5px] font-semibold transition-colors ${
                      tool === t.id ? "bg-pine text-bg dark:text-[#08130f]" : "bg-raise text-mut hover:text-ink"
                    }`}
                    onClick={() => {
                      setTool(t.id);
                      if (t.id === "plant" && !canPlant(garden, speciesId).ok) {
                        const first = SPECIES.find((s) => canPlant(garden, s.id).ok);
                        if (first) setSpeciesId(first.id);
                      }
                    }}
                  >
                    <I n={t.icon} className="h-4 w-4" />
                    {t.label}
                  </button>
                ))}
              </div>
              <span className="flex-1" />
              <div className="flex items-center gap-2 flex-wrap">
                <label className="flex items-center gap-1.5 text-[12px] text-mut">
                  <span className="sr-only sm:not-sr-only">Light</span>
                  <select
                    className="input h-9 text-[12.5px] w-auto pr-7"
                    aria-label="Time of day"
                    value={garden.settings.timeMode}
                    onChange={(e) => updateGardenSettings({ timeMode: e.target.value as TimeMode })}
                  >
                    {TIME_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-1.5 text-[12px] text-mut">
                  <span className="sr-only sm:not-sr-only">Quality</span>
                  <select
                    className="input h-9 text-[12.5px] w-auto pr-7"
                    aria-label="Render quality"
                    value={garden.settings.quality}
                    onChange={(e) => updateGardenSettings({ quality: e.target.value as GardenQuality })}
                  >
                    {QUALITY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <GardenCanvas
              plants={garden.plants}
              settings={garden.settings}
              bound={bound}
              themeDark={themeDark}
              growthBlocked={growthBlocked}
              tool={tool}
              plantSpeciesId={speciesId}
              selectedId={selectedId}
              onSelect={(id) => {
                setSelectedId(id);
                if (tool === "plant") setTool("inspect");
              }}
              onPlantAt={handlePlantAt}
              onMovePlant={handleMovePlant}
            />

            {/* camera hint + expand */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-[12px] text-mut">
                {garden.plants.length === 0
                  ? "Plant something to begin — your garden is saved permanently."
                  : `${garden.plants.length} plant${garden.plants.length === 1 ? "" : "s"} growing in a ${bound * 2}×${bound * 2} plot. Drag to pan, scroll or pinch to zoom, or use the camera buttons.`}
              </p>
              <label className="inline-flex items-center gap-2 text-[12.5px] font-semibold cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="accent-[rgb(var(--pine))] h-4 w-4"
                  checked={garden.settings.expanded}
                  onChange={(e) => updateGardenSettings({ expanded: e.target.checked })}
                />
                Expand the field
              </label>
            </div>
          </div>

          {/* growth log */}
          <section className="card p-4" aria-label="Recent growth">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <h2 className="font-display font-bold text-[15px] tracking-tight flex items-center gap-2">
                <I n="sparkles" className="h-4 w-4 text-pine" />
                Recent growth
              </h2>
              <span className="text-[11.5px] text-mut font-mono">
                {garden.growthEvents.length} event{garden.growthEvents.length === 1 ? "" : "s"}
              </span>
            </div>
            {recentEvents.length === 0 ? (
              <p className="text-[12.5px] text-mut">
                No growth applied yet. Complete today&rsquo;s study goal (or recover a pending day) and every planted
                species will advance one virtual month.
              </p>
            ) : (
              <ul className="divide-y divide-line">
                {recentEvents.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
                    <span className="h-7 w-7 rounded-lg bg-pine/12 text-pine grid place-items-center shrink-0">
                      <I n="leaf" className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-semibold">
                        Credit #{e.creditIndex} · <span className="font-mono">{e.dayKey}</span>
                      </p>
                      <p className="text-[11px] text-mut">
                        Applied {fmtDate(e.appliedAt)} · {e.plants} plant{e.plants === 1 ? "" : "s"} advanced one month
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* side column */}
        <div className="space-y-3 min-w-0">
          {/* goal commitment */}
          <section className="card p-4" aria-label="Goal commitment">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="font-display font-bold text-[15px] tracking-tight flex items-center gap-2">
                <I n={goalLock.locked ? "lock" : "unlock"} className={`h-4 w-4 ${goalLock.locked ? "text-study" : "text-pine"}`} />
                Goal commitment
              </h2>
              <span className={goalLock.locked ? "chip-on pointer-events-none" : "chip-off pointer-events-none"}>
                {goalLock.locked ? "Locked" : "Unlocked"}
              </span>
            </div>

            {goalLock.locked && keeper ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-study/35 bg-study/8 p-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-mono font-extrabold text-[22px] tabular leading-none">
                      {fmtGoalDuration(goalConfig.dailyTargetMs)}
                      <span className="text-[12px] text-mut font-semibold"> / active day</span>
                    </p>
                    <I n="lock" className="h-4 w-4 text-study shrink-0" />
                  </div>
                  <p className="mt-2 text-[12px] text-mut leading-snug">
                    Your daily &amp; weekly hours are locked — they can&rsquo;t be changed until{" "}
                    <strong className="text-ink">{keeper.name}</strong> matures
                    {keeper.remainingMonths > 0
                      ? ` (${keeper.remainingMonths} virtual month${keeper.remainingMonths === 1 ? "" : "s"} to go).`
                      : "."}
                  </p>
                </div>
                <ul className="space-y-2">
                  {goalLock.keepers.map((k) => {
                    const ratio = k.monthsToMature > 0 ? Math.min(1, k.monthsGrown / k.monthsToMature) : 1;
                    return (
                      <li key={k.plantId}>
                        <div className="flex items-center justify-between gap-2 text-[12px]">
                          <button
                            type="button"
                            className="font-semibold text-left truncate hover:text-pine"
                            onClick={() => {
                              setSelectedId(k.plantId);
                              setTool("inspect");
                            }}
                          >
                            {k.name}
                          </button>
                          <span className="font-mono text-[11px] text-mut shrink-0 tabular">
                            {k.monthsGrown}/{k.monthsToMature} mo
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-raise overflow-hidden">
                          <div className="h-full rounded-full bg-study" style={{ width: `${Math.max(3, ratio * 100)}%` }} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <p className="text-[11px] text-mut leading-snug">
                  The lock releases automatically when every plant holding it has matured.{" "}
                  <button
                    type="button"
                    className="font-semibold text-pine hover:underline"
                    onClick={() => nav.go("settings")}
                  >
                    Goal settings
                  </button>{" "}
                  stay read-only until then.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <GoalHoursField ms={goalConfig.dailyTargetMs} activeDays={activeDays} onCommit={commitDailyHours} />
                <div className="rounded-lg bg-raise/60 px-3 py-2 text-[11.5px] text-mut leading-snug">
                  Plan: {fmtGoalDuration(goalConfig.dailyTargetMs)} on {activeDays} active day
                  {activeDays === 1 ? "" : "s"} · weekly target {fmtGoalDuration(Math.max(goalConfig.weeklyTargetMs, Math.round((goalConfig.dailyTargetMs / HOUR_MS) * activeDays) * HOUR_MS))}
                </div>
              </div>
            )}

            <label className="mt-3 pt-3 border-t border-line flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                className="mt-0.5 accent-[rgb(var(--pine))] h-4 w-4 shrink-0"
                checked={lockGoal}
                onChange={(e) => setLockGoal(e.target.checked)}
              />
              <span className="min-w-0">
                <span className="block text-[12.5px] font-semibold leading-snug">
                  Lock goal hours until the plant matures
                </span>
                <span className="block text-[11px] text-mut leading-snug mt-0.5">
                  {chosenSpecies
                    ? `${chosenSpecies.name} matures after ${chosenSpecies.monthsToMature} qualifying day${chosenSpecies.monthsToMature === 1 ? "" : "s"}. `
                    : ""}
                  {goalLock.locked
                    ? "New plants planted with this on also hold the lock until they mature."
                    : "With this on you choose your hours now and can't change them while the plant grows."}
                </span>
              </span>
            </label>
          </section>

          {/* inspector */}
          <section className="card p-4" aria-label="Plant inspector">
            {selected && selectedSpecies && selectedStage ? (
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <span
                    className="h-11 w-11 rounded-xl grid place-items-center text-white shrink-0"
                    style={{
                      background: `linear-gradient(140deg, ${selectedSpecies.palette.leafAlt}, ${selectedSpecies.palette.leaf})`,
                    }}
                  >
                    <I n={selectedSpecies.kind === "tree" ? "leaf" : "sparkles"} className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-display font-bold text-[16px] leading-tight truncate">{selected.name}</h2>
                    <p className="text-[12px] text-mut mt-0.5 truncate">
                      {selectedSpecies.name} · {selectedSpecies.category} · {KIND_LABEL[selectedSpecies.kind]}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="icon-btn h-8 w-8"
                    onClick={() => setSelectedId(null)}
                    aria-label="Close plant inspector"
                  >
                    <I n="x" className="h-4 w-4" />
                  </button>
                </div>

                <div className="rounded-xl border border-line bg-raise/40 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="chip-on pointer-events-none">
                      Stage {selectedStage.index + 1} of {GROWTH_STAGES.length} · {selectedStage.stage.label}
                    </span>
                    <span className="font-mono text-[12px] font-bold tabular">
                      {selected.monthsGrown}/{selectedSpecies.monthsToMature} mo
                    </span>
                  </div>
                  <div className="mt-2.5 h-2 rounded-full bg-raise overflow-hidden">
                    <div
                      className="h-full rounded-full bg-pine transition-[width] duration-500"
                      style={{ width: `${Math.max(3, selectedStage.ratio * 100)}%` }}
                    />
                  </div>
                  <p className="mt-2 text-[12px] text-mut">
                    {selectedStage.monthsToNext > 0
                      ? `${virtualAge(selected.monthsGrown)} grown · ${selectedStage.monthsToNext} more virtual month${selectedStage.monthsToNext === 1 ? "" : "s"} to ${GROWTH_STAGES[selectedStage.index + 1].label.toLowerCase()}.`
                      : "Fully mature — a permanent record of your consistency."}
                  </p>
                </div>

                {selected.lockGoal && (
                  <div
                    className={`rounded-xl border p-3 flex items-start gap-2.5 ${
                      selectedHoldsLock ? "border-study/35 bg-study/8" : "border-line bg-raise/40"
                    }`}
                  >
                    <I
                      n={selectedHoldsLock ? "lock" : "unlock"}
                      className={`h-4 w-4 mt-0.5 shrink-0 ${selectedHoldsLock ? "text-study" : "text-pine"}`}
                    />
                    <p className="text-[12px] leading-snug">
                      {selectedHoldsLock ? (
                        <>
                          <strong>Holding the goal lock.</strong> Goal hours can&rsquo;t be changed for{" "}
                          {Math.max(0, selectedSpecies.monthsToMature - selected.monthsGrown)} more virtual month
                          {selectedSpecies.monthsToMature - selected.monthsGrown === 1 ? "" : "s"} until this plant
                          matures.
                        </>
                      ) : (
                        <>
                          <strong>Goal lock released.</strong> This plant matured, so its commitment no longer blocks
                          goal changes.
                        </>
                      )}
                    </p>
                  </div>
                )}

                <p className="text-[12.5px] text-mut leading-relaxed">{selectedSpecies.description}</p>
                <p className="text-[11.5px] text-mut">
                  Planted {fmtDate(selected.plantedAt)} · position ({selected.x.toFixed(1)}, {selected.z.toFixed(1)})
                </p>

                <div className="flex flex-wrap gap-2">
                  <Btn
                    size="sm"
                    variant={tool === "move" ? "primary" : "outline"}
                    icon="move"
                    onClick={() => setTool(tool === "move" ? "inspect" : "move")}
                  >
                    {tool === "move" ? "Moving — drag plant" : "Move"}
                  </Btn>
                  <Btn size="sm" variant="dangersoft" icon="trash" onClick={() => setRemoving(true)}>
                    Remove
                  </Btn>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <h2 className="font-display font-bold text-[16px] tracking-tight">Plant inspector</h2>
                <p className="text-[12.5px] text-mut leading-relaxed">
                  {garden.plants.length === 0
                    ? "Nothing planted yet. Choose a species below, then click or tap anywhere in the garden to plant it."
                    : "Select a plant in the garden to see its species, growth stage, virtual age, goal lock and care actions."}
                </p>
              </div>
            )}
          </section>

          {/* species picker */}
          <section className="card p-4" aria-label="Species picker">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <h2 className="font-display font-bold text-[15px] tracking-tight">
                Species <span className="text-[12px] font-mono text-mut font-semibold">{SPECIES.length}</span>
              </h2>
              <span className="text-[11px] text-mut">All {SPECIES.length} available</span>
            </div>
            <div className="flex flex-wrap gap-1 mb-3" role="group" aria-label="Filter species by group">
              {SPECIES_GROUPS.map((g) => {
                const count = g.id === "all" ? SPECIES.length : SPECIES.filter((s) => speciesGroup(s) === g.id).length;
                const on = group === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setGroup(g.id)}
                    className={`rounded-full px-2.5 h-7 text-[11px] font-bold transition-colors ${
                      on ? "bg-pine text-bg dark:text-[#08130f]" : "bg-raise text-mut hover:text-ink"
                    }`}
                  >
                    {g.label} <span className="font-mono opacity-70">{count}</span>
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-2 max-h-[420px] overflow-y-auto pr-1 -mr-1">
              {visibleSpecies.map((sp) => {
                const unlocked = isSpeciesUnlocked(garden, sp.id);
                const check = canPlant(garden, sp.id);
                const isSelected = speciesId === sp.id;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    disabled={!check.ok}
                    aria-pressed={isSelected && tool === "plant"}
                    onClick={() => pickSpecies(sp.id)}
                    title={
                      check.ok
                        ? `${sp.description} ${sp.monthsToMature} virtual months to maturity.`
                        : check.reason
                    }
                    className={`text-left rounded-xl border p-2.5 transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55 ${
                      isSelected && tool === "plant"
                        ? "border-pine bg-pine/8 ring-1 ring-pine/40"
                        : "border-line bg-surface hover:border-mut/50"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-6 w-6 rounded-full shrink-0 border border-black/10"
                        style={{
                          background: unlocked
                            ? `linear-gradient(140deg, ${sp.palette.accent}, ${sp.palette.leafAlt} 55%, ${sp.palette.leaf})`
                            : "rgb(var(--raise))",
                        }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[12.5px] font-bold leading-tight truncate">{sp.name}</p>
                        <p className="text-[10.5px] text-mut mt-0.5 truncate">
                          {unlocked
                            ? `${sp.monthsToMature} mo · ${sp.category}`
                            : `Unlocks at ${sp.unlockCredits} credits`}
                        </p>
                      </div>
                      {!unlocked && <I n="target" className="h-3.5 w-3.5 text-mut shrink-0" />}
                    </div>
                  </button>
                );
              })}
            </div>
            {atCapacity && (
              <p className="mt-3 text-[11.5px] text-study font-semibold">
                The garden is full ({MAX_PLANTS} plants). Remove a plant to make room.
              </p>
            )}
            {!atCapacity && !canPlant(garden, speciesId).ok && (
              <p className="mt-3 text-[11.5px] text-mut">
                {canPlant(garden, speciesId).reason}
              </p>
            )}
            {!atCapacity && canPlant(garden, speciesId).ok && chosenSpecies && (
              <p className="mt-3 text-[11.5px] text-mut leading-snug">
                <strong className="text-ink">{chosenSpecies.name}</strong> — {KIND_LABEL[chosenSpecies.kind]} ·{" "}
                {chosenSpecies.category} · {chosenSpecies.description}
              </p>
            )}
          </section>

          {/* stage legend */}
          <section className="card p-4" aria-label="Growth stages">
            <h2 className="font-display font-bold text-[15px] tracking-tight mb-2.5">Growth stages</h2>
            <ol className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              {GROWTH_STAGES.map((s, i) => (
                <li key={s.id} className="flex items-center gap-2 text-[12px]">
                  <span className="h-5 w-5 rounded-md bg-raise text-[10px] font-mono font-bold grid place-items-center text-mut shrink-0">
                    {i + 1}
                  </span>
                  <span className={selectedStage && selectedStage.index === i ? "text-pine font-bold" : "text-mut"}>
                    {s.label}
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-3 text-[11.5px] text-mut leading-snug">
              Each completed goal day advances every plant by one virtual month. Recovered days keep your streak, but
              only completed days earn growth credit. Every species is available from the start — the long-horizon trees
              simply take more study days to mature. Goal hours locked to a plant release the moment it reaches its
              mature stage.
            </p>
          </section>
        </div>
      </div>

      {garden.plants.length === 0 && (
        <section className="card">
          <EmptyState
            icon="leaf"
            title="Start your living garden"
            body="Pick a species and click the garden to plant it. Sunflowers and marigolds mature in a few study days; mango, oak and banyan are long-horizon companions. Choose your daily study hours, plant with the lock on, and your goal stays committed until that plant matures."
          >
            <Btn
              variant="primary"
              icon="leaf"
              onClick={() => {
                setSpeciesId("sunflower");
                setTool("plant");
              }}
            >
              Plant a sunflower
            </Btn>
          </EmptyState>
        </section>
      )}

      <Confirm
        open={removing}
        onClose={() => setRemoving(false)}
        onConfirm={handleRemove}
        title="Remove this plant?"
        confirmLabel="Remove plant"
        body={
          <>
            <strong className="text-ink">{selected?.name}</strong> will be removed from the garden. Growth credits
            already earned are kept and never decrease — you can plant a new species at any time.
            {removingReleasesLock && (
              <>
                {" "}
                This plant is the only one holding your goal lock, so removing it will unlock goal settings before it
                matures.
              </>
            )}
          </>
        }
      />
    </div>
  );
}
