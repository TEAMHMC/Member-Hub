import type { CourseStructure, PathwayTests } from '../components/Academy/courseStructure';
// Live API client for the HMC client portal (Helping + Healing Hub / Member Hub).
// Talks to the real Cloud Run backend and sends credentials so the first-party
// hmc_vid (visitor) and hmc_client (session) cookies flow across *.healthmatters.clinic.
// No mock data, no Airtable. This is the connective tissue that lets the apps talk.

const API_BASE =
  (import.meta as any).env?.VITE_API_BASE || 'https://volunteer.healthmatters.clinic';

// Sibling tools in the ecosystem (deep-linked, carrying the shared visitorId).
// Every tool is linked on its own domain, never through the healthmatters.clinic /resources
// page that embeds it. Verified to resolve (2026-10-07): checkyourself, calmkit, eventfinder.
export const TOOLS = {
  checkYourself: 'https://checkyourself.healthmatters.clinic',
  calmKit: 'https://calmkit.healthmatters.clinic',
  eventFinder: 'https://eventfinder.healthmatters.clinic',
  resources: 'https://healthmatters.clinic/resources', // branded landing hub
  /**
   * The directory's own domain, not the Webflow page that embeds it.
   *
   * The Hub pointed at www.healthmatters.clinic/resources/resourcedirectory, which is a
   * Webflow page wrapping the directory in an iframe. Inside that wrapper the keyword
   * search does not work and Sunny answers "an error occurred while connecting to the AI
   * service", so every search from the Hub's own search bar, and every Playbook link that
   * opens the directory, landed somewhere broken. Both work on the directory's own domain.
   */
  directory: 'https://directory.healthmatters.clinic',
  donate: 'https://www.healthmatters.clinic/donate',
};

export class ApiError extends Error {
  status: number;
  /**
   * The server's machine-readable reason, when it sent one.
   *
   * Without this a caller can only show one message for every failure, which is
   * how sign-in came to tell somebody to try again when the server had actually
   * locked them out after five wrong attempts, and to say a code did not match
   * when no code had ever been issued for that address.
   */
  code: string | null;
  constructor(status: number, message: string, code: string | null = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = 'ApiError';
  }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    let detail = '';
    let code: string | null = null;
    try {
      const body = await res.json();
      detail = JSON.stringify(body);
      // Kept separate from the message so callers can branch on the reason
      // instead of pattern-matching a stringified body.
      const raw = (body as { error?: unknown })?.error;
      if (typeof raw === 'string') code = raw;
    } catch {
      /* non-json */
    }
    throw new ApiError(res.status, detail || res.statusText, code);
  }
  return res.json() as Promise<T>;
}

// ── Types ────────────────────────────────────────────────────────────────
export interface NextAction {
  id: string;
  priority: number;
  title: string;
  body: string;
  cta: { label: string; href: string };
  secondary?: { label: string; href: string };
  reason: string;
}

export interface HmcEvent {
  id: string;
  title: string;
  date?: string;
  dateDisplay?: string;
  time?: string;
  location?: string;
  description?: string;
  type?: string;
  url?: string;
  rsvpUrl?: string;
  lat?: number;
  lng?: number;
  /** Which HMC programme this belongs to. Decides the map pin's colour. */
  program?: string;
}

/**
 * Pin colours, by programme.
 *
 * These are the Event Finder's, deliberately. A member who finds an event on the Event
 * Finder and then opens the Hub is looking at the same events, and a wellness meetup that
 * is purple on one and blue on the other reads as two different things rather than one
 * HMC. The Hub previously drew every pin in Leaflet's default blue, so the map carried no
 * information at all beyond location.
 *
 * Kept in step by hand today, because the two live in separate repositories with no shared
 * package. The right home for this is the events API that already serves `program`, so both
 * surfaces are told the colour rather than each deciding it.
 */
export const PROGRAM_COLORS: Record<string, string> = {
  'Unstoppable Workshop': '#233dff',
  'Unstoppable Wellness Meetup': '#7c3aed',
  'Community Walk & Run': '#059669',
  'Community Fair': '#ea580c',
  'Community Wellness': '#db2777',
  'Partner Event': '#0891b2',
  'Training': '#4338ca',
  'Volunteer': '#f59e0b',
  'Conference': '#b91c1c',
  'Meeting': '#0d9488',
  'Panel': '#a21caf',
  default: '#4b5563',
};

export const programColor = (program?: string): string =>
  (program && PROGRAM_COLORS[program]) || PROGRAM_COLORS.default;

export interface ClientMe {
  identified: boolean;
  email: string;
  profile: {
    firstName: string | null;
    lastName?: string | null;
    zipCode?: string | null;
    phone?: string | null;
  };
  /**
   * Which experience this member gets. Derived on the server unless the member said.
   *
   * Optional because a session can outlive a deploy: a member signed in against an older
   * backend gets undefined, and the Hub then behaves exactly as it did before, which is
   * the care surface.
   */
  audience?: 'care' | 'learner' | 'both';
  credits: { balance: number; lifetimeEarned: number; lifetimeSpent: number };
  referrals: Array<{
    id: string;
    resourceName: string | null;
    status: string;
    createdAt: string | null;
    urgencyLevel: string;
    /**
     * Where the referral stands, derived on the server from the record. The words a member
     * reads are written here in the Hub, deliberately: the server returns a machine stage
     * so HMC's copy rules stay enforceable in the repository that holds the copy.
     *
     * Optional because a session can outlive a deploy. A member signed in against an older
     * backend gets the four fields that always existed and no stage detail, which is the
     * page as it was rather than a page of blanks.
     */
    stage?: 'received' | 'matched' | 'in_touch' | 'completed' | 'closed';
    /** Somebody has made contact about this referral. */
    contacted?: boolean;
    /** Open, and nobody has been in touch. The state where a member should be told how to chase it. */
    awaitingResponse?: boolean;
    /** Public directory contact for the organization, or null when the directory holds none. */
    resource?: {
      phone: string | null;
      website: string | null;
      address: string | null;
      hours: string | null;
    } | null;
  }>;
  nextActions: NextAction[];
  /**
   * The member's most recent Wellbeing Snapshot, or null if they have not taken one.
   *
   * Scores only. The Playbook itself is never stored, because buildPlanFromScores is a
   * pure function of these numbers and the Hub can rebuild the identical plan wherever
   * the member signs in. The plan used to live in one browser's localStorage, so clearing
   * a cache erased it and a phone showed nothing at all.
   *
   * Optional because a session can outlive a deploy.
   */
  snapshot?: { scores: Record<string, number>; at: string } | null;
  /**
   * Staff standing, or null for a member. Derived on the server from the
   * volunteers roster on every call, so it is not something this client can
   * assert and not something a stale session can keep after a role is revoked.
   */
  staff: HubStaff | null;
}

// ── Staff (people who maintain the Hub) ──────────────────────────────────
export type HubCapability = 'academy' | 'content' | 'support' | 'staffAdmin' | 'review' | 'curriculum' | 'author' | 'approve';

export interface HubStaff {
  role: string;
  name: string;
  isAdmin: boolean;
  capabilities: HubCapability[];
}

export interface HubStaffOverview {
  staff: HubStaff;
  academy: {
    configured: number;
    hidden: number;
    overrides: Record<string, { state: string; cohortLabel: string | null }>;
  };
  announcements: Array<{
    id: string;
    title: string;
    date: string | null;
    category: string | null;
    status: string;
  }>;
}

export interface MemberLookup {
  email: string;
  known: boolean;
  record: 'member' | 'visitor' | 'none';
  emailSuppressed: boolean;
  lastSignIn: string | null;
  canRequestCode: boolean;
}

/**
 * Published corrections to course content, made in the portal's review queue.
 *
 * A course here is a TypeScript catalogue entry compiled at build time, so a clinician
 * correcting a passage could not reach members without a deployment. Reviewed content is
 * stored against the course id in the portal, and this reads it back so the correction is
 * what a member actually sees.
 *
 * Failure is deliberately quiet. If this cannot be reached the Academy renders its own
 * catalogue, which is the same material minus any pending correction, so a member reads
 * a slightly older lesson instead of an error.
 */
export interface HubCourseOverride {
  content: string;
  sections: { heading: string; body: string }[];
  page?: CoursePageOverride;
  /** Lessons, questions, activity, sources and exam, authored as data. */
  structure?: CourseStructure;
  /** A pathway's baseline and post-test, on the tests:<pathwayId> item only. */
  pathwayTests?: PathwayTests;
  version: number;
}

export const curriculumApi = {
  publishedContent: async (): Promise<Record<string, HubCourseOverride>> => {
    try {
      const res = await fetch(`${API_BASE}/api/curriculum/hub-content`, { credentials: 'omit' });
      if (!res.ok) return {};
      const data = await res.json() as { content?: Record<string, HubCourseOverride> };
      return data.content || {};
    } catch {
      return {};
    }
  },
};

/** Somebody who maintains the Hub, on the Hub's own roster rather than the volunteers one. */
export interface HubPerson {
  email: string;
  name: string;
  tier: string;
  tierLabel: string;
  role: string;
  capabilities: HubCapability[];
  active: boolean;
  grantedAt: string | null;
  grantedBy: string | null;
  revokedAt: string | null;
}

export interface HubTier {
  id: string;
  label: string;
  describes: string;
}

/** One Academy course, as the review list shows it. */
/** A course, or a pathway's baseline and post-test, which are edited like one. */
export type HubItemKind = 'course' | 'tests';

export interface HubCurriculumCourse {
  id: string;
  kind?: HubItemKind;
  title: string;
  /** A correction has been released over the built-in text. Not the same as reviewed. */
  corrected: boolean;
  version: number;
  updatedAt: string | null;
  updatedByName: string | null;
  note: string | null;
}

export interface CoursePageOverride {
  promise?: string;
  about?: string[];
  objectives?: string[];
  prerequisites?: string;
  whoFor?: string;
  requirements?: { id: string; label: string; detail?: string; kind: 'attend' | 'assignment' | 'practicum' | 'evaluation' }[];
}

export interface HubCurriculumDetail {
  id: string;
  kind?: HubItemKind;
  /** Released structure and tests, so the editor starts from the live version. */
  structure?: CourseStructure | null;
  pathwayTests?: PathwayTests | null;
  title: string;
  content: string;
  sections: { heading: string; body: string }[];
  /** The rest of the course page, when a correction to it has been released. */
  page?: CoursePageOverride | null;
  version: number;
  hasCorrection: boolean;
  history: Array<{ version: number; note: string | null; archivedAt: string | null; archivedBy: string | null }>;
}

// ── Course drafts: authors write, reviewers release ──────────────────────
export type HubDraftStatus = 'draft' | 'submitted' | 'returned' | 'approved';

export interface HubAuthorCourse {
  id: string;
  kind?: HubItemKind;
  title: string;
  /** This author's draft of the course, or null when they have not started one. */
  status: HubDraftStatus | null;
  updatedAt: string | null;
}

export interface HubDraft {
  id: string;
  kind?: HubItemKind;
  structure?: CourseStructure | null;
  pathwayTests?: PathwayTests | null;
  moduleId: string;
  moduleTitle: string;
  authorName: string;
  authorEmail: string;
  status: HubDraftStatus;
  content: string;
  sections: { heading: string; body: string }[];
  page: CoursePageOverride | null;
  authorNote: string;
  /** What a reviewer wrote when they sent the draft back. */
  decisionNote: string;
  /** The live version the author started from. */
  baseVersion: number;
  updatedAt: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  publishedAsVersion: number | null;
}

export interface HubDraftLive {
  structure?: CourseStructure | null;
  pathwayTests?: PathwayTests | null;
  content: string;
  sections: { heading: string; body: string }[];
  page: CoursePageOverride | null;
  version: number;
  hasCorrection: boolean;
}

/** A draft as the review queue lists it: no lesson text until it is opened. */
export type HubDraftListItem = Omit<HubDraft, 'content' | 'sections' | 'structure' | 'pathwayTests'> & {
  sectionCount: number;
  lessonCount?: number;
  questionCount?: number;
};

/** What the portal's curriculum rules say about a draft. */
export interface HubValidation { ok: boolean; failures: Array<{ label: string; detail: string }>; debt: string[] }

// ── Academy outcomes, for staff who hold staffAdmin ──────────────────────
export interface AcademyOutcomeRow {
  email: string;
  name: string;
  pathwayId: string;
  enrolled: boolean;
  baselineScore: number | null;
  baselineAt: string | null;
  baselineClean: boolean | null;
  postScore: number | null;
  postAt: string | null;
  postAttempts: number;
  gain: number | null;
  gainCounts: boolean;
  passed: boolean | null;
}

export interface AcademyPathwayTotals {
  pathwayId: string;
  enrolled: number;
  tookBaseline: number;
  tookPost: number;
  measured: number;
  meanBaseline: number | null;
  meanPost: number | null;
  meanGain: number | null;
  passed: number;
}

export interface AcademyOutcomes {
  generatedAt: string;
  learnerCount: number;
  truncated: boolean;
  rows: AcademyOutcomeRow[];
  totals: AcademyPathwayTotals[];
  note: string;
}

export interface AcademyPaymentRow {
  email: string;
  courseId: string;
  amountUsd: number;
  method: 'paypal' | 'check' | 'cash' | 'invoice' | 'waived';
  reference: string;
  recordedBy: string;
  recordedAt: string;
  reversedAt?: string;
  reversedBy?: string;
  reversalReason?: string;
}

export const staffApi = {
  overview: () => req<HubStaffOverview>('/api/hub/staff/overview'),

  // ── Academy outcomes ───────────────────────────────────────────────────
  outcomes: () => req<AcademyOutcomes>('/api/hub/staff/academy-outcomes'),
  /** The export as a file. Fetched with the session cookie, so it is not a plain link. */
  outcomesCsv: async (): Promise<Blob> => {
    const res = await fetch(`${API_BASE}/api/hub/staff/academy-outcomes.csv`, { credentials: 'include' });
    if (!res.ok) throw new ApiError(res.status, res.statusText, null);
    return res.blob();
  },

  // ── Authors ────────────────────────────────────────────────────────────
  authorCourses: () => req<{ courses: HubAuthorCourse[] }>('/api/hub/staff/author/courses'),
  authorDraft: (id: string) =>
    req<{ moduleId: string; kind?: HubItemKind; title: string; draft: HubDraft | null; live: HubDraftLive }>(
      `/api/hub/staff/author/drafts/${encodeURIComponent(id)}`,
    ),
  saveDraft: (id: string, body: Record<string, unknown>) =>
    req<{ success: boolean; status: HubDraftStatus; updatedAt: string }>(
      `/api/hub/staff/author/drafts/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),
  submitDraft: (id: string) =>
    req<{ success: boolean; status: HubDraftStatus }>(
      `/api/hub/staff/author/drafts/${encodeURIComponent(id)}/submit`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
  withdrawDraft: (id: string) =>
    req<{ success: boolean; status: HubDraftStatus }>(
      `/api/hub/staff/author/drafts/${encodeURIComponent(id)}/withdraw`,
      { method: 'POST', body: JSON.stringify({}) },
    ),

  // ── Reviewers ──────────────────────────────────────────────────────────
  reviewQueue: (status: 'submitted' | 'returned' | 'approved' = 'submitted') =>
    req<{ drafts: HubDraftListItem[]; canDecide: boolean }>(`/api/hub/staff/drafts?status=${status}`),
  reviewDraft: (draftId: string) =>
    req<{ draft: HubDraft; live: HubDraftLive; liveChangedSinceDraft: boolean; canDecide: boolean; validation?: HubValidation | null }>(
      `/api/hub/staff/drafts/${encodeURIComponent(draftId)}`,
    ),
  approveDraft: (draftId: string, body: Record<string, unknown>) =>
    req<{ success: boolean; status: HubDraftStatus; moduleId: string; version: number }>(
      `/api/hub/staff/drafts/${encodeURIComponent(draftId)}/approve`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  returnDraft: (draftId: string, note: string) =>
    req<{ success: boolean; status: HubDraftStatus }>(
      `/api/hub/staff/drafts/${encodeURIComponent(draftId)}/return`,
      { method: 'POST', body: JSON.stringify({ note }) },
    ),

  // ── Who maintains the Hub ──────────────────────────────────────────────
  people: () => req<{ tiers: HubTier[]; people: HubPerson[] }>('/api/hub/staff/people'),
  grantAccess: (email: string, name: string, tier: string) =>
    req<{ success: boolean; email: string; tier: string; capabilities: HubCapability[] }>(
      '/api/hub/staff/people',
      { method: 'PUT', body: JSON.stringify({ email, name, tier }) },
    ),
  revokeAccess: (email: string) =>
    req<{ success: boolean; email: string }>(
      `/api/hub/staff/people/${encodeURIComponent(email)}`,
      { method: 'DELETE' },
    ),

  // ── Curriculum review ──────────────────────────────────────────────────
  curriculum: () => req<{ courses: HubCurriculumCourse[]; note?: string }>('/api/hub/staff/curriculum'),
  /**
   * Release a correction: lesson text, the rest of the course page, or both.
   *
   * Sending no `sections` key at all is what tells the server this is a page-only release,
   * so the lesson text already released is kept rather than blanked.
   */
  releaseCourseFull: (id: string, body: Record<string, unknown>) =>
    req<{ success: boolean; version: number; updatedAt: string }>(
      `/api/hub/staff/curriculum/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),
  course: (id: string) => req<HubCurriculumDetail>(`/api/hub/staff/curriculum/${encodeURIComponent(id)}`),
  releaseCourse: (id: string, content: string, sections: { heading: string; body: string }[], note: string) =>
    req<{ success: boolean; version: number; updatedAt: string }>(
      `/api/hub/staff/curriculum/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify({ content, sections, note }) },
    ),
  setAcademyVisibility: (pathwayId: string, state: string, cohortLabel?: string) =>
    req<{ success: boolean; pathwayId: string; state: string; cohortLabel: string | null }>(
      `/api/hub/staff/academy-visibility/${encodeURIComponent(pathwayId)}`,
      { method: 'PUT', body: JSON.stringify({ state, cohortLabel: cohortLabel || '' }) }
    ),
  // ── Paid courses ───────────────────────────────────────────────────────
  payments: (email?: string) =>
    req<{ rows: AcademyPaymentRow[] }>(`/api/hub/staff/academy-payments${email ? `?email=${encodeURIComponent(email)}` : ''}`),
  recordPayment: (input: { email: string; courseId: string; method: string; amountUsd: number; reference: string }) =>
    req<{ success: boolean }>('/api/hub/staff/academy-payments', { method: 'POST', body: JSON.stringify(input) }),
  reversePayment: (input: { email: string; courseId: string; reason: string }) =>
    req<{ success: boolean }>('/api/hub/staff/academy-payments', { method: 'DELETE', body: JSON.stringify(input) }),
  lookupMember: (email: string) =>
    req<MemberLookup>(`/api/hub/staff/member-lookup?email=${encodeURIComponent(email)}`),
  postAnnouncement: (title: string, content: string, category: string) =>
    req<{ id: string }>('/api/hub/staff/announcements', {
      method: 'POST',
      body: JSON.stringify({ title, content, category }),
    }),
  deleteAnnouncement: (id: string) =>
    req<{ success: boolean }>(`/api/hub/staff/announcements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  roster: () =>
    req<{ staff: Array<{ name: string; email: string; role: string; isAdmin: boolean; capabilities: string[] }>; note: string }>(
      '/api/hub/staff/roster'
    ),
};

// ── Health Credits (the member's own wallet) ─────────────────────────────
//
// Read only by design. Awarding and reversal stay on the staff side, where the
// controls and the audit trail already are.
export interface CreditTransaction {
  id: string;
  type: string;
  direction: 'credit' | 'debit';
  amount: number;
  reason: string;
  category: string | null;
  balanceAfter: number | null;
  createdAt: string | null;
}

export interface CreditWallet {
  balance: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
  transactions: CreditTransaction[];
  account: 'client' | 'email' | null;
  earnRates?: Record<string, number>;
}

// ── The learner's Academy record, kept on the server ─────────────────────
export interface AcademyTestResult { score: number; attempt: number; at: string }
export interface AcademyBaselineResult extends AcademyTestResult { beforeLearning: boolean }

/** Ids, whole-percent scores and times. Nothing a learner typed and no answers. */
export interface AcademyServerRecord {
  enrolled: string[];
  preTest: Record<string, AcademyBaselineResult>;
  postTest: Record<string, AcademyTestResult>;
  postAttempts: Record<string, number>;
  courseExam: Record<string, AcademyTestResult>;
}

export const academyRecord = {
  get: () => req<{ record: AcademyServerRecord }>('/api/client/academy/record'),
  /** Idempotent. The server merges it in and never lowers a score or replaces a baseline. */
  put: (record: AcademyServerRecord, name: string) =>
    req<{ record: AcademyServerRecord }>('/api/client/academy/record', {
      method: 'PUT',
      body: JSON.stringify({ record, name }),
    }),
};

/** Courses this learner has paid for. Written only by HMC staff; a learner can read it. */
export const academyPayments = {
  mine: () => req<{ paid: string[] }>('/api/client/academy/payments'),
};

export const credits = {
  wallet: () => req<CreditWallet>('/api/client/credits'),
};

// ── Site notice (the banner every HMC front end shows) ───────────────────
//
// One message, written once, read by the portal, this Hub and the Webflow pages.
// Served from site_config/notice so it can be raised and cleared in seconds
// without deploying any of them.
export interface SiteNoticeData {
  active: boolean;
  level: 'info' | 'warning' | 'maintenance';
  message: string;
  detail?: string | null;
  updatedAt?: string | null;
}

export const siteNotice = {
  // credentials omitted: this has to answer on the sign-in screen before anyone
  // has a session, and it carries nothing personal in either direction.
  get: async (): Promise<SiteNoticeData | null> => {
    try {
      const res = await fetch(`${API_BASE}/api/public/site-notice`, { credentials: 'omit' });
      if (!res.ok) return null;
      return (await res.json()) as SiteNoticeData;
    } catch {
      return null;
    }
  },
};

// ── Visitor context (anonymous identity — "remembers you") ───────────────
export const context = {
  hello: () =>
    req<{ visitorId: string; identified: boolean; consent: { context: boolean } }>(
      '/api/context/hello'
    ),
  consent: (granted: boolean) =>
    req<{ ok: boolean; consent: boolean }>('/api/context/consent', {
      method: 'POST',
      body: JSON.stringify({ granted }),
    }),
  // Fire-and-forget signal; never throws to the UI.
  event: (type: string, payload: Record<string, unknown> = {}) =>
    req<{ ok: boolean }>('/api/public/context/event', {
      method: 'POST',
      body: JSON.stringify({ type, payload }),
    }).catch(() => ({ ok: false })),
  nextActions: () =>
    req<{ visitorId: string | null; actions: NextAction[] }>('/api/context/next-actions'),
};

// ── A visit, carried from the welcome chat ───────────────────────────────
// Keyed by the visit token the person was given, never by who they are, so it needs no
// sign-in and cannot show one person's place to another.
export interface VisitView {
  firstName: string | null;
  volunteerFirstName: string | null;
  event: { title: string; date: string | null; time: string | null; location: string | null } | null;
  line: { status: 'waiting' | 'called' | 'done' | 'left'; peopleAhead: number; calledByName: string | null } | null;
}
export const visit = {
  get: (token: string) => req<VisitView>(`/api/public/visit/${encodeURIComponent(token)}`),
};

// ── What HMC tells a visitor about volunteering and about partnering ─────
// Served by the portal from the same constants the volunteer application, the training
// tiers and the partnership types run on, so these pages cannot describe a step the portal
// does not have. Public, and the same for everyone.
export interface TrainingModuleInfo { id: string; title: string; description: string; minutes: number }
export interface VolunteerInfo {
  headline: string;
  lead: string;
  about: string;
  formats: Array<{ name: string; detail: string }>;
  programAreas: Array<{ id: string; name: string; tracks: string[] }>;
  training: {
    summary: string;
    tiers: Array<{ id: string; name: string; when: string; unlocks: string; totalMinutes: number; modules: TrainingModuleInfo[] }>;
    programs: Array<{ id: string; name: string; blurb: string; totalMinutes: number; modules: Array<TrainingModuleInfo & { alsoBaseline: boolean }> }>;
  };
  apply: { steps: Array<{ title: string; detail: string }>; agreements: string[]; resume: string };
  faq: Array<{ q: string; a: string }>;
}
export interface PartnerInfo {
  headline: string;
  lead: string;
  capabilities: Array<{ label: string; title: string; description: string }>;
  types: Array<{ id: string; name: string; tagline: string; forWhom: string; description: string; youGet: string[]; weAsk: string[] }>;
  eligibility: string[];
  notAFit: string[];
  steps: Array<{ number: string; title: string; description: string }>;
  faq: Array<{ q: string; a: string }>;
}
export const info = {
  volunteer: () => req<VolunteerInfo>('/api/public/volunteer-info'),
  partner: () => req<PartnerInfo>('/api/public/partner-info'),
};

// ── Events (Event Finder data, already live + cached) ────────────────────
export const events = {
  list: () => req<HmcEvent[] | { events: HmcEvent[] }>('/api/public/events'),
};

// ── Referrals / support pathways submit ──────────────────────────────────
export interface ReferralInput {
  resourceId: string;
  resourceName: string;
  memberName: string;
  memberEmail: string;
  memberPhone?: string;
  reasonForReferral: string;
  urgencyLevel?: 'routine' | 'urgent';
  preferredContactMethod?: string;
}
export const referrals = {
  submit: (input: ReferralInput) =>
    req<{ ok: boolean; error?: string }>('/api/public/referrals', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
};

// ── Academy training registration ────────────────────────────────────────
//
// Two paths, deliberately not one:
//
//   rsvp()             a session with a real date exists. Goes through the same
//                      public RSVP endpoint the Event Finder uses, so attendance,
//                      check-in tokens and confirmation email all behave exactly
//                      as they do for every other HMC event.
//
//   registerInterest() no date is scheduled yet. Unstoppable is delivered live
//                      and announced, so without this a learner who wants in has
//                      nowhere to go and the Register button is a dead end.
//
// CE registrants supply the license details the LACDMH-approved certificate has
// to carry. Collecting them here means staff are not re-keying them at issuance.
export interface CeProfile {
  nameOnLicense?: string;
  licenseType?: string;
  licenseNumber?: string;
  accommodations?: string;
}

export interface TrainingRegistrationInput {
  courseId: string;
  courseTitle: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  modality?: 'virtual' | 'in-person' | 'either';
  ceProfile?: CeProfile;
  source?: string;
}

// ── CHW certificate program ──────────────────────────────────────────────
//
// Academy progress used to live only in this browser's localStorage. That is fine for
// a self-guided catalog and disqualifying for a certificate: clearing a browser erased
// the record, and there was no server-side evidence that anyone completed anything.
// DHCS expects a supervising provider to retain the syllabus, the hours and the
// materials, so course completion is now written through to the portal and localStorage
// becomes a cache rather than the record.

export interface ChwGate { id: string; label: string; met: boolean; detail?: string }

export interface ChwEnrollment {
  enrolled: boolean;
  enrollment?: { id: string; mode: 'cohort' | 'self_paced'; cohortId?: string | null; specialtyTrackId?: string | null; completedCourseIds?: string[] };
  hours?: { instruction: number; fieldwork: number; specialty: number; total: number };
  gates?: ChwGate[];
  competenciesCovered?: string[];
  missingCompetencies?: { id: string; num: number; label: string }[];
  eligibleForCertificate?: boolean;
}

export const chw = {
  program: () => req<any>('/api/chw/program'),
  myEnrollment: () => req<ChwEnrollment>('/api/chw/my-enrollment'),
  cohorts: () => req<{ cohorts: any[] }>('/api/chw/cohorts'),
  enroll: (input: { cohortId?: string; mode?: 'cohort' | 'self_paced'; specialtyTrackId?: string }) =>
    req<{ success: boolean; enrollmentId: string }>('/api/chw/enroll', { method: 'POST', body: JSON.stringify(input) }),
  // Best-effort: a sync failure must never lose the learner's place in the browser.
  recordProgress: (input: { courseId?: string; completed?: boolean; lessonIds?: string[]; specialtyTrackId?: string }) =>
    req<ChwEnrollment>('/api/chw/progress', { method: 'POST', body: JSON.stringify(input) }),
  transcript: (enrollmentId: string) => req<any>(`/api/chw/transcript/${encodeURIComponent(enrollmentId)}`),
};

/** A guided cohort date for a course, scheduled in the volunteer portal. */
export interface ScheduledSession {
  id: string;
  courseId: string;
  title: string;
  startsAt: string;
  modality: 'virtual' | 'in_person';
  location?: string;
  seatsTotal?: number | null;
  seatsFilled?: number;
}

export const training = {
  // Cohort dates live on events in the volunteer portal rather than in this
  // catalog. Hardcoding them here meant scheduling a session required a code
  // change and a deploy, so every course shipped with an empty list and the
  // Academy always read "no sessions are scheduled".
  sessions: (courseId?: string) =>
    req<{ sessions: ScheduledSession[] }>(
      `/api/public/academy-sessions${courseId ? `?courseId=${encodeURIComponent(courseId)}` : ''}`,
    ),

  registerInterest: (input: TrainingRegistrationInput) =>
    req<{ success: boolean; alreadyRegistered?: boolean; suppressed?: boolean }>(
      '/api/public/training-interest',
      { method: 'POST', body: JSON.stringify({ ...input, source: input.source || 'member-hub-academy' }) },
    ),

  rsvp: (input: TrainingRegistrationInput & { eventId: string; eventDate?: string }) =>
    req<{ success: boolean; suppressed?: boolean }>('/api/public/rsvp', {
      method: 'POST',
      body: JSON.stringify({
        eventId: input.eventId,
        eventTitle: input.courseTitle,
        eventDate: input.eventDate || '',
        firstName: input.firstName,
        lastName: input.lastName,
        email: input.email,
        phone: input.phone || '',
        contactPreference: 'email',
        source: input.source || 'member-hub-academy',
        ceProfile: input.ceProfile,
      }),
    }),
};

// ── Client passwordless identity ─────────────────────────────────────────
export const client = {
  /**
   * @param invite an invitation code, when the person entered one. The server
   *   issues a code to any existing member without it, and to a new address only
   *   with it, so this has to travel or a genuinely invited person is refused.
   */
  requestLink: (email: string, invite?: string, ref?: string) =>
    req<{ ok: boolean }>('/api/client/auth/request-link', {
      method: 'POST',
      // A volunteer's QR code travels too: somebody a volunteer signed up at an event
      // counts as invited if the Hub is ever switched to invite-only.
      body: JSON.stringify({ email, ...(invite ? { invite } : {}), ...(ref ? { ref } : {}) }),
    }),
  /** Who signed this person up, for the greeting: a volunteer first name and an event. */
  navigatorRef: (code: string, eventId?: string) =>
    req<{ valid: boolean; volunteerFirstName?: string | null; eventTitle?: string | null }>(
      `/api/public/navigator-ref/${encodeURIComponent(code)}${eventId ? `?event=${encodeURIComponent(eventId)}` : ''}`,
    ),
  verifyLink: (email: string, code: string) =>
    req<{ ok: boolean; identified: boolean; email: string }>('/api/client/auth/verify-link', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
    }),
  me: () => req<ClientMe>('/api/client/me'),
  // What sign-in looks like, per the server rather than a build-time flag.
  authConfig: () =>
    req<{ googleClientId: string | null; signupMode: 'open' | 'invite' }>('/api/public/auth-config'),
  // Exchange a Google credential for a Hub session. Verified server-side against
  // the same OAuth client the volunteer portal uses.
  googleSignIn: (credential: string) =>
    req<{ ok: boolean; identified: boolean; email: string }>('/api/client/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential }),
    }),
  /**
   * Records who a member is, so they are never asked again.
   *
   * Its absence was the whole of the onboarding loop: the Hub collected a name, a zip and
   * two consents and had nowhere to send them, and `identified` on sign-in stays false
   * until a clients record exists, so every returning member was onboarded again on every
   * single sign-in and everything they typed was discarded.
   */
  saveProfile: (input: {
    firstName?: string;
    lastName?: string;
    phone?: string;
    zipCode?: string;
    /** An age band, never a date of birth. See buildMemberProfile's allowlist. */
    ageBand?: string;
    audience?: 'care' | 'learner' | 'both';
    consentToShare?: boolean;
    consentToContact?: boolean;
    /** Broad categories the person tapped. Stored apart from intake needs. */
    onboardingNeeds?: string[];
    /** The volunteer code and event from the QR they scanned. First touch only. */
    referral?: { code: string; eventId?: string };
  }) =>
    req<{ ok: boolean; identified: boolean; audience: string | null }>('/api/client/profile', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  logout: () => req<{ ok: boolean }>('/api/client/auth/logout', { method: 'POST' }),
};

// ── Sunny — AI Wellness Navigator (orchestrates the ecosystem) ───────────
export interface SunnyTurn {
  role: 'user' | 'assistant';
  content: string;
}
export const sunny = {
  chat: (
    message: string,
    opts: {
      history?: SunnyTurn[];
      lang?: 'en' | 'es';
      pageUrl?: string;
      pageTitle?: string;
      pageContext?: Record<string, unknown>;
      sessionId?: string;
    } = {}
  ) =>
    req<{ success?: boolean; reply?: string; message?: string }>('/api/sunny/chat', {
      method: 'POST',
      body: JSON.stringify({ message, ...opts }),
    }),
};

// Deep-link a sibling tool, carrying the shared visitorId (and screening scores
// for Calm Kit) so the ecosystem "talks" and the member never starts over.
export function toolLink(
  base: string,
  params: Record<string, string | number | undefined> = {},
  visitorId?: string | null
): string {
  const url = new URL(base);
  if (visitorId) url.searchParams.set('vid', visitorId);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  return url.toString();
}

/**
 * What a member has actually done, across every HMC product.
 *
 * Until this existed, CalmKit kept walks in one browser's local storage, Check
 * Yourself kept check-ins, Event Finder kept RSVPs and the Academy kept course
 * progress, and none of them could see each other. The end-of-walk dialog said
 * "your progress will be saved" and there was nowhere it could be seen, which
 * made the promise untrue rather than merely incomplete.
 *
 * Server-derived on purpose. Streaks and totals are computed once in the portal
 * so every surface that asks gets the same answer, and so the shape a person is
 * shown is the same shape Sunny will later read.
 */
export interface MemberProgress {
  hasHistory: boolean;
  totals: {
    events?: number;
    activeDays?: number;
    minutes?: number;
    miles?: number;
    byType?: Record<string, number>;
  };
  thisWeek: { events?: number; byType?: Record<string, number> };
  currentStreakDays?: number;
  recent: { id: string; type: string; source: string; at: string; summary: string }[];
}

export interface MemberEventInput {
  /** Minted by the caller so an offline retry lands on the same document. */
  id?: string;
  type:
    | 'calmkit_session' | 'check_in' | 'screening' | 'event_rsvp'
    | 'event_attended' | 'referral_made' | 'course_progress' | 'course_completed';
  source: 'calmkit' | 'hub' | 'portal' | 'eventfinder' | 'academy' | 'checkyourself';
  at?: string;
  summary: string;
  metrics?: Record<string, number | string>;
}

/**
 * Whether this member has anything clinical to be shown, and why not when they do not.
 *
 * The Hub asks before offering Results at all. Screening results only exist for somebody
 * who was actually screened, at a health fair or an outreach event, which is a minority of
 * members. Showing everyone a Results destination that can only ever say "nothing here"
 * makes the Hub look broken to the many in order to serve the few.
 */
export const resultsAccess = {
  check: () => req<{ allowed: boolean; reason: string }>('/api/member/results-access'),
};

/** One screening, as the member is allowed to see it. */
export interface MemberResult {
  id: string;
  at: string | null;
  vitals: {
    bloodPressure?: { systolic: number; diastolic: number };
    heartRate?: number;
    glucose?: number;
    oxygenSaturation?: number;
    bmi?: number;
  };
  /** The traffic light staff recorded, never re-derived here. */
  flags: { measure: string; level: string; label: string }[];
  followUpRecommended: boolean;
}

export interface MemberResultsResponse {
  results: MemberResult[];
  /** Travels with the data so a result can never render without it. */
  disclaimer: string;
}

/**
 * Screening results, and the two gates in front of them.
 *
 * `results()` throws an ApiError with code 'not_linked' or 'no_consent' rather
 * than returning an empty list, so the screen can offer the claim flow or ask for
 * consent instead of showing somebody an empty page and letting them conclude
 * they were never screened.
 */
export const memberResults = {
  // Access is checked through resultsAccess above, which App already uses to decide
  // whether to offer Results at all. One caller, one place.
  results: () => req<MemberResultsResponse>('/api/member/results'),
  claim: (code: string) =>
    req<{ success: boolean; linked: boolean; clientId: string }>('/api/member/claim-record', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  consent: () =>
    req<{ ok: boolean }>('/api/client/profile', {
      method: 'POST',
      body: JSON.stringify({ consentToViewResults: true }),
    }),
};

export const memberActivity = {
  progress: () => req<MemberProgress>('/api/member/progress'),
  events: (limit = 50) => req<{ events: any[] }>(`/api/member/events?limit=${limit}`),
  record: (input: MemberEventInput) =>
    req<{ success: boolean; id: string; duplicate: boolean }>('/api/member/events', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
};
