import { useState, type FormEvent } from "react";
import { api } from "../api";
import { mediaLabel } from "../format";
import type { Media, TestResult } from "../types";

export default function CommentTester({ media }: { media: Media[] }) {
  const DM = "__dm__";
  const [text, setText] = useState("");
  const [where, setWhere] = useState("");
  const [result, setResult] = useState<TestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setError(null);
    try {
      const isDm = where === DM;
      setResult(
        await api.testComment(
          text,
          isDm ? null : where || null,
          isDm ? "dm" : "comment",
        ),
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form onSubmit={submit} aria-label="Test an automation">
      <h2>Test an automation</h2>
      <p className="muted small">
        Check what would happen, without sending anything.
      </p>
      <div className="tester-row">
        <select
          aria-label="What to test"
          value={where}
          onChange={(e) => {
            setWhere(e.target.value);
            setResult(null);
          }}
        >
          <optgroup label="A comment on…">
            <option value="">Another reel (not listed)</option>
            {media.map((m) => (
              <option key={m.id} value={m.id}>
                {mediaLabel(m)}
              </option>
            ))}
          </optgroup>
          <optgroup label="Or…">
            <option value={DM}>A direct message</option>
          </optgroup>
        </select>
        <input
          aria-label="Text to test"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setResult(null);
          }}
          placeholder={
            where === DM
              ? 'Type a DM, e.g. "how much?"'
              : 'Type a comment, e.g. "Link pls 🙏"'
          }
        />
        <button type="submit" className="btn btn-ghost" disabled={!text.trim()}>
          Test
        </button>
      </div>
      {error && <p className="error small">{error}</p>}
      {result && (
        <div
          className={`tester-result ${result.matched ? "ok" : "no"}`}
          role="status"
        >
          {result.matched && result.rule ? (
            <>
              <div>
                ✅ Matches <strong>{result.rule.name}</strong>. They would get:
              </div>
              <div className="bubble bubble-sm">{result.dm}</div>
              {result.public_reply && (
                <div className="muted small">
                  Public reply: {result.public_reply}
                </div>
              )}
            </>
          ) : (
            <div>
              No automation matches this {where === DM ? "message" : "comment"}.
              Nothing would be sent.
            </div>
          )}
        </div>
      )}
    </form>
  );
}
