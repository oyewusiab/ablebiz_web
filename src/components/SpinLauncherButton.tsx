import { useState } from "react";
import { Gift, X } from "lucide-react";
import { useLocation } from "react-router-dom";
import { useGamification } from "../gamification/GamificationProvider";

const LAUNCHER_DISMISSED_KEY = "ablebiz_spin_launcher_dismissed";

function isDismissedInitially(): boolean {
  try {
    return sessionStorage.getItem(LAUNCHER_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function SpinLauncherButton() {
  const { openSpin, isSpinOpen } = useGamification();
  const { pathname } = useLocation();
  const [dismissed, setDismissed] = useState<boolean>(() => isDismissedInitially());

  // Keep Spin & Win accessible without obstructing Admin Suite, survey, or dedicated enquiry/booking forms
  if (
    dismissed ||
    isSpinOpen ||
    pathname.startsWith("/admin") ||
    pathname === "/feedback" ||
    pathname === "/contact" ||
    pathname === "/book-consultation"
  ) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(LAUNCHER_DISMISSED_KEY, "1");
    } catch {
      // ignore storage restrictions
    }
  };

  return (
    <div className="fixed bottom-4 left-4 z-40 flex items-center gap-1 rounded-2xl bg-[#0A2558] p-1 text-white shadow-lg ring-1 ring-amber-400/40 sm:bottom-5 sm:left-5">
      <button
        type="button"
        onClick={() => openSpin("floating_launcher")}
        aria-label="Open ABLEBIZ Spin and Win reward wheel"
        className="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold text-white transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
      >
        <span className="grid h-6 w-6 place-items-center rounded-lg bg-amber-400 text-slate-950">
          <Gift className="h-3.5 w-3.5" />
        </span>
        <span>Spin & Win</span>
      </button>
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Dismiss Spin and Win button"
        className="rounded-xl p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
