import { vi } from 'vitest';
import type { Activity, Me, Media, Plan, Rule, Session, User, Safety } from './types';

type Handler = unknown | ((body: unknown) => unknown);
export interface Call {
  method: string;
  path: string;
  body: unknown;
}

/** Fakes fetch(). Keys look like "GET /api/rules". A handler may return a value, or a Response. */
export function mockApi(routes: Record<string, Handler>) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    const key = `${method} ${path}`;
    if (!(key in routes)) return new Response(JSON.stringify({ detail: `Unmocked ${key}` }), { status: 500 });
    const handler = routes[key];
    const result = typeof handler === 'function' ? (handler as (b: unknown) => unknown)(body) : handler;
    if (result instanceof Response) return result;
    if (result === undefined) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock, routes };
}

export const jsonError = (status: number, detail: string) =>
  new Response(JSON.stringify({ detail }), { status, headers: { 'Content-Type': 'application/json' } });

export const plan = (overrides: Partial<Plan> = {}): Plan => ({
  replies_used: 120,
  replies_limit: 1500,
  replies_hard_limit: 2000,
  replies_base: 1500,
  state: 'ok',
  resets_at: '2026-12-31T18:30:00Z',
  active_automations: 1,
  automations_limit: 50,
  referral: { code: 'ABCD2345', link: 'https://app.test/?ref=ABCD2345', bonus: 0, bonus_max: 2000, per_invite: 500, invited: 0 },
  asked_for_more: false,
  ...overrides,
});

export const user = (overrides: Partial<User> = {}): User => ({
  id: 'u1',
  analytics_id: 'a'.repeat(32),
  email: 'shop@example.com',
  name: 'Shop Owner',
  picture_url: null,
  ...overrides,
});

export const session = (account: Me | null = me()): Session => ({ user: user(), account });

export const me = (overrides: Partial<Me> = {}): Me => ({
  ig_user_id: '1784',
  analytics_id: 'hashed-1784',
  username: 'creator',
  name: 'Creator',
  profile_picture_url: null,
  token_expires_at: new Date(Date.now() + 50 * 86_400_000).toISOString(),
  webhook_subscribed: true,
  webhook_error: null,
  token_invalid: false,
  stats: { total_sent: 42, sent_7d: 7, failed_7d: 1 },
  plan: plan(),
  safety: safety(),
  ...overrides,
});

export const safety = (overrides: Partial<Safety> = {}): Safety => ({
  reply_cooldown_minutes: 0,
  blocked_words: [],
  blocked_users: [],
  ...overrides,
});

export const reel = (id: string, caption = `Caption ${id}`): Media => ({
  id,
  caption,
  media_type: 'VIDEO',
  media_product_type: 'REELS',
  thumbnail_url: `https://cdn.test/${id}.jpg`,
  timestamp: '2026-10-01T10:00:00+0000',
});

export const rule = (overrides: Partial<Rule> = {}): Rule => ({
  id: 'r1',
  name: 'Free guide',
  media_id: null,
  media_label: null,
  media_thumbnail_url: null,
  match_type: 'contains',
  applies_to: 'comments',
  keywords: ['link', 'guide'],
  dm_message: 'Hi {username}! https://example.com/guide',
  public_reply: 'Check your DMs',
  enabled: true,
  once_per_person: true,
  action: 'reply',
  catches: [],
  sent_count: 12,
  created_at: '2026-10-01T10:00:00Z',
  ...overrides,
});

/** A spam filter automation. */
export const filterRule = (overrides: Partial<Rule> = {}): Rule =>
  rule({
    id: 'f1',
    name: 'Hide: scam, links',
    keywords: ['scam'],
    dm_message: '',
    public_reply: null,
    once_per_person: false,
    action: 'hide',
    catches: ['links'],
    sent_count: 3,
    ...overrides,
  });

export const activity = (overrides: Partial<Activity> = {}): Activity => ({
  id: 1,
  rule_id: 'r1',
  rule_name: 'Free guide',
  comment_id: 'c1',
  source: 'comment',
  media_id: 'reel1',
  username: 'fan_01',
  comment_text: 'LINK pls',
  status: 'sent',
  error: null,
  created_at: new Date().toISOString(),
  ...overrides,
});

/** Standard logged-in backend. Override any route per test. */
export function loggedInApi(overrides: Record<string, Handler> = {}) {
  const given = overrides['GET /api/me'];
  const account = given && typeof given === 'object' && !(given instanceof Response) ? (given as Me) : me();
  return mockApi({
    'GET /api/session': session(account),
    'GET /api/me': me(),
    'GET /api/rules': [rule()],
    'GET /api/media': [reel('reel1'), reel('reel2')],
    'GET /api/activity': [activity()],
    ...overrides,
  });
}
