import { catchReason, collisions, filterTakes, findFilter, findMatching, normalize, type MatchRule } from './matcher';

const r = (over: Partial<MatchRule>): MatchRule => ({
  id: over.name ?? 'x',
  name: 'x',
  enabled: true,
  media_id: null,
  match_type: 'contains',
  applies_to: 'comments',
  keywords: [],
  created_at: '2026-01-01T00:00:00Z',
  ...over,
});

it('normalises like the server: case, punctuation, emoji, any script', () => {
  expect(normalize('  LINK pls!! 🙏 ')).toBe('link pls');
  expect(normalize('விலை?')).toBe('விலை');
});

it('a pinned automation beats an all-reels one; otherwise the oldest answers', () => {
  const all = r({ name: 'all', keywords: ['link'] });
  const pinned = r({ name: 'pinned', keywords: ['link'], media_id: 'reel1', created_at: '2026-06-01T00:00:00Z' });
  const newer = r({ name: 'newer', keywords: ['link'], created_at: '2026-06-01T00:00:00Z' });
  expect(findMatching([all, pinned, newer], 'reel1', 'link', 'comment')?.name).toBe('pinned');
  expect(findMatching([all, pinned, newer], 'reel2', 'link', 'comment')?.name).toBe('all');
});

it('a story reply falls back to DM automations', () => {
  const dm = r({ name: 'dm', applies_to: 'dms', keywords: ['price'] });
  const story = r({ name: 'story', applies_to: 'story_replies', keywords: ['price'], created_at: '2026-09-01T00:00:00Z' });
  expect(findMatching([dm, story], null, 'price?', 'story')?.name).toBe('story');
  expect(findMatching([dm], null, 'price?', 'story')?.name).toBe('dm');
  expect(findMatching([story], null, 'price?', 'dm')).toBeNull();
});

describe('collisions', () => {
  const older = r({ name: 'older', keywords: ['link'] });

  it('contains "link" catches "link pls", so a newer "link pls" automation loses', () => {
    const [c] = collisions(r({ name: 'new', keywords: ['link pls'], created_at: '2026-05-01T00:00:00Z' }), [older]);
    expect(c).toMatchObject({ example: 'link pls', loses: true, because: 'older' });
  });

  it('exact "link" never sees "link pls", but does see "link"', () => {
    expect(collisions(r({ name: 'e', match_type: 'exact', keywords: ['link pls'] }), [r({ name: 'e2', match_type: 'exact', keywords: ['link'] })])).toEqual([]);
    expect(collisions(r({ name: 'e', match_type: 'exact', keywords: ['link'] }), [older])).toHaveLength(1);
  });

  it('contains "link pls" does not catch an exact "link"', () => {
    expect(collisions(r({ name: 'e', match_type: 'exact', keywords: ['link'] }), [r({ name: 'c', keywords: ['link pls'] })])).toEqual([]);
  });

  it('the same keyword on two different reels is not a collision', () => {
    const a = r({ name: 'a', keywords: ['guide'], media_id: 'reel1' });
    const b = r({ name: 'b', keywords: ['guide'], media_id: 'reel2' });
    expect(collisions(a, [b])).toEqual([]);
  });

  it('comments and DMs are separate, but "both" overlaps each', () => {
    const dm = r({ name: 'dm', applies_to: 'dms', keywords: ['link'] });
    expect(collisions(older, [dm])).toEqual([]);
    expect(collisions(r({ name: 'both', applies_to: 'both', keywords: ['link'] }), [older, dm])).toHaveLength(2);
  });

  it('"anything" overlaps every automation in the same place', () => {
    const any = r({ name: 'any', match_type: 'any', created_at: '2025-01-01T00:00:00Z' });
    const [c] = collisions(r({ name: 'new', keywords: ['price'], created_at: '2026-05-01T00:00:00Z' }), [any]);
    expect(c).toMatchObject({ example: 'price', loses: true });
  });

  it('paused automations are ignored', () => {
    expect(collisions(r({ name: 'n', keywords: ['link'] }), [{ ...older, enabled: false }])).toEqual([]);
  });
});

// The same cases as stilltyping-backend tests/test_languages.py: the editor and the server must agree.
describe('the six languages', () => {
  const m = (kw: string, text: string, match_type: 'contains' | 'exact' = 'contains') =>
    findMatching([r({ name: 'k', keywords: [normalize(kw)], match_type })], null, text, 'comment') !== null;

  it.each([
    ['விலை', 'விலையை சொல்லுங்க'],
    ['விலை', 'விலைக்கு எவ்வளவு'],
    ['விலை', 'விலைஎன்ன?'],
    ['വില', 'വിലയെത്ര?'],
    ['വില', 'ഇതിന്റെ വിലയെന്താ'],
    ['ಬೆಲೆ', 'ಬೆಲೆಗೆ ಎಷ್ಟು'],
    ['ధర', 'ధరలు ఎంత'],
    ['விலை என்ன', 'விலையை என்னங்க'],
    ['कीमत', 'क़ीमत क्या है'],
    ['क़ीमत', 'कीमत बताओ'],
    ['कहां', 'कहाँ मिलेगा'],
    ['എന്റെ', 'എന്‍റെ ഓർഡർ'],
    ['ഓർഡർ', 'ഓര്‍ഡര്‍ ചെയ്യാം'],
    ['ലിങ്ക്', 'ലിങ്ക്‌ വേണം'],
  ])('%s matches %s', (kw, text) => expect(m(kw, text)).toBe(true));

  it.each([
    ['വില', 'വിലാസം അയക്കൂ'],
    ['ధర', 'ధరించండి'],
    ['दाम', 'दामाद'],
    ['link', 'linkedin profile'],
    ['ல', 'லிங்க்'],
  ])('%s does not match %s', (kw, text) => expect(m(kw, text)).toBe(false));

  it('exact stays exact', () => {
    expect(m('விலை', 'விலை!', 'exact')).toBe(true);
    expect(m('விலை', 'விலையை', 'exact')).toBe(false);
  });
});

// The same cases as stilltyping-backend tests/test_moderation.py
describe('spam filters', () => {
  const f = (over: Partial<MatchRule> = {}): MatchRule => ({
    name: 'f', enabled: true, media_id: null, match_type: 'contains', applies_to: 'comments',
    keywords: [], created_at: '2026-01-01', action: 'hide', catches: ['links'], ...over,
  });

  it.each(['check my bio bit.ly/abc', 'visit myshop.com', 'mystore.in/sale', 'wa.me/919876543210', 'https://x.co', 'WhatsApp +91 98765 43210'])(
    'catches %s', (text) => expect(catchReason(f(), text)).not.toBeNull(),
  );
  it.each(['Is it available.In blue?', 'price 499', 'size 32 34 36', 'order no 12345'])(
    'leaves %s', (text) => expect(catchReason(f(), text)).toBeNull(),
  );

  it('the filter on this reel wins, then the oldest; replies never see filters', () => {
    const everywhere = f({ name: 'everywhere', keywords: ['scam'], catches: [] });
    const onReel = f({ name: 'reel', keywords: ['scam'], catches: [], media_id: 'reel1', created_at: '2026-02-01', action: 'delete' });
    expect(findFilter([everywhere, onReel], 'reel1', 'scam')?.rule.name).toBe('reel');
    expect(findFilter([everywhere, onReel], 'reel2', 'scam')?.rule.name).toBe('everywhere');
    expect(findMatching([everywhere], null, 'scam', 'comment')).toBeNull();
  });

  it('tells an auto-reply which filter takes its comments', () => {
    const reply = r({ name: 'Links', keywords: ['link'] });
    expect(filterTakes(reply, [f({ name: 'no links', keywords: ['link'], catches: [] })])[0]?.example).toBe('link');
    expect(filterTakes(reply, [f({ keywords: ['scam'], catches: [] })])).toEqual([]);
  });
});
