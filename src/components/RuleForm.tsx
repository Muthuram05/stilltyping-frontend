import { useState, type FormEvent } from "react";
import { track } from "../analytics";
import { api } from "../api";
import { Icon } from "../icons";
import {
  mediaLabel,
  mediaThumb,
  PREVIEW_USERNAME,
  renderMessage,
} from "../format";
import type { AppliesTo, MatchType, Media, Rule, RuleInput } from "../types";
import MediaPicker from "./MediaPicker";

const DM_LIMIT = 1000;

export const SCOPES: { id: AppliesTo; label: string; hint: string }[] = [
  { id: "comments", label: "Comments", hint: "On your reels and posts" },
  { id: "dms", label: "DMs", hint: "Messages in your inbox" },
  { id: "both", label: "Both", hint: "Comments and DMs" },
];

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

/**
 * The automation editor. Two columns, so the whole thing fits on a laptop screen
 * without scrolling: left is *when* (where, which reel, which words), right is *what*
 * (the DM, the optional public reply). One click saves.
 */
export default function RuleForm({
  media,
  mediaLoading,
  mediaError,
  editing,
  scope = "comments",
  showScope = true,
  onSaved,
  onCancel,
}: Props) {
  const [form, setForm] = useState<RuleInput>(() => initialForm(editing, scope));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const keywords = form.keywords
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);
    if (form.match_type !== "any" && keywords.length === 0)
      return setError("Add at least one keyword.");
    if (!form.dm_message.trim())
      return setError("Write the DM you want to send.");

    setSaving(true);
    try {
      const saved = editing
        ? await api.updateRule(editing.id, form)
        : await api.createRule(form);
      // Shape only: how many keywords, never which ones, and never the message text
      track(editing ? "rule_updated" : "rule_created", {
        applies_to: form.applies_to,
        match_type: form.match_type,
        keyword_count: keywords.length,
        has_public_reply: Boolean(form.public_reply.trim()),
      });
      setForm(initialForm(null, form.applies_to));
      await onSaved(saved);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const keywordsHidden = form.match_type === "any";
  const showMedia = form.applies_to === "comments";
  const verb =
    form.applies_to === "dms"
      ? "sends you a DM"
      : form.applies_to === "both"
        ? "comments or DMs you"
        : "comments";
  const noun =
    form.applies_to === "dms"
      ? "message"
      : form.applies_to === "both"
        ? "comment or DM"
        : "comment";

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

      <div className="editor-cols">
        <div className="editor-col">
          <p className="editor-step"><span>1</span>When</p>
          {showMedia ? (
            <fieldset className="field">
              <legend>Which reel?</legend>
              <MediaPicker
                media={media}
                loading={mediaLoading}
                error={mediaError}
                value={form.media_id}
                onChange={pickMedia}
              />
            </fieldset>
          ) : (
            <p className="muted small editor-note">
              DM automations cover your whole inbox, because a DM doesn’t arrive under a reel.
            </p>
          )}

          <div className="field">
            <label htmlFor="match_type">When someone {verb}…</label>
            <select
              id="match_type"
              value={form.match_type}
              onChange={(e) => set("match_type", e.target.value as MatchType)}
            >
              <option value="contains">
                a {noun} containing any of these words
              </option>
              <option value="exact">
                exactly one of these words (nothing else)
              </option>
              <option value="any">anything at all</option>
            </select>
          </div>

          {!keywordsHidden && (
            <div className="field">
              <label htmlFor="keywords">Keywords</label>
              <input
                id="keywords"
                value={form.keywords}
                onChange={(e) => set("keywords", e.target.value)}
                placeholder="link, price, விலை"
                autoComplete="off"
              />
              <p className="muted small">
                Separate with commas. Any language works.
              </p>
            </div>
          )}

          <div className="field-pair">
            {form.applies_to !== "dms" && (
              <div className="field">
                <label htmlFor="public_reply">
                  Public reply <span className="muted">(optional)</span>
                </label>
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
              <label htmlFor="name">
                Name <span className="muted">(optional)</span>
              </label>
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

        <div className="editor-col">
          <p className="editor-step"><span>2</span>Reply</p>
          <div className="field">
            <label htmlFor="dm_message">Send them this DM</label>
            <textarea
              id="dm_message"
              rows={3}
              maxLength={DM_LIMIT}
              value={form.dm_message}
              onChange={(e) => set("dm_message", e.target.value)}
              placeholder="Hey {username}! Here's the link you asked for 👉 https://example.com"
            />
            <div className="row-between small muted">
              <span>
                <code>{"{username}"}</code> becomes their @handle
              </span>
              <span>
                {form.dm_message.length}/{DM_LIMIT}
              </span>
            </div>
          </div>

          {form.dm_message.trim() && (
            <div className="dm-preview" aria-label="DM preview">
              <div className="dm-preview-head">As @{PREVIEW_USERNAME} sees it</div>
              <div className="bubble">{renderMessage(form.dm_message)}</div>
            </div>
          )}

        </div>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="editor-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          <Icon name="check" size={17} />
          {saving ? "Saving…" : editing ? "Save changes" : "Create automation"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          {editing ? "Cancel" : "Clear"}
        </button>
      </div>
    </form>
  );
}
