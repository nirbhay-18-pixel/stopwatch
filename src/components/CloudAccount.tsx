/* ---------------------------------------------------------------------------
   CloudAccount — one reusable panel for MyTimer Account sign-in and Cloud Sync.
   It is rendered:
     • in the global "MyTimer Account" dialog (sidebar / mobile header),
     • in Settings → Cloud Sync.

   Three states:
     1. No cloud connection yet     → "Connect Cloud Account" form.
     2. Connected, signed out       → sign in / create account / forgot password.
     3. Signed in                   → sync status, Sync now, move local data,
                                      sign out.

   Customer-facing copy uses MyTimer terminology only ("MyTimer Account",
   "Cloud Sync", "Cloud Storage", "Connected", "Syncing", "Sync Failed");
   backend provider details live in the developer docs, not in the UI.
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

/* --------------------------- connect cloud account ------------------------ */

function ConnectForm() {
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showSetup, setShowSetup] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = saveRuntimeSupabaseConfig(url, key);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    /* Reload so the auth client + providers start with the new cloud connection. */
    window.location.reload();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="h-10 w-10 rounded-lg bg-pine/12 text-pine grid place-items-center shrink-0">
          <I n="database" className="h-[18px] w-[18px]" />
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-semibold text-[14px] leading-tight">Connect Cloud Account</p>
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.12em] px-2 py-0.5 rounded text-mut bg-raise">
              <span className="h-1.5 w-1.5 rounded-full bg-mut" />
              Not Connected
            </span>
          </div>
          <p className="text-[12.5px] text-mut mt-1 leading-snug">
            MyTimer works fully offline. Connect your MyTimer Account to back up your sessions, tasks and garden to
            Cloud Storage and sync them across devices.
          </p>
        </div>
      </div>

      <form onSubmit={submit} className="space-y-3">
        <Field label="Cloud Connection URL" htmlFor="connect-url">
          <input
            id="connect-url"
            type="url"
            className="input"
            placeholder="https://cloud.example.com"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </Field>
        <Field
          label="Cloud Connection Key"
          htmlFor="connect-key"
          hint="Use the publishable (public) key from your cloud dashboard — never a secret key."
        >
          <textarea
            id="connect-key"
            className="input font-mono text-[12px] min-h-[68px] resize-y"
            placeholder="Paste your publishable cloud key"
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
            Connect Cloud Account
          </Btn>
          <button
            type="button"
            className="text-[12.5px] font-semibold text-pine hover:underline"
            onClick={() => setShowSetup((v) => !v)}
            aria-expanded={showSetup}
          >
            {showSetup ? "Hide setup guide" : "Setting up Cloud Sync for a deployment?"}
          </button>
        </div>
      </form>

      {showSetup && (
        <div className="rounded-xl bg-raise p-3 text-[12px] text-mut leading-relaxed space-y-2">
          <p className="font-semibold text-ink">Deployment setup guide</p>
          <p>
            Cloud Sync runs on a cloud backend that you configure for this deployment. Add its connection URL and
            publishable key above, or provide them as deployment environment variables so every visitor gets the
            sign-in option automatically (environment variables take precedence).
          </p>
          <p>
            Before going live, initialise the cloud database (tables, functions and account-level access policies) and
            allow this site&rsquo;s address in the authentication redirect settings. The developer setup guide in{" "}
            <code className="bg-surface px-1 rounded">README.md</code> lists the exact SQL files, environment variable
            names and redirect URLs.
          </p>
          <p>
            Only the publishable (public) key belongs in the browser. Never paste a secret or service key into this
            form or into a client-side environment variable.
          </p>
        </div>
      )}

      <p className="text-[11.5px] text-mut leading-relaxed flex items-start gap-2">
        <I n="lock" className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        <span>
          The connection is saved only in this browser. The publishable key is designed to be public — your data is
          protected by account-level access rules and only reachable while you are signed in.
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
            Disconnect this cloud connection from this browser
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

  const badgeMeta: Record<typeof status.state, { label: string; cls: string; dot: string }> = {
    connected: { label: "Connected", cls: "text-pine bg-pine/10", dot: "bg-pine" },
    syncing: { label: "Syncing", cls: "text-study bg-study/12", dot: "bg-study" },
    synced: { label: "Synced", cls: "text-pine bg-pine/10", dot: "bg-pine" },
    offline: { label: "Offline", cls: "text-mut bg-raise", dot: "bg-mut" },
    error: { label: "Sync failed", cls: "text-danger bg-danger/10", dot: "bg-danger" },
    auth_expired: { label: "Authentication expired", cls: "text-danger bg-danger/10", dot: "bg-danger" },
  };
  const badge = badgeMeta[status.state];

  const syncDetails = (() => {
    if (status.error) return status.error;
    const parts: string[] = [];
    if (status.lastSyncAt !== null) {
      parts.push(`Last synced ${new Date(status.lastSyncAt).toLocaleString()}`);
    } else {
      parts.push("Not synced yet.");
    }
    if (status.pendingCount > 0) {
      parts.push(
        `${status.pendingCount} pending change${status.pendingCount === 1 ? "" : "s"} queued locally`,
      );
    }
    return parts.join(" · ");
  })();

  return (
    <>
      <div className="divide-y divide-line">
        <AccountRow icon="database" title="MyTimer Account" desc={user.email || "Unknown email"}>
          <span
            className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] px-2 py-1 rounded ${badge.cls}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
            {badge.label}
          </span>
        </AccountRow>
        <AccountRow icon="rotate" title="Cloud Storage" desc={syncDetails}>
          {status.state === "auth_expired" ? (
            <Btn size="sm" variant="primary" icon="lock" onClick={() => setConfirmLogout(true)}>
              Sign in again
            </Btn>
          ) : (
            <Btn
              size="sm"
              variant="soft"
              icon="rotate"
              onClick={() => void app.syncNow()}
              disabled={status.syncing || status.state === "offline"}
            >
              {status.syncing ? "Syncing…" : status.state === "offline" ? "Offline" : "Sync Now"}
            </Btn>
          )}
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
          Progress is saved to your MyTimer Account automatically a moment after every change and when you come back
          online. Your cloud data is private to your account and only accessible while you are signed in. Local data
          is stored per account in this browser and removed when you sign out.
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

/** Global MyTimer Account & Cloud Sync dialog. */
export function AccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="MyTimer Account" wide>
      <CloudAccountPanel onDone={onClose} />
    </Modal>
  );
}
