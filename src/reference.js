// Notes compared with what DocuSOR already holds for the repo: its verified context, and facts other
// agents saved that still wait for a check. The code wins over verified context; verified context wins
// over a note.
import { extractFacts } from "./facts.js";

export const REFERENCE_VERDICTS = ["hosted", "hosted-conflict", "pending"];

const SAME = new Set(["restates", "duplicate"]);
const DIFFERENT = new Set(["conflict", "superseded", "contradiction"]);
const where = (e) => `${e.label}:${e.line}`;
const clip = (t) => {
  const s = t.replace(/\s+/g, " ").trim();
  return `"${s.length > 140 ? `${s.slice(0, 137)}...` : s}"`;
};
const factKey = (f) => `${f.type}\u0000${f.subject}\u0000${f.cond}`;
// A bare `VAR=value` is one setting someone used, and a one-word prose subject is too vague to compare.
const comparable = (f) => f.explicit !== false && f.type !== "count" && (f.type !== "prose" || f.subject.includes(" "));

/**
 * @param {Array} notes audited note entries
 * @param {Array} refs  audited reference entries, each with `reference` ("verified" | "pending") and `refId`
 */
export function compareWithReference(notes, refs) {
  if (!refs.length) return;
  const refAt = new Map(refs.map((r) => [where(r), r]));
  const noteAt = new Map(notes.map((n) => [where(n), n]));
  const pairs = new Map();
  const pair = (n, r, type, value) => {
    if (!pairs.has(n)) pairs.set(n, []);
    pairs.get(n).push({ r, type, value });
  };
  // Pairs the consistency checks found, in either direction.
  for (const n of notes) for (const f of n.findings) if (f.ref && refAt.has(f.ref)) pair(n, refAt.get(f.ref), f.type);
  for (const r of refs) for (const f of r.findings) if (f.ref && noteAt.has(f.ref)) pair(noteAt.get(f.ref), r, f.type);
  // Same subject with the same or a different value, whatever else the checks concluded.
  const refFacts = new Map();
  for (const r of refs) {
    if (r.kind === "heading") continue;
    for (const g of extractFacts(r).filter(comparable)) {
      if (!refFacts.has(factKey(g))) refFacts.set(factKey(g), []);
      refFacts.get(factKey(g)).push({ g, r });
    }
  }
  for (const n of notes) {
    if (n.kind === "heading") continue;
    for (const f of extractFacts(n).filter(comparable)) {
      for (const { g, r } of refFacts.get(factKey(f)) ?? []) pair(n, r, g.norm === f.norm ? "restates" : "conflict", f.value);
    }
  }

  for (const [n, list] of pairs) {
    if (n.kind === "heading" || n.scope === "user") continue;
    // A secret, or something the code itself shows, keeps its own verdict and correction.
    if (n.findings.some((f) => f.type === "secret" || f.code)) continue;
    const pick = (kind, types) => list.find((p) => p.r.reference === kind && types.has(p.type)
      // The code confirming the note's value outranks a verified doc that says otherwise.
      && !(p.value && (n.checked ?? []).some((c) => c.includes(`\`${p.value}\``))));
    const differs = pick("verified", DIFFERENT);
    const same = pick("verified", SAME);
    const pending = pick("pending", SAME);
    const [verdict, p, message] = differs
      ? ["hosted-conflict", differs, `DocuSOR's verified context says otherwise (${where(differs.r)}): ${clip(differs.r.text)}`]
      : same
        ? ["hosted", same, `already in DocuSOR's verified context (${where(same.r)}): ${clip(same.r.text)}`]
        : pending
          ? ["pending", pending, `another agent already saved this; it waits for a check (${where(pending.r)}): ${clip(pending.r.text)}`]
          : [null, null, null];
    if (!verdict) continue;
    n.findings.push({ type: verdict, message, ref: where(p.r), refId: p.r.refId });
    n.verdict = verdict;
    n.reason = message;
  }
}
