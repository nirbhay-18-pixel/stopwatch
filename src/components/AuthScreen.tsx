/* ---------------------------------------------------------------------------
   AuthPanel — optional MyTimer Account sign in / register / password recovery
   card. Rendered inside the MyTimer Account dialog and Settings → Cloud Sync.
   The app itself never blocks on auth: everything works offline against local
   data until the user signs in.
   --------------------------------------------------------------------------- */
import { useEffect, useState } from "react";
import { MIN_PASSWORD_LENGTH, useAuth } from "../state/AuthContext";
import { Btn, Field, I } from "./ui";

type Mode = "login" | "register" | "forgot";

export function AuthPanel() {
  const {
    login,
    register,
    resetPassword,
    updatePassword,
    error,
    clearError,
    passwordRecovery,
    clearPasswordRecovery,
    loading: authLoading,
  } = useAuth();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (passwordRecovery) {
      setInfo(null);
      setPassword("");
      setConfirm("");
    }
  }, [passwordRecovery]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setInfo(null);
    setPassword("");
    setConfirm("");
    clearError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setInfo(null);
    clearError();
    try {
      if (mode === "login") {
        await login(email, password);
      } else if (mode === "register") {
        if (password !== confirm) {
          setInfo("Passwords don't match.");
          return;
        }
        const res = await register(email, password, displayName);
        if (res.needsConfirmation) {
          setInfo("Check your inbox to confirm your email, then sign in here.");
          setMode("login");
          setPassword("");
          setConfirm("");
        }
      } else {
        await resetPassword(email);
        setInfo("If an account exists for that email, a reset link is on its way.");
      }
    } catch {
      // AuthContext exposes the friendly error message.
    } finally {
      setBusy(false);
    }
  };

  const handleRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setInfo(null);
    clearError();
    try {
      if (password !== confirm) {
        setInfo("Passwords don't match.");
        return;
      }
      await updatePassword(password);
      setInfo("Password updated. You're signed in.");
      setPassword("");
      setConfirm("");
    } catch {
      // AuthContext exposes the friendly error message.
    } finally {
      setBusy(false);
    }
  };

  if (passwordRecovery) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <span className="h-10 w-10 rounded-lg bg-pine/12 text-pine grid place-items-center shrink-0">
            <I n="lock" className="h-[18px] w-[18px]" />
          </span>
          <div>
            <p className="font-semibold text-[14px] leading-tight">Choose a new password</p>
            <p className="text-[12.5px] text-mut mt-0.5 leading-snug">
              You opened a password reset link. Pick a new password for your account.
            </p>
          </div>
        </div>
        <form onSubmit={handleRecovery} className="space-y-3">
          <Field label="New password" htmlFor="recovery-password">
            <input
              id="recovery-password"
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={MIN_PASSWORD_LENGTH}
              autoComplete="new-password"
              required
            />
          </Field>
          <Field label="Confirm new password" htmlFor="recovery-confirm">
            <input
              id="recovery-confirm"
              type="password"
              className="input"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              minLength={MIN_PASSWORD_LENGTH}
              autoComplete="new-password"
              required
            />
          </Field>
          {info && <p className="text-[12.5px] text-pine font-semibold">{info}</p>}
          {error && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-danger/10 text-danger text-sm" role="alert">
              <I n="alert" className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          <div className="flex items-center gap-2">
            <Btn type="submit" variant="primary" disabled={busy || authLoading}>
              {busy ? "Saving…" : "Update password"}
            </Btn>
            <Btn variant="ghost" onClick={clearPasswordRecovery} disabled={busy}>
              Cancel
            </Btn>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="h-10 w-10 rounded-lg bg-pine/12 text-pine grid place-items-center shrink-0">
          <I n="database" className="h-[18px] w-[18px]" />
        </span>
        <div>
          <p className="font-semibold text-[14px] leading-tight">MyTimer Account</p>
          <p className="text-[12.5px] text-mut mt-0.5 leading-snug">
            Optional Cloud Sync. Your data stays on this device until you sign in — sign in to back it up to Cloud
            Storage privately and sync it across devices.
          </p>
        </div>
      </div>

      {mode !== "forgot" && (
        <div className="flex gap-1 p-1 bg-raise rounded-lg" role="tablist" aria-label="Account action">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            onClick={() => switchMode("login")}
            className={`flex-1 py-2 rounded-md text-sm font-semibold transition-all ${
              mode === "login" ? "bg-surface text-ink shadow-sm" : "text-mut hover:text-ink"
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            onClick={() => switchMode("register")}
            className={`flex-1 py-2 rounded-md text-sm font-semibold transition-all ${
              mode === "register" ? "bg-surface text-ink shadow-sm" : "text-mut hover:text-ink"
            }`}
          >
            Create account
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        {mode === "register" && (
          <Field label="Display name" htmlFor="auth-display-name" hint="Optional">
            <input
              id="auth-display-name"
              type="text"
              className="input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Your name"
              autoComplete="name"
              maxLength={60}
            />
          </Field>
        )}

        <Field label="Email" htmlFor="auth-email">
          <input
            id="auth-email"
            type="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            required
            autoComplete="email"
          />
        </Field>

        {mode !== "forgot" && (
          <Field
            label="Password"
            htmlFor="auth-password"
            hint={mode === "register" ? `At least ${MIN_PASSWORD_LENGTH} characters.` : undefined}
          >
            <input
              id="auth-password"
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              minLength={MIN_PASSWORD_LENGTH}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
            />
          </Field>
        )}

        {mode === "register" && (
          <Field label="Confirm password" htmlFor="auth-confirm">
            <input
              id="auth-confirm"
              type="password"
              className="input"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="••••••••"
              required
              minLength={MIN_PASSWORD_LENGTH}
              autoComplete="new-password"
            />
          </Field>
        )}

        {info && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-pine/10 text-pine text-[13px] font-semibold" role="status">
            <I n="info" className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{info}</span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-danger/10 text-danger text-sm" role="alert">
            <I n="alert" className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex items-center gap-3 flex-wrap">
          <Btn type="submit" variant="primary" disabled={busy || authLoading}>
            {busy ? (
              <>
                <span className="h-4 w-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                {mode === "login" ? "Signing in…" : mode === "register" ? "Creating account…" : "Sending…"}
              </>
            ) : mode === "login" ? (
              "Sign in"
            ) : mode === "register" ? (
              "Create account"
            ) : (
              "Send reset link"
            )}
          </Btn>
          {mode === "login" && (
            <button
              type="button"
              className="text-[12.5px] font-semibold text-pine hover:underline"
              onClick={() => switchMode("forgot")}
            >
              Forgot password?
            </button>
          )}
          {mode === "forgot" && (
            <button
              type="button"
              className="text-[12.5px] font-semibold text-pine hover:underline"
              onClick={() => switchMode("login")}
            >
              Back to sign in
            </button>
          )}
        </div>
      </form>

      <p className="text-[11.5px] text-mut leading-relaxed flex items-start gap-2">
        <I n="lock" className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        <span>
          Traffic is encrypted with HTTPS and every account&rsquo;s cloud data is private to that account. Your
          password is handled by Secure Authentication and never stored by MyTimer. This is not end-to-end
          encryption — an export of your JSON backup is always available in Settings.
        </span>
      </p>
    </div>
  );
}
