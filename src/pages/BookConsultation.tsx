import { useState } from "react";
import {
  CalendarDays,
  Clock,
  Building2,
  Video,
  Phone,
  CheckCircle2,
  AlertCircle,
  Search,
  ArrowRight,
  ShieldCheck,
  MessageSquare,
} from "lucide-react";
import { Seo } from "../components/Seo";
import { buildBreadcrumbSchema } from "../lib/seo/structuredData";
import { trackAnalyticsEvent } from "../lib/analytics/ga4";
import { supabase } from "../lib/supabaseClient";
import { MeetingLocationType } from "../lib/scheduling/types";

function mapBookingError(err: any): string {
  const raw = String(err?.message || err?.details || "").toLowerCase();
  if (raw.includes("duplicate_booking_slot")) {
    return "A booking already exists for this phone number or email at the selected date and time. Use Check Booking Status or pick another slot.";
  }
  if (raw.includes("booking_rate_limit_exceeded")) {
    return "Too many booking requests were submitted recently for this contact. Please continue with our team on WhatsApp.";
  }
  if (raw.includes("booking_burst_limit_exceeded")) {
    return "Online booking volume is temporarily high. Please wait a few minutes or continue with our team on WhatsApp below.";
  }
  if (raw.includes("appointment_date_required") || raw.includes("appointment_date_out_of_range")) {
    return "Please choose a valid consultation date between today and 90 days ahead.";
  }
  if (raw.includes("start_time_required") || raw.includes("invalid_time_slot")) {
    return "Please select an available business-hours time slot between 08:00 and 17:00 WAT.";
  }
  if (raw.includes("invalid_appointment_type")) {
    return "Please select a valid consultation category from the list.";
  }
  if (raw.includes("invalid_meeting_location")) {
    return "Please select a supported consultation channel (Office, Google Meet, or Phone Call).";
  }
  if (raw.includes("invalid_timezone")) {
    return "Consultation timezone could not be validated. Please refresh and try again.";
  }
  if (raw.includes("phone_invalid") || raw.includes("phone_required")) {
    return "Please enter a valid reachable phone number (7 to 16 digits).";
  }
  if (raw.includes("email_invalid")) {
    return "Please enter a valid email address or leave the email field blank.";
  }
  if (raw.includes("name_required") || raw.includes("name_too_long")) {
    return "Please enter your full name (2 to 120 characters).";
  }
  if (raw.includes("purpose_too_long")) {
    return "Your consultation brief is too long (maximum 1,000 characters).";
  }
  return "We could not save your consultation booking right now. Please try again or reach our desk directly on WhatsApp below.";
}

const PUBLIC_APPOINTMENT_TYPES = [
  { id: "business_reg", name: "Business Name Registration Advisory", duration: 45, desc: "Guidance on sole proprietorship and partnership registration requirements with CAC." },
  { id: "company_inc", name: "Company Incorporation (LTD) Consultation", duration: 60, desc: "Detailed advisory on share capital structuring, directorship, objects, and incorporation." },
  { id: "ngo_trustee", name: "NGO & Incorporated Trustee Advisory", duration: 60, desc: "Advisory for NGOs, foundations, and religious associations under CAMA 2020." },
  { id: "annual_returns", name: "CAC Annual Returns & Compliance Advisory", duration: 45, desc: "Statutory compliance assessment, historical filings audit, and penalty mitigation." },
  { id: "scuml_tcc", name: "SCUML & Tax Compliance Consultation", duration: 45, desc: "Anti-money laundering certification and Tax Clearance Certificate (TCC) guidance." },
  { id: "general_advisory", name: "General Business Legal & Corporate Advisory", duration: 30, desc: "Comprehensive consultation on corporate formalization and statutory readiness." },
];

const STANDARD_DAY_SLOTS = [
  "09:00", "10:00", "11:00", "12:00", "14:00", "15:00", "16:00"
];

export function BookConsultationPage() {
  const [activeTab, setActiveTab] = useState<"book" | "lookup">("book");

  // Booking Form State
  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [selectedType, setSelectedType] = useState(PUBLIC_APPOINTMENT_TYPES[0].id);
  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1); // Tomorrow by default
    return d.toISOString().slice(0, 10);
  });
  const [selectedTime, setSelectedTime] = useState(STANDARD_DAY_SLOTS[0]);
  const [meetingLocation, setMeetingLocation] = useState<MeetingLocationType>("office");
  const [purpose, setPurpose] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bookingSuccess, setBookingSuccess] = useState<any | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  // Lookup State
  const [lookupRef, setLookupRef] = useState("");
  const [lookupPhone, setLookupPhone] = useState("");
  const [lookupResult, setLookupResult] = useState<any | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState("");

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    if (!clientName.trim() || !clientPhone.trim()) {
      setErrorMessage("Please provide your full name and reachable phone number.");
      return;
    }

    // Minimum 1 day in advance validation
    const today = new Date().toISOString().slice(0, 10);
    if (selectedDate < today) {
      setErrorMessage("Please select a date in the future.");
      return;
    }

    setIsSubmitting(true);
    try {
      if (!supabase) {
        setErrorMessage(
          "Online booking is temporarily unavailable. Please chat with our support desk on WhatsApp to confirm your consultation slot."
        );
        return;
      }

      const typeObj = PUBLIC_APPOINTMENT_TYPES.find((t) => t.id === selectedType);

      const { data, error } = await supabase.rpc("ablebiz_create_public_booking", {
        p_client_name: clientName.trim(),
        p_client_phone: clientPhone.trim(),
        p_client_email: clientEmail.trim() || null,
        p_appointment_type: selectedType,
        p_appointment_date: selectedDate,
        p_start_time: selectedTime,
        p_meeting_location: meetingLocation,
        p_purpose: purpose.trim() || null,
        p_timezone: "Africa/Lagos",
      });

      if (error || !data || !data.id || !data.reference_code) {
        setErrorMessage(mapBookingError(error));
        return;
      }

      setBookingSuccess({
        ...data,
        typeName: data.type_name || typeObj?.name,
        client_contact_name: clientName.trim(),
        client_contact_phone: clientPhone.trim(),
      });
      trackAnalyticsEvent("booking_complete", {
        service_name: data.type_name || typeObj?.name || selectedType,
        meeting_location: meetingLocation,
      });
    } catch (err: any) {
      setErrorMessage(mapBookingError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError("");
    setLookupResult(null);

    if (!lookupRef.trim()) {
      setLookupError("Please enter your appointment reference code (e.g. APT-2026-XXXX).");
      return;
    }

    setLookupLoading(true);
    try {
      if (!supabase) {
        setLookupError("Booking lookup service is temporarily unreachable. Please contact us on WhatsApp.");
        return;
      }

      const { data, error } = await supabase.rpc("ablebiz_lookup_public_booking", {
        p_reference_code: lookupRef.trim().toUpperCase(),
      });

      if (error) {
        const msg = String(error.message || "").toLowerCase();
        if (msg.includes("invalid_reference_code")) {
          setLookupError("Please enter a valid appointment reference code (e.g. APT-2026-XXXXXX).");
        } else {
          setLookupError("Could not retrieve booking details right now. Please try again or contact us on WhatsApp.");
        }
      } else if (!data) {
        setLookupError("No booking found with the provided reference code. Please verify and try again.");
      } else {
        setLookupResult(data);
      }
    } catch {
      setLookupError("Could not retrieve booking details right now. Please contact us on WhatsApp.");
    } finally {
      setLookupLoading(false);
    }
  };

  return (
    <>
      <Seo
        title="Book a Business Consultation | ABLEBIZ"
        description="Schedule an online or in-person consultation with ABLEBIZ for CAC business registration, company incorporation, NGOs, SCUML, or annual returns."
        path="/book-consultation"
        schemas={[
          buildBreadcrumbSchema([
            { name: "Home", path: "/" },
            { name: "Book Consultation", path: "/book-consultation" },
          ]),
        ]}
      />
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-2xl mx-auto">
        {/* Header Branding */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs font-semibold uppercase tracking-wider mb-2 border border-amber-500/20">
            ABLEBIZ BUSINESS SERVICES
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Schedule a Business Consultation
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Meet with our corporate compliance consultants in Abeokuta or via online video call.
          </p>

          {/* Tab Switcher */}
          <div className="flex justify-center gap-2 mt-6">
            <button
              onClick={() => setActiveTab("book")}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition ${
                activeTab === "book"
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                  : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800"
              }`}
            >
              Book New Appointment
            </button>
            <button
              onClick={() => setActiveTab("lookup")}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition ${
                activeTab === "lookup"
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                  : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800"
              }`}
            >
              Check Booking Status
            </button>
          </div>
        </div>

        {/* TAB 1: BOOKING FORM */}
        {activeTab === "book" && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 md:p-8 shadow-xl">
            {bookingSuccess ? (
              <div className="text-center space-y-4 py-6">
                <div className="h-16 w-16 bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                  <CheckCircle2 className="h-10 w-10" />
                </div>

                <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                  Consultation Booking Confirmed!
                </h3>

                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Your appointment has been registered with ABLEBIZ BUSINESS SERVICES. Our client support desk has received your request.
                </p>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-left text-xs space-y-2 max-w-sm mx-auto">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Reference Code:</span>
                    <strong className="font-mono text-amber-600 dark:text-amber-400">{bookingSuccess.reference_code}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Date:</span>
                    <strong className="text-slate-700 dark:text-slate-200">{bookingSuccess.appointment_date}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Time:</span>
                    <strong className="text-slate-700 dark:text-slate-200">{bookingSuccess.start_time} (WAT)</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Location:</span>
                    <strong className="capitalize text-slate-700 dark:text-slate-200">{bookingSuccess.meeting_location?.replace("_", " ")}</strong>
                  </div>
                </div>

                <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
                  <a
                    href={`https://wa.me/2348160486023?text=${encodeURIComponent(
                      `Hello ABLEBIZ, I booked a consultation (${bookingSuccess.reference_code}) for ${bookingSuccess.appointment_date} at ${bookingSuccess.start_time}.`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs inline-flex items-center justify-center gap-2 shadow-sm transition"
                  >
                    <MessageSquare className="h-4 w-4" />
                    Chat with Support on WhatsApp
                  </a>

                  <button
                    onClick={() => {
                      setBookingSuccess(null);
                      setClientName("");
                      setClientPhone("");
                      setClientEmail("");
                      setPurpose("");
                    }}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Book Another Session
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleBookingSubmit} className="space-y-5 text-xs">
                {errorMessage && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 space-y-2"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{errorMessage}</span>
                    </div>
                    <div>
                      <a
                        href={`https://wa.me/2348160486023?text=${encodeURIComponent(
                          `Hello ABLEBIZ, I would like to book a consultation for ${selectedDate} at ${selectedTime} (${meetingLocation}). Name: ${clientName || "N/A"}, Phone: ${clientPhone || "N/A"}.`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 underline underline-offset-2 hover:text-emerald-800"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        Continue via WhatsApp Support Desk
                      </a>
                    </div>
                  </div>
                )}

                {/* 1. Consultation Category */}
                <div>
                  <label className="block font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    1. Select Consultation Area *
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {PUBLIC_APPOINTMENT_TYPES.map((t) => (
                      <div
                        key={t.id}
                        onClick={() => setSelectedType(t.id)}
                        className={`p-3 rounded-xl border cursor-pointer transition ${
                          selectedType === t.id
                            ? "border-amber-500 bg-amber-50/50 dark:bg-amber-950/20 ring-1 ring-amber-500"
                            : "border-slate-200 dark:border-slate-800 hover:border-slate-300"
                        }`}
                      >
                        <h4 className="font-bold text-slate-900 dark:text-white">{t.name}</h4>
                        <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">{t.desc}</p>
                        <span className="text-[10px] text-amber-600 font-semibold mt-1 inline-block">
                          {t.duration} Minutes
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 2. Client Contact Details */}
                <div className="space-y-3 pt-2">
                  <label className="block font-semibold text-slate-800 dark:text-slate-200">
                    2. Your Contact Information *
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-500 mb-1">Full Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Babatunde Adeyemi"
                        value={clientName}
                        onChange={(e) => setClientName(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-500 mb-1">WhatsApp / Phone Number *</label>
                      <input
                        type="tel"
                        required
                        placeholder="e.g. 0816 048 6023"
                        value={clientPhone}
                        onChange={(e) => setClientPhone(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Email Address (Optional)</label>
                    <input
                      type="email"
                      placeholder="e.g. client@example.com"
                      value={clientEmail}
                      onChange={(e) => setClientEmail(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                </div>

                {/* 3. Date, Time & Meeting Location */}
                <div className="space-y-3 pt-2">
                  <label className="block font-semibold text-slate-800 dark:text-slate-200">
                    3. Preferred Date & Available Slot (Africa/Lagos WAT) *
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-500 mb-1">Date *</label>
                      <input
                        type="date"
                        required
                        value={selectedDate}
                        onChange={(e) => setSelectedDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-500 mb-1">Time Slot *</label>
                      <select
                        value={selectedTime}
                        onChange={(e) => setSelectedTime(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      >
                        {STANDARD_DAY_SLOTS.map((t) => (
                          <option key={t} value={t}>
                            {t} (WAT)
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-500 mb-1">Consultation Location / Channel *</label>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { id: "office", label: "ABLEBIZ Office (Abeokuta)", icon: Building2 },
                        { id: "google_meet", label: "Google Meet", icon: Video },
                        { id: "phone_call", label: "Direct Phone Call", icon: Phone },
                      ].map((loc) => {
                        const Icon = loc.icon;
                        return (
                          <button
                            key={loc.id}
                            type="button"
                            onClick={() => setMeetingLocation(loc.id as MeetingLocationType)}
                            className={`p-2.5 rounded-xl border text-center transition flex flex-col items-center gap-1 ${
                              meetingLocation === loc.id
                                ? "border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 font-bold"
                                : "border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400"
                            }`}
                          >
                            <Icon className="h-4 w-4" />
                            <span className="text-[11px]">{loc.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-500 mb-1">Brief Description / Questions for Consultant</label>
                    <textarea
                      rows={2}
                      placeholder="Share details about your business name ideas, company object, or compliance questions..."
                      value={purpose}
                      onChange={(e) => setPurpose(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="pt-3">
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 font-bold text-xs shadow-md transition flex items-center justify-center gap-2"
                  >
                    {isSubmitting ? "Confirming Slot..." : "Confirm & Book Appointment"}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* TAB 2: CHECK BOOKING STATUS */}
        {activeTab === "lookup" && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 md:p-8 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Search className="h-5 w-5 text-amber-500" />
              Check Your Appointment Status
            </h3>
            <p className="text-xs text-slate-500">
              Enter your appointment reference code (e.g. APT-2026-XXXX) to review your scheduled time or details.
            </p>

            <form onSubmit={handleLookup} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Reference Code</label>
                <input
                  type="text"
                  required
                  placeholder="APT-2026-XXXX"
                  value={lookupRef}
                  onChange={(e) => setLookupRef(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 font-mono text-center uppercase text-sm tracking-wider"
                />
              </div>

              {lookupError && (
                <div role="alert" className="p-3 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs">
                  {lookupError}
                </div>
              )}

              <button
                type="submit"
                disabled={lookupLoading}
                className="w-full py-2.5 rounded-xl bg-slate-900 text-white font-bold hover:bg-slate-800"
              >
                {lookupLoading ? "Looking Up..." : "Search Booking"}
              </button>
            </form>

            {lookupResult && (
              <div className="mt-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                <div className="flex justify-between items-center pb-2 border-b">
                  <strong className="font-mono text-amber-600">{lookupResult.reference_code}</strong>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800">
                    {lookupResult.status}
                  </span>
                </div>
                <p className="font-semibold text-slate-800 dark:text-slate-200">{lookupResult.title}</p>
                <p className="text-slate-500">Date: {lookupResult.appointment_date}</p>
                <p className="text-slate-500">Time: {lookupResult.start_time?.slice(0, 5)} - {lookupResult.end_time?.slice(0, 5)} (WAT)</p>
                <p className="text-slate-500 capitalize">Location: {lookupResult.meeting_location?.replace("_", " ")}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
    </>
  );
}
