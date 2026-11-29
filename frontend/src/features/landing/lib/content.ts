import {
  BuildingsIcon,
  CalendarCheckIcon,
  ClockCounterClockwiseIcon,
  DatabaseIcon,
  FlaskIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
  ProhibitIcon,
  ReceiptIcon,
  ShieldCheckIcon,
  StackIcon,
  TimerIcon,
  ToothIcon,
  UsersThreeIcon,
  WalletIcon,
  type Icon,
} from "@phosphor-icons/react";

// Every claim here maps to a shipped API feature (openapi/openapi.yaml).
// WhatsApp booking and public booking links are not built yet, so nothing
// below promises them. Plan prices come live from GET /pricing (pricing.tsx).

// The one easing curve every landing transition uses.
export const EASE = [0.32, 0.72, 0, 1] as const;
export const EASE_CLASS =
  "transition-all duration-700 ease-[cubic-bezier(0.32,0.72,0,1)]";

export const SUPPORT_EMAIL = "support@predent.in";

export const SIGNUP_PATH = "/auth/register";
export const LOGIN_PATH = "/auth/login";

export const NAV_LINKS = [
  { label: "Features", href: "#features" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Pricing", href: "#pricing" },
  { label: "FAQ", href: "#faq" },
];

export const HERO = {
  eyebrow: "Dental clinic management",
  headline: ["Run your dental clinic", "from one chart"],
  subheadline:
    "Predent keeps appointments, tooth charts, treatment plans and payments in one place for your whole team, so the day runs on time and nothing gets lost between visits.",
  cta: "Start your free trial",
  proof: ["30 day free trial", "No card needed", "Set up in one sitting"],
};

export const PROBLEM = {
  title: "Paper charts and shared calendars fall apart by noon",
  before: [
    "One late patient and the whole afternoon runs behind, with nobody sure who is next.",
    "A tooth's history lives across three files, two registers and a dentist's memory.",
    "Balances are worked out by hand, so every refund means another argument at the desk.",
  ],
  after: [
    "The queue moves itself when a visit runs over, starts late or ends early.",
    "Findings, diagnoses, chart entries and treatment for each tooth sit in one timeline.",
    "Balances are calculated from the treatment plan and the payment ledger, every time.",
  ],
};

export const BENEFITS: { icon: Icon; title: string; body: string }[] = [
  {
    icon: TimerIcon,
    title: "A schedule that fixes itself",
    body: "When a visit runs 20 minutes over, every later visit for that dentist moves with it. Nobody reshuffles the day by hand.",
  },
  {
    icon: ProhibitIcon,
    title: "Double bookings are impossible",
    body: "The database itself rejects two overlapping visits for the same dentist, whoever books them.",
  },
  {
    icon: ToothIcon,
    title: "Every tooth has a history",
    body: "Open tooth 36 and see each finding, diagnosis, chart entry and treatment item in order, across every visit.",
  },
  {
    icon: WalletIcon,
    title: "Balances you can trust",
    body: "Payments and refunds are separate entries that are never edited, and the balance is worked out fresh each time you look.",
  },
];

export const TAGLINE = [
  "Every visit, every tooth, every payment.",
  "Recorded once, never overwritten.",
];

export const STEPS = [
  {
    title: "Register your clinic",
    body: "Pick your clinic address on Predent, verify your email and you are in. If you also treat patients, register as the owner dentist.",
  },
  {
    title: "Invite your team",
    body: "Send email invites to dentists, receptionists and staff. Each person gets the role that matches their work.",
  },
  {
    title: "Book the first patient",
    body: "Enter the patient once and choose a dentist. Predent finds the next free slot in that dentist's day.",
  },
];

export const FEATURES: { icon: Icon; title: string; body: string }[] = [
  {
    icon: CalendarCheckIcon,
    title: "Smart booking",
    body: "Leave the time blank and the visit goes right after the dentist's last one, or at opening time.",
  },
  {
    icon: ClockCounterClockwiseIcon,
    title: "Front desk queue",
    body: "Today's visits in order, in your clinic's own timezone, with check in, consultation and checkout.",
  },
  {
    icon: ToothIcon,
    title: "FDI dental chart",
    body: "All 32 adult and 20 child teeth, with mesial, distal, occlusal, buccal, lingual and incisal surfaces.",
  },
  {
    icon: ListChecksIcon,
    title: "Phased treatment plans",
    body: "Group procedures into visits and book a whole phase in one step. Run several plans side by side.",
  },
  {
    icon: FlaskIcon,
    title: "Lab case tracking",
    body: "Send crowns, dentures or aligners to a lab with the right specs, follow each case to delivery and bill it to the patient.",
  },
  {
    icon: ReceiptIcon,
    title: "Payments and refunds",
    body: "Cash, card, UPI, bank transfer or insurance, recorded as a ledger that is never edited.",
  },
  {
    icon: UsersThreeIcon,
    title: "Roles for everyone",
    body: "Org admin, clinic admin, dentist, receptionist and staff. One person can hold more than one role.",
  },
  {
    icon: ShieldCheckIcon,
    title: "Private by default",
    body: "A dentist only sees the patients they treat. Other records stay hidden, not just locked.",
  },
  {
    icon: MagnifyingGlassIcon,
    title: "Fast patient search",
    body: "Find a patient by any part of their name or phone number, and see who referred them.",
  },
  {
    icon: StackIcon,
    title: "Your own catalogue",
    body: "Start from built in findings, diagnoses and procedures, then save your own with your prices.",
  },
  {
    icon: BuildingsIcon,
    title: "Clinic settings",
    body: "Opening hours, timezone, addresses and contact numbers, all managed by the clinic owner.",
  },
  {
    icon: DatabaseIcon,
    title: "Full audit trail",
    body: "Every appointment status change and every chart correction is kept, with the earlier version intact.",
  },
];

// Role-by-role outcomes, each one a shipped product behavior — deliberately
// not customer quotes. Add real, attributed testimonials here only once a
// clinic has agreed to be quoted.
export const ROLE_OUTCOMES = [
  {
    role: "Clinic owner",
    title: "The whole clinic on one screen",
    body: "Today’s queue, collections and outstanding dues in one overview, plus revenue, no show and lab reports for any date range.",
  },
  {
    role: "Dentist",
    title: "Open a tooth, see its whole story",
    body: "Findings, diagnoses and treatment in order for each tooth, with vitals recorded on the visit and X-rays or photos attached to each treatment.",
  },
  {
    role: "Receptionist",
    title: "A queue that follows the day",
    body: "Check in, consultation and checkout move the rest of the dentist’s day for you, and every balance comes straight from the payment ledger.",
  },
];

export const FAQ = [
  {
    q: "Is my clinic's data kept apart from other clinics?",
    a: "Yes. Every record belongs to exactly one clinic, and every request is checked against the clinic of the person signed in. Larger clinics can also be moved onto a database of their own.",
  },
  {
    q: "Can a dentist see every patient in the clinic?",
    a: "No. A dentist who is not an admin only sees patients they have an appointment with. For anyone else, the record simply does not appear.",
  },
  {
    q: "What happens when a visit runs late?",
    a: "When a visit starts late, runs over, ends early, is cancelled or is marked as a no show, the rest of that dentist's day shifts by the difference automatically.",
  },
  {
    q: "Can I correct a chart entry?",
    a: "Yes. A correction is saved as a new entry that replaces the old one on the chart, while the original stays in the tooth's history for the record.",
  },
  {
    q: "Which payment methods can I record?",
    a: "Cash, card, UPI, bank transfer, insurance and other. Refunds are recorded as their own entries, so nothing is ever edited after the fact.",
  },
  {
    q: "Does the chart support children's teeth?",
    a: "Yes. The chart covers all 32 permanent and 20 primary teeth using standard FDI numbering, and you can switch between them per patient.",
  },
  {
    q: "Can the clinic owner also be a dentist?",
    a: "Yes. One person can hold several roles at once, so an owner can run the clinic and see their own patients from the same account.",
  },
  {
    q: "What happens when the free trial ends?",
    a: "After 30 days the account locks until you choose Pro or Pro+. Everything you entered stays exactly as it was for 7 more days, then it is permanently deleted.",
  },
  {
    q: "What if a payment fails?",
    a: "You keep full access for 7 days while the payment is retried. After that the account turns read only, so you can still view and export records. If it is still unpaid 30 days after the due date, the account locks, and the data is deleted 7 days later.",
  },
  {
    q: "Why is the price different in my country?",
    a: "Each country has its own price, set for local costs rather than converted from rupees. Your price is fixed by the country your clinic registers in and stays the same while you keep your plan.",
  },
  {
    q: "What happens to my data if I cancel?",
    a: "You keep full access until the end of the period you paid for. After that the same timeline as a missed payment applies, so you have time to export your records before they are permanently deleted, including uploaded files.",
  },
];

export const FINAL_CTA = {
  title: ["Give your front desk", "a calmer day"],
  body: "Set up your clinic, invite your team and book your first patient today.",
  reassurance: ["30 day free trial", "No card needed", "Your data stays yours"],
};
