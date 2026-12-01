import { useState, type FormEvent } from "react";
import { track } from "../analytics";
import { api } from "../api";
import { Icon, type IconName } from "../icons";
import {
  mediaLabel,
  mediaThumb,
  PREVIEW_USERNAME,
  renderMessage,
} from "../format";
import type { AppliesTo, MatchType, Media, Rule, RuleInput } from "../types";
import InstaPreview, { type Profile } from "./InstaPreview";
import MediaPicker from "./MediaPicker";

const DM_LIMIT = 1000;

export const SCOPES: { id: AppliesTo; label: string; hint: string }[] = [
  { id: "comments", label: "Comments", hint: "On your reels and posts" },
  { id: "dms", label: "DMs", hint: "Messages in your inbox" },
  { id: "both", label: "Both", hint: "Comments and DMs" },
];

type Step = "reel" | "trigger" | "reply" | "review";
const STEP_INFO: Record<Step, { label: string; icon: IconName }> = {
  reel: { label: "Reel", icon: "video" },
  trigger: { label: "Trigger", icon: "key" },
  reply: { label: "Reply", icon: "message" },
  review: { label: "Review", icon: "check" },
};

interface Props {
  media: Media[];
  mediaLoading: boolean;
  mediaError: string | null;
  editing: Rule | null;
  /** Where a new automation listens: the group it was started from. */
  scope?: AppliesTo;
  /** The Comments / DMs / Both switch. The dashboard's group tabs already choose it for
      a new automation, so there it only shows while editing (to move one). */
  showScope?: boolean;
  /** The signed-in account, drawn into the review mockups. */
  profile?: Profile;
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
  };
}

const splitKeywords = (text: string) =>
  text
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

/**
 * The automation editor, one step at a time so each part gets the whole panel: the reel
 * (big 9:16 tiles, search and dates), the trigger, the reply, then a review drawn as
 * Instagram. Picking a reel moves on by itself, Enter moves to the next step, and any
 * step can be opened from the stepper.
 */
export default function RuleForm({
  media,
  mediaLoading,
  mediaError,
  editing,
  scope = "comments",
  showScope = true,
  profile = { username: "your.shop", picture: null },
  onSaved,
  onCancel,
}: Props) {
  const [form, setForm] = useState<RuleInput>(() => initialForm(editing, scope));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const steps: Step[] =
    form.applies_to === "comments"
      ? ["reel", "trigger", "reply", "review"]
      : ["trigger", "reply", "review"];
  const [stepName, setStepName] = useState<Step>(steps[0]);
  const step = steps.includes(stepName) ? stepName : steps[0];
  const index = steps.indexOf(step);

  const set = <K extends keyof RuleInput>(key: K, value: RuleInput[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  function pickScope(applies_to: AppliesTo) {
    setForm((f) => ({
      ...f,
      applies_to,
      // A DM doesn't arrive under a reel, so the server refuses a DM rule pinned to one.
      ...(applies_to === "comments"
        ? {}
        : { media_id: null, media_label: null, media_thumbnail_url: null }),
      // ...and there is no comment under it to answer publicly.
      ...(applies_to === "dms" ? { public_reply: "" } : {}),
    }));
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

  /** The first problem with the steps before `upto`, if any. */
  function problem(upto: number): string | null {
    for (const s of steps.slice(0, upto)) {
      if (s === "trigger" && form.match_type !== "any" && splitKeywords(form.keywords).length === 0)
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
    try {
      const saved = editing
        ? await api.updateRule(editing.id, form)
        : await api.createRule(form);
      // Shape only: how many keywords, never which ones, and never the message text
      track(editing ? "rule_updated" : "rule_created", {
        applies_to: form.applies_to,
        match_type: form.match_type,
        keyword_count: splitKeywords(form.keywords).length,
        has_public_reply: Boolean(form.public_reply.trim()),
      });
      setForm(initialForm(null, form.applies_to));
      setStepName(form.applies_to === "comments" ? "reel" : "trigger");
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

  const verb =
    form.applies_to === "dms"
      ? "sends you a DM"
      : form.applies_to === "both"
        ? "comments or DMs you"
        : "comments";
  const noun =
    form.applies_to === "dms" ? "message" : form.applies_to === "both" ? "comment or DM" : "comment";
  const MATCHES: { id: MatchType; title: string; text: string }[] = [
    { id: "contains", title: "Has a keyword", text: `A ${noun} containing any of your words` },
    { id: "exact", title: "Is a keyword", text: "Exactly one of your words, nothing else" },
    { id: "any", title: "Anything", text: `Every ${noun}, whatever it says` },
  ];
  const keywords = splitKeywords(form.keywords);
  const asked = form.match_type === "any" ? "Love this! 😍" : (keywords[0] ?? "price");
  const last = index === steps.length - 1;

  return (
    <form
      className="editor"
      onSubmit={submit}
      aria-label={editing ? "Edit automation" : "New automation"}
    >
      <div className="editor-head">
        <h2>{editing ? "Edit automation" : "New automation"}</h2>
        {showScope && (
          <div className="seg" id="applies_to" role="radiogroup" aria-label="Where should this listen?">
            {SCOPES.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={form.applies_to === s.id}
                title={s.hint}
                className={form.applies_to === s.id ? "on" : ""}
                onClick={() => pickScope(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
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
                DM automations cover your whole inbox, because a DM doesn’t arrive under a reel.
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
                {keywords.length > 0 && (
                  <p className="kw-chips">
                    {keywords.map((k) => <span key={k} className="chip">{k}</span>)}
                  </p>
                )}
              </div>
            )}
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
                  placeholder="Hey {username}! Here's the link you asked for 👉 https://example.com"
                  autoFocus
                />
                <div className="row-between small muted">
                  <span><code>{"{username}"}</code> becomes their @handle</span>
                  <span>{form.dm_message.length}/{DM_LIMIT}</span>
                </div>
              </div>
              <div className="field-pair">
                {form.applies_to !== "dms" && (
                  <div className="field">
                    <label htmlFor="public_reply">Public reply <span className="muted">(optional)</span></label>
                    <input
                      id="public_reply"
                      maxLength={300}
                      value={form.public_reply}
                      onChange={(e) => set("public_reply", e.target.value)}
                      placeholder="Sent! Check your DMs 📩"
                    />
                  </div>
                )}
                <div className="field">
                  <label htmlFor="name">Name <span className="muted">(optional)</span></label>
                  <input
                    id="name"
                    maxLength={80}
                    value={form.name}
                    onChange={(e) => set("name", e.target.value)}
                    placeholder="e.g. Price reel"
                  />
                </div>
              </div>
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
              publicReply={form.applies_to === "dms" ? "" : form.public_reply}
              reelThumb={form.applies_to === "comments" ? form.media_thumbnail_url : null}
              reelLabel={form.applies_to === "comments" ? null : "Any reel or post"}
            />
            <dl className="review-sum">
              <div><dt>Listens to</dt><dd>{SCOPES.find((s) => s.id === form.applies_to)?.hint}</dd></div>
              {form.applies_to === "comments" && (
                <div><dt>Reel</dt><dd>{form.media_label ?? "All reels & posts"}</dd></div>
              )}
              <div>
                <dt>When</dt>
                <dd>
                  {form.match_type === "any"
                    ? `Any ${noun}`
                    : <>{form.match_type === "exact" ? "Is exactly " : "Contains "}{keywords.map((k) => <span key={k} className="chip">{k}</span>)}</>}
                </dd>
              </div>
              {form.public_reply.trim() && form.applies_to !== "dms" && (
                <div><dt>Public reply</dt><dd>{form.public_reply}</dd></div>
              )}
              <div><dt>Name</dt><dd>{form.name.trim() || keywords[0] || "Untitled"}</dd></div>
            </dl>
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
              <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => void save()}>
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
