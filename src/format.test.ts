import { daysUntil, mediaKind, mediaLabel, renderMessage, timeAgo } from './format';
import { reel } from './test-utils';

it('renders {username}', () => {
  expect(renderMessage('Hi {username}, and {username}')).toBe('Hi @your_follower, and @your_follower');
  expect(renderMessage('Hi {username}', 'sam')).toBe('Hi @sam');
});

it('labels media', () => {
  expect(mediaKind(reel('a'))).toBe('Reel');
  expect(mediaKind({ ...reel('a'), media_product_type: 'FEED', media_type: 'IMAGE' })).toBe('Post');
  expect(mediaLabel(reel('a', 'First line\nsecond line'))).toMatch(/^Reel · .+ · First line$/);
});

it('dates a label the same way whatever locale saved it', () => {
  // The label is stored on the rule, so a numeric date meant two different days
  // depending on the browser that wrote it: 10/12/2026 is 10 December to en-GB and
  // 12 October to en-US. Pinning the month name is what makes it readable later.
  // Noon local keeps the expected day the same on a runner in any time zone.
  const noon = new Date(2026, 11, 10, 12, 0, 0).toISOString();
  expect(mediaLabel({ ...reel('a', 'Caption'), timestamp: noon })).toBe('Reel · 10 Dec 2026 · Caption');
  // Intl throws where toLocaleDateString() used to return "Invalid Date".
  expect(mediaLabel({ ...reel('a', 'Caption'), timestamp: 'not a date' })).toBe('Reel · Caption');
});

it('formats relative times', () => {
  const now = Date.parse('2026-10-13T12:00:00Z');
  expect(timeAgo('2026-10-13T11:59:30Z', now)).toBe('just now');
  expect(timeAgo('2026-10-13T11:15:00Z', now)).toBe('45m ago');
  expect(timeAgo('2026-10-13T07:00:00Z', now)).toBe('5h ago');
  expect(timeAgo('2026-10-10T12:00:00Z', now)).toBe('3d ago');
  expect(daysUntil('2026-10-20T13:00:00Z', now)).toBe(7);
});
