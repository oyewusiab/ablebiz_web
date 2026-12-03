import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Gift, Loader2, MessageCircle, Sparkles, X } from "lucide-react";
import { type SpinRewardOption, type SpinRewardType } from "../content/gamification";
import { buildWhatsAppLink } from "../content/site";
import { Button } from "../components/ui/Button";
import {
  awardRewardToUser,
  getOrCreateSpinUser,
  type SpinReward,
  type SpinUser,
} from "./storage";
import { downloadAblebizEbookPdf } from "../utils/ebookPdf";
import { supabaseEnabled } from "../lib/supabaseClient";
import { rpcCreateSpinAndReward } from "../lib/supabaseApi";
import { getSessionReferralCode } from "../referrals/useReferralUrl";
import { useSiteConfig } from "../referrals/siteConfig";

type Props = {
  open: boolean;
  onClose: () => void;
  source?: string;
  rewards?: SpinRewardOption[];
};

const SEGMENT_COLORS = [
  "#0A2558", // Deep Navy
  "#E5A00D", // Warm Gold
  "#1E40AF", // Royal Blue
  "#D97706", // Amber 600
  "#081E48", // Dark Navy
  "#F59E0B", // Marigold
];

function copyText(text: string) {
  return navigator.clipboard?.writeText(text);
}

export function SpinAndWinModal({ open, onClose, source, rewards }: Props) {
  const { spinRewards: fallbackRewards } = useSiteConfig();
  const spinRewards = rewards && rewards.length > 0 ? rewards : fallbackRewards;

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [sendToWhatsApp, setSendToWhatsApp] = useState(true);

  const [user, setUser] = useState<SpinUser | null>(null);
  const [reward, setReward] = useState<SpinReward | null>(null);

  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const pendingRewardType = useRef<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const [justCopied, setJustCopied] = useState<string | null>(null);
  const [spinError, setSpinError] = useState<string | null>(null);
  const [spinNotice, setSpinNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusAnnouncement, setStatusAnnouncement] = useState("");

  // Reset transient spin state whenever modal opens
  useEffect(() => {
    if (!open) return;
    setSpinning(false);
    setRotation(0);
    pendingRewardType.current = null;
    setJustCopied(null);
    setSpinError(null);
    setSpinNotice(null);
    setIsSubmitting(false);
    setStatusAnnouncement("");
  }, [open]);

  // Keyboard accessibility: Escape closes modal when open
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const wheelStyle = useMemo(() => {
    const stops: string[] = [];
    const n = spinRewards.length || 1;
    for (let i = 0; i < n; i++) {
      const start = (i / n) * 100;
      const end = ((i + 1) / n) * 100;
      const color = SEGMENT_COLORS[i % SEGMENT_COLORS.length];
      stops.push(`${color} ${start}% ${end}%`);
    }
    return {
      backgroundImage: `conic-gradient(${stops.join(",")})`,
      transform: `rotate(${rotation}deg)`,
    } as React.CSSProperties;
  }, [rotation, spinRewards]);

  const phoneDigits = phone.replace(/\D/g, "");
  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const canSpin =
    !spinning &&
    !isSubmitting &&
    name.trim().length >= 2 &&
    isEmailValid &&
    phoneDigits.length >= 7 &&
    !reward;

  const whatsapp = useMemo(() => {
    if (!reward) {
      return buildWhatsAppLink(
        "Hello ABLEBIZ, I want to register my business. Please guide me on the next steps."
      );
    }

    const text =
      `Hello ABLEBIZ, I just spun the Spin & Win wheel and got: ${reward.title}.\n` +
      `Reward code: ${reward.code}\n\n` +
      `Name: ${name || user?.name || "-"}\n` +
      `Phone: ${phone || user?.phone || "-"}\n` +
      `Email: ${email || user?.email || "-"}\n` +
      (source ? `Source: ${source}\n` : "") +
      "\nPlease guide me on how to redeem this reward and start my registration.";

    return buildWhatsAppLink(text);
  }, [reward, name, phone, email, user, source]);

  const onSpin = async () => {
    if (!canSpin) return;
    setSpinError(null);
    setSpinNotice(null);

    // Strictly require backend validation — never generate unverified client-side rewards
    if (!supabaseEnabled) {
      const msg =
        "Spin & Win reward verification is temporarily unavailable. Please try again shortly or contact us on WhatsApp.";
      setSpinError(msg);
      setStatusAnnouncement(msg);
      return;
    }

    setIsSubmitting(true);
    setStatusAnnouncement("Validating eligibility and spinning the wheel...");

    try {
      const refCode = getSessionReferralCode();
      const searchParams = new URLSearchParams(window.location.search);
      const res = await rpcCreateSpinAndReward({
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        referredBy: refCode,
        consentMarketing: true,
        pagePath: window.location.pathname,
        utmSource: searchParams.get("utm_source") || undefined,
        utmMedium: searchParams.get("utm_medium") || undefined,
        utmCampaign: searchParams.get("utm_campaign") || undefined,
      });

      if (!res?.reward_type || !res?.reward_code) {
        throw new Error(
          "Reward verification did not return a valid code. Please try again or contact support."
        );
      }

      const chosenRewardType: SpinRewardType = res.reward_type;
      const matchingConfig = spinRewards.find((r) => r.type === chosenRewardType);
      const rewardTitle = res.reward_title || matchingConfig?.title || "ABLEBIZ Reward";
      const rewardCode = res.reward_code;

      if (res.note === "existing_spin") {
        const notice =
          "A Spin & Win reward is already registered for this contact. Your verified reward details are shown below.";
        setSpinNotice(notice);
        setStatusAnnouncement(notice);
      }

      // Mirror verified server reward locally for display consistency
      const created = getOrCreateSpinUser({ name, email, phone });
      setUser(created);

      const awarded = awardRewardToUser(created.id, chosenRewardType);
      awarded.type = chosenRewardType;
      awarded.code = rewardCode;
      awarded.title = rewardTitle;
      setReward({ ...awarded });

      const idx = Math.max(
        0,
        spinRewards.findIndex((rew) => rew.type === chosenRewardType)
      );
      pendingRewardType.current = chosenRewardType;

      const n = spinRewards.length || 1;
      const segment = 360 / n;
      const chosenCenter = idx * segment + segment / 2;
      const stopAt = 360 - chosenCenter;
      const baseSpins = 8;
      const jitter = Math.random() * (segment * 0.25) - segment * 0.125;
      const next = rotation + baseSpins * 360 + stopAt + jitter;

      setSpinning(true);
      setIsSubmitting(false);
      window.setTimeout(() => setRotation(next), 20);
    } catch (err: any) {
      console.error("[SpinAndWinModal] Backend spin verification error:", err);
      const msg =
        err?.message ||
        "We could not verify your Spin & Win entry right now. Please check your details and try again.";
      setSpinError(msg);
      setStatusAnnouncement(msg);
      setIsSubmitting(false);
    }
  };

  const onWheelTransitionEnd = () => {
    if (!spinning) return;
    setSpinning(false);

    if (reward) {
      setStatusAnnouncement(`Congratulations! You won ${reward.title}. Code: ${reward.code}.`);
    }

    if (reward?.type === "free_ebook") {
      try {
        downloadAblebizEbookPdf();
      } catch {
        // ignore download block
      }
    }

    if (sendToWhatsApp && reward) {
      window.open(whatsapp, "_blank", "noreferrer");
    }
  };

  const copyWithToast = async (label: string, value: string) => {
    try {
      await copyText(value);
      setJustCopied(label);
      setStatusAnnouncement(`${label} copied to clipboard.`);
      window.setTimeout(() => setJustCopied(null), 1600);
    } catch {
      setJustCopied("Copy failed");
      window.setTimeout(() => setJustCopied(null), 1600);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spin-win-modal-title"
      style={{ colorScheme: "light" }}
      onClick={onClose}
    >
      <div className="flex min-h-full items-center justify-center p-3 sm:p-4 py-6 sm:py-8">
        <div className="w-full max-w-4xl" onClick={(e) => e.stopPropagation()}>
          <div className="rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden text-slate-900">
            <div className="p-5 sm:p-8">
              <div className="sr-only" role="status" aria-live="polite">
                {statusAnnouncement}
              </div>

              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2
                    id="spin-win-modal-title"
                    className="inline-flex items-center gap-2 text-xl font-black text-[#0A2558]"
                  >
                    <Sparkles className="h-6 w-6 text-amber-500" /> ABLEBIZ Spin & Win
                  </h2>
                  <p className="mt-1 text-sm text-slate-600 font-medium">
                    Unlock a verified instant bonus for your CAC registration or business advisory session.
                  </p>
                </div>
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={onClose}
                  aria-label="Close Spin and Win modal"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 border border-slate-200 px-3.5 py-2 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-200 transition-all shadow-xs shrink-0"
                >
                  <X className="h-4 w-4" /> Close
                </button>
              </div>

              <div className="mt-6 grid gap-8 lg:grid-cols-[0.95fr_1.05fr] lg:items-start">
                <div className="space-y-6">
                  <div className="rounded-2xl bg-amber-500/10 p-3.5 text-xs font-bold text-amber-900 ring-1 ring-amber-500/30 uppercase tracking-wider">
                    Verified Customer Engagement Reward • One Spin Per Contact
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      onSpin();
                    }}
                    className="grid gap-4"
                  >
                    <label className="grid min-w-0 gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Full Name
                      <input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        disabled={spinning || isSubmitting || Boolean(reward)}
                        className="h-12 w-full min-w-0 rounded-xl bg-white px-4 text-sm font-semibold text-slate-900 ring-1 ring-slate-300 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 transition-all disabled:bg-slate-50"
                        placeholder="Your full name"
                        required
                      />
                    </label>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="grid min-w-0 gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Email
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          disabled={spinning || isSubmitting || Boolean(reward)}
                          className="h-12 w-full min-w-0 rounded-xl bg-white px-4 text-sm font-semibold text-slate-900 ring-1 ring-slate-300 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 transition-all disabled:bg-slate-50"
                          placeholder="hello@example.com"
                          required
                        />
                      </label>
                      <label className="grid min-w-0 gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Phone (WhatsApp)
                        <input
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          disabled={spinning || isSubmitting || Boolean(reward)}
                          className="h-12 w-full min-w-0 rounded-xl bg-white px-4 text-sm font-semibold text-slate-900 ring-1 ring-slate-300 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 transition-all disabled:bg-slate-50"
                          placeholder="e.g., 0816..."
                          required
                        />
                      </label>
                    </div>

                    <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sendToWhatsApp}
                        onChange={(e) => setSendToWhatsApp(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                      />
                      Open WhatsApp automatically after spin to redeem
                    </label>

                    {spinNotice && (
                      <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs font-semibold text-blue-900">
                        {spinNotice}
                      </div>
                    )}

                    {spinError && (
                      <div
                        role="alert"
                        className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700"
                      >
                        {spinError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-4 pt-2">
                      <Button
                        type="submit"
                        disabled={!canSpin}
                        className="h-14 px-8 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 shadow-xl shadow-amber-500/25 text-sm font-black uppercase tracking-wider border-0"
                      >
                        {isSubmitting ? (
                          <>
                            <Loader2 className="h-5 w-5 animate-spin" /> Verifying...
                          </>
                        ) : spinning ? (
                          <>
                            <Gift className="h-5 w-5" /> Spinning...
                          </>
                        ) : reward ? (
                          <>
                            <Check className="h-5 w-5" /> Reward Unlocked
                          </>
                        ) : (
                          <>
                            <Gift className="h-5 w-5" /> Spin Now
                          </>
                        )}
                      </Button>
                    </div>
                  </form>

                  {reward && !spinning && (
                    <div className="rounded-3xl bg-[#0A2558] p-6 sm:p-8 text-white space-y-5 animate-in zoom-in-95 duration-500 relative overflow-hidden shadow-2xl border border-amber-500/30">
                      <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
                        <Sparkles className="h-32 w-32" />
                      </div>
                      <div className="relative">
                        <div className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-400 mb-1">
                          CONGRATULATIONS!
                        </div>
                        <h3 className="text-xl font-black tracking-tight text-white">
                          You won: {reward.title}
                        </h3>
                        <div className="mt-4 flex items-center justify-between gap-3 bg-white/10 rounded-2xl p-4 ring-1 ring-white/15">
                          <div>
                            <div className="text-[10px] text-slate-300 font-black uppercase mb-0.5">
                              Verified Reward Code
                            </div>
                            <div className="text-lg font-black tracking-widest text-amber-300">
                              {reward.code}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyWithToast("Reward code", reward.code)}
                            aria-label="Copy reward code"
                            className="inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/20 px-3 py-2.5 rounded-xl transition-all text-amber-300 text-xs font-bold shrink-0"
                          >
                            {justCopied === "Reward code" ? (
                              <>
                                <Check className="h-4 w-4 text-emerald-300" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-4 w-4" /> Copy
                              </>
                            )}
                          </button>
                        </div>

                        <div className="grid gap-3 mt-6">
                          <button
                            type="button"
                            onClick={() => window.open(whatsapp, "_blank", "noreferrer")}
                            className="h-12 inline-flex items-center justify-center gap-2 bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 rounded-xl font-black text-xs uppercase tracking-widest shadow-lg shadow-amber-500/30 hover:scale-[1.02] active:scale-[0.98] transition-all"
                          >
                            <MessageCircle className="h-4 w-4" /> Redeem on WhatsApp
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-6">
                  <div className="grid place-items-center rounded-3xl bg-slate-50 p-5 sm:p-8 border border-slate-200/80 shadow-inner">
                    <div className="relative">
                      <div
                        className="absolute -top-4 left-1/2 h-0 w-0 -translate-x-1/2 border-l-[14px] border-r-[14px] border-b-[20px] border-l-transparent border-r-transparent border-b-amber-500 z-10"
                        aria-hidden="true"
                      />
                      <div
                        className="relative h-48 w-48 min-[380px]:h-56 min-[380px]:w-56 sm:h-64 sm:w-64 md:h-72 md:w-72 rounded-full ring-[10px] sm:ring-[12px] ring-white shadow-2xl overflow-hidden border-4 border-slate-900"
                        style={{
                          ...wheelStyle,
                          transition: spinning
                            ? "transform 5.0s cubic-bezier(0.15, 0.75, 0.15, 1)"
                            : "none",
                        }}
                        onTransitionEnd={onWheelTransitionEnd}
                        aria-label="Interactive Spin and Win wheel"
                      >
                        {spinRewards.map((r, i) => {
                          const n = spinRewards.length || 1;
                          const segmentAngle = 360 / n;
                          const rot = i * segmentAngle + segmentAngle / 2;
                          return (
                            <div
                              key={r.type + i}
                              className="absolute inset-0"
                              style={{ transform: `rotate(${rot}deg)` }}
                            >
                              <div className="absolute left-1/2 top-4 -translate-x-1/2 text-center text-[10px] font-black text-white leading-tight w-[5rem] px-0.5 pointer-events-none drop-shadow-md uppercase tracking-tight">
                                {r.title}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <div className="pointer-events-none absolute inset-0 grid place-items-center">
                        <div className="h-14 w-14 sm:h-16 sm:w-16 rounded-full bg-slate-900 text-amber-400 shadow-2xl ring-4 ring-amber-400 flex items-center justify-center font-black text-[10px] uppercase tracking-widest scale-110">
                          SPIN
                        </div>
                      </div>
                    </div>

                    <div className="mt-8 w-full space-y-3">
                      <div className="text-[10px] font-black text-slate-500 uppercase tracking-widest px-1">
                        Available Rewards
                      </div>
                      <div className="grid gap-2 text-sm text-slate-700">
                        {spinRewards.map((r) => (
                          <div
                            key={r.type}
                            className="flex items-center justify-between rounded-xl bg-white px-4 py-2.5 border border-slate-200 shadow-xs"
                          >
                            <div>
                              <span className="text-xs font-bold text-slate-900 block">
                                {r.title}
                              </span>
                              {r.short ? (
                                <span className="text-[11px] text-slate-500">{r.short}</span>
                              ) : null}
                            </div>
                            <Sparkles className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-blue-50 p-4 text-[11px] font-medium text-blue-900 leading-relaxed border border-blue-200/70 flex gap-3">
                    <div className="h-6 w-6 rounded-lg bg-[#0A2558] text-white flex shrink-0 items-center justify-center font-bold text-xs">
                      i
                    </div>
                    <p>
                      Rewards are verified and linked securely to your phone and email by our server. Each contact is eligible for one verified reward code.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
