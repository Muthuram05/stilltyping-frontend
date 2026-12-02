import { useCallback, useEffect, useRef, useState } from 'react';
import { track } from '../analytics';
import { api } from '../api';
import { daysUntil, timeAgo } from '../format';
import { Icon, type IconName } from '../icons';
import { runFirstRunTour } from '../tour';
import type { Activity, AppliesTo, Me, Media, Rule, User } from '../types';
import SafetyCard, { safetySummary } from './SafetyCard';
import ActivityLog, { STATUS } from './ActivityLog';
import { Wordmark } from './AuthShell';
import { InviteCard, NeedMore, PlanMeter, planNotice, resetDay } from './Plan';
import FilterForm from './FilterForm';
import RuleForm from './RuleForm';
import RuleList from './RuleList';
import { isFilter } from '../matcher';

/** The account chip in the header: one tap opens a menu whose only job is logging out. */
function ProfileMenu({ me, email, onLogout }: { me: Me; email: string; onLogout: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div className="me-wrap" ref={box}>
      <button
        className="me-chip"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Account: @${me.username}`}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {me.profile_picture_url ? (
          <img className="avatar" src={me.profile_picture_url} alt="" />
        ) : (
          <span className="avatar avatar-fallback">{me.username.slice(0, 1).toUpperCase()}</span>
        )}
        <span className="username">@{me.username}</span>
      </button>
      {open && (
        <div className="me-menu" role="menu" aria-label="Account">
          <p className="me-menu-who">{email}</p>
          <button type="button" role="menuitem" onClick={() => void onLogout()}>
            <Icon name="logout" size={17} />
            Log out
          </button>
        </div>
      )}
    </div>
  );
}

/* Automations come in two kinds, and the page has a tab for each: auto-replies, which
   answer people, and spam filters, which hide or delete comments before any auto-reply
   sees them. Auto-replies are grouped by where they listen. Switching tabs never touches
   the automation being written. */
type Kind = 'replies' | 'filters';
const KINDS: { id: Kind; label: string; icon: IconName }[] = [
  { id: 'replies', label: 'Auto-replies', icon: 'message' },
  { id: 'filters', label: 'Spam filters', icon: 'shield' },
];
const REPLY_GROUPS: { title: string; has: (a: AppliesTo) => boolean }[] = [
  { title: 'On comments', has: (a) => a === 'comments' },
  { title: 'In DMs', has: (a) => a === 'dms' },
  { title: 'On comments and DMs', has: (a) => a === 'both' },
  { title: 'On stories', has: (a) => a === 'story_replies' || a === 'story_mentions' },
];
const kindOf = (r: Rule): Kind => (isFilter(r) ? 'filters' : 'replies');

/* The dashboard is four tabs, one job each, the way an app on a phone is laid out:
   Home (how tonight is going), Automations, Activity and Account. Trying an automation
   out happens inside the editor, next to what it tries. On a phone the
   tabs sit at the bottom, under the thumb; on a laptop, in the header. The tab is in the
   address (#automations), so Back and a refresh keep your place. */

type Tab = 'home' | 'automations' | 'activity' | 'account';

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'automations', label: 'Automations', icon: 'zap' },
  { id: 'activity', label: 'Activity', icon: 'list' },
  { id: 'account', label: 'Account', icon: 'user' },
];

function tabFromHash(): Tab {
  const id = window.location.hash.slice(1);
  return TABS.some((t) => t.id === id) ? (id as Tab) : 'home';
}

function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 5) return 'Still up';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

interface Props {
  user: User;
  me: Me;
  onMeChange: (me: Me) => void;
  onLogout: () => Promise<void>;
  onDisconnected: () => void;
  onDeleted: () => void;
}

export default function Dashboard({ user, me, onMeChange, onLogout, onDisconnected, onDeleted }: Props) {
  const [tab, setTabState] = useState<Tab>(tabFromHash);
  const [rules, setRules] = useState<Rule[]>([]);
  const [rulesLoaded, setRulesLoaded] = useState(false);
  const [media, setMedia] = useState<Media[]>([]);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaLoading, setMediaLoading] = useState(true);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [composing, setComposing] = useState(false);
  const [editing, setEditing] = useState<Rule | null>(null);
  // Which kind the list shows (and a new automation is); and a counter that starts a fresh
  // new-automation form
  const [kind, setKind] = useState<Kind>('replies');
  // What the editor holds; separate from the tab, so looking at the other kind keeps a draft
  const [formKind, setFormKind] = useState<Kind>('replies');
  const [draft, setDraft] = useState(0);
  // Whether the editor holds unsaved work. A ref, because only the guards below read it.
  const unsaved = useRef(false);
  const onDirtyChange = useCallback((dirty: boolean) => {
    unsaved.current = dirty;
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [resubscribing, setResubscribing] = useState(false);
  const [firstRun, setFirstRun] = useState(false);

  const setTab = useCallback((next: Tab) => {
    setTabState(next);
    if (window.location.hash.slice(1) !== next) window.history.pushState(null, '', `#${next}`);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const sync = () => setTabState(tabFromHash());
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);

  const refreshMe = useCallback(async () => onMeChange(await api.me()), [onMeChange]);

  const loadRules = useCallback(async () => {
    const fresh = await api.rules();
    setRules(fresh);
    setRulesLoaded(true);
    return fresh;
  }, []);

  const refreshActivity = useCallback(async () => {
    const [items, fresh] = await Promise.all([api.activity(), api.me(), loadRules()]);
    setActivity(items);
    onMeChange(fresh);
  }, [loadRules, onMeChange]);

  useEffect(() => {
    loadRules()
      .then((fresh) => {
        // Someone with nothing set up yet starts on the form, with the walkthrough
        if (fresh.length === 0) {
          setTab('automations');
          setComposing(true);
          setFirstRun(true);
        }
      })
      .catch((e) => setError(e.message));
    api.activity().then(setActivity).catch((e) => setError(e.message));
    api
      .media()
      .then(setMedia)
      .catch((e) => setMediaError(e.message))
      .finally(() => setMediaLoading(false));
  }, [loadRules, setTab]);

  useEffect(() => {
    if (firstRun && tab === 'automations' && composing) void runFirstRunTour();
  }, [firstRun, tab, composing]);

  async function resubscribe() {
    setResubscribing(true);
    try {
      onMeChange(await api.resubscribe());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setResubscribing(false);
    }
  }

  /** Before throwing away what's in the editor, ask, if there's anything to lose. */
  function okToDiscard(): boolean {
    if (!unsaved.current) return true;
    if (!window.confirm('Discard the automation you’re writing? Your changes will be lost.')) return false;
    unsaved.current = false;
    return true;
  }

  function startNew(next: Kind = kind) {
    if (!okToDiscard()) return;
    setEditing(null);
    setKind(next);
    setFormKind(next);
    setDraft((n) => n + 1);
    setComposing(true);
    setTab('automations');
  }

  function openRule(rule: Rule) {
    if (rule.id === editing?.id) return;
    if (!okToDiscard()) return;
    setEditing(rule);
    setFormKind(kindOf(rule));
    setComposing(true);
  }

  async function onRulesChanged() {
    await loadRules();
    await refreshMe().catch(() => {});
  }

  async function onEditorSaved(saved: Rule) {
    unsaved.current = false;
    setEditing(null);
    setComposing(false);
    setFirstRun(false);
    setKind(kindOf(saved));
    setFormKind(kindOf(saved));
    setDraft((n) => n + 1);
    await onRulesChanged();
  }

  function onEditorCancel() {
    unsaved.current = false;
    setEditing(null);
    setComposing(false);
    setDraft((n) => n + 1);
  }

  function closeEditor() {
    if (!okToDiscard()) return;
    setComposing(false);
    setEditing(null);
    setDraft((n) => n + 1);
  }

  // Closing the tab or reloading with unsaved work: the browser asks first
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (unsaved.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const daysLeft = daysUntil(me.token_expires_at);
  const notice = planNotice(me.plan);
  const active = rules.filter((r) => r.enabled).length;
  const answering = me.webhook_subscribed && !me.token_invalid && me.plan.state !== 'stopped' && active > 0;
  const firstName = (user.name ?? '').split(' ')[0] || me.username;

  return (
    <div className="app">
      <a className="skip" href="#panel">
        Skip to content
      </a>
      <header className="topbar">
        <Wordmark />
        <nav className="tabs" aria-label="Sections">
          {TABS.map((t) => (
            <a
              key={t.id}
              href={`#${t.id}`}
              className={tab === t.id ? 'on' : ''}
              aria-current={tab === t.id ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                if (t.id === 'automations' && tab === 'automations' && (composing || editing)) {
                  closeEditor();
                }
                setTab(t.id);
              }}
            >
              <Icon name={t.icon} size={19} />
              <span>{t.label}</span>
            </a>
          ))}
        </nav>
        <ProfileMenu me={me} email={user.email} onLogout={onLogout} />
      </header>

      <div className="banners">
        {/* A rejected token cannot be repaired from here, and re-enabling would send the
            same dead token again — so that banner is replaced rather than shown alongside. */}
        {me.token_invalid ? (
          <div className="banner banner-error" role="alert">
            <span>
              Instagram has stopped accepting this connection, so nothing is being answered.
              Connect again to start it up.
            </span>
            <a className="btn btn-sm btn-primary" href="/auth/instagram">
              Reconnect
            </a>
          </div>
        ) : (
          !me.webhook_subscribed && (
            <div className="banner banner-warning" role="alert">
              <span>
                Comment and DM events aren't enabled for your account yet, so nothing will be
                answered.
                {me.webhook_error && <span className="muted"> ({me.webhook_error})</span>}
              </span>
              <button className="btn btn-sm btn-primary" onClick={resubscribe} disabled={resubscribing}>
                {resubscribing ? 'Enabling…' : 'Enable now'}
              </button>
            </div>
          )
        )}
        {daysLeft <= 7 && (
          <div className="banner banner-warning" role="alert">
            <span>
              {daysLeft < 0
                ? 'Your Instagram connection has expired. Connect again to keep replying.'
                : `Your Instagram connection expires in ${daysLeft} day(s). Connect again to renew it.`}
            </span>
            <a className="btn btn-sm btn-primary" href="/auth/instagram">
              Reconnect
            </a>
          </div>
        )}
        {notice && (
          <div className={`banner banner-${notice.kind}`} role="status">
            <span>{notice.text}</span>
          </div>
        )}
        {error && (
          <div className="banner banner-error" role="alert">
            <span>{error}</span>
            <button className="banner-close" aria-label="Dismiss" onClick={() => setError(null)}>
              ×
            </button>
          </div>
        )}
      </div>

      <main id="panel" className="panel-area" aria-label={TABS.find((t) => t.id === tab)!.label}>
        {tab === 'home' && (
          <>
            <section className="hello">
              <div>
                <p className="eyebrow">{greeting()}, {firstName}</p>
                <h1>
                  {answering ? (
                    <>
                      <span className="dot dot-ok" aria-hidden="true" />@{me.username} is answering.
                    </>
                  ) : (
                    <>
                      <span className="dot dot-off" aria-hidden="true" />@{me.username} isn’t answering yet.
                    </>
                  )}
                </h1>
                <p className="muted">
                  {active} of {me.plan.automations_limit} automations on ·{' '}
                  {me.plan.replies_used.toLocaleString('en-IN')} replies this month
                </p>
              </div>
              <div className="quick">
                <button className="btn btn-primary" onClick={() => startNew('replies')}>
                  <Icon name="plus" size={18} />
                  New automation
                </button>
                <button className="btn btn-ghost" onClick={() => setTab('activity')}>
                  <Icon name="list" size={18} />
                  See activity
                </button>
              </div>
            </section>

            <div className="home-grid">
              <div className="stack">
                <PlanMeter plan={me.plan} />
                <NeedMore plan={me.plan} onAnswered={() => void refreshMe().catch(() => {})} />
                <section className="card" aria-label="Stats">
                  <div className="stats">
                    <Stat label="Sent, last 7 days" value={me.stats.sent_7d} />
                    <Stat label="Failed, last 7 days" value={me.stats.failed_7d} tone={me.stats.failed_7d ? 'bad' : undefined} />
                    <Stat label="Sent, all time" value={me.stats.total_sent} />
                    <Stat label="Automations on" value={active} of={me.plan.automations_limit} />
                  </div>
                </section>
              </div>
              <div className="stack">
                <section className="card" aria-labelledby="recent-title">
                  <div className="card-head">
                    <h2 id="recent-title">Latest replies</h2>
                    <button className="link" onClick={() => setTab('activity')}>
                      See all <Icon name="chevronRight" size={15} />
                    </button>
                  </div>
                  {activity.length === 0 ? (
                    <p className="empty">Nothing yet. Replies show up here the moment they go out.</p>
                  ) : (
                    <ul className="mini-log">
                      {activity.slice(0, 4).map((a) => (
                        <li key={a.id}>
                          <span className={`pill pill-${a.status}`}>{STATUS[a.status]}</span>
                          <span className="mini-text">
                            <b>@{a.username ?? 'unknown'}</b> “{a.comment_text}”
                          </span>
                          <time className="muted small" dateTime={a.created_at}>
                            {timeAgo(a.created_at)}
                          </time>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <InviteCard plan={me.plan} />
              </div>
            </div>
          </>
        )}

        {/* Always mounted, only hidden: a half-written automation survives a look at Home
            or Activity. On a laptop the list and the editor sit side by side, so creating,
            editing, pausing and deleting never leave the screen. On a phone the editor
            opens over the list. */}
        <div hidden={tab !== 'automations'} className={`auto ${composing || editing ? 'auto-editing' : ''}`}>
          <div className="auto-head">
            <div>
              <h1>Automations</h1>
              <p className="muted small">
                {active} of {me.plan.automations_limit} switched on. Paused ones don’t count.
              </p>
            </div>
            <div className="groups" role="tablist" aria-label="Kind of automation">
              {KINDS.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  role="tab"
                  aria-selected={kind === k.id}
                  className={kind === k.id ? 'on' : ''}
                  onClick={() => setKind(k.id)}
                >
                  <Icon name={k.icon} size={16} />
                  {k.label}
                  <span className="count">{rules.filter((r) => kindOf(r) === k.id).length}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="auto-body">
            <section className="auto-list" aria-label="Your automations">
              <div className="auto-list-head">
                <p className="muted small">
                  {kind === 'replies'
                    ? 'Answer comments, DMs and stories with a DM.'
                    : 'Hide or delete spam comments before any auto-reply sees them. A filter on one reel goes first there.'}
                </p>
                <button className="btn btn-primary btn-sm" onClick={() => startNew()}>
                  <Icon name="plus" size={16} />
                  {kind === 'replies' ? 'New auto-reply' : 'New spam filter'}
                </button>
              </div>
              {rulesLoaded && kind === 'filters' && (
                <RuleList
                  rules={rules.filter(isFilter)}
                  allRules={rules}
                  selectedId={editing?.id ?? null}
                  emptyText="No spam filters yet. One can hide comments with links, tag spam or words you choose, on every reel or just one."
                  onEdit={openRule}
                  onChanged={onRulesChanged}
                  onError={setError}
                />
              )}
              {rulesLoaded && kind === 'replies' && (() => {
                const replies = rules.filter((r) => !isFilter(r));
                if (replies.length === 0) {
                  return (
                    <p className="empty">
                      No auto-replies yet. Make one: pick where it listens, add a keyword like <strong>price</strong>, write the DM.
                    </p>
                  );
                }
                return REPLY_GROUPS.map((g) => {
                  const items = replies.filter((r) => g.has(r.applies_to ?? 'comments'));
                  if (items.length === 0) return null;
                  return (
                    <section key={g.title} className="rule-group" aria-label={g.title}>
                      <h3 className="rule-group-title">
                        {g.title} <span className="count">{items.length}</span>
                      </h3>
                      <RuleList
                        rules={items}
                        allRules={rules}
                        selectedId={editing?.id ?? null}
                        onEdit={openRule}
                        onChanged={onRulesChanged}
                        onError={setError}
                      />
                    </section>
                  );
                });
              })()}
              {kind === 'replies' && (
                <details className="spam-panel">
                  <summary>
                    <Icon name="shield" size={16} />
                    <span>
                      <b>Reply limits</b>
                      <small className="muted">{safetySummary(me)}</small>
                    </span>
                    <Icon name="chevronRight" size={15} />
                  </summary>
                  <p className="small muted">
                    For every auto-reply. Held-back replies show in Activity as <b>Skipped</b>.
                  </p>
                  <SafetyCard me={me} onSaved={onMeChange} bare />
                </details>
              )}
            </section>

            <section className="card auto-editor">
              <button className="link back auto-back" onClick={closeEditor}>
                <Icon name="chevronLeft" size={16} /> All automations
              </button>
              {formKind === 'filters' ? (
                <FilterForm
                  key={editing?.id ?? `new-filter-${draft}`}
                  media={media}
                  mediaLoading={mediaLoading}
                  mediaError={mediaError}
                  editing={editing}
                  rules={rules}
                  onDirtyChange={onDirtyChange}
                  onSaved={onEditorSaved}
                  onCancel={onEditorCancel}
                />
              ) : (
              <RuleForm
                key={editing?.id ?? `new-${draft}`}
                media={media}
                mediaLoading={mediaLoading}
                mediaError={mediaError}
                editing={editing}
                rules={rules}
                safety={me.safety}
                profile={{ username: me.username, picture: me.profile_picture_url }}
                onDirtyChange={onDirtyChange}
                onSaved={onEditorSaved}
                onCancel={onEditorCancel}
              />
              )}
            </section>
          </div>
        </div>

        {tab === 'activity' && (
          <>
            <div className="tab-head">
              <div>
                <h1>Activity</h1>
                <p className="muted">Every reply sent, and every one that failed. Refreshes every 30 seconds.</p>
              </div>
            </div>
            <section className="card">
              <ActivityLog items={activity} onRefresh={refreshActivity} />
            </section>
          </>
        )}

        {tab === 'account' && (
          <AccountTab
            user={user}
            me={me}
            active={active}
            onLogout={onLogout}
            onDisconnected={onDisconnected}
            onDeleted={onDeleted}
            onError={setError}
          />
        )}
      </main>

      <footer className="footer">
        <a href="/privacy">Privacy policy</a>
        <a href="/terms">Terms of service</a>
        <a href="https://stilltyping.in/support">Support</a>
      </footer>
    </div>
  );
}

function AccountTab({
  user,
  me,
  active,
  onLogout,
  onDisconnected,
  onDeleted,
  onError,
}: {
  user: User;
  me: Me;
  active: number;
  onLogout: () => Promise<void>;
  onDisconnected: () => void;
  onDeleted: () => void;
  onError: (message: string) => void;
}) {
  async function disconnect() {
    const ok = window.confirm(
      `Disconnect @${me.username}? Replies stop immediately, and its automations and activity are deleted. You stay signed in.`,
    );
    if (!ok) return;
    try {
      await api.disconnectInstagram();
      track('instagram_disconnected');
      onDisconnected();
    } catch (e) {
      onError((e as Error).message);
    }
  }

  async function deleteAccount() {
    const ok = window.confirm(
      'Delete your account and all automations? Auto-DMs stop immediately. This cannot be undone.',
    );
    if (!ok) return;
    try {
      await api.deleteAccount();
      onDeleted();
    } catch (e) {
      onError((e as Error).message);
    }
  }

  const status = me.token_invalid
    ? { cls: 'pill-failed', text: 'Needs reconnecting' }
    : me.webhook_subscribed
      ? { cls: 'pill-sent', text: 'Connected' }
      : { cls: 'pill-warn', text: 'Events off' };

  return (
    <>
      <div className="tab-head">
        <div>
          <h1>Account</h1>
          <p className="muted">Your sign-in, your Instagram connection and your plan.</p>
        </div>
      </div>
      <div className="two-col">
        <div className="stack">
          <section className="card" aria-labelledby="ig-title">
            <h2 id="ig-title">Instagram</h2>
            <div className="acct-row">
              {me.profile_picture_url ? (
                <img className="avatar avatar-lg" src={me.profile_picture_url} alt="" />
              ) : (
                <span className="avatar avatar-lg avatar-fallback">{me.username.slice(0, 1).toUpperCase()}</span>
              )}
              <div className="acct-id">
                <b>@{me.username}</b>
                {me.name && <span className="muted small">{me.name}</span>}
              </div>
              <span className={`pill ${status.cls}`}>{status.text}</span>
            </div>
            <div className="actions">
              <a className="btn btn-ghost btn-sm" href="/auth/instagram">
                <Icon name="refresh" size={15} />
                Reconnect
              </a>
              <button className="btn btn-danger btn-sm" onClick={disconnect}>
                Disconnect
              </button>
            </div>
          </section>

          <section className="card" aria-labelledby="signin-title">
            <h2 id="signin-title">Sign-in</h2>
            <div className="acct-row">
              {user.picture_url ? (
                <img className="avatar avatar-lg" src={user.picture_url} alt="" referrerPolicy="no-referrer" />
              ) : (
                <span className="avatar avatar-lg avatar-fallback">{user.email.slice(0, 1).toUpperCase()}</span>
              )}
              <div className="acct-id">
                <b>{user.name ?? user.email}</b>
                <span className="muted small">{user.email} · Google</span>
              </div>
            </div>
            <div className="actions">
              <button className="btn btn-ghost btn-sm" onClick={() => void onLogout()}>
                <Icon name="logout" size={15} />
                Log out
              </button>
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="card" aria-labelledby="plan-title">
            <div className="card-head">
              <h2 id="plan-title">Free plan</h2>
              <span className="pill pill-sent">Every feature</span>
            </div>
            <ul className="plan-list">
              <li>
                <span>Replies this month</span>
                <b>
                  {me.plan.replies_used.toLocaleString('en-IN')} / {me.plan.replies_limit.toLocaleString('en-IN')}
                </b>
              </li>
              <li>
                <span>Automations switched on</span>
                <b>
                  {active} / {me.plan.automations_limit}
                </b>
              </li>
              <li>
                <span>Instagram accounts</span>
                <b>1 / 1</b>
              </li>
              <li>
                <span>Count resets</span>
                <b>{resetDay(me.plan)}</b>
              </li>
            </ul>
          </section>
          <InviteCard plan={me.plan} />
          <section className="card card-quiet">
            <h2>Delete everything</h2>
            <p className="small muted">
              Removes your sign-in, the Instagram connection, every automation and the activity log.
            </p>
            <button className="link-danger" onClick={deleteAccount}>
              <Icon name="trash" size={15} /> Delete my account &amp; data
            </button>
          </section>
        </div>
      </div>
    </>
  );
}


function Stat({ label, value, tone, of }: { label: string; value: number; tone?: 'bad'; of?: number }) {
  return (
    <div className="stat">
      <div className={`stat-value ${tone === 'bad' ? 'text-bad' : ''}`}>
        {value.toLocaleString('en-IN')}
        {of !== undefined && <small> / {of}</small>}
      </div>
      <div className="stat-label">{label}</div>
    </div>
  );
}
