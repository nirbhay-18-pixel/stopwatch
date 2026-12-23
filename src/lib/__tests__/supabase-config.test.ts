import { describe, expect, it } from "vitest";
import { validateSupabaseConfig } from "../supabase";

function fakeJwt(payload: Record<string, unknown>): string {
  const enc = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `${enc({ alg: "HS256", typ: "JWT" })}.${enc(payload)}.c2lnbmF0dXJl`;
}

const ANON_JWT = fakeJwt({ role: "anon", iss: "supabase" });
const SERVICE_JWT = fakeJwt({ role: "service_role", iss: "supabase" });

describe("validateSupabaseConfig (in-app quick connect)", () => {
  it("accepts an https project URL with a publishable anon key", () => {
    const res = validateSupabaseConfig("https://abc123.supabase.co/", ANON_JWT);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.config.url).toBe("https://abc123.supabase.co");
      expect(res.config.key).toBe(ANON_JWT);
    }
  });

  it("normalizes a project URL with a trailing path", () => {
    const res = validateSupabaseConfig("https://abc123.supabase.co/rest/v1", "sb_publishable_abcdefghijklmnopqrstuvwxyz");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.config.url).toBe("https://abc123.supabase.co");
  });

  it("allows http only for local Supabase instances", () => {
    expect(validateSupabaseConfig("http://127.0.0.1:54321", ANON_JWT).ok).toBe(true);
    expect(validateSupabaseConfig("http://localhost:54321", ANON_JWT).ok).toBe(true);
    expect(validateSupabaseConfig("http://abc123.supabase.co", ANON_JWT).ok).toBe(false);
  });

  it("rejects placeholder or malformed URLs", () => {
    expect(validateSupabaseConfig("https://your-project.supabase.co", ANON_JWT).ok).toBe(false);
    expect(validateSupabaseConfig("not a url", ANON_JWT).ok).toBe(false);
    expect(validateSupabaseConfig("", ANON_JWT).ok).toBe(false);
  });

  it("rejects secret / service_role keys", () => {
    const sbSecret = validateSupabaseConfig("https://abc123.supabase.co", "sb_secret_abcdefghijklmnopqrstuvwxyz");
    expect(sbSecret.ok).toBe(false);
    const service = validateSupabaseConfig("https://abc123.supabase.co", SERVICE_JWT);
    expect(service.ok).toBe(false);
    if (!service.ok) expect(service.error).toMatch(/secret|service_role/i);
  });

  it("rejects empty or too-short keys", () => {
    expect(validateSupabaseConfig("https://abc123.supabase.co", "").ok).toBe(false);
    expect(validateSupabaseConfig("https://abc123.supabase.co", "short").ok).toBe(false);
  });

  it("returns provider-neutral error messages for the UI", () => {
    const failures = [
      validateSupabaseConfig("not a url", ANON_JWT),
      validateSupabaseConfig("https://your-project.supabase.co", ANON_JWT),
      validateSupabaseConfig("https://abc123.supabase.co", ""),
      validateSupabaseConfig("https://abc123.supabase.co", "sb_secret_abcdefghijklmnopqrstuvwxyz"),
      validateSupabaseConfig("https://abc123.supabase.co", SERVICE_JWT),
      validateSupabaseConfig("https://abc123.supabase.co", "short"),
    ];
    for (const res of failures) {
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).not.toMatch(/supabase/i);
    }
  });
});
