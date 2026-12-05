// What is new for this member, assembled from the things that are actually true.
//
// The bell read one source: public events. That is 18 rows, all of them typed as
// workshops, 17 of them already past, so after filtering the panel held exactly one card
// and nothing about training ever appeared. Meanwhile the Academy had grown to 28 courses
// across seven pathways and the bell could not see any of it.
//
// Three sources now, and none of them is a notification table. A table has to be written
// to, and anything nobody writes to goes stale silently; every item below is derived from
// the state of the thing it is about, so it cannot describe something that is no longer
// true.
//
//   Courses      the Academy catalogue, against what this browser has already seen
//   Sessions     scheduled cohort dates from the portal
//   Library      events, workshops and recordings, which is what the bell had before
//
// Read markers are per browser, which is a real limit and the right trade for now: the
// alternative is a per-member table on the server, and a member who reads a notice on
// their phone and sees it unread on a laptop is a smaller problem than a table nobody
// maintains.

import { formatEventTime } from '../../services/eventTime';

export type NotificationKind =
  | 'course' | 'training' | 'cohort' | 'workshop' | 'webinar' | 'office-hours' | 'recording' | 'news'
  // What HMC actually puts on a calendar. Everything coming off the events endpoint used
  // to be labelled "Workshop" regardless of what it was, so a resource fair, a community
  // meeting and a toy distribution all announced themselves as workshops.
  | 'fair' | 'meetup' | 'screening' | 'event';

/** Which tab an item belongs to. Trainings and events are the two things HMC actually runs. */
export type NotificationGroup = 'training' | 'event';

export interface FeedItem {
  id: string;
  kind: NotificationKind;
  group: NotificationGroup;
  title: string;
  detail?: string;
  /** ISO, or null for something with no date of its own such as a newly added course. */
  date: string | null;
  /** What the member can do about it. */
  action: { label: string; tab?: string; href?: string };
  /** Ordering weight. Higher sorts first within the same date bucket. */
  weight: number;
}

const KIND_LABEL: Record<NotificationKind, string> = {
  course: 'Course',
  training: 'Training',
  cohort: 'Cohort',
  workshop: 'Workshop',
  webinar: 'Webinar',
  'office-hours': 'Office hours',
  recording: 'Recording',
  news: 'News',
  fair: 'Resource fair',
  meetup: 'Meetup',
  screening: 'Screening',
  event: 'Event',
};

/**
 * What kind of thing an event is, taken from the program it belongs to.
 *
 * The events endpoint carries a `program` field, which is how HMC already classifies its
 * own calendar: Community Fair, Community Wellness, Unstoppable Wellness Meetup. The bell
 * ignored it and stamped every row "Workshop", so the December toy distribution announced
 * itself as a workshop and so did a resource fair and an interfaith meeting.
 *
 * Matched loosely on purpose. Program names are typed by hand in the Event Finder admin
 * and a new one should read as a plain event rather than as the wrong specific thing.
 */
export const eventKind = (program?: string, title?: string): NotificationKind => {
  const hay = `${program || ''} ${title || ''}`.toLowerCase();
  if (/screening|health fair|blood pressure|vitals/.test(hay)) return 'screening';
  if (/fair|distribution|celebration|drive/.test(hay)) return 'fair';
  if (/meetup|meeting|collaboration|summit|circle/.test(hay)) return 'meetup';
  if (/workshop|class|training/.test(hay)) return 'workshop';
  if (/webinar|virtual|online/.test(hay)) return 'webinar';
  return 'event';
};

export const kindLabel = (k: NotificationKind): string => KIND_LABEL[k] || 'Update';

/**
 * How long ago, in the words a person uses.
 *
 * Anything in the future reads as a date rather than as a negative interval, because a
 * cohort three weeks out is not "in 21 days ago" and is not news that has aged.
 */
export const relativeTime = (iso: string | null, now: Date = new Date()): string => {
  if (!iso) return '';

  /**
   * A calendar date is a calendar date and not an instant.
   *
   * Date.parse reads "2026-12-12" as midnight UTC. Formatting that in Pacific time lands
   * at 4pm on the 11th, so the panel rendered a December 12 event as "Dec 11". Every
   * dated notice in the Hub was a day early in the same direction, which is the worst
   * kind of wrong for the surface HMC uses to tell people when to turn up. A bare date
   * carries no time zone, so it is now read as a local calendar date and never shifted.
   * A full timestamp still has a real instant behind it and is left alone.
   */
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.exec(iso);
  if (dateOnly) {
    const [y, m, d] = iso.split('-').map(Number);
    const local = new Date(y, m - 1, d);
    if (local.getTime() >= now.getTime()) {
      return local.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
  }

  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const diff = now.getTime() - t;
  if (diff < 0) {
    return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' });
  }
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`;
  return `${Math.floor(months / 12)} year${months < 24 ? '' : 's'} ago`;
};

/** A library row, as the content-library endpoint returns it. */
export interface LibraryRow {
  id: string;
  title: string;
  description?: string;
  date?: string | null;
  state: 'upcoming' | 'live' | 'recorded' | 'past';
  contentType?: string;
  recordingUrl?: string | null;
  recordingMinutes?: number | null;
  websiteUrl?: string | null;
}

/** A course, as much of one as this needs to know. */
export interface CourseRow {
  id: string;
  title: string;
  pathwayId: string;
  pathwayTitle: string;
  minutes?: number;
}

export interface SessionRow {
  id: string;
  courseId: string;
  title: string;
  startsAt: string;
}

/**
 * An upcoming event, as /api/public/events returns it.
 *
 * This is the same list the Events tab shows, and adding it here is the whole point. The
 * bell used to read only the content library, which is `opportunities` filtered to
 * isPublicFacing. Adding an event in the Event Finder admin never sets that flag, so
 * nothing anyone scheduled ever reached the bell. Five events inside three weeks were
 * live on the Events tab while the panel showed a single workshop in December.
 */
export interface EventRow {
  id: string;
  title: string;
  date?: string;
  dateDisplay?: string;
  time?: string;
  location?: string;
  /**
   * An online event is saved with the free-text location "TBD" and its join link in
   * the address. The feed used to print `location` and nothing else, so a Zoom event
   * read "TBD" in the bell, although the same event is correctly online everywhere else.
   */
  isVirtual?: boolean;
  description?: string;
  /** HMC's own classification, e.g. "Community Fair". Drives the label on the card. */
  program?: string;
}

/** Where an event is, as a member should read it. Empty when nobody has said. */
export const eventPlace = (ev: Pick<EventRow, 'isVirtual' | 'location'>): string => {
  if (ev.isVirtual) return 'Online';
  const place = String(ev.location || '').trim();
  return /^(tbd|tba|to be (announced|determined))$/i.test(place) ? '' : place;
};

/**
 * How many event notices the bell carries. The Events tab holds the whole calendar; the
 * bell is for what is next. Without a limit every date of every event was its own unread
 * notice, and adding a recurring program, or a month of them, filled the inbox with
 * hundreds of items nobody could act on.
 */
export const MAX_EVENT_NOTICES = 8;

/** One title is one program, whichever date it is on. Case, spacing and "(Copy)" do not count. */
const seriesKey = (title: string) =>
  title.toLowerCase().replace(/\(copy\)\s*$/i, '').replace(/\s+/g, ' ').trim();

/** A number small enough to read at a glance. The bell and the Inbox tab use the same one. */
export const countLabel = (n: number): string => (n > 99 ? '99+' : String(n));

const LIBRARY_KIND: Record<string, NotificationKind> = {
  webinar: 'webinar', cohort: 'cohort', training: 'training', workshop: 'workshop',
  'office-hours': 'office-hours', podcast: 'recording', guide: 'news',
};

/**
 * Builds the feed.
 *
 * `knownCourseIds` is what this browser has seen before. On a first run the caller passes
 * every current course, so nothing is announced: a member opening the Hub for the first
 * time should not be handed twenty eight notifications telling them a catalogue exists.
 * After that, a course added to the catalogue is genuinely new and says so.
 */
export const buildFeed = (input: {
  courses: CourseRow[];
  knownCourseIds: string[];
  sessions: SessionRow[];
  library: LibraryRow[];
  /** The live calendar, the same one the Events tab shows. */
  events?: EventRow[];
  /**
   * Cohorts a member can act on now, so an opening is news rather than something you
   * only find by wandering into the Academy.
   *
   * This was declared and never read, and never passed in either, which is why the
   * Trainings tab was empty for anybody who had not just watched a course appear. A
   * new visitor is seeded as having seen every existing course, correctly, so without
   * this there was nothing left for that tab to show.
   */
  openCohorts?: { pathwayId: string; title: string; state: 'open' | 'upcoming'; cohortLabel?: string }[];
  now?: Date;
}): FeedItem[] => {
  const now = input.now || new Date();
  const known = new Set(input.knownCourseIds);
  const items: FeedItem[] = [];

  for (const c of input.courses) {
    if (known.has(c.id)) continue;
    items.push({
      id: `course:${c.id}`,
      kind: 'course',
      group: 'training',
      title: `New course: ${c.title}`,
      detail: `${c.pathwayTitle}${c.minutes ? `, about ${c.minutes} minutes` : ''}`,
      date: null,
      action: { label: 'Open the Academy', tab: 'academy' },
      weight: 3,
    });
  }

  for (const c of input.openCohorts || []) {
    // An open pathway says enroll; an upcoming one says save a spot. Both are things a
    // member can do today, which is the whole reason this belongs in the bell.
    const open = c.state === 'open';
    items.push({
      id: `cohort:${c.pathwayId}`,
      kind: 'cohort',
      group: 'training',
      title: open ? `Enrollment is open: ${c.title}` : `Registration is open: ${c.title}`,
      detail: c.cohortLabel
        ? `${c.cohortLabel}. ${open ? 'Enroll when you are ready.' : 'Saving a spot holds your place.'}`
        : open ? 'Enroll when you are ready.' : 'Saving a spot holds your place.',
      date: null,
      action: { label: open ? 'Enroll' : 'Save my spot', tab: 'academy' },
      // Above a new course, below a dated session: something you can act on outranks a
      // catalogue addition, and a thing with a date outranks both.
      weight: 5,
    });
  }

  for (const s of input.sessions) {
    // A session that has already run is not news. The recording of it is, and that arrives
    // through the library rather than here.
    if (Date.parse(s.startsAt) < now.getTime()) continue;
    items.push({
      id: `session:${s.id}`,
      kind: 'cohort',
      group: 'training',
      title: s.title,
      detail: 'A scheduled start date for this course',
      date: s.startsAt,
      action: { label: 'See the course', tab: 'academy' },
      weight: 4,
    });
  }

  /**
   * The live calendar, which is what the bell was missing.
   *
   * Anything already past is dropped, because a member can do nothing about it and a panel
   * filling with things nobody can act on is how a bell gets ignored. Dates here are bare
   * calendar dates and are compared as calendar dates.
   */
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  /**
   * The two sources give the same event two different ids, so an event is identified by
   * its title on its date. The calendar returns the Event Finder sheet id
   * ("Dec-12-2026") while the library returns the Firestore document id
   * ("Q1rABY80US2IKu9M01Aj"). Matching on id put the December toy distribution in the
   * panel twice.
   */
  const identity = (title: string, date?: string) =>
    `${title.trim().toLowerCase()}|${(date || '').slice(0, 10)}`;

  // Soonest first, so what the bell keeps is what is next. An undated event sorts last.
  const upcoming = (input.events || [])
    .filter((ev) => { const key = (ev.date || '').slice(0, 10); return !(key && key < todayKey); })
    .map((ev, order) => ({ ev, order }))
    .sort((a, b) => (a.ev.date || '9999').slice(0, 10).localeCompare((b.ev.date || '9999').slice(0, 10)) || a.order - b.order)
    .map(({ ev }) => ev);

  // Every upcoming event is still recorded as announced, shown or not, because that set is
  // what stops the library announcing the same event a second time.
  const announced = new Set<string>();
  for (const ev of upcoming) announced.add(identity(ev.title, ev.date));

  // One notice per program, for its next date, and no more than the limit.
  const seenPrograms = new Set<string>();
  const noticed: EventRow[] = [];
  for (const ev of upcoming) {
    const program = seriesKey(ev.title);
    if (seenPrograms.has(program)) continue;
    seenPrograms.add(program);
    noticed.push(ev);
    if (noticed.length >= MAX_EVENT_NOTICES) break;
  }

  for (const ev of noticed) {
    items.push({
      id: `event:${ev.id}`,
      kind: eventKind(ev.program, ev.title),
      group: 'event',
      title: ev.title,
      detail: [formatEventTime(ev.time), eventPlace(ev)].filter(Boolean).join(' at ') || ev.description?.slice(0, 140),
      date: ev.date || null,
      action: { label: 'See the event', tab: 'events' },
      weight: 4,
    });
  }

  for (const row of input.library) {
    // Past with nothing to watch is not news.
    if (row.state === 'past') continue;
    const recorded = row.state === 'recorded';
    // Upcoming events now arrive from the live calendar above, which is the list the
    // Events tab shows and the one that actually gets updated. The library remains the
    // only source of recordings, so it keeps that job and stops duplicating the other.
    // Anything it holds that the calendar already announced is skipped.
    if (!recorded && announced.has(identity(row.title, row.date || undefined))) continue;
    items.push({
      id: `library:${row.id}`,
      kind: recorded ? 'recording' : (LIBRARY_KIND[row.contentType || ''] || 'workshop'),
      group: (row.contentType === 'cohort' || row.contentType === 'training') ? 'training' : 'event',
      title: row.title,
      detail: recorded
        ? (row.recordingMinutes ? `Recording, ${row.recordingMinutes} minutes` : 'Recording available')
        : row.description?.slice(0, 140),
      date: row.date || null,
      action: recorded && row.recordingUrl
        ? { label: 'Watch', href: row.recordingUrl }
        : { label: 'See the event', tab: 'events' },
      weight: row.state === 'live' ? 5 : 2,
    });
  }

  // Dated items first, soonest first, then the undated ones. A cohort next Tuesday matters
  // more than a course that was added to the catalogue at some point.
  return items.sort((a, b) => {
    if (a.weight !== b.weight) return b.weight - a.weight;
    if (a.date && b.date) return a.date.localeCompare(b.date);
    if (a.date) return -1;
    if (b.date) return 1;
    return a.title.localeCompare(b.title);
  });
};

/** The tabs, in the order they are shown. */
export const TABS = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'training', label: 'Trainings' },
  { id: 'event', label: 'Events' },
  { id: 'all', label: 'All' },
  { id: 'archived', label: 'Archived' },
] as const;

export type TabId = typeof TABS[number]['id'];

/**
 * What each tab holds.
 *
 * Inbox is unread and not archived, which is the only tab whose count means anything.
 * Archived is its own list rather than a filter on the others, so archiving something
 * removes it from every tab it used to appear in and stays findable.
 */
export const filterFor = (
  tab: TabId,
  items: FeedItem[],
  seen: string[],
  archived: string[],
): FeedItem[] => {
  const seenSet = new Set(seen);
  const archivedSet = new Set(archived);
  if (tab === 'archived') return items.filter((i) => archivedSet.has(i.id));
  const live = items.filter((i) => !archivedSet.has(i.id));
  if (tab === 'inbox') return live.filter((i) => !seenSet.has(i.id));
  if (tab === 'training') return live.filter((i) => i.group === 'training');
  if (tab === 'event') return live.filter((i) => i.group === 'event');
  return live;
};

/** The number on the bell. Unread, not archived, and nothing else. */
export const unreadCount = (items: FeedItem[], seen: string[], archived: string[]): number =>
  filterFor('inbox', items, seen, archived).length;
