import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { auditNotes, DESTINATIONS, indexFiles, memoryPathScope, routeEntry, shareable, VERDICTS } from "../src/index.js";

const FAKE_STRIPE = `sk_live_${"A1b2C3d4E5f6G7h8I9j0K1l2"}`;

function repo() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mem-audit-notes-")));
  const write = (rel, content) => {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  };
  write("package.json", JSON.stringify({ name: "notes-app", scripts: { dev: "node src/server.ts" } }));
  write("src/server.ts", "export function startServer() { app.get('/api/users/list', handler); }\n");
  return root;
}

const byText = (r, needle) => r.entries.find((e) => e.text.includes(needle));

test("every verdict has a destination", () => {
  for (const v of VERDICTS) assert.ok(DESTINATIONS[v], `no destination for ${v}`);
});

test("auditNotes routes app knowledge to DocuSOR and keeps the rest local", () => {
  const r = auditNotes([
    { text: "- `startServer()` boots the API in `src/server.ts`" },
    { text: "- never edit `src/server.ts` by hand because codegen owns it" },
    { text: "- `src/legacy.ts` holds the old router" },
    { text: "- The user prefers terse answers" },
    { text: `- deploy key ${FAKE_STRIPE}` },
  ], { roots: [repo()] });

  assert.equal(byText(r, "startServer").destination, "docusor");
  assert.equal(byText(r, "startServer").action, "share");
  assert.equal(byText(r, "codegen").destination, "rationale");
  const stale = byText(r, "legacy.ts");
  assert.equal(stale.destination, "docusor");
  assert.equal(stale.action, "correct");
  assert.match(stale.correction, /legacy\.ts/);
  assert.equal(byText(r, "terse").destination, "local");
  assert.equal(byText(r, "deploy key").destination, "secret");
});

test("shareable never includes secrets, local or history notes", () => {
  const r = auditNotes([
    { text: "- `startServer()` boots the API in `src/server.ts`" },
    { text: "- The user prefers terse answers" },
    { text: `- deploy key ${FAKE_STRIPE}` },
    { text: "- Verified: the build passed" },
  ], { roots: [repo()] });
  const out = shareable(r.entries);
  assert.deepEqual(out.map((e) => e.destination), ["docusor"]);
  assert.ok(!out.some((e) => e.text.includes(FAKE_STRIPE)));
});

test("user-scoped notes stay local", () => {
  const r = auditNotes([{ text: "- `startServer()` boots the API", scope: "user" }], { roots: [repo()] });
  assert.equal(r.entries[0].destination, "local");
});

test("routeEntry names the target repo for a misplaced note", () => {
  const route = routeEntry({ verdict: "misplaced", anchors: [{ status: "elsewhere", repo: "backend" }], findings: [] });
  assert.deepEqual(route, { destination: "docusor", action: "move", target_repo: "backend" });
});

test("auditNotes works without a repo", () => {
  const r = auditNotes([{ text: "- the nightly job rebuilds the search index" }]);
  assert.equal(r.repos.length, 0);
  assert.equal(r.entries.length, 1);
  assert.ok(r.entries[0].destination);
});

test("indexFiles checks paths and fetched files without a checkout", () => {
  const index = indexFiles({
    name: "remote-app",
    paths: ["package.json", "src/server.ts", "src/routes/users.ts"],
    contents: { "package.json": JSON.stringify({ name: "remote-app", scripts: { dev: "node src/server.ts" } }) },
  });
  assert.equal(index.root, null);
  assert.equal(index.partial, true);
  const r = auditNotes([
    { text: "- the API lives in `src/server.ts`" },
    { text: "- `src/legacy.ts` holds the old router" },
    { text: "- run `npm run dev` to start it" },
    { text: "- `bootLegacyRouter()` wires the old routes" },
  ], { repos: [index], localFs: false });
  assert.equal(byText(r, "src/server.ts").destination, "docusor");
  assert.equal(byText(r, "legacy.ts").verdict, "stale");
  assert.ok(!byText(r, "npm run dev").findings.some((f) => f.type === "stale"));
  // The code wasn't fetched, so an unfound symbol is unknown, not stale.
  assert.ok(!byText(r, "bootLegacyRouter").findings.some((f) => f.type === "stale"));
});

test("dependency binaries and library names are not missing scripts or files", () => {
  const index = indexFiles({
    name: "outline",
    paths: ["package.json", "server/index.ts"],
    contents: { "package.json": JSON.stringify({ name: "outline", scripts: { dev: "node server" }, dependencies: { yjs: "13.6.0" }, devDependencies: { typescript: "5.6.0" } }) },
  });
  const r = auditNotes([
    { text: "- Check types with TypeScript: `yarn tsc`" },
    { text: "- Use Y.js for collaborative editing." },
    { text: "- Start it with `yarn dev:api`" },
  ], { repos: [index], localFs: false });
  assert.ok(!byText(r, "yarn tsc").findings.some((f) => f.type === "stale"), "tsc is typescript's binary");
  assert.ok(!byText(r, "Y.js").findings.some((f) => f.type === "stale"), "Y.js is the yjs library");
  assert.equal(byText(r, "dev:api").verdict, "stale");
});

test("localFs:false never answers a local path from this machine's disk", () => {
  const here = fs.realpathSync(os.tmpdir());
  const r = auditNotes([{ text: `- scratch files go in \`${here}\`` }], { localFs: false });
  const a = r.entries[0].anchors.find((x) => x.kind === "local-path");
  assert.equal(a.status, "unknown");
});

test("memoryPathScope recognizes each agent's memory files", () => {
  assert.deepEqual(memoryPathScope("/memories/repo/facts.md"), { source: "copilot", scope: "repo", committed: false });
  assert.equal(memoryPathScope("/memories/session/plan.md").scope, "session");
  assert.equal(memoryPathScope("/memories/prefs.md").scope, "user");
  assert.equal(memoryPathScope("/Users/a/.claude/projects/-Users-a-app/memory/MEMORY.md").scope, "auto-memory");
  assert.equal(memoryPathScope("/Users/a/.claude/CLAUDE.md").scope, "user");
  assert.equal(memoryPathScope("app/CLAUDE.local.md").scope, "local");
  assert.equal(memoryPathScope("app/CLAUDE.md").committed, true);
  assert.equal(memoryPathScope(".github/copilot-instructions.md").committed, true);
  assert.equal(memoryPathScope("C:\\repo\\AGENTS.md").committed, true);
  assert.equal(memoryPathScope("src/server.ts"), null);
});

test("reference: notes are compared with what DocuSOR already holds", () => {
  const index = indexFiles({
    name: "app",
    paths: ["package.json", "src/server.ts"],
    contents: { "package.json": "{}", "src/server.ts": "export function startServer() { listen(Number(process.env.PORT ?? 5000)); }\n" },
  });
  const reference = [
    { id: "ctx", text: "- The API listens on port 4000 in `src/server.ts`.\n- `JOB_TIMEOUT` defaults to `90s`." },
    { id: "note_1", kind: "pending", text: "- Uploads are stored in the `uploads` bucket for 14 days" },
  ];
  const r = auditNotes([
    { text: "- the API runs on port 4000 (`src/server.ts`)" },
    { text: "- the API runs on port 3000 (`src/server.ts`)" },
    { text: "- `JOB_TIMEOUT` defaults to `120s`" },
    { text: "- uploads stay in the `uploads` bucket for 14 days" },
    { text: "- `PORT` defaults to `5000`" },
    { text: `- deploy key ${FAKE_STRIPE} for port 4000` },
  ], { repos: [index], localFs: false, reference });

  const same = byText(r, "port 4000 (");
  assert.equal(same.verdict, "hosted");
  assert.equal(same.destination, "hosted");
  assert.equal(same.reference, "ctx");
  const wrong = byText(r, "port 3000");
  assert.equal(wrong.verdict, "hosted-conflict");
  assert.equal(wrong.action, "correct");
  assert.match(wrong.correction, /port 4000/);
  assert.equal(byText(r, "120s").verdict, "hosted-conflict");
  const pending = byText(r, "uploads");
  assert.equal(pending.verdict, "pending");
  assert.equal(pending.reference, "note_1");
  // The code sets PORT=5000, and the code outranks verified context.
  assert.notEqual(byText(r, "`PORT`").destination, "hosted");
  assert.equal(byText(r, "deploy key").verdict, "redact");
  assert.equal(shareable(r.entries).some((e) => e.destination === "hosted"), false);
  // Reference text never comes back as an entry.
  assert.equal(r.entries.length, 6);
});

test("reference: without one, nothing changes", () => {
  const notes = [{ text: "- the API runs on port 4000 (`src/server.ts`)" }];
  assert.deepEqual(auditNotes(notes, { localFs: false }).entries.map((e) => e.verdict), auditNotes(notes, { localFs: false, reference: [] }).entries.map((e) => e.verdict));
});
