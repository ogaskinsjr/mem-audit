// Where an audited entry belongs under the DocuSOR rule: knowledge about the app is
// shared through DocuSOR; anything about one agent, person or machine stays local.
// Pure mapping over a verdict; mem-audit itself still never edits memory.

export const DESTINATIONS = {
  redact: { destination: "secret", action: "remove-secret" },
  contradiction: { destination: "docusor", action: "correct" },
  stale: { destination: "docusor", action: "correct" },
  superseded: { destination: "docusor", action: "correct" },
  conflict: { destination: "docusor", action: "correct" },
  misplaced: { destination: "docusor", action: "move" },
  narrowed: { destination: "docusor", action: "share" },
  "repo-fact": { destination: "docusor", action: "share" },
  duplicate: { destination: "docusor", action: "share" },
  guidance: { destination: "rationale", action: "share" },
  "keep-local": { destination: "local", action: "keep" },
  history: { destination: "history", action: "delete" },
  review: { destination: "review", action: "ask" },
  // Only with auditNotes({ reference }): DocuSOR already holds the fact, so nothing is saved.
  hosted: { destination: "hosted", action: "delete" },
  "hosted-conflict": { destination: "hosted", action: "correct" },
  pending: { destination: "hosted", action: "delete" },
};

/** Destinations whose text may leave the machine; secrets, local and history notes never do. */
export const SHAREABLE = new Set(["docusor", "rationale"]);

/**
 * @param {{verdict: string, findings?: Array<{type: string, message: string}>, anchors?: Array}} e audited entry
 * @returns {{destination: string, action: string, target_repo?: string, correction?: string}}
 */
export function routeEntry(e) {
  const route = { ...(DESTINATIONS[e.verdict] ?? DESTINATIONS.review) };
  if (route.action === "move") {
    const target = (e.anchors ?? []).find((a) => a.status === "elsewhere" && a.repo)?.repo;
    if (target) route.target_repo = target;
  }
  if (route.action === "correct") {
    const finding = (e.findings ?? []).find((f) => f.type === e.verdict);
    if (finding) route.correction = finding.message;
  }
  if (route.destination === "hosted") {
    const finding = (e.findings ?? []).find((f) => f.type === e.verdict);
    if (finding?.refId) route.reference = finding.refId;
  }
  return route;
}
