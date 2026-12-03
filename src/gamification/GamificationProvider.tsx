import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react";
import { useLocation } from "react-router-dom";
import { type SpinRewardOption } from "../content/gamification";
import { useSiteConfig } from "../referrals/siteConfig";
import { fetchActiveSpinRewardConfigs } from "../lib/supabaseApi";
import { invalidateCampaignCache } from "../lib/campaignEngine";
import { SpinAndWinModal } from "./SpinAndWinModal";

type OpenSource =
  | "homepage_section"
  | "services_banner"
  | "floating_launcher"
  | "pricing_cta"
  | "manual";

type GamificationContextValue = {
  openSpin: (source?: OpenSource) => void;
  closeSpin: () => void;
  isSpinOpen: boolean;
  activeRewards: SpinRewardOption[];
  refreshCampaignBundle: () => Promise<void>;
};

const GamificationContext = createContext<GamificationContextValue | null>(null);

export function GamificationProvider({ children }: PropsWithChildren) {
  const location = useLocation();
  const { spinRewards } = useSiteConfig();
  const [isSpinOpen, setIsSpinOpen] = useState(false);
  const [openSource, setOpenSource] = useState<OpenSource>("manual");
  const [liveRewards, setLiveRewards] = useState<SpinRewardOption[] | null>(null);

  useEffect(() => {
    let mounted = true;
    fetchActiveSpinRewardConfigs()
      .then((rows) => {
        if (mounted && rows && rows.length > 0) {
          setLiveRewards(rows);
        }
      })
      .catch(() => {
        // Keep approved fallback display labels if offline
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Close modal if user navigates into the Admin Suite
  useEffect(() => {
    if (location.pathname.startsWith("/admin")) {
      setIsSpinOpen(false);
    }
  }, [location.pathname]);

  const activeRewards = useMemo(
    () => (liveRewards && liveRewards.length > 0 ? liveRewards : spinRewards),
    [liveRewards, spinRewards]
  );

  const openSpin = useCallback((source: OpenSource = "manual") => {
    setOpenSource(source);
    setIsSpinOpen(true);
  }, []);

  const closeSpin = useCallback(() => {
    setIsSpinOpen(false);
  }, []);

  const refreshCampaignBundle = useCallback(async () => {
    invalidateCampaignCache();
  }, []);

  const value = useMemo<GamificationContextValue>(
    () => ({
      openSpin,
      closeSpin,
      isSpinOpen,
      activeRewards,
      refreshCampaignBundle,
    }),
    [openSpin, closeSpin, isSpinOpen, activeRewards, refreshCampaignBundle]
  );

  return (
    <GamificationContext.Provider value={value}>
      {children}
      {!location.pathname.startsWith("/admin") && (
        <SpinAndWinModal
          open={isSpinOpen}
          onClose={closeSpin}
          source={openSource}
          rewards={activeRewards}
        />
      )}
    </GamificationContext.Provider>
  );
}

export function useGamification() {
  const ctx = useContext(GamificationContext);
  if (!ctx) throw new Error("useGamification must be used within GamificationProvider");
  return ctx;
}
