/* ---------------------------------------------------------------------------
   Supabase client — reads credentials from Vite environment variables, or
   from a runtime configuration saved in this browser (Settings → Cloud Sync
   → Quick connect), so a user can connect a project without rebuilding.
   Never expose the service_role key in the frontend.
--------------------------------------------------------------------------- */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

const RUNTIME_CONFIG_KEY = "tempo.supabase.config.v1";

export interface SupabaseConfig {
  url: string;
  key: string;
}

function looksConfigured(url: string | undefined, key: string | undefined): boolean {
  if (!url || !key) return false;
  if (url.includes("your-project") || key === "your-anon-key-here") return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  } catch {
    return false;
  }
  return key.length >= 20;
}

/** Decode the `role` claim of a Supabase JWT key, if it is a JWT. */
function jwtRole(key: string): string | null {
  const parts = key.split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { role?: unknown };
    return typeof payload.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

function normalizeProjectUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (u.protocol !== "https:" && !(local && u.protocol === "http:")) return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

export type SupabaseConfigResult =
  | { ok: true; config: SupabaseConfig }
  | { ok: false; error: string };

/** Validate a project URL + anon public key before using or storing it. */
export function validateSupabaseConfig(url: string, key: string): SupabaseConfigResult {
  const normalized = normalizeProjectUrl(url);
  if (!normalized) {
    return { ok: false, error: "Enter your Supabase project URL, e.g. https://your-project.supabase.co" };
  }
  if (new URL(normalized).hostname.includes("your-project")) {
    return {
      ok: false,
      error: "That's the placeholder URL — copy your real Project URL from Supabase → Project Settings → API.",
    };
  }
  const k = key.trim();
  if (!k) return { ok: false, error: "Paste your anon public key from Supabase → Project Settings → API." };
  if (k.startsWith("sb_secret_") || jwtRole(k) === "service_role") {
    return {
      ok: false,
      error: "That is a secret / service_role key. Use the anon public (publishable) key instead — never put a secret key in the browser.",
    };
  }
  if (k.length < 20) {
    return { ok: false, error: "That key looks too short — copy the full anon public key from Supabase → Project Settings → API." };
  }
  return { ok: true, config: { url: normalized, key: k } };
}

function readRuntimeConfig(): SupabaseConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(RUNTIME_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SupabaseConfig>;
    if (typeof parsed.url !== "string" || typeof parsed.key !== "string") return null;
    const res = validateSupabaseConfig(parsed.url, parsed.key);
    return res.ok ? res.config : null;
  } catch {
    return null;
  }
}

/**
 * Save a Supabase project connection in this browser (localStorage).
 * The anon public key is safe to store client-side; RLS protects all data.
 * Callers should reload the page afterwards so the auth client re-initialises.
 */
export function saveRuntimeSupabaseConfig(url: string, key: string): SupabaseConfigResult {
  const res = validateSupabaseConfig(url, key);
  if (!res.ok) return res;
  try {
    window.localStorage.setItem(RUNTIME_CONFIG_KEY, JSON.stringify(res.config));
  } catch {
    return { ok: false, error: "Couldn't save the connection in this browser (storage blocked)." };
  }
  client = null;
  return res;
}

export function clearRuntimeSupabaseConfig(): void {
  try {
    window.localStorage.removeItem(RUNTIME_CONFIG_KEY);
  } catch {
    /* ignore */
  }
  client = null;
}

/** Where the active Supabase connection comes from. */
export function supabaseConfigSource(): "env" | "runtime" | null {
  if (looksConfigured(SUPABASE_URL, SUPABASE_ANON_KEY)) return "env";
  if (readRuntimeConfig()) return "runtime";
  return null;
}

function effectiveConfig(): SupabaseConfig | null {
  if (looksConfigured(SUPABASE_URL, SUPABASE_ANON_KEY)) {
    return { url: (SUPABASE_URL as string).replace(/\/+$/, ""), key: SUPABASE_ANON_KEY as string };
  }
  return readRuntimeConfig();
}

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  const cfg = effectiveConfig();
  if (!cfg) {
    return null;
  }
  if (!client) {
    client = createClient(cfg.url, cfg.key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: "pkce",
        storage: typeof window !== "undefined" ? window.localStorage : undefined,
      },
    });
  }
  return client;
}

export function isSupabaseConfigured(): boolean {
  return effectiveConfig() !== null;
}

export function supabaseProjectHost(): string | null {
  const cfg = effectiveConfig();
  if (!cfg) return null;
  try {
    return new URL(cfg.url).host;
  } catch {
    return null;
  }
}

/* ---------------------------------------------------------------------------
   Database types — match the SQL schema
--------------------------------------------------------------------------- */
export interface DbProfile {
  id: string;
  email: string;
  display_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbCategory {
  id: string;
  user_id: string;
  mode: "study" | "other";
  name: string;
  description: string | null;
  is_custom: boolean;
  created_at: string;
  updated_at: string;
}

export interface DbSession {
  id: string;
  user_id: string;
  mode: "study" | "other";
  category: string;
  topic: string;
  task: string;
  timer_type: "stopwatch" | "countdown";
  started_at: number;
  ended_at: number;
  duration: number;
  paused_ms: number;
  continues_session_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbSegment {
  id: string;
  user_id: string;
  session_id: string;
  started_at: number;
  ended_at: number | null;
  duration: number;
  paused_ms: number;
  created_at: string;
  updated_at: string;
}

export interface DbLap {
  id: string;
  user_id: string;
  session_id: string;
  lap_number: number;
  timestamp: number;
  lap_duration: number;
  total_elapsed: number;
  remaining: number | null;
  created_at: string;
  updated_at: string;
}
