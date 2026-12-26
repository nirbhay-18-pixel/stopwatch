/* ---------------------------------------------------------------------------
   Entertainment Tracker — top-level standalone shell inside the app.
   Contains its own sub-navigation, detail routing, timer hub, and toasts.
--------------------------------------------------------------------------- */
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Btn, I, type IconName } from "../components/ui";
import { useEntertainment, useEntNow } from "./EntertainmentContext";
import { EntertainmentAnalyticsView } from "./components/AnalyticsView";
import { EntertainmentOverview } from "./components/EntertainmentOverview";
import { EntertainmentSettingsView } from "./components/EntertainmentSettingsView";
import { EntertainmentHeatmapView } from "./components/HeatmapView";
import { EntertainmentHistoryView } from "./components/HistoryView";
import { ItemFormModal } from "./components/ItemFormModal";
import { LibraryView } from "./components/LibraryView";
import { MovieDetailView } from "./components/MovieDetailView";
import { SeasonsEpisodesView } from "./components/SeasonsEpisodesView";
import { SeriesDetailView } from "./components/SeriesDetailView";
import { EntTimerWorkspace } from "./components/EntTimerWorkspace";
import { StopwatchPanel } from "./components/StopwatchPanel";
import {
  ENTERTAINMENT_SUBVIEW_KEY,
  type EntertainmentKind,
  type EntertainmentSubView,
  type LibraryFilter,
} from "./types";
import { fmtEntClock, getEntElapsed } from "./utils";

const SUB_NAV: Array<{ id: EntertainmentSubView; label: string; icon: IconName }> = [
  { id: "overview", label: "Overview", icon: "grid" },
  { id: "library", label: "My Library", icon: "film" },
  { id: "watching", label: "Watching", icon: "play" },
  { id: "episodes", label: "Seasons & Eps", icon: "layers" },
  { id: "timer", label: "Timer & SW", icon: "timer" },
  { id: "history", label: "History", icon: "history" },
  { id: "heatmap", label: "Heatmap", icon: "heatmap" },
  { id: "analytics", label: "Analytics", icon: "chart" },
  { id: "settings", label: "Settings", icon: "sliders" },
];

function ActiveTimersBar({ onOpenItem }: { onOpenItem: (id: string) => void }) {
  const { activeTimersList, hasRunningTimer, pauseTimer, resumeTimer, stopTimer } = useEntertainment();
  const now = useEntNow(hasRunningTimer, 250);
  if (activeTimersList.length === 0) return null;

  return (
    <div className="space-y-2">
      <p className="tick-label text-pine">Active Entertainment Timers ({activeTimersList.length})</p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {activeTimersList.map((t) => (
          <div
            key={t.targetKey}
            className="card px-4 py-3 border-pine/35 flex items-center justify-between gap-3"
          >
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => {
                  if (t.itemId) onOpenItem(t.itemId);
                }}
                className="font-display font-bold text-[14px] truncate block text-left hover:text-pine"
              >
                {t.title}
              </button>
              <p className="text-[11.5px] text-mut truncate">
                {t.subtitle || t.targetType} ·{" "}
                <span className="font-mono font-bold text-pine tabular">
                  {fmtEntClock(getEntElapsed(t, now))}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {t.status === "running" ? (
                <Btn variant="soft" size="sm" icon="pause" onClick={() => pauseTimer(t.targetKey)}>
                  Pause
                </Btn>
              ) : (
                <Btn variant="primary" size="sm" icon="play" onClick={() => resumeTimer(t.targetKey)}>
                  Resume
                </Btn>
              )}
              <Btn variant="outline" size="sm" icon="stop" onClick={() => stopTimer(t.targetKey)}>
                Save
              </Btn>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function EntertainmentToasts() {
  const { toasts, dismissToast } = useEntertainment();
  if (toasts.length === 0 || typeof document === "undefined") return null;
  const KIND: Record<string, { bar: string; icon: IconName; text: string }> = {
    success: { bar: "bg-pine", icon: "check", text: "text-pine" },
    error: { bar: "bg-danger", icon: "alert", text: "text-danger" },
    warn: { bar: "bg-study", icon: "alert", text: "text-study" },
    info: { bar: "bg-other", icon: "info", text: "text-other" },
  };
  return createPortal(
    <div
      aria-live="polite"
      className="fixed z-[110] bottom-[calc(88px+env(safe-area-inset-bottom))] md:bottom-6 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 px-4 w-full max-w-md pointer-events-none"
    >
      {toasts.map((t) => {
        const k = KIND[t.kind];
        return (
          <div
            key={t.id}
            className="pointer-events-auto animate-toast w-full flex items-center gap-3 bg-surface border border-line rounded-xl shadow-lg pl-3 pr-2 py-2.5 overflow-hidden relative"
          >
            <span className={`absolute left-0 top-0 bottom-0 w-1 ${k.bar}`} />
            <span className={`${k.text} shrink-0`}>
              <I n={k.icon} className="h-[18px] w-[18px]" />
            </span>
            <p className="text-[13.5px] font-semibold flex-1 leading-snug">{t.msg}</p>
            <button
              type="button"
              className="icon-btn h-8 w-8 shrink-0"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss entertainment notification"
            >
              <I n="x" className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>,
    document.body,
  );
}

export function EntertainmentView() {
  const { ready, items } = useEntertainment();

  const [subView, setSubView] = useState<EntertainmentSubView>(() => {
    try {
      const saved = localStorage.getItem(ENTERTAINMENT_SUBVIEW_KEY);
      if (saved && SUB_NAV.some((n) => n.id === saved)) return saved as EntertainmentSubView;
    } catch {
      /* ignore */
    }
    return "overview";
  });

  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>("all");
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [focusedTimerKey, setFocusedTimerKey] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addKind, setAddKind] = useState<EntertainmentKind>("movie");

  useEffect(() => {
    try {
      localStorage.setItem(ENTERTAINMENT_SUBVIEW_KEY, subView);
    } catch {
      /* ignore */
    }
  }, [subView]);

  const selectedItem = useMemo(
    () => (selectedItemId ? items.find((i) => i.id === selectedItemId) ?? null : null),
    [items, selectedItemId],
  );

  const navigateSub = (next: EntertainmentSubView) => {
    setSelectedItemId(null);
    setSubView(next);
    window.scrollTo({ top: 0 });
  };

  const openAdd = (kind: EntertainmentKind) => {
    setAddKind(kind);
    setAddOpen(true);
  };

  const openItem = (id: string) => {
    setSelectedItemId(id);
    window.scrollTo({ top: 0 });
  };

  if (!ready) {
    return (
      <div className="py-16 text-center text-mut text-[14px]">
        <I n="film" className="h-6 w-6 mx-auto mb-2 animate-pulse text-pine" />
        Loading Entertainment Tracker…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="tick-label text-pine flex items-center gap-1.5">
            <I n="film" className="h-3.5 w-3.5" />
            Independent Module
          </p>
          <h1 className="font-display font-extrabold text-[26px] sm:text-[30px] tracking-tight leading-tight mt-0.5">
            Entertainment
          </h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Btn variant="outline" size="sm" icon="plus" onClick={() => openAdd("movie")}>
            Add Movie
          </Btn>
          <Btn variant="primary" size="sm" icon="plus" onClick={() => openAdd("series")}>
            Add Series
          </Btn>
        </div>
      </header>

      {/* Sub-navigation bar */}
      <nav
        aria-label="Entertainment navigation"
        className="flex items-center gap-1.5 overflow-x-auto md:flex-wrap pb-1 -mx-1 px-1"
      >
        {SUB_NAV.map((n) => {
          const active = !selectedItem && subView === n.id;
          return (
            <button
              key={n.id}
              type="button"
              onClick={() => navigateSub(n.id)}
              aria-current={active ? "page" : undefined}
              className={`shrink-0 inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg text-[12.5px] font-bold transition-all ${
                active
                  ? "bg-pine/12 text-pine border border-pine/35"
                  : "text-mut hover:text-ink hover:bg-raise border border-transparent"
              }`}
            >
              <I n={n.icon} className="h-4 w-4" />
              {n.label}
            </button>
          );
        })}
      </nav>

      {/* Detail view or active sub-view */}
      {selectedItem ? (
        selectedItem.kind === "movie" ? (
          <MovieDetailView itemId={selectedItem.id} onBack={() => setSelectedItemId(null)} />
        ) : (
          <SeriesDetailView itemId={selectedItem.id} onBack={() => setSelectedItemId(null)} />
        )
      ) : (
        <div className="space-y-6">
          {subView === "overview" && (
            <>
              <ActiveTimersBar onOpenItem={openItem} />
              <EntertainmentOverview
                onOpenItem={openItem}
                onNavigate={(next) => {
                  if (next === "library") setLibraryFilter("all");
                  navigateSub(next);
                }}
                onAdd={openAdd}
              />
            </>
          )}

          {subView === "library" && (
            <LibraryView
              initialFilter={libraryFilter}
              onOpenItem={openItem}
              onAdd={openAdd}
            />
          )}

          {subView === "watching" && (
            <>
              <ActiveTimersBar onOpenItem={openItem} />
              <LibraryView
                onlyWatching
                onOpenItem={openItem}
                onAdd={openAdd}
              />
            </>
          )}

          {subView === "episodes" && (
            <SeasonsEpisodesView onOpenSeries={openItem} onAddSeries={() => openAdd("series")} />
          )}

          {subView === "timer" && (
            <div className="space-y-6">
              <EntTimerWorkspace
                focusedTargetKey={focusedTimerKey}
                onClearFocus={() => setFocusedTimerKey(null)}
              />

              <ActiveTimersBar onOpenItem={openItem} />

              <StopwatchPanel />
            </div>
          )}

          {subView === "history" && (
            <EntertainmentHistoryView
              onContinueToTimer={(targetKey) => {
                setFocusedTimerKey(targetKey);
                navigateSub("timer");
              }}
            />
          )}
          {subView === "heatmap" && <EntertainmentHeatmapView />}
          {subView === "analytics" && <EntertainmentAnalyticsView />}
          {subView === "settings" && <EntertainmentSettingsView />}
        </div>
      )}

      <ItemFormModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        initialKind={addKind}
        onSaved={(created) => openItem(created.id)}
      />

      <EntertainmentToasts />
    </div>
  );
}
