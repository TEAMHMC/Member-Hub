import React, { useEffect, useMemo, useState } from 'react';
import { staffApi, type AcademyPaymentRow } from '../../services/api';
import { PATHWAYS } from '../Academy/catalog';
import { isPaidCourse } from '../Academy/payments';

/**
 * The ledger of who has paid for which Academy course.
 *
 * Money moves on PayPal or by check, invoice or cash; nothing here takes it. Staff record
 * that it arrived, and the learner's course opens. A mistake is corrected by reversing the
 * entry with a reason, never by deleting it, so the history stays whole. Held behind the same
 * capability as individual learner outcomes, and every read and change is audited by the
 * server.
 */

const card = 'bg-white rounded-3xl border border-zinc-200/70 p-6';
const label = 'text-[10px] font-black uppercase tracking-widest text-zinc-400';
const input = 'w-full px-4 py-3 rounded-2xl border border-zinc-300 text-sm focus:border-[#233DFF] focus:outline-none';
const primary = 'px-5 py-3 rounded-full bg-[#233DFF] text-white text-[11px] font-black uppercase tracking-wider disabled:opacity-50';

const METHODS: { value: AcademyPaymentRow['method']; label: string; help: string }[] = [
  { value: 'paypal', label: 'PayPal', help: 'Reference: the PayPal transaction id.' },
  { value: 'check', label: 'Check', help: 'Reference: the check number.' },
  { value: 'cash', label: 'Cash', help: 'Reference: who received it and when.' },
  { value: 'invoice', label: 'Invoice', help: 'Reference: the invoice number, paid by the learner or their employer.' },
  { value: 'waived', label: 'Waived', help: 'No payment. Reference: why, and who decided.' },
];

const courses = PATHWAYS.flatMap((p) => p.courses.map((c) => ({ id: c.id, title: c.title, pathway: p.title, price: c.price })));
const titleOf = (id: string) => courses.find((c) => c.id === id)?.title || id;

const AcademyPayments: React.FC = () => {
  const priced = useMemo(() => courses.filter((c) => isPaidCourse({ price: c.price })), []);
  const [rows, setRows] = useState<AcademyPaymentRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [courseId, setCourseId] = useState(priced[0]?.id || '');
  const [method, setMethod] = useState<AcademyPaymentRow['method']>('paypal');
  const [amount, setAmount] = useState(priced[0]?.price?.amountUsd ? String(priced[0].price!.amountUsd) : '');
  const [reference, setReference] = useState('');
  const [reversing, setReversing] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const load = () =>
    staffApi.payments()
      .then((r) => { setRows(r.rows); setErr(null); })
      .catch(() => setErr('The payments could not load. Your access may have changed, or the service is unreachable.'));
  useEffect(() => { void load(); }, []);

  const pick = (id: string) => {
    setCourseId(id);
    const c = courses.find((x) => x.id === id);
    if (method !== 'waived' && c?.price?.amountUsd) setAmount(String(c.price.amountUsd));
  };
  const pickMethod = (m: AcademyPaymentRow['method']) => {
    setMethod(m);
    if (m === 'waived') setAmount('0');
    else setAmount(courses.find((x) => x.id === courseId)?.price?.amountUsd?.toString() || '');
  };

  const record = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr(null); setDone(null);
    try {
      await staffApi.recordPayment({ email: email.trim().toLowerCase(), courseId, method, amountUsd: Number(amount), reference: reference.trim() });
      setDone(`Recorded. ${titleOf(courseId)} is now open for ${email.trim().toLowerCase()}.`);
      setEmail(''); setReference('');
      await load();
    } catch (ex: any) {
      const code = String(ex?.code || '');
      setErr(
        code === 'already_recorded' ? 'That learner already has a payment recorded for this course. Reverse it first if it was a mistake.'
        : code === 'valid_email_required' ? 'Enter the email address the learner signs in with.'
        : code === 'reference_required' ? 'A reference is required, so the entry can be traced.'
        : code === 'waiver_amount_must_be_zero' ? 'A waiver is for $0.'
        : 'That was not recorded. Check the fields and try again.',
      );
    } finally { setBusy(false); }
  };

  const reverse = async (row: AcademyPaymentRow) => {
    if (busy || !reason.trim()) return;
    setBusy(true); setErr(null); setDone(null);
    try {
      await staffApi.reversePayment({ email: row.email, courseId: row.courseId, reason: reason.trim() });
      setReversing(null); setReason('');
      setDone(`Reversed. ${titleOf(row.courseId)} is closed again for ${row.email}.`);
      await load();
    } catch {
      setErr('That was not reversed. Nothing was changed.');
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <div className={card}>
        <p className={label}>Record a payment</p>
        {priced.length === 0 ? (
          <p className="text-sm text-zinc-600 mt-3 leading-relaxed">
            No course has a price yet, so there is nothing to record. When a course is given a price in the
            catalogue it appears here, and its learners see a seat fee until a payment is recorded.
          </p>
        ) : (
          <form onSubmit={record} className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-[12px] font-semibold text-zinc-700">Learner email</span>
              <input className={input} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
            </label>
            <label className="block">
              <span className="text-[12px] font-semibold text-zinc-700">Course</span>
              <select className={input} value={courseId} onChange={(e) => pick(e.target.value)}>
                {priced.map((c) => <option key={c.id} value={c.id}>{c.title} (${c.price!.amountUsd})</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-[12px] font-semibold text-zinc-700">How it was paid</span>
              <select className={input} value={method} onChange={(e) => pickMethod(e.target.value as AcademyPaymentRow['method'])}>
                {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-[12px] font-semibold text-zinc-700">Amount in dollars</span>
              <input className={input} inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} disabled={method === 'waived'} />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-[12px] font-semibold text-zinc-700">Reference</span>
              <input className={input} required value={reference} onChange={(e) => setReference(e.target.value)} maxLength={200} />
              <span className="text-[12px] text-zinc-500">{METHODS.find((m) => m.value === method)?.help}</span>
            </label>
            <div className="sm:col-span-2">
              <button type="submit" disabled={busy} className={primary}>{busy ? 'Recording' : 'Record payment'}</button>
            </div>
          </form>
        )}
        {done && <p className="text-sm font-semibold text-emerald-700 mt-4" role="status">{done}</p>}
        {err && <p className="text-sm font-semibold text-[#FF6F91] mt-4" role="alert">{err}</p>}
      </div>

      <div className={card}>
        <p className={label}>Ledger</p>
        {!rows ? (
          <p className="text-sm text-zinc-500 mt-3">Loading</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-zinc-600 mt-3">Nothing has been recorded yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="text-zinc-500">
                  <th className="py-2 pr-4 font-semibold">Learner</th>
                  <th className="py-2 pr-4 font-semibold">Course</th>
                  <th className="py-2 pr-4 font-semibold">Paid</th>
                  <th className="py-2 pr-4 font-semibold">Recorded</th>
                  <th className="py-2 font-semibold"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const key = `${r.email}|${r.courseId}|${r.recordedAt}`;
                  return (
                    <tr key={key} className="border-t border-zinc-100 align-top">
                      <td className="py-3 pr-4">{r.email}</td>
                      <td className="py-3 pr-4">{titleOf(r.courseId)}</td>
                      <td className="py-3 pr-4">
                        {r.method === 'waived' ? 'Waived' : `$${r.amountUsd} by ${r.method}`}
                        <div className="text-zinc-500">{r.reference}</div>
                      </td>
                      <td className="py-3 pr-4">
                        {r.recordedAt.slice(0, 10)}
                        <div className="text-zinc-500">{r.recordedBy}</div>
                      </td>
                      <td className="py-3">
                        {r.reversedAt ? (
                          <span className="text-zinc-500">Reversed {r.reversedAt.slice(0, 10)}. {r.reversalReason}</span>
                        ) : reversing === key ? (
                          <div className="space-y-2 min-w-[220px]">
                            <input className={input} placeholder="Why is it being reversed" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} aria-label="Reason for reversal" />
                            <div className="flex gap-2">
                              <button onClick={() => reverse(r)} disabled={busy || !reason.trim()} className={primary}>Reverse</button>
                              <button onClick={() => { setReversing(null); setReason(''); }} className="px-4 py-3 rounded-full border border-zinc-300 text-[11px] font-black uppercase tracking-wider text-zinc-600">Cancel</button>
                            </div>
                          </div>
                        ) : (
                          <button onClick={() => { setReversing(key); setReason(''); }} className="text-[11px] font-black uppercase tracking-wider text-[#233DFF] py-2">Reverse</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default AcademyPayments;
