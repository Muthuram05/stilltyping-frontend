/**
 * The server's matching rules (ca-backend app/matcher.py), mirrored so the editor can show
 * which automation answers what before anything is saved: the "Try it" box, and the
 * warnings when two automations want the same comment. Keep the two in step.
 */
import type { AppliesTo, MatchType } from './types';

/** Where an event comes from. */
export type Source = 'comment' | 'dm' | 'story' | 'mention';

const LISTENERS: Record<Source, AppliesTo[]> = {
  comment: ['comments', 'both'],
  dm: ['dms', 'both'],
  story: ['story_replies'],
  mention: ['story_mentions'],
};

export function sourcesOf(appliesTo: AppliesTo): Source[] {
  return (Object.keys(LISTENERS) as Source[]).filter((s) => LISTENERS[s].includes(appliesTo));
}

/** Lowercase, drop punctuation and emoji, collapse spaces. Letters in any script stay. */
export function normalize(text: string | null | undefined): string {
  return (text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}

export function parseKeywords(value: string | string[]): string[] {
  const items = Array.isArray(value) ? value : value.split(',');
  return [...new Set(items.map(normalize).filter(Boolean))];
}

export interface MatchRule {
  id?: string;
  name: string;
  enabled: boolean;
  media_id: string | null;
  media_label?: string | null;
  match_type: MatchType;
  applies_to: AppliesTo;
  keywords: string[];
  created_at: string;
}

const padded = (s: string) => ` ${s} `;
/** Does the phrase `inner` appear in `outer` as whole words? */
const hasPhrase = (outer: string, inner: string) => padded(outer).includes(padded(inner));

export function matchesText(rule: MatchRule, text: string): boolean {
  if (rule.match_type === 'any') return true;
  const t = normalize(text);
  if (!t) return false;
  if (rule.match_type === 'exact') return rule.keywords.includes(t);
  return rule.keywords.some((kw) => hasPhrase(t, kw));
}

/** Pinned-to-this-reel beats all-reels; then the oldest automation answers. */
function priority(a: MatchRule, b: MatchRule): number {
  const pinned = Number(a.media_id === null) - Number(b.media_id === null);
  return pinned || a.created_at.localeCompare(b.created_at);
}

export function findMatching<R extends MatchRule>(
  rules: R[],
  mediaId: string | null,
  text: string,
  source: Source,
): R | null {
  const pick = (src: Source) =>
    rules
      .filter(
        (r) =>
          r.enabled &&
          LISTENERS[src].includes(r.applies_to) &&
          (src === 'comment' ? r.media_id === null || r.media_id === mediaId : r.media_id === null) &&
          (src === 'mention' || matchesText(r, text)),
      )
      .sort(priority)[0] ?? null;
  // A story reply lands in the DM inbox: DM automations answer it when no story one does
  return pick(source) ?? (source === 'story' ? pick('dm') : null);
}

/** A comment or message both automations would answer, if there is one. */
function sharedText(a: MatchRule, b: MatchRule): string | null {
  if (a.match_type === 'any' && b.match_type === 'any') return '';
  if (a.match_type === 'any') return b.keywords[0] ?? null;
  if (b.match_type === 'any') return a.keywords[0] ?? null;
  for (const ka of a.keywords) {
    for (const kb of b.keywords) {
      if (a.match_type === 'exact' && b.match_type === 'exact') {
        if (ka === kb) return ka;
      } else if (a.match_type === 'exact') {
        if (hasPhrase(ka, kb)) return ka; // b's word inside a's exact phrase
      } else if (b.match_type === 'exact') {
        if (hasPhrase(kb, ka)) return kb;
      } else if (hasPhrase(ka, kb)) {
        return ka; // "link pls" contains "link": a comment saying it matches both
      } else if (hasPhrase(kb, ka)) {
        return kb;
      }
    }
  }
  return null;
}

export interface Collision {
  other: MatchRule;
  /** What a follower could write that both would answer ('' = anything at all). */
  example: string;
  source: Source;
  /** True when `other` answers it and this automation doesn't. */
  loses: boolean;
  /** Why the winner wins. */
  because: 'pinned' | 'older';
}

/**
 * Where this automation and another switched-on one want the same comment or message.
 * Only overlaps that change who answers count: the same keyword on two different reels
 * is two separate automations, not a collision.
 */
export function collisions(rule: MatchRule, others: MatchRule[]): Collision[] {
  const found: Collision[] = [];
  for (const other of others) {
    if (!other.enabled || other.id === rule.id) continue;
    const shared = sourcesOf(rule.applies_to).filter((s) => sourcesOf(other.applies_to).includes(s));
    const source = shared[0];
    if (!source) continue;
    // Two reels never share a comment
    if (source === 'comment' && rule.media_id && other.media_id && rule.media_id !== other.media_id) continue;
    const example = sharedText(rule, other);
    if (example === null) continue;
    const loses = priority(other, rule) < 0;
    const because = (rule.media_id === null) !== (other.media_id === null) ? 'pinned' : 'older';
    found.push({ other, example, source, loses, because });
  }
  return found;
}

/** The first blocked word or phrase in the text, if any (same as the server's spam control). */
export function blockedWord(text: string, blocked: string[]): string | null {
  const t = normalize(text);
  for (const word of blocked) {
    const w = normalize(word);
    if (w && hasPhrase(t, w)) return w;
  }
  return null;
}
