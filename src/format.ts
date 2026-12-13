import type { Media } from './types';

export const PREVIEW_USERNAME = 'your_follower';

export function mediaKind(m: Media): string {
  if (m.media_product_type === 'REELS') return 'Reel';
  if (m.media_type === 'VIDEO') return 'Video';
  if (m.media_type === 'CAROUSEL_ALBUM') return 'Carousel';
  return 'Post';
}

// This label is sent to the server and stored on the rule, so whatever a browser writes
// here is what every later reader sees — the owner, support, and us reading the database.
// toLocaleDateString() with no locale formats in the viewer's own locale, which put two
// unreadable formats in one column: a rule saved on an en-US browser stored 12/6/2026 for
// 6 December, while an en-GB one stored 12/10/2026 for 12 October. A month name is the
// same date everywhere, so a stored label can only be read one way.
const LABEL_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function mediaLabel(m: Media): string {
  const caption = (m.caption ?? '').split('\n')[0].trim().slice(0, 60);
  // Intl throws on an invalid date where toLocaleDateString() returned "Invalid Date",
  // so a malformed timestamp must not take the rule form down with it.
  const when = new Date(m.timestamp);
  const date = Number.isNaN(when.getTime()) ? '' : LABEL_DATE.format(when);
  const head = date ? `${mediaKind(m)} · ${date}` : mediaKind(m);
  return `${head}${caption ? ` · ${caption}` : ''}`;
}

export function mediaThumb(m: Media): string | undefined {
  return m.thumbnail_url ?? (m.media_type === 'IMAGE' ? m.media_url : undefined);
}

export function renderMessage(template: string, username = PREVIEW_USERNAME): string {
  return template.replaceAll('{username}', `@${username}`);
}

export function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.round((now - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function daysUntil(iso: string, now = Date.now()): number {
  return Math.floor((new Date(iso).getTime() - now) / 86_400_000);
}
