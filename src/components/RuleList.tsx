import type { Rule } from '../types';
import { api } from '../api';
import { Icon } from '../icons';

interface Props {
  rules: Rule[];
  /** The automation open in the editor, highlighted in the list. */
  selectedId?: string | null;
  /** Shown when this group has nothing in it. */
  emptyText?: string;
  onEdit: (rule: Rule) => void;
  onChanged: () => void | Promise<void>;
  onError: (message: string) => void;
}

const SOURCE_NOUN = { comments: 'Comment', dms: 'DM', both: 'Comment or DM' } as const;

function trigger(rule: Rule) {
  const noun = SOURCE_NOUN[rule.applies_to ?? 'comments'];
  if (rule.match_type === 'any') return <span>Any {noun.toLowerCase()}</span>;
  return (
    <span>
      {noun} {rule.match_type === 'exact' ? 'is exactly ' : 'contains '}
      {rule.keywords.map((k) => (
        <span key={k} className="chip">
          {k}
        </span>
      ))}
    </span>
  );
}

/** Compact cards: everything about an automation, and every action, without opening it. */
export default function RuleList({ rules, selectedId, emptyText, onEdit, onChanged, onError }: Props) {
  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      await onChanged();
    } catch (err) {
      onError((err as Error).message);
    }
  }

  if (rules.length === 0) {
    return (
      <p className="empty">
        {emptyText ?? (
          <>No automations yet. Create your first one, for example keyword <strong>link</strong> → DM your link.</>
        )}
      </p>
    );
  }

  return (
    <ul className="rules">
      {rules.map((rule) => (
        <li
          key={rule.id}
          className={`rule ${rule.enabled ? '' : 'rule-paused'} ${selectedId === rule.id ? 'rule-selected' : ''}`}
          aria-label={rule.name || rule.keywords[0] || 'Untitled automation'}
        >
          <button type="button" className="rule-open" onClick={() => onEdit(rule)} aria-label={`Open ${rule.name}`}>
            <span className="rule-media">
              {rule.media_thumbnail_url ? (
                <img src={rule.media_thumbnail_url} alt="" />
              ) : (
                <Icon name={rule.applies_to === 'dms' ? 'message' : rule.media_id ? 'video' : 'sparkle'} size={16} />
              )}
            </span>
            <span className="rule-body">
              <span className="rule-title">
                {rule.name || rule.keywords[0] || 'Untitled automation'}
                {!rule.enabled && <span className="tag">Paused</span>}
                {rule.public_reply && <span className="tag" title={rule.public_reply}>+ public reply</span>}
              </span>
              <span className="muted small">
                {rule.applies_to === 'dms'
                  ? 'Your inbox'
                  : rule.media_id
                    ? (rule.media_label ?? 'One reel')
                    : 'All reels & posts'}{' '}
                · {rule.sent_count} {rule.sent_count === 1 ? 'DM' : 'DMs'} sent
              </span>
              <span className="small rule-trigger">{trigger(rule)}</span>
              <span className="rule-dm">{rule.dm_message}</span>
            </span>
          </button>
          <div className="rule-actions">
            <button
              type="button"
              className={`switch ${rule.enabled ? 'on' : ''}`}
              aria-pressed={rule.enabled}
              onClick={() => run(() => api.setRuleEnabled(rule.id, !rule.enabled))}
            >
              {rule.enabled ? 'Pause' : 'Resume'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onEdit(rule)}>
              Edit
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Delete"
              title="Delete"
              onClick={() => {
                if (window.confirm(`Delete "${rule.name}"?`)) run(() => api.deleteRule(rule.id));
              }}
            >
              <Icon name="trash" size={16} />
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
