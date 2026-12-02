import type { AppliesTo, Rule, RuleInput } from '../types';
import { api } from '../api';
import { Icon, type IconName } from '../icons';
import { CATCH_LABEL, collisions, filterTakes, isFilter } from '../matcher';

interface Props {
  rules: Rule[];
  /** Every automation, not only this group: an overlap can cross groups. */
  allRules?: Rule[];
  /** The automation open in the editor, highlighted in the list. */
  selectedId?: string | null;
  /** Shown when this group has nothing in it. */
  emptyText?: string;
  onEdit: (rule: Rule) => void;
  onChanged: () => void | Promise<void>;
  onError: (message: string) => void;
}

const SOURCE_NOUN: Record<AppliesTo, string> = {
  comments: 'Comment',
  dms: 'DM',
  both: 'Comment or DM',
  story_replies: 'Story reply',
  story_mentions: 'Story mention',
};

const WHERE: Record<AppliesTo, { icon: IconName; text: string }> = {
  comments: { icon: 'sparkle', text: 'All reels & posts' },
  dms: { icon: 'message', text: 'Your inbox' },
  both: { icon: 'zap', text: 'Comments & DMs' },
  story_replies: { icon: 'camera', text: 'Replies to your stories' },
  story_mentions: { icon: 'camera', text: 'Mentions in stories' },
};

function trigger(rule: Rule) {
  if (isFilter(rule)) {
    return (
      <span>
        Catches{' '}
        {rule.keywords.map((k) => <span key={k} className="chip">{k}</span>)}
        {rule.catches.map((c) => <span key={c} className="chip chip-soft">{CATCH_LABEL[c]}</span>)}
      </span>
    );
  }
  const noun = SOURCE_NOUN[rule.applies_to ?? 'comments'];
  if (rule.applies_to === 'story_mentions') return <span>Every story mention</span>;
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

/** A saved automation as the form sends it, to change one thing from the list. */
function asInput(rule: Rule): RuleInput {
  return {
    name: rule.name,
    media_id: rule.media_id,
    media_label: rule.media_label,
    media_thumbnail_url: rule.media_thumbnail_url,
    match_type: rule.match_type,
    applies_to: rule.applies_to,
    keywords: rule.keywords.join(', '),
    dm_message: rule.dm_message,
    public_reply: rule.public_reply ?? '',
    once_per_person: rule.once_per_person,
    action: rule.action,
    catches: rule.catches,
  };
}

/** Compact cards. Click one to open it; pause, hide/delete and delete work from here. */
export default function RuleList({ rules, allRules, selectedId, emptyText, onEdit, onChanged, onError }: Props) {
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

  const everyone = allRules ?? rules;

  return (
    <ul className="rules">
      {rules.map((rule) => {
        const filter = isFilter(rule);
        const where = WHERE[rule.applies_to ?? 'comments'];
        const title = rule.name || rule.keywords[0] || 'Untitled automation';
        // Another switched-on automation gets some of what this one is for
        const beaten = rule.enabled ? collisions(rule, everyone).filter((c) => c.loses) : [];
        const removed = rule.enabled && !filter ? filterTakes(rule, everyone) : [];
        const count = filter
          ? `${rule.sent_count} ${rule.action === 'delete' ? 'deleted' : 'hidden'}`
          : `${rule.sent_count} ${rule.sent_count === 1 ? 'DM' : 'DMs'} sent`;
        return (
          <li
            key={rule.id}
            className={`rule ${filter ? 'rule-filter' : ''} ${rule.enabled ? '' : 'rule-paused'} ${selectedId === rule.id ? 'rule-selected' : ''}`}
            aria-label={title}
          >
            <button type="button" className="rule-open" onClick={() => onEdit(rule)} aria-label={`Open ${title}`}>
              <span className="rule-media">
                {rule.media_thumbnail_url ? (
                  <img src={rule.media_thumbnail_url} alt="" />
                ) : (
                  <Icon name={filter ? 'shield' : rule.media_id ? 'video' : where.icon} size={16} />
                )}
              </span>
              <span className="rule-body">
                <span className="rule-title">
                  {title}
                  {!rule.enabled && <span className="tag">Paused</span>}
                  {rule.public_reply && <span className="tag" title={rule.public_reply}>+ public reply</span>}
                  {(beaten.length > 0 || removed.length > 0) && (
                    <span
                      className="tag tag-warn"
                      title={[
                        ...beaten.map((c) => `${c.other.name} gets “${c.example || 'anything'}” first`),
                        ...removed.map((r) => `${r.filter.name} removes “${r.example}” first`),
                      ].join('\n')}
                    >
                      Overlaps
                    </span>
                  )}
                </span>
                <span className="muted small">
                  {rule.media_id ? (rule.media_label ?? 'One reel') : filter ? 'All reels & posts' : where.text} · {count}
                  {!filter && rule.once_per_person ? ' · once per person' : ''}
                </span>
                <span className="small rule-trigger">{trigger(rule)}</span>
                {!filter && <span className="rule-dm">{rule.dm_message}</span>}
              </span>
              <Icon name="chevronRight" size={16} />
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
              {filter && (
                <div className="seg seg-sm" role="radiogroup" aria-label={`What ${title} does`}>
                  {(['hide', 'delete'] as const).map((a) => (
                    <button
                      key={a}
                      type="button"
                      role="radio"
                      aria-checked={rule.action === a}
                      className={rule.action === a ? 'on' : ''}
                      onClick={() => rule.action !== a && run(() => api.updateRule(rule.id, { ...asInput(rule), action: a }))}
                    >
                      {a === 'hide' ? 'Hide' : 'Delete'}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                className="icon-btn"
                aria-label={`Delete ${title}`}
                title="Delete"
                onClick={() => {
                  if (window.confirm(`Delete "${title}"?`)) run(() => api.deleteRule(rule.id));
                }}
              >
                <Icon name="trash" size={16} />
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
