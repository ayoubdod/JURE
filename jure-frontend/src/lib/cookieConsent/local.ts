/** Client mirror of the last consent choice.

The API stores anonymous subjects in an HttpOnly cookie on the API host.
When the SPA runs on another origin (e.g. Vite → Django), a SameSite=Lax
cookie is often not resent on XHR, so GET returns decision:null and the
banner would reopen. This mirror keeps the UI stable and lets us re-PUT
to restore the server cookie.
*/

import type { ConsentDecision, ConsentWrite } from "./logic";

const KEY = "jure-cookie-consent";

export type LocalConsent = {
  action: string;
  functional: boolean;
  analytics: boolean;
  policy_version: string;
};

function isLocalConsent(value: unknown): value is LocalConsent {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.action === "string" &&
    typeof row.functional === "boolean" &&
    typeof row.analytics === "boolean" &&
    typeof row.policy_version === "string"
  );
}

export function readLocalConsent(): LocalConsent | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isLocalConsent(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeLocalConsent(decision: ConsentDecision | LocalConsent | null | undefined): void {
  if (!decision) return;
  const payload: LocalConsent = {
    action: decision.action,
    functional: decision.functional === true,
    analytics: decision.analytics === true,
    policy_version: decision.policy_version,
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(payload));
  } catch {
    // Quota / private mode — banner may still rely on the API cookie alone.
  }
}

export function clearLocalConsent(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

/** Prefer the API decision; fall back to a local mirror that matches the live policy. */
export function resolveDecision(
  apiDecision: ConsentDecision | null | undefined,
  policyVersion: string,
  local: LocalConsent | null = readLocalConsent(),
): ConsentDecision | null {
  if (apiDecision && apiDecision.stale !== true) return apiDecision;
  if (apiDecision?.stale === true) return apiDecision;
  if (!local || local.policy_version !== policyVersion) return apiDecision ?? null;
  return {
    action: local.action,
    functional: local.functional,
    analytics: local.analytics,
    policy_version: local.policy_version,
    stale: false,
    effective_functional: local.functional,
    effective_analytics: local.analytics,
  };
}

export function writeBodyFromLocal(local: LocalConsent): ConsentWrite {
  if (local.action === "accept_all") return { action: "accept_all" };
  if (local.action === "reject_non_essential") return { action: "reject_non_essential" };
  if (local.action === "withdraw") return { action: "withdraw" };
  return {
    action: "custom",
    functional: local.functional,
    analytics: local.analytics,
  };
}
