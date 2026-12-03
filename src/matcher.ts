/**
 * The server's matching rules (stilltyping-backend app/matcher.py), mirrored so the editor can show
 * which automation answers what before anything is saved: the "Try it" box, and the
 * warnings when two automations want the same comment. Keep the two in step.
 */
import type { Action, AppliesTo, Catch, MatchType } from './types';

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

/** Characters that change how a word is typed but not which word it is (see the server). */
const SAME_WORD: Record<string, string> = {
  '\u200c': '', // zero-width non-joiner
  '\u200d': '', // zero-width joiner: old-style Malayalam chillu letters
  '\u00ad': '', // soft hyphen
  '\u093c': '', // Devanagari nukta: क़ीमत = कीमत
  '\u0901': '\u0902', // chandrabindu typed as anusvara: कहाँ = कहां
  '\u0d7a': '\u0d23\u0d4d', // Malayalam atomic chillus, written the old way
  '\u0d7b': '\u0d28\u0d4d',
  '\u0d7c': '\u0d30\u0d4d',
  '\u0d7d': '\u0d32\u0d4d',
  '\u0d7e': '\u0d33\u0d4d',
  '\u0d7f': '\u0d15\u0d4d',
};
const SAME_WORD_RE = new RegExp(`[${Object.keys(SAME_WORD).join('')}]`, 'g');

/** Lowercase, drop punctuation and emoji, collapse spaces, fold spelling variants. */
export function normalize(text: string | null | undefined): string {
  return (text ?? '')
    .normalize('NFKC')
    .replace(SAME_WORD_RE, (c) => SAME_WORD[c])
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
  /** "reply" (the default), or "hide"/"delete" for a spam filter. */
  action?: Action;
  catches?: Catch[];
}

export const isFilter = (r: Pick<MatchRule, 'action'>) => r.action === 'hide' || r.action === 'delete';

/* Tamil, Telugu, Kannada and Malayalam glue endings onto words: விலை is also விலையை.
   There a keyword also matches a word starting with it, if the next letter starts a new
   syllable; a vowel sign next means another word (വില, price, is not വിലാസം, address). */
const ENDINGS_SCRIPT = /[\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F]$/u;
const takesEndings = (word: string) =>
  ENDINGS_SCRIPT.test(word) && (word.match(/\p{Lo}/gu)?.length ?? 0) >= 2;

export function wordMatches(word: string, keyword: string): boolean {
  if (word === keyword) return true;
  return word.startsWith(keyword) && takesEndings(keyword) && !/\p{M}/u.test(word[keyword.length]);
}

/** Is the (normalized) phrase `inner` in the (normalized) text `outer`, as whole words? */
export function hasPhrase(outer: string, inner: string): boolean {
  const words = outer.split(' ').filter(Boolean);
  const keys = inner.split(' ').filter(Boolean);
  if (keys.length === 0) return false;
  for (let i = 0; i + keys.length <= words.length; i++) {
    if (keys.every((k, j) => wordMatches(words[i + j], k))) return true;
  }
  return false;
}

export function matchesText(rule: MatchRule, text: string): boolean {
  if (rule.match_type === 'any') return true;
  const t = normalize(text);
  if (!t) return false;
  const keywords = rule.keywords.map(normalize);
  if (rule.match_type === 'exact') return keywords.includes(t);
  return keywords.some((kw) => hasPhrase(t, kw));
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
          !isFilter(r) &&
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
    // Spam filters compete with spam filters, replies with replies (filterTakes covers the rest)
    if (isFilter(rule) !== isFilter(other)) continue;
    const shared = sourcesOf(rule.applies_to).filter((s) => sourcesOf(other.applies_to).includes(s));
    const source = shared[0];
    if (!source) continue;
    // Two reels never share a comment
    if (source === 'comment' && rule.media_id && other.media_id && rule.media_id !== other.media_id) continue;
    const example = isFilter(rule) ? sharedCatch(rule, other) : sharedText(rule, other);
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

/* ---------- spam filters (stilltyping-backend app/moderation.py) ---------- */

export const CATCH_LABEL: Record<Catch, string> = {
  links: 'links',
  mentions: 'tag spam',
  repeats: 'repeats',
  blocked: 'blocked accounts',
};

// Bare domains with an unambiguous ending; endings that are also words ("available.in
// blue") only with a path after them
const LINK =
  /https?:\/\/|www\.|\b(?:wa|t)\.me\/|\bbit\.ly\/|\b[a-z0-9-]{2,}\.(?:com|net|org|io|ly|link|shop|store|xyz|info|site|online|club)\b|\b[a-z0-9-]{2,}\.(?:in|co|me|app|live|top)\//i;
const PHONE = /\+?\d(?:[\s-]?\d){9,}/;

/** Why this filter catches the comment, if it does. Repeats and blocked accounts need
 *  who wrote it and what they wrote before, so only the server can tell those. */
export function catchReason(rule: MatchRule, text: string): string | null {
  const catches = rule.catches ?? [];
  const word = blockedWord(text, rule.keywords);
  if (word) return `it contains “${word}”`;
  if (catches.includes('links')) {
    if (LINK.test(text)) return 'it has a link';
    if (PHONE.test(text)) return 'it has a phone number';
  }
  if (catches.includes('mentions') && (text.match(/@[\w.]+/g)?.length ?? 0) >= 3) return 'it tags 3 or more accounts';
  return null;
}

/** The spam filter that removes this comment, and why: pinned to the reel first, then the oldest. */
export function findFilter<R extends MatchRule>(rules: R[], mediaId: string | null, text: string): { rule: R; reason: string } | null {
  for (const rule of rules
    .filter((r) => r.enabled && isFilter(r) && (r.media_id === null || r.media_id === mediaId))
    .sort(priority)) {
    const reason = catchReason(rule, text);
    if (reason) return { rule, reason };
  }
  return null;
}

/** Something two filters on overlapping reels both catch, if anything. */
function sharedCatch(a: MatchRule, b: MatchRule): string | null {
  const both = (a.catches ?? []).filter((c) => (b.catches ?? []).includes(c));
  if (both.length) return CATCH_LABEL[both[0]];
  for (const ka of a.keywords) for (const kb of b.keywords) if (hasPhrase(ka, kb) || hasPhrase(kb, ka)) return ka;
  return null;
}

/** Spam filters that would remove comments this reply automation is meant to answer. */
export function filterTakes(reply: MatchRule, rules: MatchRule[]): { filter: MatchRule; example: string }[] {
  if (isFilter(reply) || !sourcesOf(reply.applies_to).includes('comment')) return [];
  const out: { filter: MatchRule; example: string }[] = [];
  for (const f of rules) {
    if (!f.enabled || !isFilter(f) || f.id === reply.id) continue;
    if (reply.media_id && f.media_id && reply.media_id !== f.media_id) continue;
    const said = reply.match_type === 'any' ? f.keywords[0] : reply.keywords.find((k) => catchReason(f, k));
    if (said) out.push({ filter: f, example: said });
  }
  return out;
}
