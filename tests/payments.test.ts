// A course with a price stays closed until HMC staff record a payment for the learner.
// A course with no price behaves exactly as it did before. Staff reviewing are never gated.

import { courseOpen, isPaidCourse } from '../components/Academy/payments';
import { PATHWAYS } from '../components/Academy/catalog';

let failures = 0;
let checks = 0;
const ok = (cond: boolean, name: string, detail = '') => {
  checks++;
  if (!cond) { failures++; console.log(`  FAIL ${name}${detail ? ` (${detail})` : ''}`); }
};

console.log('Paid courses');
const priced = { id: 'ce-1', price: { amountUsd: 16, payUrl: 'https://www.paypal.com/x' } };
const free = { id: 'plain-1', price: undefined };

ok(isPaidCourse(priced), 'a course with a price above zero is paid');
ok(!isPaidCourse(free), 'a course with no price is not paid');
ok(!isPaidCourse({ id: 'z', price: { amountUsd: 0, payUrl: 'https://x' } }), 'a price of zero is not paid');

ok(!courseOpen(priced, []), 'a paid course is closed with nothing recorded');
ok(courseOpen(priced, ['ce-1']), 'a paid course opens once its payment is recorded');
ok(!courseOpen(priced, ['other']), 'a payment for another course does not open this one');
ok(courseOpen(priced, [], true), 'staff reviewing the curriculum are never gated');
ok(courseOpen(free, []), 'a course with no price is open without any payment');

const pricedInCatalogue = PATHWAYS.flatMap((p) => p.courses).filter((c) => isPaidCourse(c));
ok(pricedInCatalogue.every((c) => /^https:\/\//.test(c.price!.payUrl)), 'every priced course has an https pay link');
ok(pricedInCatalogue.every((c) => !/HMC-UNSTOPPABLE-CEU/.test(c.price!.payUrl)), 'no priced course points at the placeholder PayPal link');

console.log(failures ? `\n${failures} of ${checks} checks FAILED` : `\nAll ${checks} checks passed`);
process.exit(failures ? 1 : 0);
