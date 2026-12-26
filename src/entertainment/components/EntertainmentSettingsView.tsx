import { useState, type ChangeEvent } from "react";
import { Btn, Field, I } from "../../components/ui";
import { Confirm } from "./EntModal";
import { useAuth } from "../../state/AuthContext";
import { useEntertainment } from "../EntertainmentContext";
import type { EntertainmentKind } from "../types";
import { downloadTextFile, fmtEntDateTime, watchSessionsToCSV } from "../utils";

export function EntertainmentSettingsView() {
  const { user, isConfigured } = useAuth();
  const {
    customCategories,
    settings,
    syncStatus,
    sessions,
    addCustomCategory,
    deleteCustomCategory,
    updateSettings,
    syncNow,
    exportSnapshot,
    importSnapshot,
    clearAllEntertainmentData,
    pushToast,
  } = useEntertainment();

  const [catName, setCatName] = useState("");
  const [catKind, setCatKind] = useState<EntertainmentKind>("series");
  const [l1, setL1] = useState(String(settings.heatmapThresholds.level1MaxMin));
  const [l2, setL2] = useState(String(settings.heatmapThresholds.level2MaxMin));
  const [l3, setL3] = useState(String(settings.heatmapThresholds.level3MaxMin));
  const [l4, setL4] = useState(String(settings.heatmapThresholds.level4MaxMin));
  const [confirmClear, setConfirmClear] = useState(false);

  const handleSaveThresholds = async () => {
    await updateSettings({
      heatmapThresholds: {
        level1MaxMin: Number(l1) || 30,
        level2MaxMin: Number(l2) || 60,
        level3MaxMin: Number(l3) || 120,
        level4MaxMin: Number(l4) || 180,
      },
    });
    pushToast("success", "Heatmap thresholds updated");
  };

  const handleImport = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        void importSnapshot(parsed, "merge");
      } catch {
        pushToast("error", "Invalid JSON backup file");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Timer & Episode preferences */}
      <div className="card p-5 space-y-4">
        <h2 className="font-display font-bold text-[17px]">Timer & Episode Behavior</h2>
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            className="mt-1 accent-[rgb(var(--pine))] h-4 w-4"
            checked={settings.autoCompleteEpisode}
            onChange={(e) => updateSettings({ autoCompleteEpisode: e.target.checked })}
          />
          <span>
            <span className="block text-[14px] font-semibold">Auto-complete episodes at configured duration</span>
            <span className="block text-[12px] text-mut">
              When an episode watch timer reaches its configured runtime, automatically mark it completed and save the session.
            </span>
          </span>
        </label>

        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            className="mt-1 accent-[rgb(var(--pine))] h-4 w-4"
            checked={settings.confirmResetTimer}
            onChange={(e) => updateSettings({ confirmResetTimer: e.target.checked })}
          />
          <span>
            <span className="block text-[14px] font-semibold">Ask for confirmation before resetting timers</span>
            <span className="block text-[12px] text-mut">Prevents accidentally losing an active viewing session.</span>
          </span>
        </label>
      </div>

      {/* Heatmap thresholds */}
      <div className="card p-5 space-y-4">
        <div>
          <h2 className="font-display font-bold text-[17px]">Heatmap Intensity Thresholds (minutes)</h2>
          <p className="text-[12.5px] text-mut">Customize how daily entertainment duration maps to Levels 1–5.</p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Level 1 max" htmlFor="hm-l1">
            <input id="hm-l1" type="number" min={1} className="input font-mono" value={l1} onChange={(e) => setL1(e.target.value)} />
          </Field>
          <Field label="Level 2 max" htmlFor="hm-l2">
            <input id="hm-l2" type="number" min={2} className="input font-mono" value={l2} onChange={(e) => setL2(e.target.value)} />
          </Field>
          <Field label="Level 3 max" htmlFor="hm-l3">
            <input id="hm-l3" type="number" min={3} className="input font-mono" value={l3} onChange={(e) => setL3(e.target.value)} />
          </Field>
          <Field label="Level 4 max" htmlFor="hm-l4">
            <input id="hm-l4" type="number" min={4} className="input font-mono" value={l4} onChange={(e) => setL4(e.target.value)} />
          </Field>
        </div>
        <Btn variant="primary" size="sm" onClick={handleSaveThresholds}>
          Save Thresholds
        </Btn>
      </div>

      {/* Custom categories */}
      <div className="card p-5 space-y-4">
        <div>
          <h2 className="font-display font-bold text-[17px]">Custom Entertainment Categories</h2>
          <p className="text-[12.5px] text-mut">Add categories beyond Movies, Web Series, TV Shows, Anime & Documentaries.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            className="input h-10 flex-1 min-w-[180px]"
            placeholder="e.g. Stand-up Comedy, Shorts, Concerts"
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
          />
          <select
            className="input h-10 w-auto"
            value={catKind}
            onChange={(e) => setCatKind(e.target.value as EntertainmentKind)}
          >
            <option value="movie">Movie-style</option>
            <option value="series">Series-style</option>
          </select>
          <Btn
            variant="primary"
            size="sm"
            icon="plus"
            disabled={!catName.trim()}
            onClick={() => {
              void addCustomCategory(catName, catKind);
              setCatName("");
            }}
          >
            Add
          </Btn>
        </div>

        {customCategories.length > 0 && (
          <div className="divide-y divide-line rounded-lg border border-line">
            {customCategories.map((c) => (
              <div key={c.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="text-[13.5px] font-semibold">
                  {c.label} <span className="text-[11.5px] text-mut">({c.defaultKind})</span>
                </span>
                <button
                  type="button"
                  onClick={() => deleteCustomCategory(c.id)}
                  className="icon-btn h-8 w-8 hover:text-danger"
                  aria-label={`Remove ${c.label}`}
                >
                  <I n="trash" className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Cloud Sync */}
      <div className="card p-5 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-display font-bold text-[17px]">Entertainment Cloud Sync</h2>
            <p className="text-[12.5px] text-mut">
              Uses isolated table <span className="font-mono">entertainment_snapshots</span> (never touches productivity sync).
            </p>
          </div>
          <Btn
            variant="outline"
            size="sm"
            icon="refresh"
            disabled={!user || !isConfigured || syncStatus.syncing}
            onClick={() => syncNow()}
          >
            {syncStatus.syncing ? "Syncing…" : "Sync Now"}
          </Btn>
        </div>
        <p className="text-[12.5px] text-mut">
          Status:{" "}
          <strong className="text-ink">
            {!isConfigured
              ? "Offline-only (cloud not configured)"
              : !user
                ? "Signed out — local storage active"
                : syncStatus.error
                  ? `Error: ${syncStatus.error}`
                  : syncStatus.lastSyncAt
                    ? `Synced ${fmtEntDateTime(syncStatus.lastSyncAt)}`
                    : "Ready to sync"}
          </strong>
        </p>
      </div>

      {/* Backup / Restore / Clear */}
      <div className="card p-5 space-y-4">
        <h2 className="font-display font-bold text-[17px]">Backup & Data Management</h2>
        <div className="flex flex-wrap gap-2">
          <Btn
            variant="outline"
            size="sm"
            icon="download"
            onClick={() =>
              downloadTextFile(
                `entertainment-backup-${new Date().toISOString().slice(0, 10)}.json`,
                JSON.stringify(exportSnapshot(), null, 2),
              )
            }
          >
            Export JSON Backup
          </Btn>
          <Btn
            variant="outline"
            size="sm"
            icon="download"
            disabled={sessions.length === 0}
            onClick={() =>
              downloadTextFile(
                `entertainment-sessions-${new Date().toISOString().slice(0, 10)}.csv`,
                watchSessionsToCSV(sessions),
                "text/csv",
              )
            }
          >
            Export Sessions CSV
          </Btn>
          <label className="btn-soft h-9 px-3.5 text-[13px] cursor-pointer">
            <I n="upload" className="h-4 w-4" />
            Import & Merge JSON
            <input type="file" accept="application/json" className="sr-only" onChange={handleImport} />
          </label>
        </div>

        <div className="pt-3 border-t border-line flex items-center justify-between gap-3 flex-wrap">
          <p className="text-[12.5px] text-mut">
            Clears ONLY entertainment records. Your main timer, tasks, garden & history are never affected.
          </p>
          <Btn variant="dangersoft" size="sm" icon="trash" onClick={() => setConfirmClear(true)}>
            Clear Entertainment Data
          </Btn>
        </div>
      </div>

      <Confirm
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={clearAllEntertainmentData}
        title="Clear all entertainment data?"
        confirmLabel="Clear Everything"
        requireText="CLEAR"
        body={
          <p>
            This removes all movies, series, episodes, watch sessions, stopwatches, and heatmap history inside the{" "}
            <strong className="text-ink">Entertainment</strong> module only. Existing productivity data stays untouched.
          </p>
        }
      />
    </div>
  );
}
