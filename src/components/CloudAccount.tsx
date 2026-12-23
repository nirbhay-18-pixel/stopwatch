/* ---------------------------------------------------------------------------
   CloudAccount — one reusable panel for signing in and saving progress to
   Supabase. It is rendered:
     • in the global "Account" dialog (sidebar / mobile header / dashboard),
     • in Settings → Cloud Sync.

   Three states:
     1. Supabase not connected yet → quick-connect form (URL + anon key).
     2. Connected, signed out       → sign in / create account / forgot password.
     3. Signed in                   → sync status, Sync now, move local data,
                                      sign out.
   --------------------------------------------------------------------------- */
import { useState } from "react";
import { useApp } from "../state/AppContext";
import { useAuth } from "../state/AuthContext";
import { Btn, Confirm, Field, I, Modal, type IconName } from "./ui";
import { AuthPanel } from "./AuthScreen";
import {
  clearRuntimeSupabaseConfig,
  saveRuntimeSupabaseConfig,
  supabaseConfigSource,
} from "../lib/supabase";

function AccountRow({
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
    <div className="flex items-center gap-3.5 py-3.5 first:pt-0 last:pb-0">
      <span className="h-10 w-10 rounded-lg bg-raise text-mut grid place-items-center shrink-0">
        <I n={icon} className="h-[18px] w-[18px]" />
      </span>
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-[14px] leading-tight">{title}</p>
        <p className="text-[12.5px] text-mut mt-0.5 leading-snug break-words">{desc}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/* ------------------------- quick connect (no env) ------------------------- */

function ConnectForm() {
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showEnv, setShowEnv] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = saveRuntimeSupabaseConfig(url, key);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    /* Reload so the auth client + providers start with the new project. */
    window.location.reload();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="h-10 w-10 rounded-lg bg-pine/12 text-pine grid place-items-center shrink-0">
          <I n="database" className="h-[18px] w-[18px]" />
        </span>
        <div>
          <p className="font-semibold text-[14px] leading-tight">Sign in &amp; save your progress to the cloud</p>
          <p className="text-[12.5px] text-mut mt-0.5 leading-snug">
            MyTimer works fully offline. Connect a free Supabase project once to create an account and keep your
            sessions, tasks and garden backed up across devices.
          </p>
        </div>
      </div>

      <ol className="space-y-2 text-[12.5px] leading-snug text-mut list-decimal pl-5">
        <li>
          Create a free project at{" "}
          <a
            href="https://supabase.com/dashboard"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-pine hover:underline"
          >
            supabase.com
          </a>{" "}
          (or open an existing one).
        </li>
        <li>
          In Supabase open <strong className="text-ink">SQL Editor → New query</strong>, paste the whole contents of{" "}
          <code className="bg-raise px-1 rounded text-[11.5px]">supabase/setup.sql</code> from the app folder and
          press <strong className="text-ink">Run</strong>. This creates the tables and security policies.
        </li>
        <li>
          In Supabase open <strong className="text-ink">Authentication → URL Configuration</strong> and add this
          site&rsquo;s address to <strong className="text-ink">Redirect URLs</strong> (so confirmation and password
          reset links return here).
        </li>
        <li>
          In Supabase open <strong className="text-ink">Project Settings → API</strong> and copy the{" "}
          <strong className="text-ink">Project URL</strong> and the <strong className="text-ink">anon public</strong>{" "}
          key.
        </li>
      </ol>

      <form onSubmit={submit} className="space-y-3">
        <Field label="Supabase project URL" htmlFor="connect-url">
          <input
            id="connect-url"
            type="url"
            className="input"
            placeholder="https://your-project.supabase.co"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </Field>
        <Field
          label="Anon public key"
          htmlFor="connect-key"
          hint="The long key labelled “anon public” (or “publishable”). Never paste the service_role / secret key."
        >
          <textarea
            id="connect-key"
            className="input font-mono text-[12px] min-h-[68px] resize-y"
            placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </Field>

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-danger/10 text-danger text-sm" role="alert">
            <I n="alert" className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex items-center gap-3 flex-wrap">
          <Btn type="submit" variant="primary" icon="lock">
            Connect &amp; enable login
          </Btn>
          <button
            type="button"
            className="text-[12.5px] font-semibold text-pine hover:underline"
            onClick={() => setShowEnv((v) => !v)}
          >
            {showEnv ? "Hide environment-variable setup" : "Prefer environment variables?"}
          </button>
        </div>
      </form>

      {showEnv && (
        <div className="rounded-xl bg-raise p-3 text-[12px] text-mut leading-relaxed space-y-2">
          <p>
            For a hosted deploy (e.g. Vercel), set these two variables instead of using the form above, then redeploy:
          </p>
          <pre className="bg-surface rounded-lg p-2.5 text-[11px] font-mono overflow-x-auto text-ink">
{`VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key`}
          </pre>
          <p>
            See <code className="bg-surface px-1 rounded">SUPABASE_SETUP.md</code> for the full guide.
          </p>
        </div>
      )}

      <p className="text-[11.5px] text-mut leading-relaxed flex items-start gap-2">
        <I n="lock" className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        <span>
          The connection is saved only in this browser. The anon public key is designed to be public — every row is
          protected by Row Level Security and only reachable with your signed-in session.
        </span>
      </p>
    </div>
  );
}

/* ------------------------------ main panel -------------------------------- */

export function CloudAccountPanel({ onDone }: { onDone?: () => void } = {}) {
  const app = useApp();
  const { user, logout, isConfigured } = useAuth();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [forceLogout, setForceLogout] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [confirmAdopt, setConfirmAdopt] = useState(false);
  const [adopting, setAdopting] = useState(false);

  if (!isConfigured) {
    return <ConnectForm />;
  }

  if (!user) {
    return (
      <div className="space-y-4">
        <AuthPanel />
        {supabaseConfigSource() === "runtime" && (
          <button
            type="button"
            className="text-[12px] font-semibold text-mut hover:text-danger hover:underline"
            onClick={() => {
              clearRuntimeSupabaseConfig();
              window.location.reload();
            }}
          >
            Disconnect this Supabase project from this browser
          </button>
        )}
      </div>
    );
  }

  const status = app.syncStatus;
  const guest = app.guestLocal;

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    const ok = await app.syncNow();
    if (!ok) {
      setSigningOut(false);
      setForceLogout("Couldn't reach the cloud to finish syncing.");
      return;
    }
    await logout();
    setSigningOut(false);
    setConfirmLogout(false);
    onDone?.();
  };

  const handleAdopt = async () => {
    setAdopting(true);
    const ok = await app.moveGuestDataIntoAccount();
    if (!ok) setAdopting(false);
  };

  const lastSyncText =
    status.lastSyncAt !== null
      ? `Last synced ${new Date(status.lastSyncAt).toLocaleString()}`
      : "Not synced yet.";

  return (
    <>
      <div className="divide-y divide-line">
        <AccountRow icon="database" title="Signed in" desc={user.email || "Unknown email"}>
          <span
            className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] px-2 py-1 rounded ${
              status.error ? "text-danger bg-danger/10" : "text-pine bg-pine/10"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${status.error ? "bg-danger" : "bg-pine"}`} />
            {status.syncing ? "Saving" : status.error ? "Sync issue" : "Saved to cloud"}
          </span>
        </AccountRow>
        <AccountRow icon="rotate" title="Cloud backup" desc={status.error ? status.error : lastSyncText}>
          <Btn size="sm" variant="soft" icon="rotate" onClick={() => void app.syncNow()} disabled={status.syncing}>
            {status.syncing ? "Saving…" : "Sync now"}
          </Btn>
        </AccountRow>
        {guest && (
          <AccountRow
            icon="upload"
            title="Local data found on this device"
            desc={`${guest.sessions} session${guest.sessions === 1 ? "" : "s"} · ${guest.tasks} task${guest.tasks === 1 ? "" : "s"} · ${guest.plants} plant${guest.plants === 1 ? "" : "s"}${guest.customCategories ? ` · ${guest.customCategories} custom categor${guest.customCategories === 1 ? "y" : "ies"}` : ""} are stored outside your account.`}
          >
            <div className="flex items-center gap-2 flex-wrap justify-end">
              <Btn size="sm" variant="primary" icon="upload" onClick={() => setConfirmAdopt(true)}>
                Move into my account
              </Btn>
              <Btn size="sm" variant="ghost" onClick={app.dismissGuestLocal}>
                Keep separate
              </Btn>
            </div>
          </AccountRow>
        )}
        <AccountRow
          icon="arrowRight"
          title="Sign out"
          desc="Removes this account's local copy from this device and signs you out. Your cloud backup stays under your account."
        >
          <Btn size="sm" variant="dangersoft" icon="arrowRight" onClick={() => setConfirmLogout(true)}>
            Sign out
          </Btn>
        </AccountRow>
      </div>
      <p className="mt-3 text-[11.5px] text-mut flex items-start gap-2 leading-relaxed">
        <I n="lock" className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        <span>
          Progress is saved to your Supabase account automatically a moment after every change and when you come back
          online. Cloud data is isolated per account by Row Level Security and only reachable with your signed-in
          session. Local data is stored per account in this browser and removed when you sign out.
        </span>
      </p>

      <Confirm
        open={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        onConfirm={() => void handleSignOut()}
        title="Sign out?"
        confirmLabel={signingOut ? "Signing out…" : "Sign out"}
        body={
          <>
            MyTimer will sync once more, then sign you out and <strong className="text-ink">remove this account&rsquo;s
            local copy</strong> from this device. Your cloud backup stays under your account and comes back when you
            sign in again.
          </>
        }
      />

      <Modal
        open={forceLogout !== null}
        onClose={() => setForceLogout(null)}
        title="Couldn't finish syncing"
        footer={
          <>
            <Btn variant="ghost" onClick={() => setForceLogout(null)}>
              Stay signed in
            </Btn>
            <Btn
              variant="danger"
              onClick={() => {
                setForceLogout(null);
                void logout();
              }}
            >
              Sign out and discard local changes
            </Btn>
          </>
        }
      >
        <p className="text-sm text-mut leading-relaxed">
          {forceLogout} If you sign out now, any changes made on this device since the last successful sync will be
          lost. Stay signed in, check your connection, and press <strong className="text-ink">Sync now</strong> first.
        </p>
      </Modal>

      <Confirm
        open={confirmAdopt}
        onClose={() => setConfirmAdopt(false)}
        onConfirm={() => void handleAdopt()}
        title="Move local data into your account?"
        confirmLabel={adopting ? "Moving…" : "Move into my account"}
        tone="primary"
        body={
          <>
            This copies your local-only data on this device ({guest?.sessions ?? 0} session
            {guest?.sessions === 1 ? "" : "s"}, {guest?.tasks ?? 0} task{guest?.tasks === 1 ? "" : "s"},{" "}
            {guest?.plants ?? 0} plant{guest?.plants === 1 ? "" : "s"}) into your account, then clears the local-only
            copy and reloads. Your cloud backup is merged, never overwritten.
          </>
        }
      />
    </>
  );
}

/** Global Account & sync dialog. */
export function AccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Account & cloud sync" wide>
      <CloudAccountPanel onDone={onClose} />
    </Modal>
  );
}
