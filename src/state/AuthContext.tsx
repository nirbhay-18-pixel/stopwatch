/* ---------------------------------------------------------------------------
   Auth context — optional MyTimer Account authentication (Supabase backend).

   The app is local-first: when no cloud connection is configured (or nobody
   is signed in) everything works offline against the guest database. Signing
   in unlocks private Cloud Sync for that account.
   --------------------------------------------------------------------------- */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { getSupabase, isSupabaseConfigured, type DbProfile } from "../lib/supabase";
import { purgeUserDb } from "../lib/db";
import type { Session, User } from "@supabase/supabase-js";

export const MIN_PASSWORD_LENGTH = 8;

interface AuthState {
  user: User | null;
  profile: DbProfile | null;
  loading: boolean;
  error: string | null;
  /** True while the user arrived through a password-recovery email link. */
  passwordRecovery: boolean;
}

interface AuthContextValue extends AuthState {
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName?: string) => Promise<{ needsConfirmation: boolean }>;
  logout: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  clearError: () => void;
  clearPasswordRecovery: () => void;
  isConfigured: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function friendlyAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login credentials")) return "Incorrect email or password.";
  if (lower.includes("email not confirmed")) return "Please confirm your email first — check your inbox.";
  if (lower.includes("user already registered") || lower.includes("already been registered")) {
    return "An account with this email already exists. Try signing in instead.";
  }
  if (lower.includes("rate limit") || lower.includes("too many")) {
    return "Too many attempts — please wait a moment and try again.";
  }
  if (lower.includes("failed to fetch") || lower.includes("network")) {
    return "Couldn't reach the cloud — check your connection.";
  }
  if (lower.includes("password should be") || lower.includes("password is too short")) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (lower.includes("invalid api key") || lower.includes("no api key") || lower.includes("supabase")) {
    return "Cloud Service Error — please try again in a moment.";
  }
  /* Never surface provider-internal wording to the user. */
  return message.replace(/supabase/gi, "cloud") || "Cloud Service Error — please try again.";
}

function validateCredentials(email: string, password: string): string | null {
  const mail = email.trim();
  if (!mail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return "Enter a valid email address.";
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    profile: null,
    loading: true,
    error: null,
    passwordRecovery: false,
  });

  const supabase = getSupabase();
  const configured = isSupabaseConfigured();
  const userIdRef = useRef<string | null>(null);
  userIdRef.current = state.user?.id ?? null;

  const loadProfile = useCallback(
    async (userId: string) => {
      if (!supabase) return;
      try {
        const { data, error } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
        if (!error && data) {
          setState((s) => (s.user?.id === userId ? { ...s, profile: data } : s));
        }
      } catch {
        // Profile load failure is non-critical.
      }
    },
    [supabase],
  );

  /* --------------------------- initial session ---------------------------- */
  useEffect(() => {
    if (!supabase) {
      setState((s) => ({ ...s, loading: false }));
      return;
    }
    let alive = true;

    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (!alive) return;
        if (session?.user) {
          void loadProfile(session.user.id);
          setState((s) => ({
            ...s,
            user: session.user,
            loading: false,
            error: null,
          }));
        } else {
          setState((s) => ({ ...s, user: null, profile: null, loading: false, error: null }));
        }
      })
      .catch(() => {
        if (alive) setState((s) => ({ ...s, user: null, profile: null, loading: false, error: null }));
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        setState((s) => ({
          ...s,
          user: session?.user ?? s.user,
          passwordRecovery: true,
          loading: false,
          error: null,
        }));
        if (session?.user) void loadProfile(session.user.id);
        return;
      }
      if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "USER_UPDATED") && session?.user) {
        const nextUser = session.user;
        void loadProfile(nextUser.id);
        setState((s) => {
          /* Avoid replacing state on routine token refreshes when user identity is unchanged. */
          if (
            event === "TOKEN_REFRESHED" &&
            s.user?.id === nextUser.id &&
            s.user?.email === nextUser.email &&
            !s.loading &&
            !s.error
          ) {
            return s;
          }
          return {
            ...s,
            user: nextUser,
            loading: false,
            error: null,
          };
        });
      } else if (event === "SIGNED_OUT") {
        setState((s) => ({
          ...s,
          user: null,
          profile: null,
          loading: false,
          error: null,
          passwordRecovery: false,
        }));
      }
    });

    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, [supabase, loadProfile]);

  /* --------------------------- auth actions ------------------------------- */
  const login = useCallback(
    async (email: string, password: string) => {
      if (!supabase) throw new Error("Cloud sync is not configured.");
      const invalid = validateCredentials(email, password);
      if (invalid) {
        setState((s) => ({ ...s, error: invalid }));
        throw new Error(invalid);
      }
      setState((s) => ({ ...s, error: null }));
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) {
        const msg = friendlyAuthError(error.message);
        setState((s) => ({ ...s, error: msg }));
        throw new Error(msg);
      }
      // Session arrives through onAuthStateChange.
    },
    [supabase],
  );

  const register = useCallback(
    async (email: string, password: string, displayName?: string) => {
      if (!supabase) throw new Error("Cloud sync is not configured.");
      const invalid = validateCredentials(email, password);
      if (invalid) {
        setState((s) => ({ ...s, error: invalid }));
        throw new Error(invalid);
      }
      setState((s) => ({ ...s, error: null }));
      const redirectTo = typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : undefined;
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: redirectTo,
          data: { display_name: (displayName || "").trim().slice(0, 60) || email.trim() },
        },
      });
      if (error) {
        const msg = friendlyAuthError(error.message);
        setState((s) => ({ ...s, error: msg }));
        throw new Error(msg);
      }
      const needsConfirmation = !data.session;
      setState((s) => ({ ...s, error: null }));
      return { needsConfirmation };
    },
    [supabase],
  );

  const logout = useCallback(async () => {
    if (!supabase) return;
    const uid = userIdRef.current;
    setState((s) => ({ ...s, error: null }));
    try {
      await supabase.auth.signOut();
    } catch {
      /* Even if the network call fails, clear local auth state below. */
    }
    /* Remove this account's local database from the device. The cloud copy
       remains under the account and is restored on the next sign-in. */
    if (uid) {
      try {
        await purgeUserDb(uid);
      } catch {
        /* ignore */
      }
    }
    setState({ user: null, profile: null, loading: false, error: null, passwordRecovery: false });
  }, [supabase]);

  const resetPassword = useCallback(
    async (email: string) => {
      if (!supabase) throw new Error("Cloud sync is not configured.");
      const mail = email.trim();
      if (!mail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
        const msg = "Enter a valid email address.";
        setState((s) => ({ ...s, error: msg }));
        throw new Error(msg);
      }
      setState((s) => ({ ...s, error: null }));
      const redirectTo = typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : undefined;
      const { error } = await supabase.auth.resetPasswordForEmail(mail, { redirectTo });
      if (error) {
        const msg = friendlyAuthError(error.message);
        setState((s) => ({ ...s, error: msg }));
        throw new Error(msg);
      }
      setState((s) => ({ ...s, error: null }));
    },
    [supabase],
  );

  const updatePassword = useCallback(
    async (password: string) => {
      if (!supabase) throw new Error("Cloud sync is not configured.");
      if (password.length < MIN_PASSWORD_LENGTH) {
        const msg = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
        setState((s) => ({ ...s, error: msg }));
        throw new Error(msg);
      }
      setState((s) => ({ ...s, error: null }));
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        const msg = friendlyAuthError(error.message);
        setState((s) => ({ ...s, error: msg }));
        throw new Error(msg);
      }
      setState((s) => ({ ...s, error: null, passwordRecovery: false }));
    },
    [supabase],
  );

  const clearError = useCallback(() => setState((s) => ({ ...s, error: null })), []);
  const clearPasswordRecovery = useCallback(
    () => setState((s) => ({ ...s, passwordRecovery: false })),
    [],
  );

  const value: AuthContextValue = {
    ...state,
    login,
    register,
    logout,
    resetPassword,
    updatePassword,
    clearError,
    clearPasswordRecovery,
    isConfigured: configured,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

export type { Session, User };

