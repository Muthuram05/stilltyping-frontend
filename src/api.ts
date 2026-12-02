import type { Activity, Me, Media, RepliesWanted, Rule, RuleInput, Safety, Session, TestResult } from './types';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: options.method ?? 'GET',
    credentials: 'same-origin',
    headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const isJson = (res.headers.get('Content-Type') ?? '').includes('application/json');
  if (res.ok && !isJson) {
    // The host answered instead of the backend (e.g. the app's index.html): treating that
    // as an empty object would crash later on a missing field.
    throw new ApiError('The server is not reachable right now. Please try again shortly.', 502);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = typeof data.detail === 'string' ? data.detail : `Request failed (${res.status})`;
    throw new ApiError(detail, res.status);
  }
  return data as T;
}

export const api = {
  session: () => request<Session>('/api/session'),
  me: () => request<Me>('/api/me'),
  disconnectInstagram: () => request<void>('/api/instagram', { method: 'DELETE' }),
  askForMore: (replies_wanted: RepliesWanted, note: string) =>
    request<void>('/api/plan/interest', { method: 'POST', body: { replies_wanted, note } }),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  resubscribe: () => request<Me>('/api/account/resubscribe', { method: 'POST' }),
  deleteAccount: () => request<void>('/api/account', { method: 'DELETE' }),
  media: () => request<Media[]>('/api/media'),
  unhide: (activityId: number) => request<Activity>(`/api/activity/${activityId}/unhide`, { method: 'POST' }),
  updateSafety: (safety: Partial<Safety>) => request<Me>('/api/account/safety', { method: 'PUT', body: safety }),
  rules: () => request<Rule[]>('/api/rules'),
  createRule: (input: RuleInput) => request<Rule>('/api/rules', { method: 'POST', body: input }),
  updateRule: (id: string, input: RuleInput) => request<Rule>(`/api/rules/${id}`, { method: 'PUT', body: input }),
  setRuleEnabled: (id: string, enabled: boolean) =>
    request<Rule>(`/api/rules/${id}`, { method: 'PATCH', body: { enabled } }),
  deleteRule: (id: string) => request<void>(`/api/rules/${id}`, { method: 'DELETE' }),
  testComment: (text: string, mediaId: string | null, source: 'comment' | 'dm' = 'comment') =>
    request<TestResult>('/api/rules/test', { method: 'POST', body: { text, media_id: mediaId, source } }),
  activity: () => request<Activity[]>('/api/activity'),
};
