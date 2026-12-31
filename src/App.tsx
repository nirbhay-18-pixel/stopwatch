import { useEffect, useMemo, useRef, useState } from "react";
import { AppProvider, useApp, useNow } from "./state/AppContext";
import { AuthProvider, useAuth } from "./state/AuthContext";
import { setDbScope } from "./lib/db";
import { NavContext, type View } from "./state/nav";
import { AccountModalContext, useAccountModal } from "./state/account";
import { StudyPlayerProvider, useStudyPlayer } from "./state/StudyPlayerContext";
import { I, Toasts, type IconName } from "./components/ui";
import { AuthPanel } from "./components/AuthScreen";
import { AccountModal } from "./components/CloudAccount";
import { TimerView } from "./views/TimerView";
import { DashboardView } from "./views/DashboardView";
import { StudySourcesView } from "./views/StudySourcesView";
import { TasksView } from "./views/TasksView";
import { GardenView } from "./views/GardenView";
import { HistoryView } from "./views/HistoryView";
import { StatsView } from "./views/StatsView";
import { HeatmapView } from "./views/HeatmapView";
import { SettingsView } from "./views/SettingsView";
import { EntertainmentProvider, useEntertainment, useEntNow } from "./entertainment/EntertainmentContext";
import { EntertainmentView } from "./entertainment/EntertainmentView";
import { fmtEntClock, getEntElapsed } from "./entertainment/utils";
import { VIEW_KEY, fmtClock, getElapsed } from "./lib/core";

const NAV: Array<{ v: View; label: string; short: string; icon: IconName }> = [
  { v: "dashboard", label: "Dashboard", short: "Home", icon: "grid" },
  { v: "timer", label: "Timer", short: "Timer", icon: "timer" },
  { v: "sources", label: "Study Sources", short: "Sources", icon: "globe" },
  { v: "tasks", label: "Tasks", short: "Tasks", icon: "tasks" },
  { v: "garden", label: "Garden", short: "Garden", icon: "leaf" },
  { v: "entertainment", label: "Entertainment", short: "Media", icon: "film" },
  { v: "stats", label: "Statistics", short: "Stats", icon: "chart" },
  { v: "history", label: "History", short: "History", icon: "history" },
  { v: "settings", label: "Settings", short: "Settings", icon: "sliders" },
];

/* Heatmap stays reachable from Dashboard / Statistics / History. */
const ALL_VIEWS: View[] = [...NAV.map((n) => n.v), "heatmap"];

function Logo({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect x="1" y="1" width="38" height="38" rx="11" fill="rgb(var(--pine))" />
      <circle cx="20" cy="22.5" r="9.5" fill="none" stroke="rgb(var(--bg))" strokeWidth="2.5" />
      <path
        d="M20 17.5v5l3.4 3.4"
        stroke="rgb(var(--bg))"
        strokeWidth="2.5"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M16 6h8" stroke="rgb(var(--study))" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M20 8.5v2.5" stroke="rgb(var(--bg))" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

function ThemeToggle() {
  const { themeDark, updateSettings } = useApp();
  return (
    <button
      type="button"
      className="icon-btn h-10 w-10 border border-line bg-surface"
      onClick={() => updateSettings({ theme: themeDark ? "light" : "dark" })}
      aria-label={themeDark ? "Switch to light mode" : "Switch to dark mode"}
      title={themeDark ? "Light mode" : "Dark mode"}
    >
      <I n={themeDark ? "sun" : "moon"} className="h-[18px] w-[18px]" />
    </button>
  );
}

function LivePill({ onClick }: { onClick?: () => void }) {
  const { activeTimer } = useApp();
  const now = useNow(activeTimer !== null);
  if (!activeTimer) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-2 h-9 px-3 rounded-full border border-pine/45 bg-pine/10 text-pine font-mono text-[12.5px] font-bold tabular transition-transform active:scale-95"
      aria-label={`Timer running for ${activeTimer.category} — open timer`}
    >
      <span className="relative flex h-2 w-2">
        <span className="pulse-dot absolute inline-flex h-full w-full rounded-full bg-pine" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-pine" />
      </span>
      {fmtClock(getElapsed(activeTimer, now))}
    </button>
  );
}

function SidebarLiveCard() {
  const { activeTimer } = useApp();
  const now = useNow(activeTimer !== null);
  const go = useGoSafe();
  if (!activeTimer) return null;
  return (
    <button
      type="button"
      onClick={() => go("timer")}
      className="mx-3 mb-3 text-left card p-3.5 border-pine/35 hover:border-pine/60 transition-colors group"
      aria-label="Open the running timer"
    >
      <p className="tick-label text-pine flex items-center gap-1.5">
        <span className="relative flex h-2 w-2">
          <span className="pulse-dot absolute inline-flex h-full w-full rounded-full bg-pine" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-pine" />
        </span>
        {activeTimer.status === "running" ? "Now tracking" : "Paused"}
      </p>
      <p className="mt-1.5 font-mono font-extrabold text-[20px] tabular leading-none">
        {fmtClock(getElapsed(activeTimer, now))}
      </p>
      <p className="mt-1.5 text-[12px] text-mut truncate">
        {activeTimer.category}
        {activeTimer.topic && ` · ${activeTimer.topic}`}
      </p>
    </button>
  );
}

/* tiny independent indicator for active Entertainment timer in sidebar */
function SidebarEntLiveCard() {
  const { activeTimersList, hasRunningTimer } = useEntertainment();
  const now = useEntNow(hasRunningTimer, 1000);
  const go = useGoSafe();
  const top = activeTimersList[0];
  if (!top) return null;
  return (
    <button
      type="button"
      onClick={() => go("entertainment")}
      className="mx-3 mb-2 text-left card p-3 border-study/35 hover:border-study/60 transition-colors"
      aria-label="Open active Entertainment timer"
    >
      <p className="tick-label text-study flex items-center gap-1.5">
        <I n="film" className="h-3 w-3" />
        {top.status === "running" ? "Watching" : "Media paused"}
      </p>
      <p className="mt-1 font-mono font-extrabold text-[17px] tabular leading-none">
        {fmtEntClock(getEntElapsed(top, now))}
      </p>
      <p className="mt-1 text-[11.5px] text-mut truncate">{top.title}</p>
    </button>
  );
}


/* tiny accessor so sidebar pieces can navigate without prop drilling */
let goFn: (v: View) => void = () => {};
function useGoSafe() {
  return goFn;
}

/* MyTimer Account / Cloud Sync button shown in the sidebar. */
function AccountChip() {
  const { openAccount } = useAccountModal();
  const { user, isConfigured } = useAuth();
  const { syncStatus } = useApp();
  const signedIn = Boolean(user);

  const title = signedIn ? user?.email || "MyTimer Account" : "MyTimer Account";
  const sub = signedIn
    ? syncStatus.state === "auth_expired"
      ? "Auth expired · sign in again"
      : syncStatus.state === "error"
        ? "Sync failed · tap to retry"
        : syncStatus.state === "offline"
          ? syncStatus.pendingCount > 0
            ? `Offline · ${syncStatus.pendingCount} pending`
            : "Offline"
          : syncStatus.state === "syncing"
            ? "Syncing…"
            : syncStatus.state === "synced"
              ? "Synced"
              : syncStatus.pendingCount > 0
                ? `${syncStatus.pendingCount} pending`
                : "Connected"
    : isConfigured
      ? "Not Connected · sign in to sync"
      : "Not Connected · set up Cloud Sync";

  return (
    <button
      type="button"
      onClick={openAccount}
      className="w-full card px-3 py-2.5 flex items-center gap-2.5 text-left hover:border-pine/50 transition-colors"
      aria-label={signedIn ? `MyTimer Account: ${title}. ${sub}` : `${title}. ${sub}`}
    >
      <span
        className={`relative h-8 w-8 rounded-lg grid place-items-center shrink-0 ${
          signedIn
            ? syncStatus.error
              ? "bg-danger/10 text-danger"
              : "bg-pine/12 text-pine"
            : "bg-raise text-mut"
        }`}
      >
        <I n="database" className="h-4 w-4" />
        {signedIn && !syncStatus.error && (
          <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-pine border-2 border-surface" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] font-bold truncate">{title}</span>
        <span className="block text-[10.5px] text-mut truncate">{sub}</span>
      </span>
    </button>
  );
}

function Sidebar({ view, go }: { view: View; go: (v: View) => void }) {
  const { activeTimer } = useApp();
  const { hasRunningTimer: hasEntTimer } = useEntertainment();
  const { isPlaying: hasStudyVideo } = useStudyPlayer();
  const hasActiveTimer = activeTimer !== null;

  return (
    <aside className="hidden md:flex fixed inset-y-0 left-0 w-[232px] flex-col border-r border-line bg-surface z-40">
      <div className="h-16 px-5 flex items-center gap-2.5 border-b border-line shrink-0">
        <Logo />
        <div>
          <p className="font-display font-extrabold text-[17px] leading-none tracking-tight">MyTimer</p>
          <p className="text-[9.5px] font-bold uppercase tracking-[0.22em] text-mut mt-1">Time tracker</p>
        </div>
      </div>
      <nav className="flex-1 py-4 px-3 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {NAV.map((n) => {
          const on = view === n.v;
          const isTimer = n.v === "timer";
          return (
            <button
              key={n.v}
              type="button"
              onClick={() => go(n.v)}
              aria-current={on ? "page" : undefined}
              className={`w-full flex items-center gap-3 rounded-lg px-3.5 h-11 text-[14px] font-semibold transition-all duration-150 relative ${
                on ? "bg-pine/10 text-pine" : "text-mut hover:text-ink hover:bg-raise"
              }`}
            >
              {on && <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-r-full bg-pine" />}
              <I n={n.icon} className="h-[19px] w-[19px]" />
              {n.label}
              {isTimer && hasActiveTimer && (
                <span className="relative flex h-2 w-2 ml-auto">
                  <span className="pulse-dot absolute inline-flex h-full w-full rounded-full bg-pine" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-pine" />
                </span>
              )}
              {n.v === "entertainment" && hasEntTimer && (
                <span className="relative flex h-2 w-2 ml-auto">
                  <span className="pulse-dot absolute inline-flex h-full w-full rounded-full bg-study" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-study" />
                </span>
              )}
              {n.v === "sources" && hasStudyVideo && (
                <span className="relative flex h-2 w-2 ml-auto" title="Lecture playing">
                  <span className="pulse-dot absolute inline-flex h-full w-full rounded-full bg-pine" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-pine" />
                </span>
              )}
            </button>
          );
        })}
      </nav>
      <SidebarEntLiveCard />
      <SidebarLiveCard />
      <div className="px-3 pb-1 shrink-0">
        <AccountChip />
      </div>
      <div className="px-4 py-4 border-t border-line flex items-center justify-between gap-2 shrink-0">
        <ThemeToggle />
        <p className="text-[11px] text-mut font-semibold">
          Offline · <span className="font-mono">v2.0</span>
        </p>
      </div>
    </aside>
  );
}

function MobileNav({ view, go }: { view: View; go: (v: View) => void }) {
  const { activeTimer } = useApp();
  const { hasRunningTimer: hasEntTimer } = useEntertainment();
  const { isPlaying: hasStudyVideo } = useStudyPlayer();
  const hasActiveTimer = activeTimer !== null;

  return (
    <nav
      className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-line bg-surface"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      aria-label="Main navigation"
    >
      <div className="flex overflow-x-auto" style={{ scrollbarWidth: "none" }}>
        {NAV.map((n) => {
          const on = view === n.v;
          const isTimer = n.v === "timer";
          return (
            <button
              key={n.v}
              type="button"
              onClick={() => go(n.v)}
              aria-current={on ? "page" : undefined}
              aria-label={n.label}
              className={`relative flex-1 min-w-[56px] flex flex-col items-center gap-[3px] pt-2.5 pb-2 px-1 transition-colors shrink-0 ${
                on ? "text-pine" : "text-mut active:text-ink"
              }`}
            >
              {on && <span className="absolute top-0 h-[3px] w-7 rounded-b-full bg-pine" />}
              <I n={n.icon} className="h-[20px] w-[20px]" />
              <span className="text-[9.5px] font-bold leading-none tracking-tight whitespace-nowrap">{n.short}</span>
              {isTimer && hasActiveTimer && (
                <span className="absolute top-1 right-1.5 flex h-2 w-2">
                  <span className="pulse-dot absolute inline-flex h-full w-full rounded-full bg-pine" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-pine" />
                </span>
              )}
              {n.v === "entertainment" && hasEntTimer && (
                <span className="absolute top-1 right-1.5 flex h-2 w-2">
                  <span className="pulse-dot absolute inline-flex h-full w-full rounded-full bg-study" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-study" />
                </span>
              )}
              {n.v === "sources" && hasStudyVideo && (
                <span className="absolute top-1 right-1.5 flex h-2 w-2" title="Lecture playing">
                  <span className="pulse-dot absolute inline-flex h-full w-full rounded-full bg-pine" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-pine" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function Splash() {
  return (
    <div className="min-h-dvh grid place-items-center">
      <div className="flex flex-col items-center gap-4">
        <Logo className="h-14 w-14 animate-pulse" />
        <div className="text-center">
          <p className="font-display font-extrabold text-[20px] tracking-tight">MyTimer</p>
          <p className="text-[12.5px] text-mut mt-1 flex items-center gap-2 justify-center">
            <I n="timer" className="h-4 w-4 spin-slow" />
            Opening your local data…
          </p>
        </div>
      </div>
    </div>
  );
}

function Shell() {
  const { ready, guestLocal } = useApp();
  const { user } = useAuth();
  const [accountOpen, setAccountOpen] = useState(false);
  const promptedGuestRef = useRef(false);

  /* After signing in with pre-login local data on this device, open the
     account dialog automatically so the user can move it into the account. */
  useEffect(() => {
    if (ready && guestLocal && !promptedGuestRef.current) {
      promptedGuestRef.current = true;
      setAccountOpen(true);
    }
  }, [ready, guestLocal]);

  const accountModalVal = useMemo(() => ({ openAccount: () => setAccountOpen(true) }), []);

  const [view, setView] = useState<View>(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      if (v && ALL_VIEWS.includes(v as View)) return v as View;
    } catch {
      /* fresh browser */
    }
    return "dashboard";
  });

  const go = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* ignore */
    }
    window.scrollTo({ top: 0 });
  };
  goFn = go;

  const navVal = useMemo(() => ({ view, go }), [view]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready) return <Splash />;

  return (
    <AccountModalContext.Provider value={accountModalVal}>
    <NavContext.Provider value={navVal}>
    <StudyPlayerProvider>
      <Sidebar view={view} go={go} />

      <header className="md:hidden sticky top-0 z-40 bg-bg/92 backdrop-blur-sm border-b border-line">
        <div className="h-14 px-4 flex items-center justify-between gap-2">
          <button type="button" className="flex items-center gap-2" onClick={() => go("timer")} aria-label="MyTimer home">
            <Logo className="h-8 w-8" />
            <span className="font-display font-extrabold text-[16.5px] tracking-tight">MyTimer</span>
          </button>
          <div className="flex items-center gap-1.5">
            <LivePill onClick={() => go("timer")} />
            <button
              type="button"
              className={`icon-btn h-10 w-10 border bg-surface relative ${
                user ? "border-pine/40 text-pine" : "border-line"
              }`}
              onClick={() => setAccountOpen(true)}
              aria-label={user ? "MyTimer Account and Cloud Sync" : "MyTimer Account — sign in to sync"}
              title={user ? "MyTimer Account" : "MyTimer Account — sign in"}
            >
              <I n="database" className="h-[18px] w-[18px]" />
              {user && <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-pine" />}
            </button>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="md:pl-[232px]">
        <div className="max-w-[1060px] mx-auto px-4 sm:px-6 py-5 sm:py-7 pb-[calc(96px+env(safe-area-inset-bottom))] md:pb-14">
          <div key={view} className="animate-view">
            {view === "dashboard" && <DashboardView />}
            {view === "timer" && <TimerView />}
            {view === "sources" && <StudySourcesView />}
            {view === "tasks" && <TasksView />}
            {view === "garden" && <GardenView />}
            {view === "entertainment" && <EntertainmentView />}
            {view === "stats" && <StatsView />}
            {view === "history" && <HistoryView />}
            {view === "heatmap" && <HeatmapView />}
            {view === "settings" && <SettingsView />}
          </div>
        </div>
      </main>

      <MobileNav view={view} go={go} />
      <AccountModal open={accountOpen} onClose={() => setAccountOpen(false)} />
      <Toasts />
    </StudyPlayerProvider>
    </NavContext.Provider>
    </AccountModalContext.Provider>
  );
}

/**
 * Chooses the local database scope before mounting the app state:
 *   - signed out → guest database (`tempo-tracker`, existing local data)
 *   - signed in  → private per-account database (`tempo-tracker-u-<id>`)
 * The key remounts AppProvider on account changes so no state can leak from
 * one account into another.
 */
function Root() {
  const { user, loading, isConfigured, passwordRecovery } = useAuth();
  const scope = user?.id ?? null;

  useMemo(() => {
    setDbScope(scope);
  }, [scope]);

  if (isConfigured && loading) return <Splash />;

  /* Password-reset email link: show the "choose a new password" form before
     mounting the app so the user can't miss it. */
  if (isConfigured && passwordRecovery) {
    return (
      <div className="min-h-screen grid place-items-center p-4">
        <div className="card p-6 w-full max-w-md">
          <AuthPanel />
        </div>
      </div>
    );
  }

  return (
    <AppProvider key={scope ?? "guest"} userId={scope}>
      <EntertainmentProvider key={`ent-${scope ?? "guest"}`} userId={scope}>
        <Shell />
      </EntertainmentProvider>
    </AppProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Root />
    </AuthProvider>
  );
}
