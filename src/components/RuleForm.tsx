import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { track } from "../analytics";
import { api } from "../api";
import { Icon, type IconName } from "../icons";
import {
  mediaLabel,
  mediaThumb,
  PREVIEW_USERNAME,
  renderMessage,
} from "../format";
import { LANG_NAME, langOf, PACKS, packWords, type Lang } from "../languages";
import {
  blockedWord,
  collisions,
  filterTakes,
  findFilter,
  findMatching,
  normalize,
  parseKeywords,
  sourcesOf,
  type Collision,
  type MatchRule,
  type Source,
} from "../matcher";
import type { AppliesTo, MatchType, Media, Rule, RuleInput, Safety } from "../types";
import InstaPreview, { type Profile } from "./InstaPreview";
import MediaPicker from "./MediaPicker";

const DM_LIMIT = 1000;

export const SCOPES: { id: AppliesTo; label: string; hint: string; icon: IconName }[] = [
  { id: "comments", label: "Comments", hint: "On your reels and posts", icon: "comment" },
  { id: "dms", label: "DMs", hint: "Messages in your inbox", icon: "message" },
  { id: "both", label: "Comments & DMs", hint: "The same words in both places", icon: "zap" },
  { id: "story_replies", label: "Story replies", hint: "Someone replies to your story", icon: "camera" },
  { id: "story_mentions", label: "Story mentions", hint: "Someone mentions you in their story", icon: "sparkle" },
];

/** What a follower sends, in words, for each place an automation listens. */
const NOUN: Record<Source, string> = {
  comment: "comment",
  dm: "DM",
  story: "story reply",
  mention: "story mention",
};

type Step = "listen" | "reel" | "trigger" | "reply" | "review";
const STEP_INFO: Record<Step, { label: string }> = {
  listen: { label: "Listen" },
  reel: { label: "Reel" },
  trigger: { label: "Trigger" },
  reply: { label: "Reply" },
  review: { label: "Review" },
};

interface Props {
  media: Media[];
  mediaLoading: boolean;
  mediaError: string | null;
  editing: Rule | null;
  /** Where a new automation listens to begin with (it can be changed on the first step). */
  scope?: AppliesTo;
  /** Every saved automation: to warn about overlaps and to answer "Try it". */
  rules?: Rule[];
  /** The account's spam control, so "Try it" can say when a blocked word holds a reply back. */
  safety?: Safety;
  /** The signed-in account, drawn into the review mockups. */
  profile?: Profile;
  /** Told whenever the form starts or stops having unsaved changes. */
  onDirtyChange?: (dirty: boolean) => void;
  onSaved: (rule: Rule) => void | Promise<void>;
  onCancel: () => void;
}

function initialForm(rule: Rule | null, scope: AppliesTo): RuleInput {
  return {
    name: rule?.name ?? "",
    media_id: rule?.media_id ?? null,
    media_label: rule?.media_label ?? null,
    media_thumbnail_url: rule?.media_thumbnail_url ?? null,
    match_type: rule?.match_type ?? "contains",
    applies_to: rule?.applies_to ?? scope,
    keywords: rule?.keywords.join(", ") ?? "",
    dm_message: rule?.dm_message ?? "",
    public_reply: rule?.public_reply ?? "",
    once_per_person: rule?.once_per_person ?? true,
    action: "reply",
    catches: [],
  };
}

/** The name the server gives an auto-reply left unnamed. */
const ANY_NAME: Record<AppliesTo, string> = {
  comments: "Any comment",
  dms: "Any DM",
  both: "Any comment or DM",
  story_replies: "Any story reply",
  story_mentions: "Story mentions",
};

/** Spam filters that remove comments this auto-reply would answer. */
function Removed({ items }: { items: { filter: MatchRule; example: string }[] }) {
  if (items.length === 0) return null;
  return (
    <div className="collide collide-lose" role="status" aria-label="Removed by spam filters">
      <p className="collide-title">
        <Icon name="shield" size={15} />
        A spam filter removes some of these comments first
      </p>
      <ul>
        {items.map(({ filter, example }) => (
          <li key={filter.id}>
            <b>{filter.name}</b> {filter.action === "delete" ? "deletes" : "hides"} a comment saying “{example}”, so
            nobody gets this DM for it.
          </li>
        ))}
      </ul>
    </div>
  );
}

const splitKeywords = (text: string) =>
  text
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

function stepsFor(appliesTo: AppliesTo): Step[] {
  return [
    "listen",
    ...(appliesTo === "comments" ? (["reel"] as Step[]) : []),
    // A story mention has no words in it, so there is nothing to trigger on: every one is answered
    ...(appliesTo === "story_mentions" ? [] : (["trigger"] as Step[])),
    "reply",
    "review",
  ];
}

/** "X answers … instead" / "X also matches …": one overlap, in words. */
function CollisionText({ c }: { c: Collision }) {
  const what = c.example === "" ? `any ${NOUN[c.source]}` : `a ${NOUN[c.source]} saying “${c.example}”`;
  const other = <b>{c.other.name}</b>;
  if (c.loses) {
    const why = c.because === "pinned" ? `it’s set to ${c.other.media_label ?? "that reel"}` : "it was made first";
    return <>{other} answers {what} instead, because {why}.</>;
  }
  const why = c.because === "pinned" ? "this one is set to its reel" : "this one was made first";
  return <>{other} also matches {what}, but this one answers it, because {why}.</>;
}

function Collisions({ items }: { items: Collision[] }) {
  if (items.length === 0) return null;
  const losing = items.some((c) => c.loses);
  return (
    <div className={`collide ${losing ? "collide-lose" : ""}`} role="status" aria-label="Overlaps with other automations">
      <p className="collide-title">
        <Icon name="alert" size={15} />
        {losing ? "Another automation gets some of these first" : "Overlaps with another automation"}
      </p>
      <ul>
        {items.map((c) => (
          <li key={`${c.other.id}-${c.source}`}><CollisionText c={c} /></li>
        ))}
      </ul>
    </div>
  );
}

/** Type what a follower might send and see who answers, with nothing sent. */
function TryIt({
  draft,
  others,
  mediaId,
  dm,
  safety,
}: {
  draft: MatchRule;
  others: MatchRule[];
  mediaId: string | null;
  dm: string;
  safety?: Safety;
}) {
  const sources = sourcesOf(draft.applies_to);
  const [source, setSource] = useState<Source>(sources[0]);
  const [text, setText] = useState("");
  const src = sources.includes(source) ? source : sources[0];

  let result: ReactNode = null;
  if (src === "mention") {
    result = <p className="try-ok"><Icon name="check" size={15} /> Every story mention gets this DM.</p>;
  } else if (text.trim()) {
    const blocked = blockedWord(text, safety?.blocked_words ?? []);
    const winner = findMatching([...others, draft], mediaId, text, src);
    const removed = src === "comment" ? findFilter(others, mediaId, text) : null;
    if (removed) {
      result = (
        <p className="try-no">
          Spam filter <b>{removed.rule.name}</b> {removed.rule.action === "delete" ? "deletes" : "hides"} this comment
          first ({removed.reason}), so nobody gets a DM.
        </p>
      );
    } else if (blocked && winner) {
      result = <p className="try-no">Spam control skips this: it contains the blocked word “{blocked}”.</p>;
    } else if (winner === draft) {
      result = (
        <>
          <p className="try-ok"><Icon name="check" size={15} /> This automation answers it with:</p>
          <div className="bubble bubble-sm">{dm.trim() ? renderMessage(dm) : "Your DM"}</div>
        </>
      );
    } else if (winner) {
      result = <p className="try-no"><b>{winner.name}</b> answers this one, not this automation.</p>;
    } else {
      result = <p className="try-no">Nothing answers this {NOUN[src]}. Nobody would get a DM.</p>;
    }
  }

  return (
    <section className="try" aria-label="Try it">
      <p className="try-title"><Icon name="flask" size={15} /> Try it <span className="muted">· nothing is sent</span></p>
      {sources.length > 1 && (
        <div className="seg seg-sm" role="radiogroup" aria-label="Try as">
          {sources.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={src === s} className={src === s ? "on" : ""} onClick={() => setSource(s)}>
              A {NOUN[s]}
            </button>
          ))}
        </div>
      )}
      {src !== "mention" && (
        <input
          aria-label={`Try a ${NOUN[src]}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Type a ${NOUN[src]}, e.g. “Link pls 🙏”`}
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        />
      )}
      <div role="status" aria-live="polite" className="try-result">{result}</div>
    </section>
  );
}

/**
 * The automation editor, one step at a time so each part gets the whole panel: where it
 * listens, the reel (comments only), the trigger, the reply, then a review drawn as
 * Instagram with a "Try it" box. Picking a place or a reel moves on by itself, Enter
 * moves to the next step, and any step can be opened from the stepper.
 */
export default function RuleForm({
  media,
  mediaLoading,
  mediaError,
  editing,
  scope = "comments",
  rules = [],
  safety,
  profile = { username: "your.shop", picture: null },
  onDirtyChange,
  onSaved,
  onCancel,
}: Props) {
  const [initial] = useState<RuleInput>(() => initialForm(editing, scope));
  const [form, setForm] = useState<RuleInput>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const steps = stepsFor(form.applies_to);
  // An edit opens on what it's about; a new one on where it listens
  const [stepName, setStepName] = useState<Step>(editing ? stepsFor(initial.applies_to)[1] : "listen");
  const step = steps.includes(stepName) ? stepName : steps[1];
  const index = steps.indexOf(step);

  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  const set = <K extends keyof RuleInput>(key: K, value: RuleInput[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  function pickScope(applies_to: AppliesTo) {
    setForm((f) => ({
      ...f,
      applies_to,
      // Only a comment arrives under a reel, so only a comment automation can be pinned to one
      ...(applies_to === "comments"
        ? {}
        : { media_id: null, media_label: null, media_thumbnail_url: null }),
      // ...and only a comment can be answered publicly.
      ...(applies_to === "comments" || applies_to === "both" ? {} : { public_reply: "" }),
    }));
    setError(null);
    setStepName(stepsFor(applies_to)[1]);
  }

  function pickMedia(m: Media | null) {
    setForm((f) => ({
      ...f,
      media_id: m?.id ?? null,
      media_label: m ? mediaLabel(m) : null,
      media_thumbnail_url: m ? (mediaThumb(m) ?? null) : null,
    }));
    setStepName("trigger");
  }

  const mention = form.applies_to === "story_mentions";
  const matchType: MatchType = mention ? "any" : form.match_type;

  /** The first problem with the steps before `upto`, if any. */
  function problem(upto: number): string | null {
    for (const s of steps.slice(0, upto)) {
      if (s === "trigger" && matchType !== "any" && splitKeywords(form.keywords).length === 0)
        return "Add at least one keyword.";
      if (s === "reply" && !form.dm_message.trim()) return "Write the DM you want to send.";
    }
    return null;
  }

  function goTo(target: number) {
    if (target > index) {
      const issue = problem(target);
      if (issue) {
        setError(issue);
        // Show the step that needs fixing
        setStepName(issue.startsWith("Add") ? "trigger" : "reply");
        return;
      }
    }
    setError(null);
    setStepName(steps[target]);
  }

  async function save() {
    const issue = problem(steps.length);
    if (issue) {
      setError(issue);
      setStepName(issue.startsWith("Add") ? "trigger" : "reply");
      return;
    }
    setError(null);
    setSaving(true);
    const body: RuleInput = { ...form, match_type: matchType, keywords: mention ? "" : form.keywords };
    try {
      const saved = editing
        ? await api.updateRule(editing.id, body)
        : await api.createRule(body);
      // Shape only: how many keywords, never which ones, and never the message text
      track(editing ? "rule_updated" : "rule_created", {
        applies_to: form.applies_to,
        match_type: matchType,
        keyword_count: mention ? 0 : splitKeywords(form.keywords).length,
        has_public_reply: Boolean(form.public_reply.trim()),
      });
      await onSaved(saved);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (step === "review") void save();
    else goTo(index + 1);
  }

  const verb = {
    comments: "comments",
    dms: "sends you a DM",
    both: "comments or DMs you",
    story_replies: "replies to your story",
    story_mentions: "mentions you in their story",
  }[form.applies_to];
  const noun = {
    comments: "comment",
    dms: "message",
    both: "comment or DM",
    story_replies: "story reply",
    story_mentions: "mention",
  }[form.applies_to];
  const MATCHES: { id: MatchType; title: string; text: string }[] = [
    { id: "contains", title: "Has a keyword", text: `A ${noun} containing any of your words` },
    { id: "exact", title: "Is a keyword", text: "Exactly one of your words, nothing else" },
    { id: "any", title: "Anything", text: `Every ${noun}, whatever it says` },
  ];
  const keywords = splitKeywords(form.keywords);
  const have = new Set(keywords.map(normalize));
  const addWords = (words: string[]) =>
    set("keywords", [...keywords, ...words.filter((w) => !have.has(normalize(w)))].join(", "));
  const removeWord = (word: string) =>
    set("keywords", keywords.filter((k) => k !== word).join(", "));
  const langs = [...new Set(keywords.map(langOf))] as Lang[];
  const asked = matchType === "any" ? "Love this! 😍" : (keywords[0] ?? "price");
  const last = index === steps.length - 1;
  const canReplyPublicly = form.applies_to === "comments" || form.applies_to === "both";

  // This automation as the server will see it, to compare with the saved ones
  const draft = useMemo<MatchRule>(
    () => ({
      id: editing?.id,
      name: form.name.trim() || keywords[0] || "This automation",
      enabled: true,
      media_id: form.applies_to === "comments" ? form.media_id : null,
      media_label: form.media_label,
      match_type: matchType,
      applies_to: form.applies_to,
      keywords: mention ? [] : parseKeywords(form.keywords),
      created_at: editing?.created_at ?? new Date().toISOString(),
      action: "reply",
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editing, form, matchType, mention],
  );
  const others = useMemo(() => rules.filter((r) => r.id !== editing?.id && r.enabled), [rules, editing]);
  // (`others` includes spam filters: findMatching and collisions skip them, Try it and
  // filterTakes use them)
  const overlaps = useMemo(() => collisions(draft, others), [draft, others]);
  const removedBy = useMemo(() => filterTakes(draft, others), [draft, others]);
  const autoName = (mention ? "" : parseKeywords(form.keywords).join(", ")).slice(0, 80) || ANY_NAME[form.applies_to];

  return (
    <form
      className="editor"
      onSubmit={submit}
      aria-label={editing ? "Edit automation" : "New automation"}
    >
      <div className="editor-head">
        <h2>{editing ? "Edit automation" : "New automation"}</h2>
        {step !== "listen" && (
          <button type="button" className="listen-chip" onClick={() => goTo(0)} title="Change where it listens">
            <Icon name={SCOPES.find((s) => s.id === form.applies_to)!.icon} size={14} />
            {SCOPES.find((s) => s.id === form.applies_to)!.label}
          </button>
        )}
      </div>

      <ol className="stepper" aria-label="Steps">
        {steps.map((s, i) => (
          <li key={s} className={i === index ? "on" : i < index ? "done" : ""}>
            <button type="button" onClick={() => goTo(i)} aria-current={i === index ? "step" : undefined}>
              <span className="stepper-dot">{i < index ? <Icon name="check" size={13} /> : i + 1}</span>
              {STEP_INFO[s].label}
            </button>
          </li>
        ))}
      </ol>

      <div className="editor-step-body">
        {step === "listen" && (
          <div className="field">
            <p className="field-label" id="listen_label">Where should it listen?</p>
            <div className="listen-grid" id="applies_to" role="radiogroup" aria-labelledby="listen_label">
              {SCOPES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={form.applies_to === s.id}
                  className={`choice listen ${form.applies_to === s.id ? "on" : ""}`}
                  onClick={() => pickScope(s.id)}
                >
                  <Icon name={s.icon} size={18} />
                  <b>{s.label}</b>
                  <span>{s.hint}</span>
                </button>
              ))}
            </div>
            <p className="muted small editor-note">
              <Icon name="heart" size={13} /> Likes can’t start an automation: Instagram doesn’t tell apps
              when someone likes a post. Ask people to comment a word instead.
            </p>
          </div>
        )}

        {step === "reel" && (
          <fieldset className="field">
            <legend className="sr-only">Which reel?</legend>
            <MediaPicker
              media={media}
              loading={mediaLoading}
              error={mediaError}
              value={form.media_id}
              onChange={pickMedia}
            />
          </fieldset>
        )}

        {step === "trigger" && (
          <>
            {form.applies_to !== "comments" && (
              <p className="muted small editor-note">
                {form.applies_to === "story_replies"
                  ? "Covers replies to any of your stories. A story reply no story automation matches still goes to your DM automations."
                  : "DM automations cover your whole inbox, because a DM doesn’t arrive under a reel."}
              </p>
            )}
            <div className="field">
              <p className="field-label" id="match_label">When someone {verb}…</p>
              <div className="choice-row" id="match_type" role="radiogroup" aria-labelledby="match_label">
                {MATCHES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={form.match_type === m.id}
                    className={`choice ${form.match_type === m.id ? "on" : ""}`}
                    onClick={() => set("match_type", m.id)}
                  >
                    <b>{m.title}</b>
                    <span>{m.text}</span>
                  </button>
                ))}
              </div>
            </div>

            {form.match_type !== "any" && (
              <div className="field">
                <label htmlFor="keywords">Keywords</label>
                <input
                  id="keywords"
                  value={form.keywords}
                  onChange={(e) => set("keywords", e.target.value)}
                  placeholder="link, price, விலை"
                  autoComplete="off"
                  autoFocus
                />
                <p className="muted small">
                  Separate with commas. Any language works; capitals, punctuation and emoji are ignored.
                </p>
                <div className="packs" role="group" aria-label="Add the usual ways to ask">
                  <span className="packs-label">Add how people ask, in all six languages:</span>
                  {PACKS.map((p) => {
                    const missing = packWords(p).filter((w) => !have.has(normalize(w)));
                    return (
                      <button
                        key={p.id}
                        type="button"
                        className={`pack ${missing.length === 0 ? "pack-done" : ""}`}
                        disabled={missing.length === 0}
                        title={packWords(p).join(", ")}
                        onClick={() => addWords(missing)}
                      >
                        <Icon name={missing.length === 0 ? "check" : "plus"} size={13} />
                        {p.label}
                      </button>
                    );
                  })}
                </div>
                {keywords.length > 0 && (
                  <>
                    <ul className="kw-chips" aria-label="Keyword list">
                      {keywords.map((k) => (
                        <li key={k} className="chip chip-x">
                          {k}
                          <button type="button" aria-label={`Remove ${k}`} onClick={() => removeWord(k)}>
                            <Icon name="x" size={11} />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <p className="muted small kw-langs">
                      Covers {langs.map((l) => LANG_NAME[l]).join(", ")}
                      {langs.some((l) => l === "ta" || l === "ml" || l === "kn" || l === "te") &&
                        ". Tamil, Malayalam, Kannada and Telugu words also catch their endings: விலை matches விலையை"}
                      .
                    </p>
                  </>
                )}
              </div>
            )}
            <Collisions items={overlaps} />
            <Removed items={removedBy} />
          </>
        )}

        {step === "reply" && (
          <div className="reply-cols">
            <div>
              <div className="field">
                <label htmlFor="dm_message">Send them this DM</label>
                <textarea
                  id="dm_message"
                  rows={4}
                  maxLength={DM_LIMIT}
                  value={form.dm_message}
                  onChange={(e) => set("dm_message", e.target.value)}
                  placeholder={
                    mention
                      ? "Thanks for the shoutout {username}! Here's 10% off 👉 https://example.com"
                      : "Hey {username}! Here's the link you asked for 👉 https://example.com"
                  }
                  autoFocus
                />
                <div className="row-between small muted">
                  <span><code>{"{username}"}</code> becomes their @handle</span>
                  <span>{form.dm_message.length}/{DM_LIMIT}</span>
                </div>
              </div>
              {canReplyPublicly && (
                <div className="field">
                  <label htmlFor="public_reply">Public reply under the comment <span className="muted">(optional)</span></label>
                  <input
                    id="public_reply"
                    maxLength={300}
                    value={form.public_reply}
                    onChange={(e) => set("public_reply", e.target.value)}
                    placeholder="Sent! Check your DMs 📩"
                  />
                </div>
              )}
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={form.once_per_person}
                  onChange={(e) => set("once_per_person", e.target.checked)}
                />
                <span>
                  <b>Send once per person</b>
                  <small className="muted">If they {mention ? "mention you" : `send another ${noun}`}, they don’t get this DM again.</small>
                </span>
              </label>
            </div>
            <div className="dm-preview" aria-label="DM preview">
              <div className="dm-preview-head">As @{PREVIEW_USERNAME} sees it</div>
              <div className="bubble">{form.dm_message.trim() ? renderMessage(form.dm_message) : "Your DM shows here."}</div>
            </div>
          </div>
        )}

        {step === "review" && (
          <div className="review">
            <InstaPreview
              profile={profile}
              appliesTo={form.applies_to}
              asked={asked}
              dm={form.dm_message}
              publicReply={canReplyPublicly ? form.public_reply : ""}
              reelThumb={form.applies_to === "comments" ? form.media_thumbnail_url : null}
              reelLabel={form.applies_to === "comments" ? null : "Any reel or post"}
            />
            <div className="review-side">
              <dl className="review-sum">
                <div><dt>Listens to</dt><dd>{SCOPES.find((s) => s.id === form.applies_to)?.label}</dd></div>
                {form.applies_to === "comments" && (
                  <div><dt>Reel</dt><dd>{form.media_label ?? "All reels & posts"}</dd></div>
                )}
                <div>
                  <dt>When</dt>
                  <dd>
                    {mention
                      ? "Every story mention"
                      : matchType === "any"
                        ? `Any ${noun}`
                        : <>{matchType === "exact" ? "Is exactly " : "Contains "}{keywords.map((k) => <span key={k} className="chip">{k}</span>)}</>}
                  </dd>
                </div>
                {form.public_reply.trim() && canReplyPublicly && (
                  <div><dt>Public reply</dt><dd>{form.public_reply}</dd></div>
                )}
                <div><dt>Repeats</dt><dd>{form.once_per_person ? "Once per person" : "Every time they ask"}</dd></div>
              </dl>
              <div className="field">
                <label htmlFor="name">Name in your list <span className="muted">(only you see it)</span></label>
                <input
                  id="name"
                  maxLength={80}
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder={autoName}
                />
              </div>
              <Collisions items={overlaps} />
              <Removed items={removedBy} />
              <TryIt
                draft={draft}
                others={others}
                mediaId={form.applies_to === "comments" ? form.media_id : null}
                dm={form.dm_message}
                safety={safety}
              />
            </div>
          </div>
        )}
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="editor-actions">
        {index > 0 ? (
          <button type="button" className="btn btn-ghost" onClick={() => goTo(index - 1)}>
            <Icon name="chevronLeft" size={16} />
            Back
          </button>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {editing ? "Cancel" : "Clear"}
          </button>
        )}
        {last ? (
          <button type="submit" className="btn btn-primary" disabled={saving}>
            <Icon name="check" size={17} />
            {saving ? "Saving…" : editing ? "Save changes" : "Create automation"}
          </button>
        ) : (
          <>
            {editing && (
              <button type="button" className="btn btn-ghost btn-save-now" disabled={saving} onClick={() => void save()}>
                {saving ? "Saving…" : "Save changes"}
              </button>
            )}
            <button type="submit" className="btn btn-primary">
              Next: {STEP_INFO[steps[index + 1]].label}
              <Icon name="chevronRight" size={16} />
            </button>
          </>
        )}
      </div>
    </form>
  );
}
