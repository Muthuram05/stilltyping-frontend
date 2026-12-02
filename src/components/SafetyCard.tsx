import { useId, useState, type FormEvent } from 'react';
import { api } from '../api';
import { Icon } from '../icons';
import type { Me } from '../types';

export const COOLDOWNS: { value: number; label: string }[] = [
  { value: 0, label: 'No wait (3 replies an hour at most)' },
  { value: 10, label: '10 minutes' },
  { value: 60, label: '1 hour' },
  { value: 1440, label: '1 day' },
  { value: 10080, label: '1 week' },
];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One line: what the reply limits are doing now. */
export function safetySummary(me: Me): string {
  const s = me.safety;
  const wait = s.reply_cooldown_minutes;
  const parts = [
    wait ? `waits ${COOLDOWNS.find((c) => c.value === wait)?.label ?? `${wait} min`} per person` : 'max 3 replies an hour per person',
  ];
  if (s.blocked_words.length) parts.push(plural(s.blocked_words.length, 'blocked word'));
  if (s.blocked_users.length) parts.push(plural(s.blocked_users.length, 'blocked account'));
  return parts.join(' · ');
}

/**
 * Reply limits for every auto-reply on the account: how long to wait before answering
 * the same person again, and words and accounts never to answer ("Skipped" in Activity).
 * Removing spam comments is a job for spam filter automations.
 */
export default function SafetyCard({ me, onSaved, bare = false }: { me: Me; onSaved: (me: Me) => void; bare?: boolean }) {
  const id = useId();
  const s = me.safety;
  const [cooldown, setCooldown] = useState(s.reply_cooldown_minutes);
  const [words, setWords] = useState(s.blocked_words.join(', '));
  const [users, setUsers] = useState(s.blocked_users.map((u) => `@${u}`).join(', '));
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    setState('saving');
    setError(null);
    try {
      const fresh = await api.updateSafety({
        reply_cooldown_minutes: cooldown,
        blocked_words: words.split(','),
        blocked_users: users.split(','),
      });
      setWords(fresh.safety.blocked_words.join(', '));
      setUsers(fresh.safety.blocked_users.map((u) => `@${u}`).join(', '));
      onSaved(fresh);
      setState('saved');
    } catch (err) {
      setError((err as Error).message);
      setState('idle');
    }
  }

  const form = (
    <form className="safety" onSubmit={save} onChange={() => setState('idle')} aria-label="Reply limits settings">
      <div className="field">
        <label htmlFor={`${id}-cooldown`}>After answering someone, wait</label>
        <select id={`${id}-cooldown`} value={cooldown} onChange={(e) => setCooldown(Number(e.target.value))}>
          {COOLDOWNS.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </select>
        <p className="muted small">before any auto-reply answers them again.</p>
      </div>
      <div className="field">
        <label htmlFor={`${id}-words`}>Never answer messages with</label>
        <input id={`${id}-words`} value={words} onChange={(e) => setWords(e.target.value)} placeholder="free money, promo, dm me" />
      </div>
      <div className="field">
        <label htmlFor={`${id}-users`}>Never answer these accounts</label>
        <input id={`${id}-users`} value={users} onChange={(e) => setUsers(e.target.value)} placeholder="@spam.account, @bot_123" />
        <p className="muted small">A spam filter can also remove their comments.</p>
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn btn-primary btn-sm" type="submit" disabled={state === 'saving'}>
          {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : 'Save'}
        </button>
      </div>
    </form>
  );
  if (bare) return form;
  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <div className="card-head">
        <h2 id={`${id}-title`}>Reply limits</h2>
        <Icon name="shield" size={18} />
      </div>
      <p className="small muted">
        For every auto-reply. Held-back replies show in Activity as <b>Skipped</b>, with the reason. Each
        auto-reply can also send its DM once per person (its Reply step).
      </p>
      {form}
    </section>
  );
}
