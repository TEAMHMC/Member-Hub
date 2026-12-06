// Partner listings are signposts to courses HMC does not run. This holds the line that keeps
// them that way: nothing shows until reviewed, links are https, and the copy never states a
// price or claims credit HMC does not issue.

import { PARTNER_LISTINGS, listedPartnerCourses, type PartnerListing } from '../components/Academy/partnerListings';

let failures = 0;
let checks = 0;
const ok = (cond: boolean, name: string, detail = '') => {
  checks++;
  if (!cond) { failures++; console.log(`  FAIL ${name}${detail ? ` (${detail})` : ''}`); }
};

console.log('Partner listings');

const sample = (o: Partial<PartnerListing>): PartnerListing => ({
  id: 'x', partner: 'Example Org', title: 'Example', summary: 'A short course.', url: 'https://example.org/c', ...o,
});
ok(listedPartnerCourses([sample({})]).length === 0, 'a listing with no review date stays hidden');
ok(listedPartnerCourses([sample({ reviewedOn: '2026-12-05' })]).length === 1, 'a reviewed listing shows');
ok(listedPartnerCourses([sample({ reviewedOn: '2026-12-05', url: 'http://example.org' })]).length === 0, 'a non-https link stays hidden');

const ids = new Set<string>();
for (const l of PARTNER_LISTINGS) {
  ok(!ids.has(l.id), `${l.id}: id is unique`);
  ids.add(l.id);
  ok(/^[a-z0-9-]+$/.test(l.id), `${l.id}: id is lowercase and hyphenated`);
  ok(/^https:\/\/[^\s]+$/.test(l.url), `${l.id}: link is https`);
  ok(!l.reviewedOn || /^\d{4}-\d{2}-\d{2}$/.test(l.reviewedOn), `${l.id}: review date is ISO`);
  const text = [l.partner, l.title, l.summary, l.audience, l.format].filter(Boolean).join(' ');
  ok(!/—|–/.test(text), `${l.id}: no em or en dashes`);
  ok(!/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(text), `${l.id}: no emoji`);
  ok(!/\$\s?\d|\bfree\b|no[- ]cost|\bprice\b|\bfee\b|discount/i.test(text), `${l.id}: states no price or cost`);
  ok(!/continuing education|\bCEUs?\b|\bCE credits?\b/i.test(text), `${l.id}: claims no continuing education`);
  ok(l.summary.split(/(?<=[.!?])\s+/).length <= 2, `${l.id}: summary is two sentences at most`);
}

console.log(failures ? `\n${failures} of ${checks} checks FAILED` : `\nAll ${checks} checks passed`);
process.exit(failures ? 1 : 0);
