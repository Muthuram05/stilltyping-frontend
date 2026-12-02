import { useId, useState, type FormEvent } from 'react';
import { api } from '../api';
import { Icon } from '../icons';
import type { Me, Safety } from '../types';

export const COOLDOWNS: { value: number; label: string }[] = [
  { value: 0, label: 'No wait (3 replies an hour at most)' },
  { value: 10, label: '10 minutes' },
  { value: 60, label: '1 hour' },
  { value: 1440, label: '1 day' },
  { value: 10080, label: '1 week' },
];

type Switch = 'hide_links' | 'hide_mention_spam' | 'hide_repeats' | 'hide_blocked_users';

const SWITCHES: { key: Switch; label: string; hint: string }[] = [
  { key: 'hide_links', label: 'Links and phone numbers', hint: '“check my bio bit.ly/…”, “WhatsApp +91 98…”' },
  { key: 'hide_mention_spam', label: 'Tagging 3 or more accounts', hint: '“@a @b @c look at this”' },
  { key: 'hide_repeats', label: 'The same comment again', hint: 'From the same person within a day' },
  { key: 'hide_blocked_users', label: 'Anything from the accounts you never answer', hint: 'The list under Replies' },
];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function moderationOn(s: Safety): boolean {
  return s.moderation_words.length > 0 || SWITCHES.some(({ key }) => s[key]);
}

/** One line: what spam control is doing now. */
export function safetySummary(me: Me): string {
  const s = me.safety;
  const wait = s.reply_cooldown_minutes;
  const parts = [
    wait ? `waits ${COOLDOWNS.find((c) => c.value === wait)?.label ?? `${wait} min`} per person` : 'max 3 replies an hour per person',
  ];
  if (s.blocked_words.length) parts.push(plural(s.blocked_words.length, 'blocked word'));
  if (s.blocked_users.length) parts.push(plural(s.blocked_users.length, 'blocked account'));
  if (moderationOn(s)) parts.push(s.moderation_action === 'delete' ? 'deletes spam comments' : 'hides spam comments');
  return parts.join(' · ');
}

/**
 * Spam control for the whole account.
 * Replies: how long to wait before answering the same person again, and words and
 * accounts never to answer ("Skipped" in Activity).
 * Comments: hide or delete spam comments on your posts as they arrive ("Hidden" or
 * "Deleted" in Activity, where a hidden one can be shown again).
 */
export default function SafetyCard({ me, onSaved, bare = false }: { me: Me; onSaved: (me: Me) => void; bare?: boolean }) {
  const id = useId();
  const s = me.safety;
  const [cooldown, setCooldown] = useState(s.reply_cooldown_minutes);
  const [words, setWords] = useState(s.blocked_words.join(', '));
  const [users, setUsers] = useState(s.blocked_users.map((u) => `@${u}`).join(', '));
  const [modWords, setModWords] = useState(s.moderation_words.join(', '));
  const [action, setAction] = useState(s.moderation_action);
  const [switches, setSwitches] = useState<Record<Switch, boolean>>({
    hide_links: s.hide_links,
    hide_mention_spam: s.hide_mention_spam,
    hide_repeats: s.hide_repeats,
    hide_blocked_users: s.hide_blocked_users,
  });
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
        moderation_words: modWords.split(','),
        moderation_action: action,
        ...switches,
      });
      setWords(fresh.safety.blocked_words.join(', '));
      setUsers(fresh.safety.blocked_users.map((u) => `@${u}`).join(', '));
      setModWords(fresh.safety.moderation_words.join(', '));
      onSaved(fresh);
      setState('saved');
    } catch (err) {
      setError((err as Error).message);
      setState('idle');
    }
  }

  const form = (
    <form className="safety" onSubmit={save} onChange={() => setState('idle')} aria-label="Spam control settings">
      <fieldset className="safety-group">
        <legend>Replies</legend>
        <div className="field">
          <label htmlFor={`${id}-cooldown`}>After answering someone, wait</label>
          <select id={`${id}-cooldown`} value={cooldown} onChange={(e) => setCooldown(Number(e.target.value))}>
            {COOLDOWNS.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
          <p className="muted small">before any automation answers them again.</p>
        </div>
        <div className="field">
          <label htmlFor={`${id}-words`}>Never answer messages with</label>
          <input id={`${id}-words`} value={words} onChange={(e) => setWords(e.target.value)} placeholder="free money, promo, dm me" />
        </div>
        <div className="field">
          <label htmlFor={`${id}-users`}>Never answer these accounts</label>
          <input id={`${id}-users`} value={users} onChange={(e) => setUsers(e.target.value)} placeholder="@spam.account, @bot_123" />
        </div>
      </fieldset>

      <fieldset className="safety-group">
        <legend>Comments on your posts</legend>
        <p className="muted small">
          Spam comments come off your posts as they arrive and never get a DM. Comments already there,
          and comments on ads, aren’t touched.
        </p>
        <div className="field">
          <label htmlFor={`${id}-mod`}>Remove comments with</label>
          <input id={`${id}-mod`} value={modWords} onChange={(e) => setModWords(e.target.value)} placeholder="scam, fake, ஃப்ரீ" />
          <p className="muted small">Matched like keywords, in all six languages.</p>
        </div>
        <div className="field" role="group" aria-labelledby={`${id}-also`}>
          <span className="label" id={`${id}-also`}>Also remove</span>
          <div className="mod-checks">
            {SWITCHES.map(({ key, label, hint }) => (
              <label key={key} className="mod-check">
                <input
                  type="checkbox"
                  checked={switches[key]}
                  onChange={(e) => setSwitches((v) => ({ ...v, [key]: e.target.checked }))}
                />
                <span>
                  {label}
                  <small className="muted">{hint}</small>
                </span>
              </label>
            ))}
          </div>
        </div>
        <div className="field" role="radiogroup" aria-labelledby={`${id}-how`}>
          <span className="label" id={`${id}-how`}>How</span>
          <div className="mod-how">
            <label className={action === 'hide' ? 'on' : ''}>
              <input type="radio" name={`${id}-action`} checked={action === 'hide'} onChange={() => setAction('hide')} />
              <span>
                <b>Hide</b>
                <small className="muted">Only they still see it. Undo any time in Activity.</small>
              </span>
            </label>
            <label className={action === 'delete' ? 'on' : ''}>
              <input type="radio" name={`${id}-action`} checked={action === 'delete'} onChange={() => setAction('delete')} />
              <span>
                <b>Delete</b>
                <small className="muted">Gone for everyone. Can’t be undone.</small>
              </span>
            </label>
          </div>
        </div>
      </fieldset>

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
        <h2 id={`${id}-title`}>Spam control</h2>
        <Icon name="shield" size={18} />
      </div>
      <p className="small muted">
        For every automation. Held-back replies show in Activity as <b>Skipped</b>, removed comments as{' '}
        <b>Hidden</b> or <b>Deleted</b>. Each automation can also send its DM once per person (its Reply step).
      </p>
      {form}
    </section>
  );
}
