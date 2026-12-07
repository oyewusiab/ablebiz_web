import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  type BusinessProfile,
  type PublicBusinessProfile,
  DEFAULT_BUSINESS_PROFILE,
  DEFAULT_BANK_ACCOUNTS,
} from "../types/businessProfile";
import { BusinessProfileContext } from "./businessProfileContextBase";

/**
 * Lightweight, auth-free public business profile provider.
 * Strictly reads the anonymous `public_business_profile` view on the client
 * without importing AuthContext, RBAC, bank account management, or Suite modules.
 */
export function PublicBusinessProfileProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<BusinessProfile>(DEFAULT_BUSINESS_PROFILE);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPublicProfile = useCallback(async () => {
    if (typeof window === "undefined") return;
    try {
      setIsLoading(true);
      setError(null);
      const { supabase, supabaseEnabled } = await import("./supabaseClient");
      if (!supabaseEnabled || !supabase) return;

      const { data } = await supabase.from("public_business_profile").select("*").maybeSingle();
      if (data) {
        setProfile((prev) => ({
          ...prev,
          ...data,
        }));
      }
    } catch (err: any) {
      setError(err?.message || "Failed to load public business profile");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Defer anonymous profile hydration until after initial paint to protect LCP/TBT
    if (typeof window === "undefined") return;
    const schedule =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(() => void fetchPublicProfile(), { timeout: 2500 })
        : window.setTimeout(() => void fetchPublicProfile(), 1200);

    return () => {
      if (typeof window.cancelIdleCallback === "function" && typeof schedule === "number") {
        window.cancelIdleCallback(schedule);
      } else {
        window.clearTimeout(schedule as number);
      }
    };
  }, [fetchPublicProfile]);

  const publicProfile = useMemo<PublicBusinessProfile>(
    () => ({
      legal_name: profile.legal_name,
      trading_name: profile.trading_name,
      tagline: profile.tagline,
      business_description: profile.business_description,
      year_established: profile.year_established,
      award_badge: profile.award_badge,
      primary_phone: profile.primary_phone,
      secondary_phone: profile.secondary_phone,
      whatsapp_number: profile.whatsapp_number,
      whatsapp_number_intl: profile.whatsapp_number_intl,
      primary_email: profile.primary_email,
      secondary_email: profile.secondary_email,
      support_email: profile.support_email,
      website_url: profile.website_url,
      address_line_1: profile.address_line_1,
      address_line_2: profile.address_line_2,
      city: profile.city,
      lga: profile.lga,
      state: profile.state,
      country: profile.country,
      logo_url: profile.logo_url,
      document_disclaimer: profile.document_disclaimer,
    }),
    [profile]
  );

  const value = useMemo(
    () => ({
      profile,
      bankAccounts: DEFAULT_BANK_ACCOUNTS,
      defaultBankAccount: null,
      publicProfile,
      isLoading,
      error,
      refetch: fetchPublicProfile,
      updateProfile: async () => ({
        success: false,
        error: "Profile updates are restricted to ABLEBIZ Suite.",
      }),
      updateBankAccounts: async () => ({
        success: false,
        error: "Bank account updates are restricted to ABLEBIZ Suite.",
      }),
    }),
    [profile, publicProfile, isLoading, error, fetchPublicProfile]
  );

  return (
    <BusinessProfileContext.Provider value={value}>
      {children}
    </BusinessProfileContext.Provider>
  );
}
