import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { track } from "../analytics";
import { api } from "../api";
import { Icon } from "../icons";
import { mediaLabel, mediaThumb } from "../format";
import {
  CATCH_LABEL,
  collisions,
  findFilter,
  findMatching,
  parseKeywords,
  type MatchRule,
} from "../matcher";
import type { Action, Catch, Media, Rule, RuleInput } from "../types";
import MediaPicker from "./MediaPicker";

/** What a spam filter can catch besides its words, in the order people think of them. */
export const CATCHES: { id: Catch; label: string; hint: string }[] = [
  { id: "links", label: "Links and phone numbers", hint: "“check my bio bit.ly/…”, “WhatsApp +91 98…”" },
  { id: "mentions", label: "Tagging 3 or more accounts", hint: "“@a @b @c look at this”" },
  { id: "repeats", label: "The same comment again", hint: "From the same person within a day" },
  { id: "blocked", label: "Anything from accounts you never answer", hint: "The list in Reply limits" },
];

export const ACTIONS: { id: Exclude<Action, "reply">; label: string; text: string }[] = [
  { id: "hide", label: "Hide it", text: "Only they still see it, so they don’t just post again. Undo any time in Activity." },
  { id: "delete", label: "Delete it", text: "Gone for everyone. Can’t be undone." },
];

type Step = "reel" | "catch" | "action" | "review";
const STEPS: Step[] = ["reel", "catch", "action", "review"];
const LABEL: Record<Step, string> = { reel: "Reel", catch: "Catch", action: "Action", review: "Review" };

interface Props {
  media: Media[];
  mediaLoading: boolean;
  mediaError: string | null;
  editing: Rule | null;
  rules?: Rule[];
  onDirtyChange?: (dirty: boolean) => void;
  onSaved: (rule: Rule) => void | Promise<void>;
  onCancel: () => void;
}

function initialForm(rule: Rule | null): RuleInput {
  return {
    name: rule?.name ?? "",
    media_id: rule?.media_id ?? null,
    media_label: rule?.media_label ?? null,
    media_thumbnail_url: rule?.media_thumbnail_url ?? null,
    match_type: "contains",
    applies_to: "comments",
    keywords: rule?.keywords.join(", ") ?? "",
    dm_message: "",
    public_reply: "",
    once_per_person: false,
    action: rule && rule.action !== "reply" ? rule.action : "hide",
    catches: rule?.catches ?? ["links"],
  };
}

/** The name the server gives a filter left unnamed: "Hide: scam, links". */
export function autoFilterName(action: Action, keywords: string[], catches: Catch[]): string {
  const what = [...keywords, ...catches.map((c) => CATCH_LABEL[c])];
  return `${action === "delete" ? "Delete" : "Hide"}: ${what.join(", ")}`.slice(0, 80);
}

/** Type a comment and see whether a filter removes it, or an auto-reply answers it. */
function TryComment({ draft, others, mediaId }: { draft: MatchRule; others: MatchRule[]; mediaId: string | null }) {
  const [text, setText] = useState("");
  let result: ReactNode = null;
  if (text.trim()) {
    const caught = findFilter([...others, draft], mediaId, text);
    const verb = (r: MatchRule) => (r.action === "delete" ? "deletes" : "hides");
    if (caught?.rule === draft) {
      result = <p className="try-ok"><Icon name="check" size={15} /> This filter {verb(draft)} it: {caught.reason}.</p>;
    } else if (caught) {
      result = <p className="try-no"><b>{caught.rule.name}</b> {verb(caught.rule)} it first: {caught.reason}.</p>;
    } else {
      const reply = findMatching(others, mediaId, text, "comment");
      result = reply ? (
        <p className="try-no">Not caught. Your auto-reply <b>{reply.name}</b> answers it.</p>
      ) : (
        <p className="try-no">Not caught. It stays up.</p>
      );
    }
  }
  return (
    <section className="try" aria-label="Try it">
      <p className="try-title"><Icon name="flask" size={15} /> Try it <span className="muted">· nothing is removed</span></p>
      <input
        aria-label="Try a comment"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Type a comment, e.g. “DM me for collab bit.ly/x”"
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
      />
      <div role="status" aria-live="polite" className="try-result">{result}</div>
      <p className="muted small">Repeats and blocked accounts depend on who wrote it, so they show up only on Instagram.</p>
    </section>
  );
}

/**
 * The spam filter editor: which reel, what to catch, hide or delete, then a review with a
 * "Try it" box. A filter on one reel beats one on all reels, so each reel can be stricter.
 */
export default function FilterForm({ media, mediaLoading, mediaError, editing, rules = [], onDirtyChange, onSaved, onCancel }: Props) {
  const [initial] = useState<RuleInput>(() => initialForm(editing));
  const [form, setForm] = useState<RuleInput>(initial);
  const [step, setStep] = useState<Step>(editing ? "catch" : "reel");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const index = STEPS.indexOf(step);
  const last = index === STEPS.length - 1;

  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  const set = <K extends keyof RuleInput>(key: K, value: RuleInput[K]) => setForm((f) => ({ ...f, [key]: value }));
  const keywords = parseKeywords(form.keywords);
  const toggleCatch = (c: Catch, on: boolean) =>
    set("catches", on ? CATCHES.map((x) => x.id).filter((x) => x === c || form.catches.includes(x)) : form.catches.filter((x) => x !== c));

  const problem = () => (keywords.length === 0 && form.catches.length === 0 ? "Add a word, or pick something to catch." : null);

  function goTo(target: number) {
    if (target > STEPS.indexOf("catch") && index <= STEPS.indexOf("catch")) {
      const issue = problem();
      if (issue) {
        setError(issue);
        setStep("catch");
        return;
      }
    }
    setError(null);
    setStep(STEPS[target]);
  }

  function pickMedia(m: Media | null) {
    setForm((f) => ({
      ...f,
      media_id: m?.id ?? null,
      media_label: m ? mediaLabel(m) : null,
      media_thumbnail_url: m ? (mediaThumb(m) ?? null) : null,
    }));
    setStep("catch");
  }

  async function save() {
    const issue = problem();
    if (issue) {
      setError(issue);
      setStep("catch");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const saved = editing ? await api.updateRule(editing.id, form) : await api.createRule(form);
      track(editing ? "filter_updated" : "filter_created", {
        action: form.action,
        catches: form.catches.join(","),
        keyword_count: keywords.length,
        pinned: Boolean(form.media_id),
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
    if (last) void save();
    else goTo(index + 1);
  }

  const autoName = autoFilterName(form.action, keywords, form.catches);
  const draft = useMemo<MatchRule>(
    () => ({
      id: editing?.id,
      name: form.name.trim() || "This filter",
      enabled: true,
      media_id: form.media_id,
      media_label: form.media_label,
      match_type: "contains",
      applies_to: "comments",
      keywords: parseKeywords(form.keywords),
      created_at: editing?.created_at ?? new Date().toISOString(),
      action: form.action,
      catches: form.catches,
    }),
    [editing, form],
  );
  const others = useMemo(() => rules.filter((r) => r.id !== editing?.id && r.enabled), [rules, editing]);
  const overlaps = useMemo(() => collisions(draft, others), [draft, others]);
  const beaten = overlaps.filter((c) => c.loses);

  return (
    <form className="editor" onSubmit={submit} aria-label={editing ? "Edit spam filter" : "New spam filter"}>
      <div className="editor-head">
        <h2>{editing ? "Edit spam filter" : "New spam filter"}</h2>
        <span className="listen-chip listen-chip-static">
          <Icon name="shield" size={14} />
          Comments
        </span>
      </div>

      <ol className="stepper" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i === index ? "on" : i < index ? "done" : ""}>
            <button type="button" onClick={() => goTo(i)} aria-current={i === index ? "step" : undefined}>
              <span className="stepper-dot">{i < index ? <Icon name="check" size={13} /> : i + 1}</span>
              {LABEL[s]}
            </button>
          </li>
        ))}
      </ol>

      <div className="editor-step-body">
        {step === "reel" && (
          <fieldset className="field">
            <legend className="sr-only">Which reel?</legend>
            <p className="muted small editor-note">
              A filter on one reel goes first there, so a reel that draws spam can be stricter than the rest.
            </p>
            <MediaPicker media={media} loading={mediaLoading} error={mediaError} value={form.media_id} onChange={pickMedia} />
          </fieldset>
        )}

        {step === "catch" && (
          <>
            <div className="field">
              <label htmlFor="filter_words">Remove comments with these words</label>
              <input
                id="filter_words"
                value={form.keywords}
                onChange={(e) => set("keywords", e.target.value)}
                placeholder="scam, fake, promote, ஃப்ரீ"
                autoComplete="off"
                autoFocus
              />
              <p className="muted small">Separate with commas. Matched like keywords, in all six languages.</p>
            </div>
            <div className="field" role="group" aria-labelledby="also_label">
              <p className="field-label" id="also_label">Also remove</p>
              <div className="mod-checks">
                {CATCHES.map(({ id, label, hint }) => (
                  <label key={id} className="mod-check">
                    <input type="checkbox" checked={form.catches.includes(id)} onChange={(e) => toggleCatch(id, e.target.checked)} />
                    <span>
                      {label}
                      <small className="muted">{hint}</small>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            {beaten.length > 0 && (
              <div className="collide collide-lose" role="status">
                <p className="collide-title"><Icon name="alert" size={15} /> Another filter gets some of these first</p>
                <ul>
                  {beaten.map((c) => (
                    <li key={c.other.id}>
                      <b>{c.other.name}</b> {c.other.action === "delete" ? "deletes" : "hides"} {c.example} first, because{" "}
                      {c.because === "pinned" ? "it’s set to its reel" : "it was made first"}.
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {step === "action" && (
          <div className="field">
            <p className="field-label" id="action_label">What should happen to a caught comment?</p>
            <div className="choice-row choice-row-2" role="radiogroup" aria-labelledby="action_label">
              {ACTIONS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={form.action === a.id}
                  className={`choice ${form.action === a.id ? "on" : ""}`}
                  onClick={() => set("action", a.id)}
                >
                  <b>{a.label}</b>
                  <span>{a.text}</span>
                </button>
              ))}
            </div>
            <p className="muted small editor-note">
              Either way it never gets a DM. Only new comments are checked, not ones already there or on ads.
            </p>
          </div>
        )}

        {step === "review" && (
          <div className="review review-filter">
            <div className="review-side">
              <dl className="review-sum">
                <div><dt>Reel</dt><dd>{form.media_label ?? "All reels & posts"}</dd></div>
                <div>
                  <dt>Catches</dt>
                  <dd>
                    {keywords.map((k) => <span key={k} className="chip">{k}</span>)}
                    {form.catches.map((c) => <span key={c} className="chip chip-soft">{CATCH_LABEL[c]}</span>)}
                  </dd>
                </div>
                <div><dt>Then</dt><dd>{form.action === "delete" ? "Deletes it" : "Hides it"}</dd></div>
              </dl>
              <div className="field">
                <label htmlFor="filter_name">Name in your list <span className="muted">(only you see it)</span></label>
                <input id="filter_name" maxLength={80} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder={autoName} />
              </div>
            </div>
            <TryComment draft={draft} others={others} mediaId={form.media_id} />
          </div>
        )}
      </div>

      {error && <p className="error" role="alert">{error}</p>}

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
            {saving ? "Saving…" : editing ? "Save changes" : "Create filter"}
          </button>
        ) : (
          <>
            {editing && (
              <button type="button" className="btn btn-ghost btn-save-now" disabled={saving} onClick={() => void save()}>
                {saving ? "Saving…" : "Save changes"}
              </button>
            )}
            <button type="submit" className="btn btn-primary">
              Next: {LABEL[STEPS[index + 1]]}
              <Icon name="chevronRight" size={16} />
            </button>
          </>
        )}
      </div>
    </form>
  );
}
