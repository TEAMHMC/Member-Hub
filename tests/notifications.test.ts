// What the bell shows, and why it showed almost nothing.
//
// It read one source: /api/public/content-library, which is `opportunities` where
// isPublicFacing is true. That is 18 rows, every one of them typed as a workshop and 17 of
// them already past. Past rows are filtered, so the panel held exactly ONE card, and the
// Academy's 28 courses across seven pathways were invisible to it.
//
//   npm run test:notifications

import {
  buildFeed, filterFor, unreadCount, relativeTime, kindLabel, TABS,
  eventPlace, countLabel, MAX_EVENT_NOTICES,
  type LibraryRow, type CourseRow, type EventRow,
} from '../components/Layout/notificationFeed';
import { PATHWAYS } from '../components/Academy/catalog';

let failures = 0;
let checks = 0;
const ok = (cond: boolean, label: string, detail = '') => {
  checks++;
  if (!cond) { failures++; console.log(`  FAIL  ${label}${detail ? `\n          ${detail}` : ''}`); }
};

console.log('\nNotifications\n');

const NOW = new Date('2026-08-29T18:00:00Z');
const course = (id: string, title = 'A course'): CourseRow =>
  ({ id, title, pathwayId: 'p', pathwayTitle: 'A pathway', minutes: 30 });
const lib = (over: Partial<LibraryRow>): LibraryRow =>
  ({ id: 'l1', title: 'An event', state: 'upcoming', contentType: 'workshop', ...over });

console.log('Training reaches the bell at all');
{
  const feed = buildFeed({ courses: [course('c1', 'Field Safety')], knownCourseIds: [], sessions: [], library: [], now: NOW });
  ok(feed.length === 1, 'a course the browser has not seen becomes an item');
  ok(feed[0].group === 'training', 'and it is grouped as training');
  ok(/New course: Field Safety/.test(feed[0].title), 'named so a member can tell what it is', feed[0].title);
}
{
  const feed = buildFeed({
    courses: [], knownCourseIds: [], now: NOW,
    sessions: [{ id: 's1', courseId: 'c1', title: 'Unstoppable cohort', startsAt: '2026-09-10T17:00:00Z' }],
    library: [],
  });
  ok(feed.length === 1 && feed[0].group === 'training', 'a scheduled cohort date is a training item');
}

console.log('First run does not bury a new member');
{
  // Seeding with everything currently in the catalogue is the whole point: opening the Hub
  // for the first time must not hand somebody 28 notifications announcing a catalogue.
  const all = PATHWAYS.flatMap((p) => p.courses.map((c) => c.id));
  const feed = buildFeed({ courses: PATHWAYS.flatMap((p) => p.courses.map((c) => course(c.id, c.title))),
    knownCourseIds: all, sessions: [], library: [], now: NOW });
  ok(feed.length === 0, 'a seeded browser is told about nothing', `${feed.length} items`);
  ok(all.length >= 28, 'and the catalogue it seeded from is the real one', `${all.length} courses`);
}
{
  const all = PATHWAYS.flatMap((p) => p.courses.map((c) => c.id));
  const feed = buildFeed({
    courses: [...all.map((id) => course(id)), course('brand-new', 'Harm Reduction Foundations')],
    knownCourseIds: all, sessions: [], library: [], now: NOW,
  });
  ok(feed.length === 1 && /Harm Reduction/.test(feed[0].title),
    'a course added later is the only thing announced', feed.map((f) => f.title).join(', '));
}

console.log('Nothing a member can do nothing about');
{
  const feed = buildFeed({ courses: [], knownCourseIds: [], sessions: [], now: NOW, library: [
    lib({ id: 'past', state: 'past', title: 'Last year event' }),
    lib({ id: 'up', state: 'upcoming', title: 'Toy Distribution' }),
  ] });
  ok(feed.length === 1 && feed[0].title === 'Toy Distribution', 'a finished event with nothing to watch is dropped');
}
{
  const feed = buildFeed({ courses: [], knownCourseIds: [], sessions: [], now: NOW, library: [
    lib({ id: 'rec', state: 'recorded', title: 'Unstoppable webinar', recordingUrl: 'https://x', recordingMinutes: 42 }),
  ] });
  ok(feed[0].kind === 'recording', 'a recorded session becomes a recording');
  ok(feed[0].action.href === 'https://x', 'and its action plays it rather than sending them to a calendar');
  ok(/42 minutes/.test(feed[0].detail || ''), 'with the length, so somebody can decide whether they have time');
}
{
  const feed = buildFeed({ courses: [], knownCourseIds: [], now: NOW, library: [],
    sessions: [{ id: 'old', courseId: 'c', title: 'Ran already', startsAt: '2026-01-01T00:00:00Z' }] });
  ok(feed.length === 0, 'a cohort date that has passed is not news');
}

console.log('Ordering');
{
  const feed = buildFeed({
    courses: [course('c1')], knownCourseIds: [], now: NOW,
    sessions: [{ id: 's1', courseId: 'c1', title: 'Cohort', startsAt: '2026-09-10T17:00:00Z' }],
    library: [lib({ id: 'live', state: 'live', title: 'Happening now' })],
  });
  ok(feed[0].title === 'Happening now', 'something live sorts first', feed.map((f) => f.title).join(' | '));
  ok(feed[1].title === 'Cohort', 'then a dated cohort');
  ok(/New course/.test(feed[2].title), 'then an undated catalogue addition');
}

console.log('Tabs');
{
  const feed = buildFeed({
    courses: [course('c1')], knownCourseIds: [], sessions: [], now: NOW,
    library: [lib({ id: 'e1', title: 'An event' })],
  });
  const ids = feed.map((f) => f.id);
  ok(TABS.map((t) => t.id).join(',') === 'inbox,training,event,all,archived', 'the five tabs are in order');
  ok(filterFor('training', feed, [], []).length === 1, 'Trainings holds the course');
  ok(filterFor('event', feed, [], []).length === 1, 'Events holds the event');
  ok(filterFor('all', feed, [], []).length === 2, 'All holds both');
  ok(filterFor('inbox', feed, [], []).length === 2, 'Inbox starts as everything unread');
  ok(filterFor('inbox', feed, [ids[0]], []).length === 1, 'reading one removes it from Inbox');
  ok(filterFor('archived', feed, [], [ids[0]]).length === 1, 'archiving moves it to Archived');
  ok(filterFor('all', feed, [], [ids[0]]).length === 1, 'and out of every other tab');
  ok(filterFor('training', feed, [], ids).length === 0, 'archiving removes it from Trainings too');
}

console.log('The count on the bell');
{
  const feed = buildFeed({ courses: [course('c1'), course('c2')], knownCourseIds: [], sessions: [], library: [], now: NOW });
  const ids = feed.map((f) => f.id);
  ok(unreadCount(feed, [], []) === 2, 'counts unread');
  ok(unreadCount(feed, [ids[0]], []) === 1, 'a read item stops counting');
  ok(unreadCount(feed, [], [ids[0]]) === 1, 'an archived item stops counting even if unread',
    'otherwise the badge nags about something the member has deliberately put away');
  ok(unreadCount(feed, ids, []) === 0, 'everything read is a clean bell');
}

console.log('Times a person would say');
ok(relativeTime('2026-08-29T17:00:00Z', NOW) === '1 hour ago', 'an hour ago', relativeTime('2026-08-29T17:00:00Z', NOW));
ok(relativeTime('2026-08-25T18:00:00Z', NOW) === '4 days ago', 'four days ago', relativeTime('2026-08-25T18:00:00Z', NOW));
ok(relativeTime('2026-08-29T17:59:30Z', NOW) === 'Just now', 'just now');
// A cohort three weeks out is not news that has aged, so it reads as a date.
ok(/Sep/.test(relativeTime('2026-09-19T17:00:00Z', NOW)), 'something in the future reads as a date, not a negative age',
  relativeTime('2026-09-19T17:00:00Z', NOW));
ok(relativeTime(null) === '' && relativeTime('nonsense') === '', 'an unusable date renders nothing');

console.log('Labels');
for (const k of ['course', 'training', 'cohort', 'workshop', 'webinar', 'office-hours', 'recording', 'news'] as const) {
  ok(kindLabel(k).length > 2, `${k} has a label a member would recognize`, kindLabel(k));
  ok(!/[—–]/.test(kindLabel(k)), `${k} label has no em dash`);
}

console.log('Open cohorts');
{
  // The Trainings tab was empty for a new visitor: they are seeded as having seen every
  // existing course, correctly, and nothing else ever produced a training item. An open
  // cohort is the thing a member can actually act on, so it belongs in the bell.
  const base = { courses: [], knownCourseIds: [], sessions: [], library: [], now: NOW };

  const upcoming = buildFeed({ ...base, openCohorts: [
    { pathwayId: 'hce', title: 'Health Careers Exploration', state: 'upcoming', cohortLabel: 'New cohort, fall 2026' },
  ]});
  ok(upcoming.length === 1, 'an upcoming cohort appears');
  ok(/Registration is open: Health Careers Exploration/.test(upcoming[0].title), 'it says registration is open');
  ok(/New cohort, fall 2026/.test(upcoming[0].detail), 'it carries the cohort label');
  ok(upcoming[0].action?.label === 'Save my spot', 'it offers to save a spot');
  ok(upcoming[0].group === 'training', 'it files under trainings');
  ok(filterFor('training', upcoming, [], []).length === 1, 'the trainings tab shows it');

  const open = buildFeed({ ...base, openCohorts: [
    { pathwayId: 'fbch', title: 'Field-Based CHW', state: 'open' },
  ]});
  ok(/Enrollment is open: Field-Based CHW/.test(open[0].title), 'an open cohort says enrolment');
  ok(open[0].action?.label === 'Enroll', 'and offers to enrol');

  // The bug this whole change exists to fix.
  const none = buildFeed(base);
  ok(filterFor('training', none, [], []).length === 0, 'no cohorts means no training items');

  // An opening should outrank a catalogue addition but sit under a dated session.
  const mixed = buildFeed({
    ...base,
    courses: [course('c9', 'Some new course')],
    openCohorts: [{ pathwayId: 'hce', title: 'Health Careers Exploration', state: 'upcoming' }],
  });
  const cohortIdx = mixed.findIndex((i) => i.kind === 'cohort');
  const courseIdx = mixed.findIndex((i) => i.kind === 'course');
  ok(cohortIdx < courseIdx, 'an opening outranks a new course');
}

// ---------------------------------------------------------------------------------------
// Event notices. Adding a month of recurring programs put 73 events into one inbox, each
// date its own unread notice, and an online event read "TBD" because the feed printed the
// free-text location field and ignored that the event is online.
// ---------------------------------------------------------------------------------------
const EV_NOW = new Date('2026-12-05T18:00:00Z');
const ev = (id: string, title: string, date: string, over: Partial<EventRow> = {}): EventRow =>
  ({ id, title, date, time: '1:00 PM - 2:00 PM', location: 'Los Angeles', ...over });
const evFeed = (events: EventRow[]) =>
  buildFeed({ courses: [], knownCourseIds: [], sessions: [], library: [], events, now: EV_NOW });
const evItems = (events: EventRow[]) => evFeed(events).filter((i) => i.group === 'event');

console.log('An online event says it is online');
{
  ok(eventPlace({ isVirtual: true, location: 'TBD' }) === 'Online', 'online wins over a location of TBD');
  ok(eventPlace({ isVirtual: false, location: 'Los Angeles' }) === 'Los Angeles', 'an in-person event keeps its place');
  ok(eventPlace({ location: 'TBD' }) === '', 'TBD is not a place, so nothing is printed');
  ok(eventPlace({ location: 'tba' }) === '', 'TBA in any case is not a place');
  ok(eventPlace({ location: '' }) === '', 'no location is no place');
  const [item] = evItems([ev('a', 'HMC Volunteer Info Session + All-Hands', '2026-12-13', { isVirtual: true, location: 'TBD' })]);
  ok(item.detail === '1:00 PM - 2:00 PM at Online', 'the all-hands reads as online, not TBD', String(item.detail));
  const [bare] = evItems([ev('b', 'Some Event', '2026-12-14', { time: '', location: 'TBD' })]);
  ok(!/TBD/.test(String(bare.detail)), 'a TBD location never reaches the notice', String(bare.detail));
}

console.log('A recurring program is one notice, for its next date');
{
  const series = [
    ev('s3', 'Aztec Dance at the MLK Healing Center', '2026-12-17'),
    ev('s1', 'Aztec Dance at the MLK Healing Center', '2026-12-07'),
    ev('s2', 'aztec dance at the MLK Healing Center ', '2026-12-10'),
    ev('x1', 'Something Else', '2026-12-09'),
  ];
  const items = evItems(series);
  ok(items.length === 2, 'four events from two programs make two notices', String(items.length));
  const aztec = items.find((i) => /aztec/i.test(i.title))!;
  ok(aztec.id === 'event:s1', 'the notice is for the soonest date, whatever order they arrived in', aztec.id);
  ok(evItems([ev('c1', 'Same Title', '2026-12-08'), ev('c2', 'Same Title (Copy)', '2026-12-15')]).length === 1,
    '(Copy) from the duplicate button does not make a different program');
}

console.log('The bell is for what is next, not the whole calendar');
{
  const many = Array.from({ length: 40 }, (_, n) =>
    ev(`m${n}`, `Program ${n}`, `2026-12-${String(6 + (n % 20)).padStart(2, '0')}`));
  const items = evItems(many);
  ok(items.length === MAX_EVENT_NOTICES, `forty programs keep only the next ${MAX_EVENT_NOTICES}`, String(items.length));
  const dates = items.map((i) => i.date as string);
  ok(dates.every((d, n) => n === 0 || dates[n - 1] <= d), 'and they are the soonest ones, in date order', dates.join(','));
  const past = evItems([ev('p1', 'Already happened', '2026-12-01'), ev('p2', 'Today', '2026-12-05')]);
  ok(past.length === 1 && past[0].id === 'event:p2', 'an event that is over is still dropped and today is kept');
}

console.log('The bell and the Inbox tab agree on the number');
{
  ok(countLabel(0) === '0' && countLabel(9) === '9' && countLabel(10) === '10', 'a count under a hundred is shown as it is');
  ok(countLabel(99) === '99' && countLabel(100) === '99+' && countLabel(169) === '99+', 'a larger one is capped the same way everywhere');
  const feed = evFeed(Array.from({ length: 73 }, (_, n) => ev(`r${n}`, `Recurring ${n}`, '2026-12-20')));
  ok(unreadCount(feed, [], []) <= MAX_EVENT_NOTICES, '73 new events add no more than the limit to the unread count', String(unreadCount(feed, [], [])));
}

console.log(`\n${checks - failures}/${checks} passed${failures ? `, ${failures} FAILED` : ''}\n`);
process.exit(failures ? 1 : 0);
