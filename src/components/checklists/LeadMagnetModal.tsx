import { useMemo, useState } from "react";
import type { Checklist } from "../../content/checklists";
import { services } from "../../content/services";
import { buildWhatsAppLink } from "../../content/site";
import { downloadChecklistPdf } from "../../utils/checklistPdf";
import { trackAnalyticsEvent } from "../../lib/analytics/ga4";
import { Button } from "../ui/Button";
import { Card, CardBody } from "../ui/Card";
import { AlertCircle, Loader2 } from "lucide-react";

type Props = {
  checklist: Checklist;
  onClose: () => void;
};

export function LeadMagnetModal({ checklist, onClose }: Props) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [interest, setInterest] = useState<string>(
    services.find((s) => checklist.relatedServiceIds.includes(s.id))?.title ?? "Custom / Not sure"
  );
  const [sendToWhatsApp, setSendToWhatsApp] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const whatsapp = useMemo(() => {
    const text =
      `Hello ABLEBIZ, I downloaded your checklist: ${checklist.title}.\n\n` +
      `Name: ${name || "-"}\n` +
      `Phone: ${phone || "-"}\n` +
      `Email: ${email || "-"}\n` +
      `Service Interest: ${interest || "-"}\n\n` +
      `Please guide me on the next steps.`;
    return buildWhatsAppLink(text);
  }, [checklist.title, name, phone, email, interest]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!name.trim() || !phone.trim() || !email.trim()) {
      setErrorMsg("Please fill in your name, phone number, and email address to download this checklist.");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    let sessionRef: string | undefined;
    try {
      sessionRef = sessionStorage.getItem("ablebiz_referral_code") || undefined;
    } catch {
      // ignore
    }

    try {
      const { rpcCreateChecklistDownload } = await import("../../lib/supabaseApi");
      await rpcCreateChecklistDownload({
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        checklistKey: checklist.id,
        referredBy: sessionRef,
        consentMarketing: true,
        pagePath: typeof window !== "undefined" ? window.location.pathname : undefined,
      });

      await downloadChecklistPdf(checklist);
      trackAnalyticsEvent("checklist_download", {
        checklist_id: checklist.id,
        service_name: interest,
      });
      if (sendToWhatsApp) {
        window.open(whatsapp, "_blank", "noreferrer");
      }
      onClose();
    } catch (err: any) {
      console.error("[LeadMagnetModal] Download lead submission failed:", err);
      setErrorMsg(
        err?.message || "Could not register download right now. Please try again or reach out on WhatsApp."
      );
    } finally {
      setIsSubmitting(false);
    }
  };


  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      style={{ colorScheme: "light" }}
    >
      <div className="w-full max-w-xl">
        <Card className="shadow-xl bg-white border border-slate-200 text-slate-900">
          <CardBody>
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-lg font-extrabold text-[color:var(--ablebiz-primary)]">
                  Download checklist
                </div>
                <p className="mt-1 text-sm text-slate-700">
                  {checklist.title}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 border border-slate-200 hover:bg-slate-100 transition shadow-xs"
              >
                Close
              </button>
            </div>

            <form onSubmit={submit} className="mt-6 grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1 text-sm font-semibold text-slate-800">
                  Name
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-11 rounded-xl bg-white px-3 text-sm text-slate-900 border border-slate-300 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0A2558]/20 focus:border-[#0A2558] transition-all"
                    placeholder="Your full name"
                  />
                </label>
                <label className="grid gap-1 text-sm font-semibold text-slate-800">
                  Phone
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="h-11 rounded-xl bg-white px-3 text-sm text-slate-900 border border-slate-300 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0A2558]/20 focus:border-[#0A2558] transition-all"
                    placeholder="e.g., 0816..."
                  />
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1 text-sm font-semibold text-slate-800">
                  Email
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="h-11 rounded-xl bg-white px-3 text-sm text-slate-900 border border-slate-300 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0A2558]/20 focus:border-[#0A2558] transition-all"
                    placeholder="hello@..."
                  />
                </label>
                <label className="grid gap-1 text-sm font-semibold text-slate-800">
                  Service Interest
                  <select
                    value={interest}
                    onChange={(e) => setInterest(e.target.value)}
                    className="h-11 rounded-xl bg-white px-3 text-sm text-slate-900 border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0A2558]/20 focus:border-[#0A2558] transition-all"
                  >
                    {services.map((s) => (
                      <option key={s.id} value={s.title}>
                        {s.title}
                      </option>
                    ))}
                    <option value="Custom / Not sure">Custom / Not sure</option>
                  </select>
                </label>
              </div>

              <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={sendToWhatsApp}
                  onChange={(e) => setSendToWhatsApp(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                Also send my details to WhatsApp (fast response)
              </label>

              {errorMsg && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  <div>{errorMsg}</div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-bold border-0 shadow-md disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" /> Preparing Download...
                    </span>
                  ) : (
                    "Download PDF"
                  )}
                </Button>
                {sendToWhatsApp ? (
                  <a
                    href={whatsapp}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-semibold text-[color:var(--ablebiz-primary)] hover:underline"
                  >
                    Preview WhatsApp message
                  </a>
                ) : null}
              </div>

              <div className="rounded-2xl bg-slate-50 p-4 text-xs text-slate-600 border border-slate-200">
                We use this info only to respond faster to your request. No spam.
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
