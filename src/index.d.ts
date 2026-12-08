export type Verdict =
  | "redact" | "contradiction" | "stale" | "superseded" | "conflict" | "misplaced" | "narrowed"
  | "keep-local" | "guidance" | "repo-fact" | "duplicate" | "history" | "review"
  | "hosted" | "hosted-conflict" | "pending";

export type Destination = "docusor" | "rationale" | "local" | "secret" | "history" | "review" | "hosted";
export type Action = "share" | "correct" | "move" | "keep" | "delete" | "remove-secret" | "ask";

export interface Anchor {
  kind: string;
  value: string;
  status?: string;
  repo?: string;
  local?: boolean;
  commit?: string | null;
}

export interface Finding {
  type: string;
  message: string;
  ref?: string;
  refId?: string;
}

export interface Route {
  destination: Destination;
  action: Action;
  target_repo?: string;
  correction?: string;
  /** For destination "hosted": the `id` of the reference that already holds the fact. */
  reference?: string;
}

export interface AuditedEntry extends Route {
  text: string;
  kind: string;
  file: string;
  line?: number;
  section: string[];
  label: string;
  source: string;
  scope: string;
  note: number;
  verdict: Verdict;
  reason: string;
  anchors: Anchor[];
  findings: Finding[];
  secrets: Secret[];
}

/** `value` is the raw match: never log or return it; show `masked` or use maskSecrets(). */
export interface Secret {
  kind: string;
  value: string;
  masked: string;
}

export interface Summary {
  total: number;
  counts: Partial<Record<Verdict, number>>;
  problems: number;
  private_total: number;
  not_agent_memory: number;
  restates: number;
  still_present: number;
}

export interface Note {
  text: string;
  label?: string;
  /** "repo" (default), "user", "committed", ... */
  scope?: string;
  source?: string;
}

/** Opaque repo index from indexFiles(). */
export interface RepoIndex {
  name: string;
  root: string | null;
  partial: boolean;
  files: Set<string>;
}

/** What DocuSOR already holds for the repo. `kind` defaults to "verified"; `id` comes back as `reference`. */
export interface Reference {
  text: string;
  label?: string;
  kind?: "verified" | "pending";
  id?: string;
}

export const VERDICTS: Verdict[];
/** Verdicts only auditNotes({ reference }) produces. */
export const REFERENCE_VERDICTS: Verdict[];
export const DESTINATIONS: Record<Verdict, { destination: Destination; action: Action }>;
export const SHAREABLE: Set<Destination>;
export const SOURCES: string[];

export function routeEntry(e: { verdict: string; findings?: Finding[]; anchors?: Anchor[] }): Route;

export function auditNotes(
  notes: Note[],
  opts?: { roots?: string[]; repos?: RepoIndex[]; siblings?: boolean; ignore?: string[]; localFs?: boolean; reference?: Reference[] },
): { repos: string[]; entries: AuditedEntry[]; summary: Summary };

export function shareable<T extends { destination?: string; verdict: string }>(entries: T[]): T[];

export function indexFiles(repo: { name: string; paths: string[]; contents?: Record<string, string> }): RepoIndex;

export function memoryPathScope(filePath: string): { source: string; scope: string; committed: boolean } | null;

export function extractAnchors(text: string): Anchor[];

export function maskSecrets(text: string, secrets: Secret[]): string;
