import { createContext, useContext } from "react";
import {
  type BusinessProfile,
  type BusinessBankAccount,
  type PublicBusinessProfile,
  DEFAULT_BUSINESS_PROFILE,
  DEFAULT_BANK_ACCOUNTS,
} from "../types/businessProfile";

export interface BusinessProfileContextType {
  profile: BusinessProfile;
  bankAccounts: BusinessBankAccount[];
  defaultBankAccount: BusinessBankAccount | null;
  publicProfile: PublicBusinessProfile;
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  updateProfile: (profile: Partial<BusinessProfile>) => Promise<{ success: boolean; error?: string }>;
  updateBankAccounts: (accounts: BusinessBankAccount[]) => Promise<{ success: boolean; error?: string }>;
}

export const BusinessProfileContext = createContext<BusinessProfileContextType | null>(null);

export function useBusinessProfile(): BusinessProfileContextType {
  const ctx = useContext(BusinessProfileContext);
  if (!ctx) {
    return {
      profile: DEFAULT_BUSINESS_PROFILE,
      bankAccounts: DEFAULT_BANK_ACCOUNTS,
      defaultBankAccount: DEFAULT_BANK_ACCOUNTS[0],
      publicProfile: DEFAULT_BUSINESS_PROFILE,
      isLoading: false,
      error: null,
      refetch: async () => {},
      updateProfile: async () => ({ success: false, error: "Provider not mounted" }),
      updateBankAccounts: async () => ({ success: false, error: "Provider not mounted" }),
    };
  }
  return ctx;
}
