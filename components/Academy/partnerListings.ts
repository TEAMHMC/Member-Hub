/**
 * Courses that a partner organization runs on its own platform and HMC lists in the Academy.
 *
 * A listing is a signpost, not a course. The partner teaches it, registers learners, takes any
 * payment, and keeps the completion record. HMC takes no payment on a partner's behalf, issues
 * no credit for it, and counts nothing toward an HMC pathway. That is why a listing carries no
 * price and no hours that mean anything to an HMC transcript: the partner's own page is the
 * place where those are stated.
 *
 * Nothing appears in the Academy until a listing has a review date. Adding an entry to this
 * list without `reviewedOn` leaves it hidden, so a draft can sit in the file safely. Review
 * means a person at HMC read the course and the partner's description of it, and the partner
 * agreement is signed. The test in tests/partner-listings.test.ts holds the rest of the line.
 *
 * To list a course, add an object below, set `reviewedOn`, and open a pull request.
 */

export interface PartnerListing {
  /** Stable, lowercase, hyphenated. Never reused. */
  id: string;
  /** Who runs the course, as the partner writes its own name. */
  partner: string;
  title: string;
  /** Two sentences at most, in plain language, about what a learner does and gains. */
  summary: string;
  /** Where the course lives. https only. */
  url: string;
  /** Who it is for, if the partner states one. */
  audience?: string;
  /** How it is delivered, in the partner's words, such as "Online, at your own pace". */
  format?: string;
  /** ISO date (YYYY-MM-DD) on which HMC reviewed the listing. Absent keeps it hidden. */
  reviewedOn?: string;
}

export const PARTNER_LISTINGS: PartnerListing[] = [];

/** The listings a member can see: reviewed, and with a link that can be trusted to be https. */
export const listedPartnerCourses = (all: PartnerListing[] = PARTNER_LISTINGS): PartnerListing[] =>
  all.filter((l) => !!l.reviewedOn && /^https:\/\//i.test(l.url));
