import { getSessionAttribution } from "./utm";

/**
 * Privacy-safe GA4 Analytics foundation.
 *
 * IMPORTANT:
 * - Remains completely INACTIVE unless the owner supplies a verified
 *   `VITE_GA4_MEASUREMENT_ID` (e.g., G-XXXXXXXXXX) in environment config.
 * - Never invents or loads placeholder measurement IDs.
 * - Never sends Personal Identifiable Information (name, email, phone).
 */

export type AblebizAnalyticsEvent =
  | "whatsapp_click"
  | "phone_click"
  | "consultation_submit"
  | "booking_complete"
  | "checklist_download";

export interface AnalyticsEventParams {
  service_name?: string;
  cta_location?: string;
  checklist_id?: string;
  meeting_location?: string;
  preferred_contact?: string;
}

const VALID_GA4_PATTERN = /^G-[A-Z0-9]{6,16}$/;

let ga4Initialized = false;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export function getConfiguredGa4MeasurementId(): string | null {
  const raw = (import.meta.env?.VITE_GA4_MEASUREMENT_ID as string | undefined)?.trim();
  if (!raw || !VALID_GA4_PATTERN.test(raw)) return null;
  return raw;
}

export function initGa4IfAuthorized(): boolean {
  if (typeof window === "undefined" || ga4Initialized) return ga4Initialized;
  const measurementId = getConfiguredGa4MeasurementId();
  if (!measurementId) return false;

  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag(...args: unknown[]) {
    window.dataLayer?.push(args);
  };
  window.gtag("js", new Date());
  window.gtag("config", measurementId, {
    send_page_view: false,
    anonymize_ip: true,
  });

  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  document.head.appendChild(script);

  ga4Initialized = true;
  return true;
}

export function trackPageView(path: string, title?: string): void {
  if (typeof window === "undefined") return;
  const measurementId = getConfiguredGa4MeasurementId();
  if (!measurementId || typeof window.gtag !== "function") return;

  window.gtag("event", "page_view", {
    page_path: path,
    page_title: title || document.title,
    page_location: window.location.href,
  });
}

export function trackAnalyticsEvent(
  eventName: AblebizAnalyticsEvent,
  params: AnalyticsEventParams = {}
): void {
  if (typeof window === "undefined") return;
  const measurementId = getConfiguredGa4MeasurementId();
  if (!measurementId || typeof window.gtag !== "function") return;

  const attribution = getSessionAttribution();

  window.gtag("event", eventName, {
    ...params,
    page_path: window.location.pathname,
    landing_page: attribution.landing_page,
    utm_source: attribution.utm_source,
    utm_medium: attribution.utm_medium,
    utm_campaign: attribution.utm_campaign,
  });
}
