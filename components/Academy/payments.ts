/**
 * Which courses a learner may open, given what they have paid.
 *
 * A course is paid when it carries a price above zero in the catalogue. Everything else is
 * open to any enrolled member, exactly as before, so nothing changes for a course until
 * somebody gives it a price. The list of paid course ids comes from the server, which only
 * HMC staff can write. Staff reviewing the curriculum are never gated.
 *
 * This decides what the Hub shows. It is not access control: the course text ships in the
 * Hub's public code, so a determined reader can find it. What the server's record protects
 * is what comes with a paid seat, the completion record and any certificate, which are
 * issued against the ledger and not against this check.
 */
import type { Course } from './catalog';

export const isPaidCourse = (c: { id?: string; price?: Course['price'] }): boolean => !!c.price && c.price.amountUsd > 0;

export const courseOpen = (c: Pick<Course, 'id' | 'price'>, paidIds: readonly string[], staff = false): boolean =>
  !isPaidCourse(c) || staff || paidIds.includes(c.id);
