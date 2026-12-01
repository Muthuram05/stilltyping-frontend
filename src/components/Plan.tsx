import { useState, type FormEvent } from 'react';
import { track } from '../analytics';
import { api } from '../api';
import { Icon } from '../icons';
import type { Plan, RepliesWanted } from '../types';

/** "1 Jan": when the monthly count starts again. The server counts in India time. */
export function resetDay(plan: Plan): string {
  return new Date(plan.resets_at).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

const n = (value: number) => value.toLocaleString('en-IN');

/** One line for the banner above every tab, or null while there is nothing to say. */
export function planNotice(plan: Plan): { kind: 'warning' | 'error'; text: string } | null {
  if (plan.state === 'notice')
    return {
      kind: 'warning',
      text: `You’ve used ${n(plan.replies_used)} of ${n(plan.replies_limit)} replies this month. They reset on ${resetDay(plan)}.`,
    };
  if (plan.state === 'grace')
    return {
      kind: 'warning',
      text: `You’re past ${n(plan.replies_limit)} replies. Replies keep going until ${n(plan.replies_hard_limit)}, so nothing goes quiet tonight.`,
    };
  if (plan.state === 'stopped')
    return {
      kind: 'error',
      text: `This month’s replies are used up, so new comments aren’t being answered until ${resetDay(plan)}.`,
    };
  return null;
}

export function PlanMeter({ plan }: { plan: Plan }) {
  const { replies_used: used, replies_limit: limit, replies_hard_limit: hard } = plan;
  const fill = Math.min(100, (used / hard) * 100);
  const mark = (limit / hard) * 100;
  return (
    <section className="card meter" aria-labelledby="meter-title" data-state={plan.state}>
      <div className="card-head">
        <h2 id="meter-title">Replies this month</h2>
        <span className="muted small">Resets {resetDay(plan)}</span>
      </div>
      <p className="meter-num">
        <b>{n(used)}</b> <span>of {n(limit)}</span>
      </p>
      <div
        className="meter-bar"
        role="meter"
        aria-label="Replies used this month"
        aria-valuemin={0}
        aria-valuemax={hard}
        aria-valuenow={used}
      >
        <i style={{ width: `${fill}%` }} />
        <span className="meter-limit" style={{ left: `${mark}%` }} />
      </div>
      <p className="meter-foot small muted">
        Only delivered replies count.
        {plan.referral.bonus > 0 && <> Includes +{n(plan.referral.bonus)} from invites.</>} After{' '}
        {n(limit)}, replies keep going to {n(hard)} so a busy reel never goes silent.
      </p>
    </section>
  );
}

const CHOICES: { value: RepliesWanted; label: string }[] = [
  { value: '3000', label: '3,000' },
  { value: '5000', label: '5,000' },
  { value: '10000', label: '10,000' },
  { value: 'more', label: 'More' },
];

/** Asked once, only of someone who has reached the limit. No price, nothing to buy. */
export function NeedMore({ plan, onAnswered }: { plan: Plan; onAnswered: () => void }) {
  const [wanted, setWanted] = useState<RepliesWanted | null>(null);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (plan.state === 'ok' || plan.state === 'notice') return null;
  if (plan.asked_for_more && !sent) return null;

  if (sent) {
    return (
      <section className="card need" aria-label="Need more replies?">
        <p className="need-done">
          <Icon name="check" size={18} /> Thanks. We’ve noted it, and you’ll hear from us before
          anything changes.
        </p>
      </section>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!wanted) return;
    setError(null);
    try {
      await api.askForMore(wanted, note);
      track('asked_for_more', { replies_wanted: wanted });
      setSent(true);
      onAnswered();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form className="card need" onSubmit={submit} aria-label="Need more replies?">
      <h2>Need more replies?</h2>
      <p className="muted small">
        Tell us roughly how many a month would fit your shop. That’s all; there’s nothing to buy.
      </p>
      <div className="seg" role="radiogroup" aria-label="Replies a month">
        {CHOICES.map((c) => (
          <button
            key={c.value}
            type="button"
            role="radio"
            aria-checked={wanted === c.value}
            className={wanted === c.value ? 'on' : ''}
            onClick={() => setWanted(c.value)}
          >
            {c.label}
          </button>
        ))}
      </div>
      <label className="sr-only" htmlFor="need-note">
        Anything else (optional)
      </label>
      <input
        id="need-note"
        value={note}
        maxLength={500}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Anything else? (optional)"
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="btn btn-primary" type="submit" disabled={!wanted}>
        Send
      </button>
    </form>
  );
}

export function InviteCard({ plan }: { plan: Plan }) {
  const { referral } = plan;
  const [copied, setCopied] = useState(false);
  if (!referral.link) return null;
  const maxed = referral.bonus >= referral.bonus_max;

  async function copy() {
    try {
      await navigator.clipboard.writeText(referral.link!);
      setCopied(true);
      track('invite_link_copied');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the link is on screen to copy by hand
    }
  }

  return (
    <section className="card invite" aria-labelledby="invite-title">
      <div className="invite-ico">
        <Icon name="gift" size={20} />
      </div>
      <h2 id="invite-title">Invite a shop, both get +{n(referral.per_invite)}</h2>
      <p className="small muted">
        When a shop you invite sends its first real reply, you both get +{n(referral.per_invite)}{' '}
        replies a month, for as long as it stays connected. Up to +{n(referral.bonus_max)}.
      </p>
      <div className="invite-link">
        <input readOnly value={referral.link} aria-label="Your invite link" onFocus={(e) => e.target.select()} />
        <button className="btn btn-dark" type="button" onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} size={16} />
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <div className="invite-progress small">
        <span>
          {referral.invited} {referral.invited === 1 ? 'shop' : 'shops'} counting
        </span>
        <span>
          {maxed ? 'Maxed out: ' : ''}+{n(referral.bonus)} of +{n(referral.bonus_max)}
        </span>
      </div>
    </section>
  );
}
