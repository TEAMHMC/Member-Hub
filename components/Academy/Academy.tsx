// HMC Health + Education Pathways Academy — learner experience.
//
// Views: catalog > pathway > course > lesson > assessment > capstone >
// credential, plus a transcript. Structure and copy follow the Master
// Curriculum + Delivery Blueprint and the Credential, Transcript + Equivalency
// Rules (both v1.0, August 7, 2026).
//
// Accessibility, per the blueprint standard: text-first with no dependency on
// video or audio, meaningful headings, keyboard-operable controls, and no
// instruction that relies on color alone (state is always also stated in text).

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as route from '../../services/route';
import { Award, Check, CheckCircle2, ChevronRight, ExternalLink, FileText, GraduationCap, ListChecks, Lock, PenLine, Play, Search, ShieldCheck, TrendingUp, X } from 'lucide-react';
import {
  PATHWAYS,
  PASS_THRESHOLD,
  LEARNING_MODEL,
  LEVEL_ACCENT,
  pathwayById,
  pathwayMinutes,
  type Check as CheckQ,
  type Course,
  type Pathway,
  type Session,
  pathwayLessonIds,
  pathwayHasContent,
} from './catalog';
import { CAMP_WEEKS, CAMP_TEMPLATE } from './programStemCollab';
import { startEngagementClock, minutesSpent, timeRequirementMet, timeProgressLabel } from './engagement';
import SurfaceCard, { CardBadge } from '../Layout/SurfaceCard';
import type { Block, KnowledgeCheck } from './blocks';
import TrainingRegistration from './TrainingRegistration';
import { PARTNER_LISTINGS, listedPartnerCourses, type PartnerListing } from './partnerListings';
import { training as trainingApi, chw as trainingApi_chw, curriculumApi, academyRecord, academyPayments, type ScheduledSession } from '../../services/api';
import { courseOpen } from './payments';
import { baselineRequired, baselineOffered, lessonsStarted, toServerRecord, mergeServerRecord, syncFingerprint } from './outcomesSync';
import { reviewedProse, preservedBlocks, extraSections, mergedCourse, type OverrideMap } from './overrides';
import { applyStructureOverrides } from './courseStructure';
import {
  loadState, saveState, coursePercent, isCourseComplete, pathwayPercent,
  scoreTest, knowledgeGain, evaluateGates, credentialId, trainingHours,
  courseGates, isCourseEarned,
  isArtifactComplete, type LearnerState,
} from './progress';
import { PERSONAS, CREDENTIALS, CREDENTIAL_FAQ } from './credentials';

interface AcademyProps {
  userId: string;
  memberName: string;
  onNavigateTab: (tab: string) => void;
  onSignal?: (type: string, payload: Record<string, unknown>) => void;
  /** Lets the Hub deep-link a sub-page of the Academy, e.g. straight to credentials. */
  initialView?: 'catalog' | 'credentials' | 'transcript';
  /** Signed-in member, used to prefill training registration. */
  member?: { firstName?: string; lastName?: string; email?: string; phone?: string } | null;
  /** Nobody is signed in. The catalogue stays readable; lesson content does not. */
  guest?: boolean;
  /** Opens the sign-in panel with a line saying what it is for. */
  onRequireSignIn?: (reason?: string) => void;
  /**
   * Whether this session maintains or reviews the curriculum.
   *
   * The only thing it changes is whether the governance line under a lesson is shown:
   * version, effective date and next review. That line is a real record and a clinical
   * reviewer needs it, but it is written in HMC's own build language ("Four of eleven
   * courses written", "1.0 partial"), and a member reading a lesson was being shown the
   * state of our internal work instead of the material.
   */
  curriculumStaff?: boolean;
  /** Partner-run courses to list. Defaults to the reviewed list in partnerListings.ts. */
  partnerListings?: PartnerListing[];
}

type View =
  | { name: 'catalog' }
  | { name: 'pathway'; pathwayId: string }
  | { name: 'course'; pathwayId: string; courseId: string }
  | { name: 'lesson'; pathwayId: string; courseId: string; index: number }
  | { name: 'activity'; pathwayId: string; courseId: string }
  | { name: 'artifact'; pathwayId: string; courseId: string }
  | { name: 'test'; pathwayId: string; kind: 'pre' | 'post' }
  | { name: 'capstone'; pathwayId: string }
  | { name: 'credentials' }
  | { name: 'transcript' };

/**
 * The site's button, not this file's own. See the note on ButtonPrimary in
 * ClientDashboard: the Academy had its own uppercase, bold, shadowed pill, which is
 * why every button here looked like a different product from Sign In.
 */
const Btn: React.FC<{
  children: React.ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary';
  className?: string;
  disabled?: boolean;
}> = ({ children, onClick, variant = 'primary', className = '', disabled }) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className={`hmc-btn ${variant === 'primary' ? 'hmc-btn-primary' : 'hmc-btn-secondary'} justify-center disabled:opacity-40 disabled:cursor-not-allowed ${className}`}
  >
    {children}
  </button>
);

const Bar: React.FC<{ percent: number }> = ({ percent }) => (
  <div className="h-1.5 w-full rounded-full bg-zinc-100 overflow-hidden">
    <div className="h-full rounded-full bg-[#233DFF] transition-all duration-500" style={{ width: `${percent}%` }} />
  </div>
);

const Back: React.FC<{ label: string; onClick: () => void }> = ({ label, onClick }) => (
  <button onClick={onClick} className="flex items-center gap-2 text-zinc-400 hover:text-zinc-900 font-bold text-xs uppercase tracking-widest transition-colors">
    <ChevronRight size={16} className="rotate-180" /> {label}
  </button>
);

/* ── How a course announces itself ────────────────────────────────────────
 *
 * A learner's first question about any course is whether they take it at their own pace
 * or on a date with an instructor. The catalogue knew the answer all along in the
 * `delivery` field and never showed it, so a self-paced reading course and a live
 * LACDMH-approved CE training looked identical in a list. The only way to tell them
 * apart was to open both.
 *
 * Two badges, never more. The first says how the course is delivered. The second says
 * what it costs or what it carries. Every HMC course is free, which is the most useful
 * thing to know at a glance, and a CE-approved course is the rarer thing somebody may be
 * hunting for specifically.
 */
const DELIVERY_BADGE: Record<string, string> = {
  'self-paced': 'Self-paced',
  live: 'Live class',
  blended: 'Blended',
  practical: 'Practicum',
  practicum: 'Practicum',
};

const Badge: React.FC<{ children: React.ReactNode; tone?: 'outline' | 'solid' }> = ({ children, tone = 'outline' }) => (
  <span
    className={`inline-flex items-center rounded-full px-3 py-1 text-[11px] font-medium tracking-tight whitespace-nowrap ${
      tone === 'solid'
        ? 'bg-[#0f0f0f] text-white'
        : 'border border-[#0f0f0f]/35 text-zinc-800'
    }`}
  >
    {children}
  </span>
);

/**
 * Your path to a credential, as a sequence you can see yourself inside.
 *
 * Every pathway already carries `gates`, which the catalogue describes as "completion
 * requirements, shown to the learner up front". They were never rendered anywhere, so a
 * learner enrolled without being told what finishing actually takes and then found out
 * one requirement at a time.
 *
 * The steps are numbered because this genuinely is a sequence and the order matters. You
 * take the baseline before the courses and the capstone after them. The step that opens
 * is the first unfinished one, so the panel answers what to do now instead of explaining
 * what the pathway is.
 */
const PathSteps: React.FC<{
  steps: { title: string; status: string; detail: string; done: boolean }[];
}> = ({ steps }) => {
  const firstOpen = Math.max(0, steps.findIndex((s) => !s.done));
  const [open, setOpen] = useState<number>(firstOpen === -1 ? 0 : firstOpen);
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-px bg-zinc-200 rounded-2xl overflow-hidden border border-zinc-200">
      {steps.map((s, i) => {
        const isOpen = open === i;
        return (
          <div key={s.title} className={isOpen ? 'bg-[#18181b] text-white' : 'bg-white'}>
            <button
              onClick={() => setOpen(i)}
              aria-expanded={isOpen}
              className="w-full h-full text-left p-6 flex flex-col gap-1 min-h-[132px]"
            >
              <span className={`text-[11px] font-semibold ${isOpen ? 'text-white/60' : 'text-zinc-400'}`}>
                Step {i + 1}
              </span>
              <span className={`text-[19px] font-semibold tracking-tight ${isOpen ? 'text-white' : 'text-zinc-900'}`}>
                {s.title}
              </span>
              {isOpen && (
                <span className="text-[13px] leading-relaxed text-white/75 mt-2">{s.detail}</span>
              )}
              {/* Status and the expand control share one bottom row, so the badge sits in
                  the same place on every card whether it is open or shut. */}
              <span className="mt-auto pt-3 flex items-end justify-between gap-2">
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${
                    s.done
                      ? isOpen ? 'bg-white/15 text-white' : 'bg-emerald-50 text-emerald-700'
                      : isOpen ? 'bg-white/15 text-white' : 'bg-zinc-100 text-zinc-500'
                  }`}
                >
                  {s.status}
                </span>
                <span className={`text-xl leading-none ${isOpen ? 'text-white/50' : 'text-zinc-400'}`} aria-hidden="true">
                  {isOpen ? '−' : '+'}
                </span>
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
};

/**
 * A course, as a card.
 *
 * The gradient is the card itself and not a cover slab sitting on top of one. That
 * distinction is why the previous gradient block was removed from the catalogue. It added
 * a 16:9 band of decoration to every card and pushed the title and the action below the
 * fold on a phone. Here the gradient is only the surface the content sits on, so it costs
 * no height at all, and the colors come from HMC's own blue, pink and orange.
 *
 * Content order is fixed so that a column of these can be scanned. Badges, then course
 * number, then title, then the one-sentence promise, then progress if there is any, then
 * the action. Every card puts the same thing in the same place.
 */
const CourseCard: React.FC<{
  num: number;
  total: number;
  title: string;
  promise?: string;
  minutes?: number;
  delivery?: string;
  ce?: boolean;
  priceUsd?: number;
  percent: number;
  done: boolean;
  /** Readable, but its lessons are not open yet. Shows what unlocks it rather than hiding it. */
  locked?: boolean;
  onOpen: () => void;
}> = ({ num, total, title, promise, minutes, delivery, ce, priceUsd, percent, done, locked, onOpen }) => (
  /* The outline is the same #0f0f0f hairline the site buttons carry, so a card and a
     button read as the same system. It darkens on hover rather than changing color. */
  <article
    className="relative flex flex-col rounded-3xl border border-[#0f0f0f]/20 overflow-hidden transition-all hover:border-[#0f0f0f]/45 hover:-translate-y-0.5"
    style={{
      background: done
        ? 'linear-gradient(175deg, #EDF6F1 0%, #F6FAF7 60%, #FBFCFB 100%)'
        : 'linear-gradient(175deg, #E6E9FF 0%, #F6E6EC 58%, #FDF0E6 100%)',
    }}
  >
    <div className="p-6 flex flex-col gap-4 flex-1">
      <div className="flex flex-wrap items-center gap-2">
        {delivery && DELIVERY_BADGE[delivery] && <Badge>{DELIVERY_BADGE[delivery]}</Badge>}
        {ce && <Badge tone="solid">CE approved</Badge>}
        {/* A price where there is one, and nothing where there is none: HMC does
            not describe its courses by cost. Both this badge and the Cost row on the
            course page read the same `price` field. Setting or removing `price` in the
            catalogue is what turns pricing on and off. */}
        {priceUsd ? <Badge>{`$${priceUsd}`}</Badge> : null}
      </div>

      <div className="mt-2">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">
          Course {num} of {total}
        </p>
        <h3 className="text-[21px] font-semibold leading-tight tracking-tight text-zinc-900 mt-1.5 text-balance">
          {title}
        </h3>
      </div>

      {promise && <p className="text-[13.5px] leading-relaxed text-zinc-700 flex-1">{promise}</p>}

      <div className="mt-auto space-y-4 pt-2">
        <div className="flex items-center gap-3 text-[11px] font-semibold text-zinc-600">
          {minutes ? <span>{minutes} min</span> : null}
          {/* A locked course says what opens it. Hiding the syllabus from somebody deciding
              whether to enroll asks them to commit to something they cannot see. */}
          <span className={locked ? 'inline-flex items-center gap-1.5' : ''}>
            {locked && <Lock size={12} />}
            {locked ? 'Opens when you enroll' : done ? 'Complete' : percent > 0 ? `${percent}% done` : 'Not started'}
          </span>
        </div>
        {percent > 0 && !done && (
          <div className="h-1 w-full rounded-full bg-zinc-900/10 overflow-hidden">
            <div className="h-full rounded-full bg-zinc-900/70 transition-all duration-500" style={{ width: `${percent}%` }} />
          </div>
        )}
        <button onClick={onOpen} className={`hmc-btn justify-center ${locked ? 'hmc-btn-secondary' : 'hmc-btn-primary'}`}>
          {locked ? 'See lessons' : done ? 'Review' : percent > 0 ? 'Continue' : 'Start'}
        </button>
      </div>
    </div>
  </article>
);


// ── v2 guided-block renderer ─────────────────────────────────────────────
// One component per block kind from the Written Guided Curriculum Standard.
// Every callout states its purpose in text as well as color, so meaning never
// depends on color alone.

const BlockCallout: React.FC<{ label: string; tone: 'blue' | 'orange' | 'zinc' | 'amber'; children: React.ReactNode }> = ({ label, tone, children }) => {
  const t = tone === 'blue' ? 'border-[#233DFF]/20 bg-blue-50/40' + '|' + 'text-[#233DFF]'
    : tone === 'orange' ? 'border-[#FF6E40]/25 bg-orange-50/50' + '|' + 'text-[#FF6E40]'
    : tone === 'amber' ? 'border-amber-300/40 bg-amber-50/50' + '|' + 'text-[#8B6D00]'
    : 'border-zinc-200 bg-zinc-50/70' + '|' + 'text-zinc-400';
  const [box, lab] = t.split('|');
  return (
    <section className={`rounded-2xl border p-6 space-y-3 ${box}`}>
      <p className={`text-[10px] font-bold uppercase tracking-widest ${lab}`}>{label}</p>
      {children}
    </section>
  );
};

const CheckBlock: React.FC<{
  check: KnowledgeCheck;
  chosen?: number;
  onChoose: (i: number) => void;
}> = ({ check, chosen, onChoose }) => {
  const answered = chosen !== undefined;
  return (
    <section className="rounded-2xl border border-[#233DFF]/20 bg-white p-6 space-y-4">
      <p className="text-[10px] font-bold uppercase tracking-widest text-[#233DFF]">Knowledge check</p>
      <p className="text-base font-semibold text-zinc-900 leading-snug">{check.q}</p>
      <div className="space-y-2">
        {check.options.map((opt, i) => {
          const isRight = i === check.answer;
          const isChosen = chosen === i;
          return (
            <button
              key={opt}
              onClick={() => !answered && onChoose(i)}
              disabled={answered}
              className={`w-full text-left p-4 rounded-xl border transition-all flex items-start gap-3 ${
                answered && isRight ? 'border-emerald-300 bg-emerald-50/60'
                : answered && isChosen ? 'border-[#FF6F91] bg-pink-50/50'
                : 'border-zinc-200 bg-white hover:border-zinc-300'
              } ${answered ? 'cursor-default' : ''}`}
            >
              <span className="text-sm text-zinc-700 leading-relaxed flex-1">{opt}</span>
              {answered && isRight && <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 shrink-0">Correct</span>}
              {answered && isChosen && !isRight && <span className="text-[10px] font-bold uppercase tracking-wider text-[#FF6F91] shrink-0">Your answer</span>}
            </button>
          );
        })}
      </div>
      {answered && (
        <div className="space-y-2 bg-zinc-50 rounded-xl p-4">
          <p className="text-[13px] text-zinc-700 leading-relaxed">{check.rationale}</p>
          {check.distractors && <p className="text-[13px] text-zinc-500 leading-relaxed">{check.distractors}</p>}
          {check.source && <p className="text-[11px] text-zinc-400">Source: {check.source}</p>}
        </div>
      )}
    </section>
  );
};

const BlockView: React.FC<{
  block: Block;
  checks: Record<string, number>;
  onCheck: (id: string, i: number) => void;
}> = ({ block, checks, onCheck }) => {
  const P = ({ items }: { items: string[] }) => (
    <>{items.map((t, i) => <p key={i} className="text-[16px] text-zinc-700 leading-relaxed">{t}</p>)}</>
  );

  switch (block.kind) {
    case 'prose':
      return <div className="space-y-4"><P items={block.text} /></div>;
    case 'why':
      return <BlockCallout label="Why this matters" tone="blue"><P items={block.text} /></BlockCallout>;
    case 'case':
      return (
        <BlockCallout label={block.scenario ? 'Instructional scenario' : 'Case'} tone="amber">
          <h3 className="text-xl font-semibold text-zinc-900">{block.title}</h3>
          <P items={block.text} />
        </BlockCallout>
      );
    case 'concept':
      return (
        <section className="space-y-3">
          <h3 className="text-xl font-semibold text-zinc-900">{block.title}</h3>
          <P items={block.text} />
        </section>
      );
    case 'example':
      return (
        <BlockCallout label="Worked example" tone="zinc">
          <h3 className="text-lg font-semibold text-zinc-900">{block.title}</h3>
          <P items={block.text} />
        </BlockCallout>
      );
    case 'fieldnote':
      return (
        <BlockCallout label="Field note" tone="orange">
          <h3 className="text-lg font-semibold text-zinc-900">{block.title}</h3>
          <P items={block.text} />
        </BlockCallout>
      );
    case 'tryit':
      return (
        <BlockCallout label="Try it" tone="orange">
          <h3 className="text-lg font-semibold text-zinc-900">{block.title}</h3>
          <P items={block.text} />
        </BlockCallout>
      );
    case 'reflect':
      return (
        <BlockCallout label="Reflect" tone="zinc">
          <h3 className="text-lg font-semibold text-zinc-900">{block.title}</h3>
          <ul className="space-y-2">
            {block.prompts.map((p) => (
              <li key={p} className="text-[15px] text-zinc-700 leading-relaxed flex items-start gap-3">
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-300 shrink-0 mt-2.5" />{p}
              </li>
            ))}
          </ul>
        </BlockCallout>
      );
    case 'source':
      return (
        <section className="border-l-2 border-zinc-200 pl-5 space-y-1.5">
          <p className="text-[15px] text-zinc-600 leading-relaxed">{block.text}</p>
          {block.ref && (
            <p className="text-[12px] text-zinc-400">
              {block.ref.url
                ? <a href={block.ref.url} target="_blank" rel="noreferrer" className="underline hover:text-[#233DFF]">{block.ref.name}</a>
                : block.ref.name}
            </p>
          )}
        </section>
      );
    case 'myths':
      return (
        <section className="space-y-3">
          {block.items.map((m) => (
            <div key={m.myth} className="rounded-2xl border border-zinc-200 overflow-hidden">
              <div className="p-4 bg-zinc-50 border-b border-zinc-200">
                <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-1">Myth</p>
                <p className="text-[15px] text-zinc-600 leading-relaxed">{m.myth}</p>
              </div>
              <div className="p-4">
                <p className="text-[10px] font-bold uppercase tracking-widest text-[#233DFF] mb-1">Reality</p>
                <p className="text-[15px] text-zinc-800 leading-relaxed">{m.reality}</p>
              </div>
            </div>
          ))}
        </section>
      );
    case 'steps':
      return (
        <section className="space-y-3">
          {block.title && <h3 className="text-xl font-semibold text-zinc-900">{block.title}</h3>}
          <ol className="space-y-3">
            {block.items.map((it, i) => (
              <li key={it.label} className="flex items-start gap-4">
                <span className="w-7 h-7 rounded-full bg-blue-50 text-[#233DFF] flex items-center justify-center text-[12px] font-bold shrink-0 mt-0.5">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-semibold text-zinc-900">{it.label}</span>
                  <span className="block text-[15px] text-zinc-700 leading-relaxed mt-0.5">{it.text}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      );
    case 'vocab':
      return (
        <BlockCallout label="Words to know" tone="zinc">
          <dl className="space-y-2.5">
            {block.items.map((v) => (
              <div key={v.term}>
                <dt className="text-[15px] font-semibold text-zinc-900">{v.term}</dt>
                <dd className="text-[15px] text-zinc-600 leading-relaxed">{v.plain}</dd>
              </div>
            ))}
          </dl>
        </BlockCallout>
      );
    case 'video':
      /**
       * The recording itself, not a description of it.
       *
       * 16:9 via aspect-ratio rather than a padding-top box, so the frame keeps its shape
       * at every width without a wrapper whose height has to be calculated. max-w-full on
       * the box matters: an aspect-ratio element will happily overflow its column
       * otherwise, and the lesson column is narrower than the video's natural width.
       *
       * A plain link sits under it. If the frame is blocked, by a network filter or a
       * browser setting, the learner still has a way to the material instead of a blank
       * rectangle with no explanation.
       */
      return (
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="text-lg font-semibold text-zinc-900">{block.title}</h3>
            <span className="text-[12px] font-bold uppercase tracking-wider text-zinc-400">
              {block.minutes} min{block.presenter ? ` \u00b7 ${block.presenter}` : ''}
            </span>
          </div>
          {block.text?.length ? <P items={block.text} /> : null}
          <div className="w-full max-w-full aspect-video overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-900">
            <iframe
              src={block.embed}
              title={block.title}
              loading="lazy"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              className="w-full h-full block"
            />
          </div>
          {block.watchUrl && (
            <p className="text-[13px] text-zinc-500">
              Cannot see the video?{' '}
              <a href={block.watchUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#233DFF] hover:underline">
                Open it in a new tab
              </a>
              .
            </p>
          )}
        </section>
      );
    case 'activity':
      return (
        <BlockCallout label="Try it" tone="orange">
          <h3 className="text-lg font-semibold text-zinc-900">{block.title}</h3>
          {block.materials && <p className="text-[12px] font-bold uppercase tracking-wider text-zinc-400">{block.materials}</p>}
          <P items={block.text} />
        </BlockCallout>
      );
    case 'takeaways':
      return (
        <BlockCallout label="Key takeaways" tone="blue">
          <ul className="space-y-2.5">
            {block.items.map((t) => (
              <li key={t} className="flex items-start gap-3">
                <Check size={15} strokeWidth={3} className="text-[#233DFF] mt-1 shrink-0" />
                <span className="text-[15px] text-zinc-800 leading-relaxed">{t}</span>
              </li>
            ))}
          </ul>
        </BlockCallout>
      );
    case 'list':
      return (
        <section className="space-y-2">
          {block.title && <h3 className="text-lg font-semibold text-zinc-900">{block.title}</h3>}
          <ul className="space-y-1.5">
            {block.items.map((i) => (
              <li key={i} className="text-[15px] text-zinc-700 leading-relaxed flex items-start gap-3">
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-300 shrink-0 mt-2.5" />{i}
              </li>
            ))}
          </ul>
        </section>
      );
    case 'check':
      return <CheckBlock check={block.check} chosen={checks[block.check.id]} onChoose={(i) => onCheck(block.check.id, i)} />;
    default:
      return null;
  }
};

const Academy: React.FC<AcademyProps> = ({ userId, memberName, onNavigateTab, onSignal, initialView = 'catalog', member = null, guest = false, onRequireSignIn, curriculumStaff = false, partnerListings = PARTNER_LISTINGS }) => {
  const [state, setState] = useState<LearnerState>(() => loadState(userId));
  /**
   * Where in the Academy the member is, and the address that says so.
   *
   * The Academy is eight levels deep and every one of them used to be this one piece of
   * state at `hub.healthmatters.clinic/`. Nothing about that was visible in the address
   * bar, so the browser Back button had no step inside the Academy to go back to and
   * left the Hub instead. That is what made a native surface feel like somewhere else.
   *
   * The initial value comes from the URL, so a link to a lesson opens that lesson.
   * `setView` is the same call it always was at all forty call sites below; it now also
   * files the move in history.
   */
  const [view, setViewState] = useState<View>(() => {
    const r = route.current();
    return (r.tab === 'academy' && r.academy ? r.academy : { name: initialView }) as View;
  });
  const setView = React.useCallback((v: View) => {
    setViewState(v);
    route.push({ tab: 'academy', academy: v as route.AcademyRoute });
  }, []);

  // Back and Forward within the Academy. Anything outside it is the Hub's to handle.
  useEffect(() => route.onPop((r) => {
    if (r.tab === 'academy') setViewState((r.academy || { name: 'catalog' }) as View);
  }), []);

  /**
   * What the public should see per pathway, set by an admin in the portal.
   * 'open' is the default when nothing is set, and a failed fetch leaves the map
   * empty, so a bad minute on that endpoint can never hide a real pathway.
   *
   *   open      enrollable now
   *   upcoming  save-my-spot, with the admin's cohort label
   *   past      delivered, not enrollable
   *   hidden    not rendered
   */
  type Visibility = { state: 'open' | 'upcoming' | 'past' | 'hidden'; cohortLabel?: string };
  const [visibility, setVisibility] = useState<Record<string, Visibility>>({});

  useEffect(() => {
    let cancelled = false;
    fetch('https://volunteer.healthmatters.clinic/api/public/academy-visibility')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && d?.overrides) setVisibility(d.overrides); })
      .catch(() => { /* defaults apply */ });
    return () => { cancelled = true; };
  }, []);

  /**
   * What the public sees for a pathway.
   *
   * The default is not 'open' for everything, and that mattered the moment content
   * landed in a pathway nobody had made a decision about. Availability is derived from
   * whether there is content to read, so three pathways sat at 'open' harmlessly for as
   * long as they were empty. Writing the first course into one of them would have put a
   * partly written curriculum in front of members, enrollable, with nobody having chosen
   * that.
   *
   * So the absence of a staff decision means 'open' only for a pathway the catalogue marks
   * published. Anything still in development shows as upcoming until somebody says
   * otherwise: visible and honest, with a save-my-spot rather than an enrollment.
   */
  const vis = (id: string): Visibility => {
    const set = visibility[id];
    if (set) return set;
    const p = pathwayById(id);
    // A course still being written is hidden until staff choose a state for it.
    if (p?.hiddenUntilReleased) return { state: 'hidden' };
    return { state: p?.status === 'published' ? 'open' : 'upcoming' };
  };

  /**
   * Corrections a reviewer published in the portal, keyed by course id.
   *
   * A course is compiled into the bundle, so without this a clinician correcting a
   * passage could not reach a member without a deployment. Failure is deliberately
   * quiet and the empty map is the safe state: the Academy then renders its own
   * catalogue, which is the same material minus any pending correction, so a member
   * reads slightly older text rather than an error.
   */
  const [overrides, setOverrides] = useState<OverrideMap>({});

  useEffect(() => {
    let cancelled = false;
    curriculumApi.publishedContent()
      .then((d) => {
        if (cancelled) return;
        // Authored lessons, questions, tests and the rest are put over the compiled catalogue
        // before anything renders from the new state, so progress, the gates, the renderer and
        // the baseline scoring all see the same course. See courseStructure.ts.
        applyStructureOverrides(PATHWAYS, d as OverrideMap);
        setOverrides(d);
      })
      .catch(() => { /* the catalogue renders without corrections */ });
    return () => { cancelled = true; };
  }, []);

  /**
   * Whether a pathway is genuinely open to a learner right now.
   *
   * One place, because the answer was previously kept in three hand-maintained
   * flags that all went stale in the same direction: Pathway.status,
   * Course.available and Credential.available. Every course in the Academy carried
   * available: false, including all eight courses of the one pathway marked
   * published, which between them hold 163 written content blocks. Ten courses with
   * real content were telling members "In development", and setting a pathway to
   * open in the staff console changed none of it.
   *
   * Derived instead of declared. Content is counted, so it cannot drift, and an
   * admin setting the pathway open is the operational decision that outranks the
   * catalog flag.
   */
  const isAvailable = (pathwayId: string): boolean => {
    const p = pathwayById(pathwayId);
    if (!p || !pathwayHasContent(p)) return false;
    return vis(p.id).state === 'open' || p.status === 'published';
  };
  const [showCert, setShowCert] = useState<string | null>(null);

  /**
   * The engagement clock, keyed to the course rather than the lesson.
   *
   * It has to survive moving between lessons inside a course, so it is started when the
   * course a learner is looking at changes and not when a lesson component mounts. A
   * clock that reset on every lesson would let somebody click through twelve lessons in a
   * minute and still show twelve minutes.
   */
  const openCourseId =
    view.name === 'course' || view.name === 'lesson' || view.name === 'activity' || view.name === 'artifact'
      ? view.courseId
      : null;
  const [minutesOnCourse, setMinutesOnCourse] = useState(0);
  useEffect(() => {
    if (!openCourseId) return;
    const clock = startEngagementClock(userId, openCourseId);
    setMinutesOnCourse(minutesSpent(userId, openCourseId));
    const shown = setInterval(() => setMinutesOnCourse(minutesSpent(userId, openCourseId)), 15000);
    return () => { clearInterval(shown); clock.stop(); };
  }, [openCourseId, userId]);
  // Which course the learner is registering for, plus the session if one exists.
  const [registering, setRegistering] = useState<{ course: Course; session?: Session } | null>(null);

  // Guided cohort dates, scheduled as events in the volunteer portal. Fetched once and
  // grouped by course so a self-paced course can also show real start dates.
  const [scheduled, setScheduled] = useState<Record<string, ScheduledSession[]>>({});
  useEffect(() => {
    let cancelled = false;
    trainingApi.sessions()
      .then((r) => {
        if (cancelled) return;
        const byCourse: Record<string, ScheduledSession[]> = {};
        for (const s of r.sessions || []) {
          (byCourse[s.courseId] ||= []).push(s);
        }
        setScheduled(byCourse);
      })
      .catch(() => { /* the catalog still renders without dates */ });
    return () => { cancelled = true; };
  }, []);

  /**
   * Adopt the completions the server already holds.
   *
   * Course completions have been written through to the portal for a while and never read
   * back, so the record existed while the learner could not see it. Signing in on a new
   * phone, or after clearing a browser, showed an empty transcript for courses the server
   * knew were finished. The write only ever went one way.
   *
   * This is additive. A completed course marks its lessons done and nothing local is
   * removed, so progress can only be restored and never taken away.
   */
  useEffect(() => {
    let cancelled = false;
    trainingApi_chw.myEnrollment()
      .then((e) => {
        const done = e?.enrollment?.completedCourseIds || [];
        if (cancelled || !done.length) return;
        setState((s) => {
          const lessons = new Set(s.lessons);
          let added = 0;
          for (const p of PATHWAYS) {
            for (const c of p.courses) {
              if (!done.includes(c.id)) continue;
              for (const l of c.lessons || []) {
                if (!lessons.has(l.id)) { lessons.add(l.id); added++; }
              }
            }
          }
          return added ? { ...s, lessons: [...lessons] } : s;
        });
      })
      .catch(() => { /* a learner with no CHW enrollment is the normal case */ });
    return () => { cancelled = true; };
  }, [userId]);

  // Braces matter here. An arrow with an expression body returns that
  // expression, and React treats a non-undefined effect return as a cleanup
  // function, then throws "destroy is not a function" on the next run.
  useEffect(() => {
    saveState(userId, state);
  }, [userId, state]);

  /**
   * Keep this learner's enrollment, baseline and test results on the server.
   *
   * They used to exist only in this browser, so another device or cleared site data lost
   * them and nobody could say what anyone knew at the start or the end. On opening, what the
   * server holds is folded into this device, and whatever this device holds is sent up, which
   * is also how results already sitting in browsers reach the server. The merge never lowers
   * a score or replaces a baseline, so a stale device cannot damage the record. Best effort:
   * a failure never blocks the learner, and the next change tries again.
   */
  const [recordLoaded, setRecordLoaded] = useState(false);
  const lastSent = useRef('');
  useEffect(() => {
    if (guest) return;
    let cancelled = false;
    academyRecord.get()
      .then(({ record }) => { if (!cancelled) setState((s) => mergeServerRecord(s, record)); })
      .catch(() => { /* local data still works */ })
      .finally(() => { if (!cancelled) setRecordLoaded(true); });
    return () => { cancelled = true; };
  }, [guest, userId]);
  useEffect(() => {
    if (guest || !recordLoaded) return;
    const fp = syncFingerprint(state);
    if (fp === lastSent.current) return;
    const timer = setTimeout(() => {
      academyRecord.put(toServerRecord(state), memberName)
        .then(() => { lastSent.current = fp; })
        .catch(() => { /* tried again on the next change or visit */ });
    }, 500);
    return () => clearTimeout(timer);
  }, [guest, recordLoaded, state, memberName]);

  // Courses this learner has paid for, from the ledger HMC staff keep. Only courses with a
  // price are ever checked against it, so for every course today it changes nothing. If the
  // read fails the paid list stays empty and a priced course stays closed, which is the safe
  // way to be wrong: staff can open it, and the learner can try again.
  const [paid, setPaid] = useState<string[]>([]);
  const [paidChecking, setPaidChecking] = useState(false);
  const refreshPaid = () => {
    if (guest) return Promise.resolve();
    setPaidChecking(true);
    return academyPayments.mine()
      .then((r) => setPaid(Array.isArray(r.paid) ? r.paid : []))
      .catch(() => { /* stays closed until it can be read */ })
      .finally(() => setPaidChecking(false));
  };
  useEffect(() => { void refreshPaid(); }, [guest, userId]);
  const seatOpen = (c: Course) => courseOpen(c, paid, curriculumStaff);

  // Write course completions through to the portal. localStorage stays as the fast local
  // cache, but the server holds the record a certificate and an audit rest on — clearing
  // a browser must not erase someone's training history.
  const syncedCourses = useRef<Set<string>>(new Set());
  useEffect(() => {
    const done: string[] = [];
    for (const p of PATHWAYS) {
      for (const c of p.courses) {
        if (isCourseComplete(p, c.id, state) && !syncedCourses.current.has(c.id)) done.push(c.id);
      }
    }
    if (done.length === 0) return;
    done.forEach((id) => syncedCourses.current.add(id));
    // Best effort: a sync failure must never block the learner or lose their place.
    done.forEach((courseId) => {
      trainingApi_chw.recordProgress({ courseId, completed: true }).catch(() => {
        syncedCourses.current.delete(courseId);
      });
    });
  }, [state]);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [view]);
  // Follow a deep link from the Hub (Home cards link straight to credentials).
  //
  // Skipped on the first pass. `initialView` defaults to 'catalog', so without this
  // guard opening the Academy at a course address would immediately be overwritten
  // with the catalogue and the link the member followed would not work.
  const initialViewSettled = useRef(false);
  useEffect(() => {
    if (!initialViewSettled.current) { initialViewSettled.current = true; return; }
    setView({ name: initialView } as View);
  }, [initialView, setView]);

  const set = (fn: (s: LearnerState) => LearnerState) => setState((s) => fn(s));

  /**
   * Enrolling requires an account, which is what makes the lesson gate mean anything.
   *
   * renderLesson has always refused to render for somebody not enrolled. The hole was
   * here: enrolling wrote to this browser's local storage and asked nobody for anything,
   * so a visitor could press Enroll, clear the gate and read every module without ever
   * having an account. The Academy could not then record who learned what, could not
   * issue a completion record, and had nobody to follow up with.
   *
   * Returns false when it asked for sign-in instead, so callers do not navigate onward
   * into a course the person still cannot read.
   */
  const enroll = (p: Pathway): boolean => {
    if (guest) {
      onRequireSignIn?.('to enroll and keep your progress');
      return false;
    }
    if (!state.enrolled.includes(p.id)) {
      set((s) => ({ ...s, enrolled: [...s.enrolled, p.id] }));
      onSignal?.('academy_enroll', { pathwayId: p.id });
    }
    return true;
  };

  /**
   * Enrolling leads into the baseline for any pathway that has one.
   *
   * It used to enroll and drop the learner on the pathway page, which offered no baseline at
   * all, so anyone who enrolled from the catalogue never took one. Without a baseline there is
   * nothing to measure growth against, and the Academy cannot say whether it changed anything.
   * Every way in now arrives at the baseline, and the lessons wait until it is taken.
   */
  const openPathway = (p: Pathway): void => {
    setView(baselineRequired(p, state)
      ? { name: 'test', pathwayId: p.id, kind: 'pre' }
      : { name: 'pathway', pathwayId: p.id });
  };
  const enrollAndOpen = (p: Pathway): void => {
    if (!enroll(p)) return;
    openPathway(p);
  };

  const artifactValue = (courseId: string, fieldId: string, i = 0): string =>
    (state.artifacts[courseId]?.[fieldId] || [])[i] || '';

  const setArtifactValue = (courseId: string, fieldId: string, i: number, v: string) =>
    set((s2) => {
      const course = { ...(s2.artifacts[courseId] || {}) };
      const arr = [...(course[fieldId] || [])];
      while (arr.length <= i) arr.push('');
      arr[i] = v;
      course[fieldId] = arr;
      return { ...s2, artifacts: { ...s2.artifacts, [courseId]: course } };
    });

  const completeLesson = (lessonId: string) =>
    set((s) => (s.lessons.includes(lessonId) ? s : { ...s, lessons: [...s.lessons, lessonId] }));

  /**
   * The completion statement, for courses that carry a requirement worth attesting to.
   *
   * Typed rather than ticked. A checkbox records that a mouse moved; a name typed by the
   * person whose name it is, shown back to them afterwards, records that somebody
   * asserted something. It is the last step before a course counts, which is the order
   * that makes it mean anything: attesting that you completed something you have not
   * finished is a harder thing to do by accident.
   */
  const [attestName, setAttestName] = useState('');

  /**
   * What the member typed to find something to learn.
   *
   * The Academy had no search of its own. The only search box on the screen is the Hub's,
   * which reads "Search food, housing, mental health, and more" and queries the resource
   * directory, so somebody looking for a course on the Academy page was typing into a
   * field that searches something else entirely.
   */
  const [catalogQuery, setCatalogQuery] = useState('');
  const signAttestation = (courseId: string) => {
    const name = attestName.trim();
    if (!name) return;
    set((s) => ({
      ...s,
      attestation: { ...(s.attestation || {}), [courseId]: { name, at: new Date().toISOString() } },
    }));
    onSignal?.('academy_attestation_signed', { courseId });
    setAttestName('');
  };

  // ── Catalog ────────────────────────────────────────────────────────────

  const renderCatalog = () => {
    const enrolledPaths = state.enrolled.map(pathwayById).filter(Boolean) as Pathway[];

    /**
     * Somebody who is already learning, rather than deciding whether to.
     *
     * The page opened on a full-height statement of what the Academy is, which is the
     * right thing to say to a first visit and the wrong thing to say to somebody coming
     * back to lesson four. It pushed their own work below the fold every time. The
     * statement stays, because a catalogue still has to explain itself, but it steps
     * back to a heading once there is something of theirs to put first.
     */
    const returning = enrolledPaths.length > 0;

    /** Matched on the pathway and on the titles of the courses inside it. */
    const q = catalogQuery.trim().toLowerCase();
    const matches = (p: Pathway) =>
      !q
      || p.title.toLowerCase().includes(q)
      || (p.purpose || '').toLowerCase().includes(q)
      || (p.level || '').toLowerCase().includes(q)
      || p.courses.some((c) => c.title.toLowerCase().includes(q));

    const shown = PATHWAYS.filter((p) => vis(p.id).state !== 'hidden').filter(matches);

    return (
      <div className="max-w-6xl mx-auto py-8 space-y-14 animate-in fade-in duration-500">
        <div className="text-center space-y-4">
          <div className="pill pill-blue mx-auto">HMC Health + Education Pathways Academy</div>
          <h1 className={`${returning ? 'text-3xl' : 'text-5xl'} font-semibold tracking-tight text-zinc-900`}>
            From exploration to applied experience.
          </h1>
          {!returning && (
            <p className="text-zinc-600 max-w-2xl mx-auto leading-relaxed text-lg">
              Structured learning pathways for youth, students, aspiring health professionals,
              community-health learners, interns, fellows, and emerging leaders. Self-paced,
              text-first, and open to everyone.
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            <Btn onClick={() => setView({ name: 'credentials' })}>Browse credentials</Btn>
            <Btn variant="secondary" onClick={() => setView({ name: 'transcript' })}>My transcript</Btn>
          </div>
          {/* The arc of the Academy, set as a line of text rather than six pills.
              A pill on a white ground with a border is a button, so readers tried to press
              these and nothing happened. This says the same thing and asks for nothing. */}
          {!returning && (
            <p className="pt-3 text-[11px] font-bold uppercase tracking-[0.18em] text-zinc-600">
              {LEARNING_MODEL.join('  \u00b7  ')}
            </p>
          )}
        </div>

        {enrolledPaths.length > 0 && (
          <section className="space-y-5">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">Your learning</h2>
              <button onClick={() => setView({ name: 'transcript' })} className="shrink-0 px-3 py-2 -mr-3 rounded-full text-xs font-bold uppercase tracking-widest text-[#233DFF] hover:underline">
                View transcript
              </button>
            </div>
            {enrolledPaths.map((p) => {
              const pct = pathwayPercent(p, state);
              const { gain } = knowledgeGain(p.id, state);
              return (
                <div key={p.id} className="bg-[#18181b] rounded-3xl p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
                  <div className="space-y-2 min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-400">In progress</p>
                    <h3 className="text-2xl font-semibold tracking-tight text-white">{p.title}</h3>
                    <p className="text-sm text-zinc-400">
                      {pct}% complete
                      {gain !== null && ` · knowledge gain ${gain >= 0 ? '+' : ''}${gain} points`}
                    </p>
                  </div>
                  <Btn onClick={() => openPathway(p)}>
                    <Play size={14} /> Continue
                  </Btn>
                </div>
              );
            })}
          </section>
        )}

        <section className="space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">Pathways</h2>
              <p className="text-sm text-zinc-600 mt-1 max-w-2xl">
                Each pathway leads to a defined HMC completion record. Shared foundations carry across
                pathways, so learning is never repeated without reason.
              </p>
            </div>

            {/* The Academy's own search. The Hub's search bar sits above this page and
                queries the resource directory, so until now the only search box visible
                to somebody looking for a course searched food and housing instead. */}
            <div className="relative lg:w-80 shrink-0">
              <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
              <input
                type="search"
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                placeholder="Search courses and pathways"
                aria-label="Search courses and pathways"
                className="w-full rounded-full border border-[#0f0f0f]/20 bg-white/70 py-3 pl-11 pr-4 text-sm text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:ring-4 focus:ring-[#233DFF]/20 focus:border-[#233DFF]/40"
              />
            </div>
          </div>

          {/* Said in words, because a grid that quietly got shorter is not an answer. */}
          {q && (
            <p className="text-sm text-zinc-600" role="status">
              {shown.length === 0
                ? `Nothing matches "${catalogQuery.trim()}".`
                : `${shown.length} ${shown.length === 1 ? 'pathway' : 'pathways'} match "${catalogQuery.trim()}".`}
              {' '}
              <button onClick={() => setCatalogQuery('')} className="font-semibold text-[#233DFF] hover:underline">
                Show everything
              </button>
            </p>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {shown.map((p) => {
              const v = vis(p.id);
              const pct = pathwayPercent(p, state);
              const lessons = pathwayLessonIds(p).length;
              const hours = Math.round(pathwayMinutes(p) / 60);
              // Enrollable means there is something to read, not merely that a course
              // object exists. One pathway had eight lessons and no content blocks, so
              // it advertised itself as open and enrolled people into empty pages.
              const ready = pathwayHasContent(p);
              const enrollable = v.state === 'open' && ready;
              // The gradient cover block that used to sit on top of each card is
              // gone. It cycled four invented colors that are not in the HMC
              // palette, took up a 16:9 slab per card for decoration only, and
              // pushed the course title and the enroll action below the fold on a
              // phone. The badge and the title now sit in the card itself, where a
              // reader is already looking.
              // Tone rather than a color class, so the badge belongs to the card system
              // instead of carrying its own palette. Warm is the one that means "act soon".
              const badge: { text: string; tone: 'outline' | 'solid' | 'warm' } =
                v.state === 'past' ? { text: 'Past cohort', tone: 'outline' }
                : v.state === 'upcoming' ? { text: v.cohortLabel || 'Upcoming', tone: 'warm' }
                : ready ? { text: 'Open now', tone: 'solid' }
                : { text: 'Coming soon', tone: 'outline' };

              return (
                <SurfaceCard
                  key={p.id}
                  tone={v.state === 'past' ? 'quiet' : ready ? 'default' : 'quiet'}
                  badges={<CardBadge tone={badge.tone}>{badge.text}</CardBadge>}
                  eyebrow={p.level}
                  title={p.title}
                  meta={
                    ready
                      ? `${p.courses.length} ${p.courses.length === 1 ? 'course' : 'courses'}${lessons ? ` \u00b7 ${lessons} lessons` : ''}${hours ? ` \u00b7 about ${hours} ${hours === 1 ? 'hour' : 'hours'}` : ''}`
                      : 'Courses available soon'
                  }
                  body={p.purpose}
                  action={
                    enrollable ? (
                      <Btn className="w-full" onClick={() => enrollAndOpen(p)}>
                        {state.enrolled.includes(p.id) ? 'Continue' : 'Enroll'}
                      </Btn>
                    ) : v.state === 'upcoming' ? (
                      <Btn className="w-full" onClick={() => enrollAndOpen(p)}>
                        Save my spot
                      </Btn>
                    ) : undefined
                  }
                  secondary={
                    /* py-2 is not spacing. Without it this control is 18px high, under the
                       24px floor WCAG 2.2 AA sets for a target, and it is the one control
                       on the card a reader uses to look before committing. */
                    <button
                      onClick={() => setView({ name: 'pathway', pathwayId: p.id })}
                      className="w-full text-center py-2 rounded-full text-[12px] font-bold uppercase tracking-widest text-zinc-600 hover:text-zinc-900 hover:bg-white/50 transition-colors"
                    >
                      {v.state === 'past' ? 'What was covered' : 'See lessons'}
                    </button>
                  }
                  note={
                    v.state === 'past'
                      ? 'This cohort has finished. The coursework stays readable, and the next cohort will appear here when it is scheduled.'
                      : v.state === 'upcoming'
                      ? 'Saving a spot holds your place and sends one reminder before it starts.'
                      : undefined
                  }
                >
                  {pct > 0 && <Bar percent={pct} />}
                </SurfaceCard>
              );
            })}
          </div>
        </section>

        {/* Courses a partner runs on its own platform. Shown only for listings HMC has
            reviewed, and only when there is at least one, so the page is unchanged until a
            partner is listed. These are signposts: the partner registers learners and keeps
            the record, and nothing here counts toward an HMC pathway. */}
        {listedPartnerCourses(partnerListings).length > 0 && (
          <section className="space-y-6" aria-labelledby="partner-courses-heading">
            <div className="min-w-0">
              <h2 id="partner-courses-heading" className="text-2xl font-semibold tracking-tight text-zinc-900">From our partners</h2>
              <p className="text-sm text-zinc-600 mt-1 max-w-2xl">
                Courses run by organizations HMC works with. Each partner teaches its own course,
                registers learners, and keeps the completion record. These do not count toward an HMC pathway.
              </p>
            </div>
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-5 list-none p-0 m-0">
              {listedPartnerCourses(partnerListings).map((l) => (
                <li key={l.id} className="bg-white rounded-2xl border border-zinc-200 p-6 flex flex-col gap-3">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">Offered by {l.partner}</p>
                  <h3 className="text-[19px] font-semibold leading-tight tracking-tight text-zinc-900 text-balance">{l.title}</h3>
                  <p className="text-[13.5px] leading-relaxed text-zinc-700 flex-1">{l.summary}</p>
                  {(l.audience || l.format) && (
                    <p className="text-[12px] text-zinc-500">{[l.audience, l.format].filter(Boolean).join(' · ')}</p>
                  )}
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hmc-btn hmc-btn-secondary justify-center"
                    aria-label={`Open ${l.title} on ${l.partner}'s site, opens in a new tab`}
                  >
                    Go to {l.partner} <ExternalLink size={14} />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* A link, not two paragraphs of policy parked on the page.
            This was a full-width panel of retention and record-keeping prose sitting under
            the catalogue, which is a policy document rendered as a page section. The text
            has not changed, it lives on the privacy page where policy belongs, and the
            Academy points at it in one line. */}
        <p className="text-[13px] text-zinc-400 text-center">
          Academy records are kept separately from clinical and client records, and enrolling does not
          create a clinician-patient relationship.{' '}
          <a
            href="https://www.healthmatters.clinic/privacy-policy#academy"
            target="_blank"
            rel="noreferrer"
            /* inline-block with padding, so this clears the 24px target floor. As a bare
               inline link it was 15px high. */
            className="inline-block py-1.5 font-semibold text-[#233DFF] hover:underline"
          >
            How your learning record is handled
          </a>
        </p>
      </div>
    );
  };

  // ── Credentials ────────────────────────────────────────────────────────

  const renderCredentials = () => (
    <div className="max-w-6xl mx-auto py-8 space-y-16 animate-in fade-in duration-500">
      <Back label="Academy" onClick={() => setView({ name: 'catalog' })} />

      {/* Hero */}
      <header className="text-center space-y-5 max-w-3xl mx-auto">
        <div className="pill pill-blue mx-auto">HMC Academy Credentials</div>
        <h1 className="text-5xl font-semibold tracking-tight text-zinc-900 leading-[1.08]">
          Earn a credential that says exactly what you did.
        </h1>
        <p className="text-lg text-zinc-500 leading-relaxed">
          HMC credentials recognize demonstrated learning and applied community health experience.
          Every one of them is gated on evidence, verifiable by an employer or school, and written to
          claim only what Health Matters Clinic can substantiate. Free to every learner.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Btn onClick={() => document.getElementById('credential-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            Compare credentials
          </Btn>
          <Btn variant="secondary" onClick={() => setView({ name: 'catalog' })}>Start preparing</Btn>
        </div>
      </header>

      {/* Personas */}
      <section className="space-y-6">
        <div className="text-center space-y-2">
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-900">Choose the role you are building toward</h2>
          <p className="text-zinc-500">Credentials are grouped by who they are for, not by how hard they are.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {PERSONAS.map((persona) => {
            const specs = CREDENTIALS.filter((c) => persona.pathwayIds.includes(c.pathwayId));
            return (
              <div key={persona.id} className="bg-white rounded-2xl border border-zinc-200/60 shadow-sm p-7 space-y-4 flex flex-col">
                <div className="w-11 h-11 rounded-2xl bg-blue-50 flex items-center justify-center text-[#233DFF]">
                  <GraduationCap size={20} />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-xl font-semibold text-zinc-900">{persona.title}</h3>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 leading-relaxed">{persona.audience}</p>
                </div>
                <p className="text-sm text-zinc-500 leading-relaxed flex-1">{persona.description}</p>
                <div className="space-y-2 pt-1 border-t border-zinc-100">
                  {specs.map((s) => (
                    <button
                      key={s.pathwayId}
                      onClick={() => setView({ name: 'pathway', pathwayId: s.pathwayId })}
                      className="w-full text-left flex items-start justify-between gap-3 py-2 group"
                    >
                      <span className="text-[13px] font-semibold text-zinc-700 group-hover:text-[#233DFF] leading-snug">
                        {s.title.replace('HMC ', '')}
                      </span>
                      <span className={`text-[9px] font-bold uppercase tracking-wider px-2 py-1 rounded-full shrink-0 ${isAvailable(s.pathwayId) ? 'bg-emerald-50 text-emerald-700' : 'bg-zinc-100 text-zinc-500'}`}>
                        {isAvailable(s.pathwayId) ? 'Open' : 'Soon'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Comparison table */}
      <section id="credential-table" className="space-y-6">
        <div className="space-y-2">
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-900">Compare every credential</h2>
          <p className="text-zinc-500">What each one requires, what verifies it, and whether it expires.</p>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-zinc-200/60 bg-white shadow-sm">
          <table className="w-full min-w-[900px] text-left border-collapse">
            <thead>
              <tr className="bg-zinc-50/70">
                {['Credential', 'Type', 'Assessment', 'Applied requirement', 'Sign-off', 'Expires'].map((h) => (
                  <th key={h} className="px-5 py-4 text-[9px] font-bold uppercase tracking-widest text-zinc-400 border-b border-zinc-200">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CREDENTIALS.map((c) => (
                <tr key={c.pathwayId} className="border-b border-zinc-100 last:border-0 hover:bg-zinc-50/50 transition-colors">
                  <td className="px-5 py-5 align-top">
                    <button onClick={() => setView({ name: 'pathway', pathwayId: c.pathwayId })} className="text-left group">
                      <span className="block text-[13.5px] font-semibold text-zinc-900 group-hover:text-[#233DFF] leading-snug">{c.title}</span>
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mt-1.5">
                        {c.level} · {isAvailable(c.pathwayId) ? 'Open for enrollment' : 'Coming soon'}
                      </span>
                    </button>
                  </td>
                  <td className="px-5 py-5 align-top text-[12.5px] text-zinc-600">{c.type}</td>
                  <td className="px-5 py-5 align-top text-[12.5px] text-zinc-600">{c.assessment}</td>
                  <td className="px-5 py-5 align-top text-[12.5px] text-zinc-600">{c.applied}</td>
                  <td className="px-5 py-5 align-top text-[12.5px] text-zinc-600">{c.signOff}</td>
                  <td className="px-5 py-5 align-top text-[12.5px] text-zinc-600">{c.expires}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Per-credential detail */}
      <section className="space-y-6">
        <h2 className="text-3xl font-semibold tracking-tight text-zinc-900">What each credential proves</h2>
        <div className="space-y-5">
          {CREDENTIALS.map((c) => (
            <div key={c.pathwayId} className="bg-white rounded-2xl border border-zinc-200/60 shadow-sm p-8 space-y-6">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-[9px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${LEVEL_ACCENT[c.level].bg} ${LEVEL_ACCENT[c.level].text}`}>{c.level}</span>
                    <span className="pill pill-neutral">{c.type}</span>
                    {!isAvailable(c.pathwayId) && <span className="pill pill-neutral">Coming soon</span>}
                  </div>
                  <h3 className="text-xl font-semibold text-zinc-900 leading-snug">{c.title}</h3>
                </div>
                <Btn
                  variant={isAvailable(c.pathwayId) ? 'primary' : 'secondary'}
                  className="shrink-0"
                  onClick={() => setView({ name: 'pathway', pathwayId: c.pathwayId })}
                >
                  {isAvailable(c.pathwayId) ? 'Start preparing' : 'View pathway'}
                </Btn>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">What it proves</p>
                    <p className="text-sm text-zinc-700 leading-relaxed">{c.proves}</p>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Who it is for</p>
                    <p className="text-sm text-zinc-700 leading-relaxed">{c.forWhom}</p>
                  </div>
                </div>
                <div className="space-y-5">
                  <div className="space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Evidence required</p>
                    <ul className="space-y-1.5">
                      {c.evidence.map((e) => (
                        <li key={e} className="flex items-start gap-2.5">
                          <Check size={13} strokeWidth={3} className="text-[#233DFF] mt-1 shrink-0" />
                          <span className="text-[13px] text-zinc-700 leading-relaxed">{e}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-[#FF6E40]">What it does not authorize</p>
                    <ul className="space-y-1.5">
                      {c.doesNotAuthorize.map((d) => (
                        <li key={d} className="flex items-start gap-2.5">
                          <X size={13} strokeWidth={3} className="text-[#FF6E40] mt-1 shrink-0" />
                          <span className="text-[13px] text-zinc-600 leading-relaxed">{d}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Verification */}
      <section className="bg-[#18181b] rounded-3xl p-10 text-white space-y-5 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-56 h-56 bg-[#233DFF]/20 rounded-full -translate-y-1/2 translate-x-1/3 blur-3xl" />
        <div className="relative z-10 space-y-5 max-w-2xl">
          <ShieldCheck size={28} className="text-[#233DFF]" />
          <h2 className="text-3xl font-semibold tracking-tight">Verifiable, and careful not to overclaim</h2>
          <p className="text-zinc-300 leading-relaxed">
            Every issued credential carries a certificate ID and a public verification link. Verification
            returns the status, learner name, credential title, issuer and issue date. It never exposes
            assessment scores, other course history, service records, or contact information.
          </p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 pt-3">
            {[
              { v: 'Valid', l: 'Credential is current' },
              { v: 'Expired', l: 'Renewal required' },
              { v: 'Superseded', l: 'Replaced by a newer version' },
              { v: 'Revoked', l: 'Withdrawn under policy' },
            ].map((s) => (
              <div key={s.v}>
                <p className="text-lg font-semibold">{s.v}</p>
                <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">{s.l}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="space-y-6">
        <div className="space-y-2">
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-900">Data, privacy and governance</h2>
          <p className="text-zinc-500">The questions a school, employer or funder asks before they trust a credential.</p>
        </div>
        <div className="space-y-3">
          {CREDENTIAL_FAQ.map((f) => (
            <details key={f.q} className="group bg-white rounded-2xl border border-zinc-200/60 shadow-sm overflow-hidden">
              <summary className="cursor-pointer list-none px-7 py-5 flex items-center justify-between gap-4 hover:bg-zinc-50/60 transition-colors">
                <span className="text-[15px] font-semibold text-zinc-900 leading-snug">{f.q}</span>
                <ChevronRight size={17} className="text-zinc-300 shrink-0 transition-transform group-open:rotate-90" />
              </summary>
              <div className="px-7 pb-6 -mt-1">
                <p className="text-sm text-zinc-600 leading-relaxed">{f.a}</p>
              </div>
            </details>
          ))}
        </div>
      </section>

      <section className="text-center space-y-5 py-6">
        <h2 className="text-3xl font-semibold tracking-tight text-zinc-900">Start with the pathway that is open now</h2>
        <p className="text-zinc-500 max-w-lg mx-auto leading-relaxed">
          Health Careers Exploration is self-paced and takes eight to twelve hours.
        </p>
        <Btn onClick={() => setView({ name: 'pathway', pathwayId: 'health-careers-exploration' })}>
          Open Health Careers Exploration
        </Btn>
      </section>
    </div>
  );

  // ── Pathway ────────────────────────────────────────────────────────────

  const renderPathway = (pathwayId: string) => {
    const p = pathwayById(pathwayId);
    if (!p) return renderCatalog();
    const accent = LEVEL_ACCENT[p.level];
    const registered = state.enrolled.includes(p.id);

    /**
     * The next guided start, taken from real scheduled sessions.
     *
     * This used to render `p.guidedStart`, a date typed into the catalogue as a display
     * string. A string cannot expire, so the promise underneath it, that a passed date
     * would be replaced by the next one, could never come true: on 23 September the
     * pathway was still advertising a start of 1 September. Worse, correcting it meant a
     * deploy, which is the opposite of a cadence somebody can keep.
     *
     * Sessions come from the portal, where a recurring event carrying an academyCourseId
     * already feeds this Academy. Only future sessions are considered, the soonest wins,
     * and when nothing is scheduled the block does not appear rather than showing a date
     * that has gone.
     */
    // Computed plainly rather than memoised. renderPathway is an ordinary function called
    // conditionally from the render body, not a component, so a hook here changes the hook
    // count between views and breaks every other screen. The work is a filter over a handful
    // of sessions and costs nothing worth memoising.
    const nextGuidedStart = (() => {
      const now = Date.now();
      const upcoming = p.courses
        .flatMap((c) => scheduled[c.id] || [])
        .map((s) => new Date(s.startsAt).getTime())
        .filter((at) => Number.isFinite(at) && at >= now)
        .sort((a, b) => a - b);
      if (!upcoming.length) return null;
      return {
        label: new Date(upcoming[0]).toLocaleString('en-US', {
          month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
          timeZone: 'America/Los_Angeles', timeZoneName: 'short',
        }),
      };
    })();
    // What a member is told about readiness, and where that comes from.
    //
    // This used to be p.status === 'published' alone: a flag typed by hand into the
    // catalog. It went stale in both directions. Youth Mentorship and STEAM held
    // sixty six content blocks and still displayed "In development", so setting the
    // pathway to open in the staff console changed nothing a member could see. And a
    // pathway with no content at all displayed the same label as one nearly finished.
    //
    // Two sources now, in order. An admin setting the pathway open is an operational
    // decision and outranks the catalog flag. Below that, readiness is derived from
    // whether there is any content, which cannot go stale because it is counted
    // rather than declared.
    // Whether registering means "start whenever" or "join on a scheduled date."
    // "Self-paced. Start any time." was shown for every published pathway regardless of
    // this, so a pathway whose course is genuinely delivery: 'live' (The Unstoppable
    // Experience) said both "Live class" on its course card and "Self-paced" right above
    // the register button, on the same page.
    const pathwayIsLive = p.courses.some((c) => c.delivery === 'live' || c.delivery === 'practical');
    const adminOpen = vis(p.id).state === 'open';
    const hasContent = pathwayHasContent(p);
    const published = hasContent && (adminOpen || p.status === 'published');
    // Distinguishes "nearly finished" from "nothing here yet", which the single
    // In development label could not.
    // Only the state a member can act on. A pathway with courses open is not labelled
    // at all, because the courses below already say what is open; labelling it told a
    // member the work was unfinished when what they needed to know was that they could
    // start today. "In development" and "In curriculum review" are how HMC tracks its own
    // build, and neither belongs on a page a member reads.
    const buildLabel = !hasContent ? 'Coming soon' : null;
    // Registration needs something to read, not merely a course object.
    const hasCourses = hasContent;
    const { gates, eligible } = evaluateGates(p, state, adminOpen);
    const issued = state.credentials[p.id];
    const pre = state.preTest[p.id];
    const { pre: preScore, post: postScore, gain } = knowledgeGain(p.id, state);

    return (
      <div className="max-w-4xl mx-auto py-8 space-y-10 animate-in fade-in duration-500">
        <Back label="All pathways" onClick={() => setView({ name: 'catalog' })} />

        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[9px] font-bold uppercase tracking-wider ${accent.bg} ${accent.text}`}>
              {p.level}
            </span>
            {buildLabel && <span className="pill pill-neutral">{buildLabel}</span>}
          </div>
          <h1 className="text-4xl font-semibold tracking-tight text-zinc-900">{p.title}</h1>
          <p className="text-lg text-zinc-500 leading-relaxed">{p.purpose}</p>
          <p className="text-sm text-zinc-400">{p.format}</p>
        </div>

        {/* What finishing takes, and where this learner is inside it.
            evaluateGates has always computed a real status and a real detail line for each
            gate, and only its boolean was ever used. The gates themselves, which the
            catalogue calls "completion requirements, shown to the learner up front", were
            never shown to anyone. */}
        {hasCourses && gates.length > 0 && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              {/* This uses p.title and not p.credentialTitle on purpose. The credential
                  titles are approved copy and several of them contain an em dash, which HMC
                  does not use in anything a member reads. Naming the pathway keeps the
                  heading correct without editing copy that is not ours to edit. */}
              <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">
                Your path to {p.title}
              </h2>
              <p className="text-[12px] font-semibold text-zinc-400">
                {gates.filter((g) => g.met).length} of {gates.length} complete
              </p>
            </div>
            <PathSteps
              steps={gates.map((g) => ({
                title: g.label,
                status: g.met ? 'Complete' : 'Not yet',
                detail: g.detail || (g.met ? 'You have finished this step.' : 'Still to do.'),
                done: g.met,
              }))}
            />
            <p className="text-[12px] text-zinc-400 ml-1">
              Start any step whenever you want. You can always come back.
            </p>
          </section>
        )}

        {nextGuidedStart && (
          <div className="rounded-2xl border border-[#FF6E40]/25 bg-orange-50/50 p-6 space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-[#FF6E40]">Next guided start</p>
            <p className="text-lg font-semibold text-zinc-900">{nextGuidedStart.label}</p>
            <p className="text-sm text-zinc-600">
              Register now and begin straight away, or start with the group on this date. If the date
              passes, you will be offered the next one.
            </p>
          </div>
        )}

        {hasCourses && !registered && (
          <div className="bg-white rounded-2xl border border-zinc-200/60 shadow-sm p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <p className="text-2xl font-semibold text-zinc-900">Register</p>
              <p className="text-sm text-zinc-500 mt-1">
                {!published
                  ? 'Start the courses that are open now. More are added over time, and your completion record opens once the full pathway is available.'
                  : pathwayIsLive
                  ? nextGuidedStart
                    ? 'Register to hold your spot for the next guided start above.'
                    : 'Live sessions. Register and we will email you as soon as the next date is scheduled.'
                  : 'Self-paced. Start any time.'}
              </p>
            </div>
            <Btn onClick={() => {
                enrollAndOpen(p);
              }}>
              Register and start
            </Btn>
          </div>
        )}

        {/* A pathway still in development lists what a learner can open today and
            nothing else. It used to print the whole planned sequence with the unwritten
            courses greyed out, which showed people the shape of work in progress and
            made a growing pathway look like an unfinished one. plannedCourses stays in
            the catalogue as the internal blueprint; it is no longer rendered. */}
        {!published && (
          <div className="bg-white rounded-2xl border border-dashed border-zinc-300 p-8 space-y-5">
            <p className="text-sm text-zinc-600 leading-relaxed">
              These courses are open now. You can start any of them today.
            </p>
            {p.courses.length > 0 && (
              <ol className="space-y-2">
                {p.courses.map((c, i) => (
                  <li key={c.id} className="flex items-start gap-4 text-sm">
                    <span className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 bg-emerald-50 text-emerald-600">{i + 1}</span>
                    <span className="text-zinc-900 font-semibold">{c.title}</span>
                    <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full shrink-0">Available</span>
                  </li>
                ))}
              </ol>
            )}
            <p className="text-sm text-zinc-500">
              {p.courses.length > 0 ? 'We add more courses over time.' : 'Courses are coming soon.'}
            </p>
          </div>
        )}

        {hasCourses && (
          <>
            {registered && baselineOffered(p, state) && (
              <div className="bg-white rounded-2xl border border-[#233DFF]/30 shadow-sm p-7 space-y-4">
                <div className="flex items-center gap-2 text-zinc-400">
                  <ListChecks size={16} />
                  <p className="text-[10px] font-bold uppercase tracking-widest">Your baseline</p>
                </div>
                <p className="text-lg text-zinc-700 leading-relaxed">
                  {lessonsStarted(p, state)
                    ? 'You started before taking your baseline, so it cannot show how much you have learned. It is still worth taking, and it is recorded as taken after you began.'
                    : `Take this before your first lesson. It is ${p.preTest?.length} questions. Guessing is fine and there is no penalty. It is how we, and you, can see what you gained.`}
                </p>
                <Btn onClick={() => setView({ name: 'test', pathwayId: p.id, kind: 'pre' })}>
                  Take your baseline
                </Btn>
              </div>
            )}
            {registered && pre && p.postTest && (
              <div className="bg-white rounded-2xl border border-zinc-200/60 shadow-sm p-7 space-y-4">
                <div className="flex items-center gap-2 text-zinc-400">
                  <TrendingUp size={16} />
                  <p className="text-[10px] font-bold uppercase tracking-widest">Your knowledge growth</p>
                </div>
                <div className="grid grid-cols-3 gap-4">
                  {[
                    { l: 'Baseline', v: preScore === null ? '--' : `${preScore}%` },
                    { l: 'Post-test', v: postScore === null ? 'Not taken' : `${postScore}%` },
                    { l: 'Gain', v: gain === null ? '--' : `${gain >= 0 ? '+' : ''}${gain} pts` },
                  ].map((x) => (
                    <div key={x.l}>
                      <p className="text-2xl font-semibold text-zinc-900">{x.v}</p>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 mt-1">{x.l}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Courses as cards instead of a stack of rows.
                A row gave a title and a percentage. It had no room to say whether a course
                was self-paced or a live class on a date, which is the first thing a learner
                needs to know, and no room for the one-line promise that says what the
                course actually makes you able to do. */}
            <div className="space-y-4">
              <h2 className="text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-400 ml-1">Courses</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {p.courses.map((raw) => mergedCourse(raw, overrides[raw.id])).map((c, i) => (
                  <CourseCard
                    key={c.id}
                    /* Position in the pathway, not the course's own `num`. That field is
                       maintained by hand and duplicates what the array already knows, so it
                       goes stale the moment a pathway is split or reordered: the facilitator
                       training kept num 2 after it became the only course in its pathway and
                       the card read "Course 2 of 1". */
                    num={i + 1}
                    total={p.courses.length}
                    title={c.title}
                    promise={c.promise}
                    minutes={c.minutes}
                    delivery={c.delivery}
                    ce={!!c.ce}
                    priceUsd={c.price?.amountUsd}
                    locked={!registered}
                    percent={coursePercent(p, c.id, state)}
                    done={isCourseComplete(p, c.id, state)}
                    onOpen={() => setView({ name: 'course', pathwayId: p.id, courseId: c.id })}
                  />
                ))}
              </div>
            </div>

            {/* Assessment + capstone */}
            {registered && p.postTest && (
            <div className="space-y-3">
              <h2 className="text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-400 ml-1">Assessment</h2>
              <div className="bg-white rounded-2xl border border-zinc-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-zinc-900">Pathway post-test</p>
                  <p className="text-[12px] text-zinc-500 mt-1">
                    {PASS_THRESHOLD}% to pass. Retries are allowed, because the purpose is mastery.
                    {state.postAttempts[p.id] ? ` Attempts: ${state.postAttempts[p.id]}.` : ''}
                  </p>
                </div>
                <Btn variant={postScore !== null && postScore >= PASS_THRESHOLD ? 'secondary' : 'primary'} onClick={() => setView({ name: 'test', pathwayId: p.id, kind: 'post' })}>
                  {postScore === null ? 'Take post-test' : postScore >= PASS_THRESHOLD ? 'Retake' : 'Try again'}
                </Btn>
              </div>
              {p.capstone && (
                <div className="bg-white rounded-2xl border border-zinc-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-zinc-900">{p.capstone.title}</p>
                    <p className="text-[12px] text-zinc-500 mt-1">
                      Scored against a 20-point rubric. {p.capstone.passing} of 20 to pass.
                      {(state.capstone[p.id] || '').trim() ? ' Submitted for review.' : ''}
                    </p>
                  </div>
                  <Btn variant="secondary" onClick={() => setView({ name: 'capstone', pathwayId: p.id })}>
                    {(state.capstone[p.id] || '').trim() ? 'Review submission' : 'Open capstone'}
                  </Btn>
                </div>
              )}
            </div>
            )}

            {/* Credential gates */}
            <div className="bg-white rounded-2xl border border-zinc-200/60 shadow-sm p-8 space-y-6">
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Credential</p>
                <p className="text-xl font-semibold text-zinc-900">{p.credentialTitle}</p>
                <p className="text-[12px] text-zinc-500">{p.credentialType}</p>
              </div>
              <ul className="space-y-3">
                {gates.map((g) => (
                  <li key={g.label} className="flex items-start gap-3">
                    <span className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 border ${g.met ? 'bg-emerald-50 border-emerald-200 text-emerald-600' : 'bg-white border-zinc-200 text-zinc-300'}`}>
                      {g.met ? <Check size={12} strokeWidth={3} /> : <Lock size={10} />}
                    </span>
                    <span className="text-sm text-zinc-700 leading-snug">
                      {g.label}
                      <span className="block text-[11px] text-zinc-400 mt-0.5">
                        {g.met ? 'Done' : 'Not yet'}{g.detail ? ` · ${g.detail}` : ''}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              {issued ? (
                <Btn onClick={() => setShowCert(p.id)}>View certificate</Btn>
              ) : (
                <Btn
                  disabled={!eligible}
                  onClick={() => {
                    const at = new Date().toISOString();
                    set((s) => ({ ...s, credentials: { ...s.credentials, [p.id]: at } }));
                    onSignal?.('academy_credential_issued', { pathwayId: p.id });
                    setShowCert(p.id);
                  }}
                >
                  {eligible ? 'Issue my completion record' : 'Finish every requirement to issue your record'}
                </Btn>
              )}
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                An HMC completion record documents what HMC can substantiate. It is not licensure, board
                certification, clinical scope, or admission eligibility.
              </p>
            </div>
          </>
        )}

        {/* Curriculum provenance, set as a footer rather than left loose at the bottom
            of the page. Sources and a version line are the colophon of a syllabus. They
            belong below a rule, in small type, folded away until somebody wants them,
            and not stacked in the reading column as though they were course content. */}
        {p.sourceKey && (
          <footer className="mt-4 border-t border-zinc-200 pt-6">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[11px] font-bold uppercase tracking-widest text-zinc-400 hover:text-zinc-600">
                <span>{curriculumStaff ? 'Sources and version' : 'Sources'}</span>
                <span className="text-base leading-none transition-transform group-open:rotate-45" aria-hidden="true">+</span>
              </summary>
              <div className="pt-5 space-y-4">
                <ul className="space-y-1.5">
                  {p.sourceKey.map((src) => (
                    <li key={src.key} className="text-[12.5px] leading-relaxed text-zinc-500">
                      <span className="font-semibold text-zinc-600">[{src.key}]</span> {src.label}
                    </li>
                  ))}
                </ul>
                {curriculumStaff && (
                  <p className="text-[11px] text-zinc-400">
                    Version {p.version} &middot; Effective {p.effectiveDate} &middot; Next review {p.nextReview}
                  </p>
                )}
              </div>
            </details>
          </footer>
        )}
      </div>
    );
  };

  // ── Course ─────────────────────────────────────────────────────────────

  /**
   * Whether this person may read a course's lessons.
   *
   * The catalogue is public on purpose, because a course somebody cannot see is a course
   * they will never choose. The lessons are not. Anyone could open a module and read the
   * whole thing without an account, which meant the Academy could not record who had
   * learned what, could not issue a completion record, and could not follow up with
   * anybody, since none of it was attached to a person.
   *
   * Two gates, in order. Sign in, then enroll. Both state what they are for rather than
   * refusing, and everything above the lesson list stays readable either way.
   */
  const lessonsUnlocked = (pathwayId: string) => !guest && state.enrolled.includes(pathwayId);

  const renderCourse = (pathwayId: string, courseId: string) => {
    const p = pathwayById(pathwayId);
    // The catalogue entry with any released page correction over it, merged once so the
    // card, the promise, About, the objectives, the prerequisites, who it is for and what
    // completion requires all read from the same place.
    const raw = p?.courses.find((x) => x.id === courseId);
    const c = raw ? mergedCourse(raw, overrides[raw.id]) : undefined;
    if (!p || !c) return renderCatalog();
    const firstUnfinished = c.lessons.findIndex((l) => !state.lessons.includes(l.id));
    const activityDone = !!(state.activities[c.id] || '').trim();
    const registered = state.enrolled.includes(p.id);
    const pct = coursePercent(p, c.id, state);

    return (
      <div className="max-w-5xl mx-auto py-8 space-y-12 animate-in fade-in duration-500">
        <Back label={p.title} onClick={() => setView({ name: 'pathway', pathwayId })} />

        {/* Header */}
        <header className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-7 space-y-5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
              Course {p.courses.findIndex((x) => x.id === c.id) + 1} of {p.courses.length} in {p.title}
            </p>
            <h1 className="text-4xl font-semibold tracking-tight text-zinc-900 leading-[1.12]">{c.title}</h1>
            <p className="text-lg text-zinc-600 leading-relaxed">{c.promise}</p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {registered && !seatOpen(c) ? (
                <Btn onClick={() => document.getElementById('seat-fee')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
                  Open this course
                </Btn>
              ) : registered ? (
                <Btn onClick={() => setView({ name: 'lesson', pathwayId, courseId, index: Math.max(firstUnfinished, 0) })}>
                  {pct === 0 ? 'Start course' : pct === 100 ? 'Review course' : 'Continue course'}
                </Btn>
              ) : (
                <Btn onClick={() => {
                enrollAndOpen(p);
              }}>
                  Enroll
                </Btn>
              )}
              <span className="text-[11px] text-zinc-400 font-semibold">
                {registered ? `${pct}% complete` : 'Already registered? Sign in from the Hub'}
              </span>
            </div>
          </div>

          {/* Course facts */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-zinc-200/60 shadow-sm p-7 space-y-4">
            <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Course format</p>
            <dl className="space-y-3">
              {[
                ['Delivery', c.delivery === 'live' ? 'Scheduled session'
                  : c.delivery === 'blended' ? ((c.requirements || []).some((r) => r.kind === 'attend') ? 'Reading on your own, plus scheduled practice sessions' : 'Video and written, self-paced')
                  : c.delivery === 'practicum' ? 'Supervised field hours, with a short guide'
                  : c.delivery === 'practical' ? 'Practical, scheduled'
                  : 'Self-paced, text first'],
                ['Estimated time', `${c.minutes} minutes`],
                ['Modules', `${c.lessons.length}`],
                // Lessons carry their own checks inline, so counting only the course-level list showed 0
                // for every course written that way.
                ['Knowledge checks', `${c.checks.length + c.lessons.reduce((n, l) => n + (l.blocks || []).filter((b) => b.kind === 'check').length, 0)}`],
                ['Applied activity', c.activity ? 'Yes, with a saved artifact' : c.artifact ? 'Yes, a practice file you keep' : 'None'],
                ...(c.price?.amountUsd ? [['Cost', `$${c.price.amountUsd}`]] : []),
              ].map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-4 border-b border-zinc-50 pb-2.5 last:border-0 last:pb-0">
                  <dt className="text-[12px] text-zinc-500">{k}</dt>
                  <dd className="text-[13px] font-semibold text-zinc-900 text-right">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-8 space-y-10">
            {c.id === 'stem-collab-camp' && (
              <section className="space-y-4">
                <div className="space-y-1">
                  <h2 className="text-xl font-semibold text-zinc-900">The six-week curriculum</h2>
                  <p className="text-[13.5px] text-zinc-500 leading-relaxed">
                    Each week pairs a STEM subject with a health or health-technology subject, so students meet the
                    science and its application together. The sequence builds toward design, invention and careers.
                  </p>
                </div>
                <div className="space-y-2.5">
                  {CAMP_WEEKS.map((w) => (
                    <div key={w.week} className="rounded-2xl border border-zinc-200 bg-white p-5 flex items-start gap-5">
                      <span className="w-11 h-11 rounded-2xl bg-blue-50 text-[#233DFF] flex items-center justify-center shrink-0">
                        <span className="text-[11px] font-black leading-none text-center">WK<br />{w.week}</span>
                      </span>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <p className="text-[15px] font-semibold text-zinc-900 leading-snug">{w.subjects}</p>
                        <p className="text-[13px] text-zinc-600 leading-relaxed">{w.activities.join(' · ')}</p>
                        <p className="text-[12.5px] text-zinc-500 leading-relaxed">{w.focus}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rounded-2xl bg-zinc-50/70 border border-zinc-200/70 p-6 space-y-4">
                  <h3 className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">What every run needs</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    {[
                      ['Length', `${CAMP_TEMPLATE.weeks} weeks`],
                      ['Schedule', `${CAMP_TEMPLATE.daysPerWeek} days a week`],
                      ['Hours', CAMP_TEMPLATE.dailyHours],
                      ['Grades', CAMP_TEMPLATE.grades],
                    ].map(([k, v]) => (
                      <div key={k}>
                        <p className="text-[13.5px] font-semibold text-zinc-900">{v}</p>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 mt-0.5">{k}</p>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Roles to fill locally</p>
                    {CAMP_TEMPLATE.instructionModel.map((r) => (
                      <p key={r} className="text-[13px] text-zinc-700 leading-relaxed">{r}</p>
                    ))}
                  </div>
                  <p className="text-[13px] text-zinc-700 leading-relaxed border-t border-zinc-200/70 pt-3">
                    <span className="font-semibold">Closing capstone. </span>{CAMP_TEMPLATE.capstone}
                  </p>
                </div>
              </section>
            )}

            {c.requirements && c.requirements.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-xl font-semibold text-zinc-900">What completion requires</h2>
                <p className="text-[13.5px] text-zinc-500 leading-relaxed">
                  Some of this happens outside the platform. It is listed here so nothing required is buried in an
                  email or treated as optional.
                </p>
                <ol className="space-y-2">
                  {c.requirements.map((r, i) => (
                    <li key={r.id} className="flex items-start gap-4 rounded-2xl border border-zinc-200 bg-white p-5">
                      <span className="w-8 h-8 rounded-full bg-zinc-100 text-zinc-500 flex items-center justify-center text-[12px] font-bold shrink-0">{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14.5px] font-semibold text-zinc-900 leading-snug">{r.label}</span>
                        {r.detail && <span className="block text-[13px] text-zinc-500 leading-relaxed mt-1">{r.detail}</span>}
                        <span className="inline-block text-[9px] font-bold uppercase tracking-wider text-zinc-400 mt-2">
                          {r.kind === 'attend' ? 'Attendance' : r.kind === 'assignment' ? 'Assignment' : r.kind === 'practicum' ? 'Applied practice' : 'Evaluation'}
                        </span>
                      </span>
                      <Lock size={14} className="text-zinc-300 shrink-0 mt-1" />
                    </li>
                  ))}
                </ol>
                <p className="text-[12px] text-zinc-500 leading-relaxed">
                  Your completion record unlocks once every item above is satisfied and recorded by HMC.
                </p>
              </section>
            )}

            {c.retroEval && (
              <section className="rounded-2xl border border-zinc-200 bg-zinc-50/60 p-7 space-y-3">
                <h2 className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Program evaluation</h2>
                <p className="text-[14px] text-zinc-700 leading-relaxed">
                  This program uses a retrospective questionnaire rather than a pre-test. You rate each statement
                  twice at the end, once for now and once for before the workshops. It measures change more
                  accurately and does not open the session with an exam.
                </p>
                <p className="text-[12.5px] text-zinc-500 leading-relaxed">
                  Voluntary and confidential. Conducted for {c.retroEval.conductedFor}.
                </p>
              </section>
            )}

            {c.ce && (
              <section className="rounded-2xl border border-[#233DFF]/20 bg-blue-50/40 p-7 space-y-4">
                <div className="flex items-center gap-2 text-[#233DFF]">
                  <Award size={17} />
                  <h2 className="text-[10px] font-bold uppercase tracking-widest">Continuing education</h2>
                </div>
                <p className="text-2xl font-semibold text-zinc-900">{c.ce.hours} CE hour</p>
                <dl className="space-y-2">
                  {[
                    ['Approved by', c.ce.agency],
                    ['Recognized for', c.ce.boards],
                    ['Approved on', c.ce.approvedOn],
                  ].map(([k, v]) => (
                    <div key={k} className="flex flex-col sm:flex-row sm:justify-between gap-1">
                      <dt className="text-[12px] text-zinc-500 shrink-0">{k}</dt>
                      <dd className="text-[12.5px] font-medium text-zinc-800 sm:text-right sm:max-w-[62%]">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="space-y-2 pt-1 border-t border-[#233DFF]/15">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">To receive your certificate</p>
                  <ul className="space-y-1">
                    {c.ce.requires.map((r) => (
                      <li key={r} className="text-[13px] text-zinc-700 leading-relaxed flex items-start gap-2.5">
                        <Check size={13} strokeWidth={3} className="text-[#233DFF] mt-1 shrink-0" />{r}
                      </li>
                    ))}
                  </ul>
                </div>
                <p className="text-[11.5px] text-zinc-500 leading-relaxed">{c.ce.deliveryNote}</p>
              </section>
            )}

            {(() => {
              // Catalog sessions and portal-scheduled cohorts are the same thing to a
              // learner, so they render as one list. A self-paced course shows the
              // section only once a real cohort date exists — otherwise "no sessions
              // scheduled" would read as a problem on a course that never needed one.
              const portalSessions = (scheduled[c.id] || []).map((s) => ({
                id: s.id,
                courseId: c.id,
                title: s.title,
                startsAt: s.startsAt,
                modality: (s.modality === 'virtual' ? 'virtual' : 'in-person') as Session['modality'],
                location: s.location,
              })) as Session[];
              const allSessions = [...(c.sessions || []), ...portalSessions]
                .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)));
              const isLive = c.delivery === 'live' || c.delivery === 'practical';
              if (!isLive && allSessions.length === 0) return null;
              return (
              <section className="space-y-3">
                <h2 className="text-xl font-semibold text-zinc-900">
                  {isLive ? 'Upcoming sessions' : 'Guided cohorts'}
                </h2>
                {!isLive && (
                  <p className="text-[13px] text-zinc-500 leading-relaxed">
                    This course is self-paced, so you can start any time. These are guided
                    cohorts that move through it together with a coordinator.
                  </p>
                )}
                {allSessions.length > 0 ? (
                  <div className="space-y-2">
                    {allSessions.map((sess) => (
                      <div key={sess.id} className="rounded-2xl border border-zinc-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[15px] font-semibold text-zinc-900">{sess.title}</p>
                          <p className="text-[12.5px] text-zinc-500 mt-1">
                            {new Date(sess.startsAt).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })}
                            {' · '}
                            {sess.modality === 'virtual' ? 'Virtual' : sess.modality === 'in-person' ? 'In person' : 'Hybrid'}
                            {sess.location ? ` · ${sess.location}` : ''}
                          </p>
                        </div>
                        <Btn className="shrink-0" onClick={() => setRegistering({ course: c, session: sess })}>Register</Btn>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-zinc-300 bg-zinc-50/60 p-6">
                    <p className="text-[14px] text-zinc-600 leading-relaxed">
                      No sessions are scheduled right now. This course is delivered live, so it opens when the next
                      session is announced. Register your interest and we will email you the moment a date is set.
                    </p>
                    <Btn className="mt-4" onClick={() => setRegistering({ course: c })}>
                      Register your interest <ChevronRight size={14} />
                    </Btn>
                  </div>
                )}
              </section>
              );
            })()}

            <section className="space-y-3">
              <h2 className="text-xl font-semibold text-zinc-900">About this course</h2>
              {c.about.map((para, i) => (
                <p key={i} className="text-[15px] text-zinc-600 leading-relaxed">{para}</p>
              ))}
            </section>

            <section className="space-y-3">
              <h2 className="text-xl font-semibold text-zinc-900">Learning objectives</h2>
              <p className="text-sm text-zinc-500">By the end of this course, you will be able to:</p>
              <ul className="space-y-2.5">
                {c.objectives.map((o) => (
                  <li key={o} className="flex items-start gap-3">
                    <Check size={15} strokeWidth={3} className="text-[#233DFF] mt-1 shrink-0" />
                    <span className="text-[15px] text-zinc-700 leading-relaxed">{o}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="space-y-2">
                <h2 className="text-xl font-semibold text-zinc-900">Prerequisites</h2>
                <p className="text-[15px] text-zinc-600 leading-relaxed">{c.prerequisites}</p>
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-semibold text-zinc-900">Who this is for</h2>
                <p className="text-[15px] text-zinc-600 leading-relaxed">{c.whoFor}</p>
              </div>
            </section>

            {(() => {
              // Sections a reviewer published that match no module title. Rendered here
              // rather than dropped, because publishing a new section is a decision that a
              // member should read it. Deliberately not turned into extra modules: module
              // count drives the progress bar and the completion gate, and a correction
              // must not move a member's completion goalposts.
              const additions = extraSections(c, overrides[c.id]);
              if (!additions.length) return null;
              return (
                <section className="space-y-4">
                  <h2 className="text-xl font-semibold text-zinc-900">Also part of this course</h2>
                  <div className="space-y-5">
                    {additions.map((a) => (
                      <div key={a.heading} className="rounded-2xl border border-zinc-200 bg-white p-6 space-y-3">
                        <h3 className="text-[15px] font-semibold text-zinc-900 leading-snug">{a.heading}</h3>
                        {a.paragraphs.map((para, i) => (
                          <p key={i} className="text-[14.5px] text-zinc-700 leading-relaxed">{para}</p>
                        ))}
                      </div>
                    ))}
                  </div>
                </section>
              );
            })()}

            {/* What is still outstanding on this course, and the statement that closes it.
                Only rendered where the course actually carries a requirement, so an
                ordinary self-paced course is unchanged. */}
            {(() => {
              const gates = courseGates(p, c.id, state, minutesOnCourse);
              const extra = gates.filter((g) => g.id !== 'content');
              if (!extra.length) return null;
              const signed = state.attestation?.[c.id];
              const readyToSign = gates.filter((g) => g.id !== 'attestation').every((g) => g.met);
              return (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-xl font-semibold text-zinc-900">What this course needs</h2>
                    <p className="text-[12px] font-semibold text-zinc-400">
                      {gates.filter((g) => g.met).length} of {gates.length} done
                    </p>
                  </div>
                  <div className="rounded-2xl border border-[#0f0f0f]/20 bg-white divide-y divide-zinc-100">
                    {gates.map((g) => (
                      <div key={g.id} className="flex items-center justify-between gap-4 p-5">
                        <div className="min-w-0">
                          <p className={`text-sm font-semibold ${g.met ? 'text-zinc-400' : 'text-zinc-900'}`}>{g.label}</p>
                          {g.detail && <p className="text-[12px] text-zinc-400 mt-0.5">{g.detail}</p>}
                        </div>
                        <span className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full shrink-0 ${g.met ? 'bg-emerald-50 text-emerald-700' : 'bg-zinc-100 text-zinc-500'}`}>
                          {g.met ? 'Done' : 'To do'}
                        </span>
                      </div>
                    ))}
                  </div>

                  {signed ? (
                    <p className="text-[13px] text-zinc-500 leading-relaxed">
                      Signed by {signed.name} on{' '}
                      {new Date(signed.at).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}.
                    </p>
                  ) : readyToSign ? (
                    <div className="rounded-2xl border border-[#0f0f0f]/20 bg-white p-6 space-y-4">
                      <p className="text-sm font-semibold text-zinc-900">Completion statement</p>
                      <p className="text-[13.5px] text-zinc-600 leading-relaxed">
                        By typing your name below you are certifying that you personally completed
                        this course, that the work submitted is your own, and that the time recorded
                        against it is time you spent in the material.
                      </p>
                      <div className="flex flex-col sm:flex-row gap-3">
                        <input
                          value={attestName}
                          onChange={(e) => setAttestName(e.target.value)}
                          placeholder="Type your full name"
                          aria-label="Your full name"
                          className="flex-1 px-5 py-3 bg-white border border-zinc-200 rounded-full outline-none focus:ring-4 focus:ring-blue-50 focus:border-blue-200 text-sm font-medium"
                        />
                        <Btn onClick={() => signAttestation(c.id)} disabled={!attestName.trim()}>Sign and finish</Btn>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[13px] text-zinc-400 leading-relaxed">
                      The completion statement opens once everything above is done.
                    </p>
                  )}
                </section>
              );
            })()}

            {registered && c.price && !seatOpen(c) && (
              <section id="seat-fee" className="rounded-2xl border border-[#233DFF]/25 bg-blue-50/40 p-6 space-y-4" aria-labelledby="seat-fee-heading">
                <div className="flex items-baseline justify-between gap-4">
                  <h2 id="seat-fee-heading" className="text-xl font-semibold text-zinc-900">Seat fee</h2>
                  <p className="text-2xl font-semibold text-zinc-900 tabular-nums">${c.price.amountUsd}</p>
                </div>
                {c.price.note && <p className="text-[14px] text-zinc-600 leading-relaxed">{c.price.note}</p>}
                <p className="text-[14px] text-zinc-600 leading-relaxed">
                  Pay with PayPal, then HMC staff record your payment and this course opens here. Recording is done
                  by hand, so it is not instant. If you pay with a different email than the one you signed in with,
                  call (323) 990-4325 so we can match it.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <a href={c.price.payUrl} target="_blank" rel="noopener noreferrer" className="hmc-btn hmc-btn-primary justify-center">
                    Pay with PayPal <ExternalLink size={14} />
                  </a>
                  <button
                    onClick={() => { void refreshPaid(); }}
                    disabled={paidChecking}
                    className="hmc-btn hmc-btn-secondary justify-center disabled:opacity-50"
                  >
                    {paidChecking ? 'Checking' : 'I have paid, check again'}
                  </button>
                </div>
              </section>
            )}

            <section className="space-y-4">
              <h2 className="text-xl font-semibold text-zinc-900">This course contains the following modules</h2>
              <div className="space-y-3">
                {c.lessons.map((l, i) => {
                  const done = state.lessons.includes(l.id);
                  const unpaid = registered && !seatOpen(c);
                  const locked = !registered || unpaid;
                  return (
                    <button
                      key={l.id}
                      onClick={() => {
                        // Locked rows enroll rather than doing nothing. A row that
                        // looks clickable and is not reads as broken. When the seat fee
                        // is what is missing, the row takes the learner to it instead.
                        if (unpaid) { document.getElementById('seat-fee')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
                        if (locked) { enrollAndOpen(p); return; }
                        setView({ name: 'lesson', pathwayId, courseId, index: i });
                      }}
                      aria-label={unpaid ? `${l.title}. Opens when your seat fee is recorded.` : locked ? `${l.title}. Available once you enroll.` : l.title}
                      title={locked ? 'Available as soon as you enroll. Enrolling is open to everyone.' : undefined}
                      className={`w-full text-left flex items-start gap-5 p-6 rounded-2xl border transition-all ${done ? 'bg-zinc-50/60 border-zinc-100' : locked ? 'bg-zinc-50/40 border-zinc-150 hover:border-[#233DFF]/30' : 'bg-white border-zinc-200 hover:border-[#233DFF]/40 hover:shadow-sm'}`}
                    >
                      <span className={`w-11 h-11 rounded-2xl flex items-center justify-center border shrink-0 ${done ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : locked ? 'bg-zinc-100 text-zinc-400 border-zinc-200' : 'bg-blue-50 text-[#233DFF] border-blue-100'}`}>
                        {done ? <Check size={18} strokeWidth={3} /> : locked ? <Lock size={16} /> : <span className="text-[13px] font-black">{i + 1}</span>}
                      </span>
                      <span className="min-w-0 flex-1 space-y-1.5">
                        <span className="block text-[15px] font-semibold text-zinc-900 leading-snug">{l.title}</span>
                        <span className="block text-[13px] text-zinc-500 leading-relaxed">{l.summary}</span>
                        <span className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 pt-0.5">
                          {l.minutes} minutes{done ? ' · Complete' : unpaid ? ' · Opens when your seat fee is recorded' : locked ? ' · Available as soon as you enroll' : ''}
                        </span>
                      </span>
                    </button>
                  );
                })}

                {c.artifact && (
                  <button
                    onClick={() => setView({ name: 'artifact', pathwayId, courseId })}
                    className={`w-full text-left flex items-start gap-5 p-6 rounded-2xl border transition-all ${isArtifactComplete(c, state) ? 'bg-zinc-50/60 border-zinc-100' : 'bg-white border-zinc-200 hover:border-[#FF6E40]/40 hover:shadow-sm'}`}
                  >
                    <span className={`w-11 h-11 rounded-2xl flex items-center justify-center border shrink-0 ${isArtifactComplete(c, state) ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : 'bg-orange-50 text-[#FF6E40] border-orange-100'}`}>
                      {isArtifactComplete(c, state) ? <Check size={18} strokeWidth={3} /> : <FileText size={17} />}
                    </span>
                    <span className="min-w-0 flex-1 space-y-1.5">
                      <span className="block text-[15px] font-semibold text-zinc-900 leading-snug">
                        {c.artifact.title}
                        {c.artifact.minutes ? <span className="font-normal text-zinc-400"> · {c.artifact.minutes} min</span> : null}
                      </span>
                      <span className="block text-[13px] text-zinc-500 leading-relaxed">{c.artifact.purpose}</span>
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 pt-0.5">
                        Carried forward to your roadmap{isArtifactComplete(c, state) ? ' · Complete' : ''}
                      </span>
                    </span>
                  </button>
                )}

                {c.activity && (
                  <button
                    onClick={() => setView({ name: 'activity', pathwayId, courseId })}
                    className={`w-full text-left flex items-start gap-5 p-6 rounded-2xl border transition-all ${activityDone ? 'bg-zinc-50/60 border-zinc-100' : 'bg-white border-zinc-200 hover:border-[#FF6E40]/40 hover:shadow-sm'}`}
                  >
                    <span className={`w-11 h-11 rounded-2xl flex items-center justify-center border shrink-0 ${activityDone ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : 'bg-orange-50 text-[#FF6E40] border-orange-100'}`}>
                      {activityDone ? <Check size={18} strokeWidth={3} /> : <PenLine size={17} />}
                    </span>
                    <span className="min-w-0 flex-1 space-y-1.5">
                      <span className="block text-[15px] font-semibold text-zinc-900 leading-snug">{c.activity.title}</span>
                      <span className="block text-[13px] text-zinc-500 leading-relaxed">{c.activity.body[0]}</span>
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 pt-0.5">
                        Applied activity{activityDone ? ' · Submitted' : ''}
                      </span>
                    </span>
                  </button>
                )}
              </div>
            </section>

            {c.sources && (
              <p className="text-[11px] text-zinc-400 border-t border-zinc-100 pt-5">
                Course sources: {c.sources.map((x) => `[${x}]`).join(' ')}. Full citations are held in the
                Academy source library.
              </p>
            )}
          </div>

          {/* Curriculum rail */}
          <aside className="lg:col-span-4">
            <div className="bg-zinc-50/70 rounded-2xl border border-zinc-200/60 p-6 space-y-3 lg:sticky lg:top-6">
              <h2 className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Curriculum</h2>
              <ol className="divide-y divide-zinc-200/70">
                {c.lessons.map((l, i) => {
                  const done = state.lessons.includes(l.id);
                  return (
                    <li key={l.id}>
                      <button
                        onClick={() => setView({ name: 'lesson', pathwayId, courseId, index: i })}
                        className="w-full text-left py-3 flex items-start gap-3 group"
                      >
                        <span className={`text-[11px] font-bold shrink-0 mt-0.5 ${done ? 'text-emerald-600' : 'text-zinc-300'}`}>
                          {done ? <Check size={13} strokeWidth={3} /> : i + 1}
                        </span>
                        <span className="min-w-0">
                          <span className={`block text-[13px] leading-snug ${done ? 'text-zinc-400' : 'text-zinc-700 group-hover:text-[#233DFF]'}`}>{l.title}</span>
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mt-0.5">{l.minutes} min</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
                {c.activity && (
                  <li>
                    <button onClick={() => setView({ name: 'activity', pathwayId, courseId })} className="w-full text-left py-3 flex items-start gap-3 group">
                      <span className={`text-[11px] font-bold shrink-0 mt-0.5 ${activityDone ? 'text-emerald-600' : 'text-zinc-300'}`}>
                        {activityDone ? <Check size={13} strokeWidth={3} /> : <PenLine size={12} />}
                      </span>
                      <span className="block text-[13px] leading-snug text-zinc-700 group-hover:text-[#FF6E40]">{c.activity.title}</span>
                    </button>
                  </li>
                )}
              </ol>
            </div>
          </aside>
        </div>
      </div>
    );
  };

  // ── Lesson (with embedded knowledge checks on the last lesson) ──────────

  const renderLesson = (pathwayId: string, courseId: string, index: number) => {
    const p = pathwayById(pathwayId);
    const c = p?.courses.find((x) => x.id === courseId);
    const lesson = c?.lessons[index];
    if (!p || !c || !lesson) return renderCatalog();
    if (!seatOpen(c)) return renderCourse(pathwayId, courseId);
    // Enrollment has to actually withhold something or it is decoration. The
    // course page listed every lesson as clickable and this view rendered whatever
    // it was handed, so a lesson link read the whole course without enrolling.
    // Sending someone to the course page rather than an error, because enrolling
    // is free and one click away: this is a gate, not a wall.
    if (!state.enrolled.includes(p.id)) return renderCourse(pathwayId, courseId);
    // The baseline comes before the lessons, so what the learner gains can be measured. Only
    // while no lesson is done: somebody already partway through is never locked out.
    if (baselineRequired(p, state)) return renderTest(p.id, 'pre');
    const isLast = index === c.lessons.length - 1;
    // v2 courses embed their checks in the lesson blocks where they belong, so
    // the end-of-course block would repeat them.
    const inlineChecks = c.lessons.some((l) => l.blocks?.some((b) => b.kind === 'check'));
    const checksHere = isLast && !inlineChecks ? c.checks : [];
    // A correction published in the portal replaces this lesson's prose. Its knowledge
    // checks are kept: a reviewer rewriting an explanation has not decided the
    // assessment should disappear, and those items are what the curriculum gate counts.
    const reviewed = reviewedProse(lesson, overrides[c.id]);
    const keptChecks = reviewed ? preservedBlocks(lesson) : [];

    return (
      <div className="max-w-3xl mx-auto py-8 space-y-8 animate-in fade-in duration-500">
        <Back label={c.title} onClick={() => setView({ name: 'course', pathwayId, courseId })} />

        <div className="space-y-3">
          <Bar percent={Math.round(((index + 1) / c.lessons.length) * 100)} />
          <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
            Lesson {index + 1} of {c.lessons.length} · {c.title}
          </p>
        </div>

        <h1 className="text-4xl font-semibold tracking-tight text-zinc-900 leading-tight">{lesson.title}</h1>

        {/* v2 courses carry typed blocks; v1 courses carry plain paragraphs.
            Both are optional on the model, so neither is assumed to exist. */}
        {reviewed ? (
          <div className="space-y-8">
            <div className="space-y-6">
              {reviewed.map((para, i) => (
                <p key={i} className="text-lg text-zinc-700 leading-relaxed">{para}</p>
              ))}
            </div>
            {keptChecks.map((b, i) => (
              <BlockView
                key={`kept-${i}`}
                block={b}
                checks={state.checks}
                onCheck={(id, choice) => set((st) => ({ ...st, checks: { ...st.checks, [id]: choice } }))}
              />
            ))}
          </div>
        ) : lesson.blocks?.length ? (
          <div className="space-y-8">
            {lesson.blocks.map((b, i) => (
              <BlockView
                key={i}
                block={b}
                checks={state.checks}
                onCheck={(id, choice) => set((st) => ({ ...st, checks: { ...st.checks, [id]: choice } }))}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-6">
            {(lesson.body || []).map((para, i) => (
              <p key={i} className="text-lg text-zinc-700 leading-relaxed">{para}</p>
            ))}
          </div>
        )}

        {checksHere.length > 0 && (
          <section className="space-y-5 pt-2">
            <h2 className="text-[10px] font-bold uppercase tracking-widest text-[#233DFF]">Knowledge check</h2>
            {checksHere.map((q) => (
              <QuestionCard
                key={q.id}
                q={q}
                chosen={state.checks[q.id]}
                onChoose={(i) => set((s) => ({ ...s, checks: { ...s.checks, [q.id]: i } }))}
                reveal
              />
            ))}
          </section>
        )}

        <div className="pt-6 border-t border-zinc-100 flex flex-col sm:flex-row items-center justify-between gap-4">
          <button
            onClick={() => (index > 0 ? setView({ name: 'lesson', pathwayId, courseId, index: index - 1 }) : setView({ name: 'course', pathwayId, courseId }))}
            className="text-xs font-bold uppercase tracking-widest text-zinc-400 hover:text-zinc-900"
          >
            {index > 0 ? 'Previous lesson' : 'Back to course'}
          </button>
          <Btn
            className="w-full sm:w-auto"
            onClick={() => {
              completeLesson(lesson.id);
              onSignal?.('academy_lesson_complete', { pathwayId, courseId, lessonId: lesson.id });
              if (!isLast) setView({ name: 'lesson', pathwayId, courseId, index: index + 1 });
              else if (c.artifact) setView({ name: 'artifact', pathwayId, courseId });
              else if (c.activity) setView({ name: 'activity', pathwayId, courseId });
              else setView({ name: 'course', pathwayId, courseId });
            }}
          >
            {isLast ? (c.artifact || c.activity ? 'Continue to applied activity' : 'Finish lesson') : 'Mark complete and continue'} <ChevronRight size={14} />
          </Btn>
        </div>
      </div>
    );
  };

  // ── Applied activity ───────────────────────────────────────────────────

  const renderActivity = (pathwayId: string, courseId: string) => {
    const p = pathwayById(pathwayId);
    const c = p?.courses.find((x) => x.id === courseId);
    if (!p || !c || !c.activity) return renderCatalog();
    if (!seatOpen(c)) return renderCourse(pathwayId, courseId);
    const value = state.activities[c.id] || '';

    return (
      <div className="max-w-3xl mx-auto py-8 space-y-8 animate-in fade-in duration-500">
        <Back label={c.title} onClick={() => setView({ name: 'course', pathwayId, courseId })} />
        <div className="space-y-3">
          <p className="text-[10px] font-bold uppercase tracking-widest text-[#FF6E40]">Applied activity</p>
          <h1 className="text-4xl font-semibold tracking-tight text-zinc-900">{c.activity.title}</h1>
        </div>
        {c.activity.body.map((para, i) => (
          <p key={i} className="text-lg text-zinc-700 leading-relaxed">{para}</p>
        ))}
        <div className="bg-white border border-zinc-200 rounded-2xl p-7 space-y-4 shadow-sm">
          <label htmlFor={`act-${c.id}`} className="block text-base font-semibold text-zinc-900 leading-snug">
            {c.activity.prompt}
          </label>
          <textarea
            id={`act-${c.id}`}
            rows={8}
            value={value}
            onChange={(e) => set((s) => ({ ...s, activities: { ...s.activities, [c.id]: e.target.value } }))}
            className="w-full p-4 border border-zinc-200 rounded-2xl outline-none focus:ring-4 focus:ring-blue-50 focus:border-blue-200 text-base leading-relaxed resize-y"
          />
          <p className="text-[11px] text-zinc-400">
            This becomes a portfolio artifact on your transcript. It is stored on your device and is not
            shared unless you choose to share it.
          </p>
        </div>
        <div className="flex justify-end">
          <Btn
            disabled={!value.trim()}
            onClick={() => {
              onSignal?.('academy_activity_submit', { pathwayId, courseId });
              setView({ name: 'course', pathwayId, courseId });
            }}
          >
            Save and return to course
          </Btn>
        </div>
      </div>
    );
  };


  // ── Carried-forward artifact ───────────────────────────────────────────

  const renderArtifact = (pathwayId: string, courseId: string) => {
    const p = pathwayById(pathwayId);
    const c = p?.courses.find((x) => x.id === courseId);
    if (!p || !c || !c.artifact) return renderCatalog();
    if (!seatOpen(c)) return renderCourse(pathwayId, courseId);
    const a = c.artifact;
    const done = isArtifactComplete(c, state);

    return (
      <div className="max-w-3xl mx-auto py-8 space-y-8 animate-in fade-in duration-500">
        <Back label={c.title} onClick={() => setView({ name: 'course', pathwayId, courseId })} />
        <div className="space-y-3">
          <p className="text-[10px] font-bold uppercase tracking-widest text-[#FF6E40]">Carried forward</p>
          <h1 className="text-4xl font-semibold tracking-tight text-zinc-900">{a.title}</h1>
          <p className="text-lg text-zinc-600 leading-relaxed">{a.purpose}</p>
        </div>

        {a.reference && (
          <section className="bg-zinc-50/80 rounded-2xl border border-zinc-200/70 p-7 space-y-3">
            <h2 className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">{a.reference.title}</h2>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1.5">
              {a.reference.items.map((item) => (
                <li key={item} className="text-[14px] text-zinc-700 leading-relaxed flex items-start gap-2.5">
                  <span className="w-1 h-1 rounded-full bg-zinc-300 shrink-0 mt-2.5" />
                  {item}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="space-y-7">
          {a.fields.map((f) => {
            const n = f.repeat || 1;
            return (
              <div key={f.id} className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor={`${c.id}-${f.id}-0`} className="block text-base font-semibold text-zinc-900">{f.label}</label>
                  {f.help && <p className="text-[13px] text-zinc-500 leading-relaxed">{f.help}</p>}
                </div>
                {Array.from({ length: n }).map((_, i) => (
                  <div key={i} className="space-y-1.5">
                    {n > 1 && (
                      <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                        {f.repeatLabel || 'Entry'} {i + 1}
                      </p>
                    )}
                    <textarea
                      id={`${c.id}-${f.id}-${i}`}
                      rows={f.multiline ? (n > 1 ? 4 : 7) : 2}
                      value={artifactValue(c.id, f.id, i)}
                      onChange={(e) => setArtifactValue(c.id, f.id, i, e.target.value)}
                      placeholder={f.placeholder}
                      className="w-full p-4 border border-zinc-200 rounded-2xl outline-none focus:ring-4 focus:ring-blue-50 focus:border-blue-200 text-[15px] leading-relaxed resize-y"
                    />
                  </div>
                ))}
              </div>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-5 border-t border-zinc-100">
          <p className="text-[12px] text-zinc-500">
            {done ? 'Saved. This carries into your roadmap in Course 8.' : 'Saves as you type. Fill every field to mark this complete.'}
          </p>
          <Btn onClick={() => setView({ name: 'course', pathwayId, courseId })}>Back to course</Btn>
        </div>
      </div>
    );
  };

  // ── Pre / post test ────────────────────────────────────────────────────

  const renderTest = (pathwayId: string, kind: 'pre' | 'post') => {
    const p = pathwayById(pathwayId);
    if (!p) return renderCatalog();
    const questions = (kind === 'pre' ? p.preTest : p.postTest) || [];
    return (
      <TestRunner
        pathway={p}
        kind={kind}
        questions={questions}
        onCancel={() => setView({ name: 'pathway', pathwayId })}
        onSubmit={(answers) => {
          const score = scoreTest(questions, answers);
          const at = new Date().toISOString();
          set((s) => {
            if (kind === 'pre') {
              return { ...s, preTest: { ...s.preTest, [p.id]: { score, attempt: 1, at, beforeLearning: !lessonsStarted(p, s) } } };
            }
            const attempt = (s.postAttempts[p.id] || 0) + 1;
            const best = s.postTest[p.id];
            return {
              ...s,
              postAttempts: { ...s.postAttempts, [p.id]: attempt },
              postTest:
                !best || score > best.score
                  ? { ...s.postTest, [p.id]: { score, attempt, at } }
                  : s.postTest,
            };
          });
          onSignal?.(kind === 'pre' ? 'academy_pretest' : 'academy_posttest', { pathwayId: p.id, score });
        }}
        onDone={() => setView({ name: 'pathway', pathwayId })}
      />
    );
  };

  // ── Capstone ───────────────────────────────────────────────────────────

  const renderCapstone = (pathwayId: string) => {
    const p = pathwayById(pathwayId);
    if (!p || !p.capstone) return renderCatalog();
    const cap = p.capstone;
    const value = state.capstone[p.id] || '';
    const total = cap.rubric.reduce((n, r) => n + r.max, 0);

    return (
      <div className="max-w-3xl mx-auto py-8 space-y-8 animate-in fade-in duration-500">
        <Back label={p.title} onClick={() => setView({ name: 'pathway', pathwayId })} />
        <div className="space-y-3">
          <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Capstone</p>
          <h1 className="text-4xl font-semibold tracking-tight text-zinc-900">{cap.title}</h1>
          <p className="text-lg text-zinc-600 leading-relaxed">{cap.intro}</p>
        </div>

        <section className="space-y-3">
          <h2 className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Required elements</h2>
          <ol className="space-y-2">
            {cap.requirements.map((r, i) => (
              <li key={r} className="flex items-start gap-4 text-[15px] text-zinc-700 leading-relaxed">
                <span className="w-6 h-6 rounded-full bg-zinc-100 text-zinc-500 flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5">{i + 1}</span>
                {r}
              </li>
            ))}
          </ol>
        </section>

        <section className="bg-white rounded-2xl border border-zinc-200/60 p-7 space-y-4">
          <h2 className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Rubric, {total} points with {cap.passing} to pass</h2>
          <ul className="divide-y divide-zinc-100">
            {cap.rubric.map((r) => (
              <li key={r.label} className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-zinc-700">{r.label}</span>
                <span className="text-zinc-400 font-semibold">0 to {r.max}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Assembled from the work already done, not a blank essay box. */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-zinc-900">Your work so far</h2>
          <p className="text-[14px] text-zinc-500 leading-relaxed">
            Each course produced a piece of this roadmap. Review them here and revise anything that has
            changed. What you write below is the synthesis, not the whole document.
          </p>
          <div className="space-y-3">
            {p.courses.filter((c) => c.artifact).map((c) => {
              const complete = isArtifactComplete(c, state);
              const vals = state.artifacts[c.id] || {};
              return (
                <div key={c.id} className={`rounded-2xl border p-6 ${complete ? 'bg-white border-zinc-200' : 'bg-zinc-50/60 border-dashed border-zinc-300'}`}>
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Course {c.num}</p>
                      <p className="text-[15px] font-semibold text-zinc-900 mt-1">{c.artifact!.title}</p>
                    </div>
                    <button
                      onClick={() => setView({ name: 'artifact', pathwayId: p.id, courseId: c.id })}
                      className="text-[11px] font-bold uppercase tracking-widest text-[#233DFF] hover:underline shrink-0"
                    >
                      {complete ? 'Revise' : 'Complete it'}
                    </button>
                  </div>
                  {complete ? (
                    <div className="mt-4 space-y-3">
                      {c.artifact!.fields.map((f) => (
                        <div key={f.id}>
                          <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-1">{f.label}</p>
                          {(vals[f.id] || []).filter((v) => (v || '').trim()).map((v, i) => (
                            <p key={i} className="text-[14px] text-zinc-700 leading-relaxed whitespace-pre-wrap border-l-2 border-zinc-200 pl-3 mb-2">{v}</p>
                          ))}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[13px] text-zinc-500 mt-3">Not done yet. This section of your roadmap is still empty.</p>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <div className="bg-white border border-zinc-200 rounded-2xl p-7 space-y-4 shadow-sm">
          <label htmlFor="capstone" className="block text-base font-semibold text-zinc-900 leading-snug">
            Synthesis and 30, 60 and 90 day actions
          </label>
          <p className="text-[13px] text-zinc-500 leading-relaxed">
            Pull the pieces above together. What is your plan, what changed as you worked through it, and
            what will you actually do in the next 30, 60 and 90 days? Include your review date.
          </p>
          <textarea
            id="capstone"
            rows={10}
            value={state.capstone[p.id] || ''}
            onChange={(e) => set((s2) => ({ ...s2, capstone: { ...s2.capstone, [p.id]: e.target.value } }))}
            className="w-full p-4 border border-zinc-200 rounded-2xl outline-none focus:ring-4 focus:ring-blue-50 focus:border-blue-200 text-base leading-relaxed resize-y"
          />
        </div>

        <div className="flex justify-end">
          <Btn
            disabled={!value.trim()}
            onClick={() => {
              onSignal?.('academy_capstone_submit', { pathwayId: p.id });
              setView({ name: 'pathway', pathwayId });
            }}
          >
            Submit for review
          </Btn>
        </div>
      </div>
    );
  };

  // ── Transcript ─────────────────────────────────────────────────────────

  const renderTranscript = () => {
    const paths = state.enrolled.map(pathwayById).filter(Boolean) as Pathway[];
    return (
      <div className="max-w-4xl mx-auto py-8 space-y-10 animate-in fade-in duration-500">
        <Back label="Academy" onClick={() => setView({ name: 'catalog' })} />
        <div className="space-y-2">
          <h1 className="text-4xl font-semibold tracking-tight text-zinc-900">Learner transcript</h1>
          <p className="text-zinc-500">{memberName} · Health Matters Clinic Academy</p>
        </div>

        {paths.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-zinc-200 py-20 text-center">
            <p className="text-sm text-zinc-500">No enrollments yet.</p>
          </div>
        ) : (
          <>
            <Section title="Academic learning">
              {paths.map((p) => (
                <Row key={p.id} left={`${p.title} (v${p.version})`} right={`${pathwayPercent(p, state)}% complete`} />
              ))}
            </Section>

            <Section title="Assessment growth">
              {paths.map((p) => {
                const { pre, post, gain } = knowledgeGain(p.id, state);
                return (
                  <Row
                    key={p.id}
                    left={p.title}
                    right={
                      pre === null
                        ? 'No baseline recorded'
                        : `Baseline ${pre}% · Post ${post === null ? 'not taken' : `${post}%`}${gain === null ? '' : ` · Gain ${gain >= 0 ? '+' : ''}${gain} pts`} · ${state.postAttempts[p.id] || 0} attempts`
                    }
                  />
                );
              })}
            </Section>

            <Section title="Credentials">
              {paths.filter((p) => state.credentials[p.id]).length === 0 ? (
                <p className="text-sm text-zinc-400 py-2">None issued yet.</p>
              ) : (
                paths
                  .filter((p) => state.credentials[p.id])
                  .map((p) => (
                    <Row
                      key={p.id}
                      left={p.credentialTitle}
                      right={`Active · issued ${new Date(state.credentials[p.id]).toLocaleDateString('en-US')}`}
                    />
                  ))
              )}
            </Section>

            <Section title="Applied learning">
              {paths.map((p) => {
                const artifacts = p.courses.filter((c) => (state.activities[c.id] || '').trim()).length;
                const cap = (state.capstone[p.id] || '').trim() ? 1 : 0;
                return <Row key={p.id} left={p.title} right={`${artifacts} applied artifacts · ${cap} capstone`} />;
              })}
            </Section>

            <Section title="Approved hours">
              <Row left="Training (self-paced learning recognized by HMC)" right={`${trainingHours(state)} hours`} />
              <p className="text-[11px] text-zinc-400 pt-3 leading-relaxed">
                Hour categories are kept distinct. Training hours are not volunteer service hours,
                practicum hours, or continuing education credit.
              </p>
            </Section>
          </>
        )}
      </div>
    );
  };

  // ── Certificate ────────────────────────────────────────────────────────

  const renderCertificate = (pathwayId: string) => {
    const p = pathwayById(pathwayId);
    const issuedAt = state.credentials[pathwayId];
    if (!p || !issuedAt) return null;
    const id = credentialId(p.id, userId, issuedAt);
    const date = new Date(issuedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

    return (
      <div className="fixed inset-0 z-[100] bg-zinc-900/60 backdrop-blur-md flex items-center justify-center p-6 overflow-y-auto">
        <div className="bg-white max-w-lg w-full rounded-[32px] p-10 space-y-6 shadow-2xl relative my-8">
          <button onClick={() => setShowCert(null)} aria-label="Close certificate" className="absolute top-6 right-6 text-zinc-300 hover:text-zinc-900">
            <X size={20} />
          </button>
          <div className="flex justify-center">
            <div className="w-16 h-16 rounded-2xl bg-amber-50 flex items-center justify-center">
              <Award size={32} className="text-[#F9C74F]" />
            </div>
          </div>
          <div className="text-center space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-400">Health Matters Clinic</p>
            <p className="text-sm text-zinc-500">This certifies that</p>
            <p className="text-2xl font-semibold text-zinc-900">{memberName}</p>
            <p className="text-sm text-zinc-500">has completed</p>
            <p className="text-xl font-semibold text-zinc-900 leading-snug">{p.credentialTitle}</p>
          </div>
          <div className="grid grid-cols-2 gap-4 py-5 border-y border-zinc-100 text-center">
            <div>
              <p className="text-sm font-semibold text-zinc-900">{date}</p>
              <p className="text-[9px] font-bold uppercase tracking-widest text-zinc-400 mt-1">Issued</p>
            </div>
            <div>
              <p className="text-sm font-semibold text-zinc-900 font-mono">{id}</p>
              <p className="text-[9px] font-bold uppercase tracking-widest text-zinc-400 mt-1">Certificate ID</p>
            </div>
          </div>
          <p className="text-[11px] text-zinc-400 text-center leading-relaxed">
            Verify at verify.healthmatters.clinic · Issuer: Health Matters Clinic · Pathway version {p.version}
          </p>
          <p className="text-[11px] text-zinc-500 text-center leading-relaxed bg-zinc-50 rounded-xl p-4">
            This is an HMC educational completion record. It is not professional certification,
            licensure, clinical scope, or admission eligibility.
          </p>
          <Btn className="w-full" onClick={() => setShowCert(null)}>Close</Btn>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full">
      {view.name === 'catalog' && renderCatalog()}
      {view.name === 'pathway' && renderPathway(view.pathwayId)}
      {view.name === 'course' && renderCourse(view.pathwayId, view.courseId)}
      {view.name === 'lesson' && renderLesson(view.pathwayId, view.courseId, view.index)}
      {view.name === 'activity' && renderActivity(view.pathwayId, view.courseId)}
      {view.name === 'artifact' && renderArtifact(view.pathwayId, view.courseId)}
      {view.name === 'test' && renderTest(view.pathwayId, view.kind)}
      {view.name === 'capstone' && renderCapstone(view.pathwayId)}
      {view.name === 'credentials' && renderCredentials()}
      {view.name === 'transcript' && renderTranscript()}
      {showCert && renderCertificate(showCert)}
      {registering && (
        <TrainingRegistration
          course={registering.course}
          session={registering.session}
          member={member}
          onClose={() => setRegistering(null)}
          onAccountCreated={() => onSignal?.('academy_account_created', { courseId: registering.course.id })}
        />
      )}
    </div>
  );
};

// ── Small building blocks ────────────────────────────────────────────────

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="bg-white rounded-2xl border border-zinc-200/60 shadow-sm p-7 space-y-1">
    <h2 className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-3">{title}</h2>
    {children}
  </section>
);

const Row: React.FC<{ left: string; right: string }> = ({ left, right }) => (
  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 py-2.5 border-b border-zinc-50 last:border-0">
    <span className="text-sm text-zinc-800 font-medium">{left}</span>
    <span className="text-[12px] text-zinc-500">{right}</span>
  </div>
);

const QuestionCard: React.FC<{
  q: CheckQ;
  chosen: number | undefined;
  onChoose: (i: number) => void;
  reveal: boolean;
}> = ({ q, chosen, onChoose, reveal }) => {
  const answered = chosen !== undefined;
  return (
    <div className="bg-white rounded-2xl border border-zinc-200 p-6 space-y-4">
      <p className="text-base font-semibold text-zinc-900 leading-snug">{q.q}</p>
      <div className="space-y-2">
        {q.options.map((opt, i) => {
          const isChosen = chosen === i;
          const isRight = i === q.answer;
          const showState = reveal && answered;
          return (
            <button
              key={opt}
              onClick={() => !answered && onChoose(i)}
              disabled={answered}
              className={`w-full text-left p-4 rounded-xl border transition-all flex items-start gap-3 ${
                showState && isRight
                  ? 'border-emerald-300 bg-emerald-50/60'
                  : showState && isChosen
                  ? 'border-[#FF6F91] bg-pink-50/50'
                  : isChosen
                  ? 'border-[#233DFF] bg-blue-50/50'
                  : 'border-zinc-200 bg-white hover:border-zinc-300'
              } ${answered ? 'cursor-default' : ''}`}
            >
              <span className="text-sm text-zinc-700 leading-relaxed flex-1">{opt}</span>
              {showState && isRight && (
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 shrink-0">Correct</span>
              )}
              {showState && isChosen && !isRight && (
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#FF6F91] shrink-0">Your answer</span>
              )}
            </button>
          );
        })}
      </div>
      {reveal && answered && (
        <p className="text-[13px] text-zinc-600 leading-relaxed bg-zinc-50 rounded-xl p-4">{q.why}</p>
      )}
    </div>
  );
};

/** Pre and post tests. Answers are hidden until the whole test is submitted. */
const TestRunner: React.FC<{
  pathway: Pathway;
  kind: 'pre' | 'post';
  questions: CheckQ[];
  onSubmit: (answers: Record<string, number>) => void;
  onCancel: () => void;
  onDone: () => void;
}> = ({ pathway, kind, questions, onSubmit, onCancel, onDone }) => {
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const score = useMemo(() => scoreTest(questions, answers), [questions, answers]);
  const allAnswered = questions.length > 0 && questions.every((q) => answers[q.id] !== undefined);
  const passed = score >= PASS_THRESHOLD;

  if (submitted) {
    return (
      <div className="max-w-3xl mx-auto py-8 space-y-8 animate-in fade-in duration-500">
        <div className="text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-blue-50 flex items-center justify-center mx-auto text-[#233DFF]">
            {kind === 'pre' ? <ListChecks size={30} /> : passed ? <CheckCircle2 size={30} /> : <TrendingUp size={30} />}
          </div>
          <h1 className="text-4xl font-semibold tracking-tight text-zinc-900">{score}%</h1>
          <p className="text-lg text-zinc-600 max-w-md mx-auto leading-relaxed">
            {kind === 'pre'
              ? 'This is your baseline. It does not affect completion, and answers are not shown, because knowing them now would teach the content before the courses do. The final assessment is a parallel form: same objectives and difficulty, different questions, so the change from here is a real measure of what you learned.'
              : passed
              ? `You met the ${PASS_THRESHOLD}% benchmark for ${pathway.title}.`
              : `The benchmark is ${PASS_THRESHOLD}%. Review the courses and try again. Retries are unlimited, because the purpose is mastery, not selection.`}
          </p>
        </div>
        {/* A baseline that reveals its answer key stops being a baseline. Item
            review is shown only for the post-test, where teaching is the point. */}
        {kind === 'post' && (
          <div className="space-y-4">
            {questions.map((q) => (
              <QuestionCard key={q.id} q={q} chosen={answers[q.id]} onChoose={() => {}} reveal />
            ))}
          </div>
        )}
        <div className="flex justify-center pt-2">
          <Btn onClick={onDone}>{kind === 'pre' ? 'Start the courses' : 'Back to pathway'}</Btn>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto py-8 space-y-8 animate-in fade-in duration-500">
      <Back label={pathway.title} onClick={onCancel} />
      <div className="space-y-3">
        <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
          {kind === 'pre' ? 'Baseline check' : 'Pathway post-test'}
        </p>
        <h1 className="text-4xl font-semibold tracking-tight text-zinc-900">
          {kind === 'pre' ? 'Before you begin' : `${pathway.title} post-test`}
        </h1>
        <p className="text-lg text-zinc-600 leading-relaxed">
          {kind === 'pre'
            ? 'Answer what you can. Guessing is fine and there is no penalty. This is only used to measure how much you gain by the end.'
            : `${questions.length} questions. ${PASS_THRESHOLD}% to pass. You may retake this as many times as you need.`}
        </p>
      </div>
      <div className="space-y-4">
        {questions.map((q, i) => (
          <div key={q.id} className="bg-white rounded-2xl border border-zinc-200 p-6 space-y-4">
            <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Question {i + 1} of {questions.length}</p>
            <p className="text-base font-semibold text-zinc-900 leading-snug">{q.q}</p>
            <div className="space-y-2">
              {q.options.map((opt, oi) => (
                <button
                  key={opt}
                  onClick={() => setAnswers((a) => ({ ...a, [q.id]: oi }))}
                  aria-pressed={answers[q.id] === oi}
                  className={`w-full text-left p-4 rounded-xl border transition-all flex items-center gap-3 ${
                    answers[q.id] === oi ? 'border-[#233DFF] bg-blue-50/50' : 'border-zinc-200 bg-white hover:border-zinc-300'
                  }`}
                >
                  <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${answers[q.id] === oi ? 'border-[#233DFF] bg-[#233DFF] text-white' : 'border-zinc-200'}`}>
                    {answers[q.id] === oi && <Check size={11} strokeWidth={4} />}
                  </span>
                  <span className="text-sm text-zinc-700 leading-relaxed">{opt}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-zinc-100">
        <p className="text-xs text-zinc-400 font-semibold">
          {Object.keys(answers).length} of {questions.length} answered
        </p>
        <Btn
          disabled={!allAnswered}
          onClick={() => { onSubmit(answers); setSubmitted(true); }}
          className="w-full sm:w-auto"
        >
          Submit {kind === 'pre' ? 'baseline' : 'post-test'}
        </Btn>
      </div>
    </div>
  );
};

export default Academy;
