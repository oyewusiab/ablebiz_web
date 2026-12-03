/**
 * Privacy-conscious first-touch UTM & landing-page attribution helper.
 * Stores only non-PII campaign query parameters in sessionStorage
 * (automatically cleared when the browser tab/session closes).
 */

export const UTM_SESSION_KEY = "ablebiz_session_attribution";

export interface SessionAttribution {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  landing_page?: string;
}

function cleanParam(val: string | null): string | undefined {
  if (!val) return undefined;
  const trimmed = val.trim().slice(0, 120);
  return trimmed || undefined;
}

export function captureSessionAttribution(pathname: string, search: string): SessionAttribution {
  if (typeof window === "undefined") return {};
  try {
    const existingRaw = sessionStorage.getItem(UTM_SESSION_KEY);
    const existing: SessionAttribution = existingRaw ? JSON.parse(existingRaw) : {};
    const sp = new URLSearchParams(search);

    const incomingSource = cleanParam(sp.get("utm_source"));
    const incomingMedium = cleanParam(sp.get("utm_medium"));
    const incomingCampaign = cleanParam(sp.get("utm_campaign"));
    const incomingTerm = cleanParam(sp.get("utm_term"));
    const incomingContent = cleanParam(sp.get("utm_content"));

    const next: SessionAttribution = {
      landing_page: existing.landing_page || pathname,
      utm_source: incomingSource || existing.utm_source,
      utm_medium: incomingMedium || existing.utm_medium,
      utm_campaign: incomingCampaign || existing.utm_campaign,
      utm_term: incomingTerm || existing.utm_term,
      utm_content: incomingContent || existing.utm_content,
    };

    sessionStorage.setItem(UTM_SESSION_KEY, JSON.stringify(next));
    return next;
  } catch {
    return {};
  }
}

export function getSessionAttribution(): SessionAttribution {
  if (typeof window === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(UTM_SESSION_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as SessionAttribution) : {};
  } catch {
    return {};
  }
}
