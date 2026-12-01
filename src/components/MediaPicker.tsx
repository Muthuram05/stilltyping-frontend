import { useMemo, useState } from 'react';
import { mediaKind, mediaLabel, mediaThumb } from '../format';
import { Icon } from '../icons';
import type { Media } from '../types';

interface Props {
  media: Media[];
  loading: boolean;
  error: string | null;
  value: string | null;
  onChange: (media: Media | null) => void;
}

type Range = 'all' | '7' | '30' | '90' | 'custom';
const RANGES: { id: Range; label: string }[] = [
  { id: 'all', label: 'All time' },
  { id: '7', label: '7 days' },
  { id: '30', label: '30 days' },
  { id: '90', label: '90 days' },
  { id: 'custom', label: 'Custom' },
];
const DAY = 86_400_000;

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/**
 * Which reel: tiles in Instagram's own 9:16, with a search over captions and a date
 * range, because a shop with a year of reels can't find last week's by scrolling.
 */
export default function MediaPicker({ media, loading, error, value, onChange }: Props) {
  const [query, setQuery] = useState('');
  const [range, setRange] = useState<Range>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const now = Date.now();
    const start =
      range === 'custom' ? (from ? new Date(from).getTime() : -Infinity)
      : range === 'all' ? -Infinity
      : now - Number(range) * DAY;
    // "to" includes that whole day
    const end = range === 'custom' && to ? new Date(to).getTime() + DAY : Infinity;
    return media.filter((m) => {
      const t = new Date(m.timestamp).getTime();
      if (t < start || t >= end) return false;
      const text = `${m.caption ?? ''} ${mediaKind(m)}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [media, query, range, from, to]);

  const filtering = query.trim() !== '' || range !== 'all';

  return (
    <div className="media-picker">
      <div className="media-tools">
        <label className="media-search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search captions, e.g. saree or offer"
            aria-label="Search reels"
          />
        </label>
        <div className="media-ranges" role="group" aria-label="Posted">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              className={range === r.id ? 'on' : ''}
              aria-pressed={range === r.id}
              onClick={() => setRange(r.id)}
            >
              {r.label}
            </button>
          ))}
        </div>
        {range === 'custom' && (
          <div className="media-dates">
            <label>From <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>To <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
        )}
      </div>

      <div className="media-grid" role="radiogroup" aria-label="Which reel?">
        <button
          type="button"
          role="radio"
          aria-checked={value === null}
          className={`media-tile media-all ${value === null ? 'selected' : ''}`}
          onClick={() => onChange(null)}
        >
          <Icon name="sparkle" size={20} />
          <span>All reels &amp; posts</span>
          <small>Any post, now and later</small>
        </button>
        {shown.map((m) => {
          const thumb = mediaThumb(m);
          return (
            <button
              type="button"
              role="radio"
              key={m.id}
              aria-checked={value === m.id}
              aria-label={mediaLabel(m)}
              title={m.caption ?? mediaLabel(m)}
              className={`media-tile ${value === m.id ? 'selected' : ''}`}
              onClick={() => onChange(m)}
            >
              {thumb ? <img src={thumb} alt="" loading="lazy" /> : <span>{mediaKind(m)}</span>}
              <span className="media-meta">
                {m.media_product_type === 'REELS' && <Icon name="video" size={12} />}
                {shortDate(m.timestamp)}
              </span>
              {value === m.id && <span className="media-check"><Icon name="check" size={14} /></span>}
            </button>
          );
        })}
      </div>

      <p className="muted small media-count" aria-live="polite">
        {loading
          ? 'Loading your reels…'
          : filtering
            ? `${shown.length} of ${media.length} match`
            : `${media.length} recent posts`}
        {filtering && (
          <button type="button" className="link" onClick={() => { setQuery(''); setRange('all'); }}>
            Clear filters
          </button>
        )}
      </p>
      {error && <p className="error small">{error}</p>}
      {!loading && !error && media.length === 0 && <p className="muted small">No posts found on this account yet.</p>}
    </div>
  );
}
