// State backup (deploy/backup-state.sh, deploy/restore-state.sh; assessment 2026-11, roadmap B3).
//
// 1. Coverage: every state-file default in src/ must fall under what the backup includes, so a new
//    state file can't be left out silently.
// 2. Selection (no age needed): --dry-run lists the right files and never .env, KILL or keys.
// 3. Round trip: backup into a local bare repo, then restore into a fresh app dir, plus the
//    restore refusals. With `age` on PATH it uses the real age; otherwise a stand-in `age` written
//    by this test (plain base64 behind a recipient check, NOT encryption) so the git/tar/manifest
//    /restore logic is still exercised. The test name says which one ran.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, existsSync, chmodSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const ROOT = new URL("..", import.meta.url).pathname;
const BACKUP = join(ROOT, "deploy/backup-state.sh");
const RESTORE = join(ROOT, "deploy/restore-state.sh");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "fixtures" ? [] : sources(p);
    return /\.ts$/.test(name) && !/\.test\.ts$|harness/.test(name) ? [p] : [];
  });
}

function includes(): string[] {
  const m = readFileSync(BACKUP, "utf8").match(/^INCLUDE=\(([^)]*)\)/m);
  assert.ok(m, "INCLUDE=(...) not found in backup-state.sh");
  return m[1].trim().split(/\s+/);
}

test("backup covers every state-file default in src/ (a new journal path can't be missed)", () => {
  const inc = includes();
  const covered = (p: string) => inc.some((i) => p === i || p.startsWith(`${i}/`));
  const found = new Map<string, string>();
  for (const file of sources(join(ROOT, "src"))) {
    const text = readFileSync(file, "utf8");
    // process.env.X_PATH ?? "default", and any literal "journal/..." path
    for (const m of text.matchAll(/process\.env\.[A-Z0-9_]*(?:PATH|DIR)\s*\?\?\s*["'`]([^"'`]+)["'`]/g)) found.set(m[1], file);
    for (const m of text.matchAll(/["'`](journal\/[^"'`$]+)["'`]/g)) found.set(m[1], file);
  }
  assert.ok(found.has("journal/dlmm-pending-readd.json"), "the scan no longer sees the state-file defaults");
  const missing = [...found].filter(([p]) => !covered(p)).map(([p, f]) => `${p} (${f.slice(ROOT.length)})`);
  assert.deepEqual(missing, [], "add these to INCLUDE in deploy/backup-state.sh (or move them under journal/)");
});

function day(offset: number): string {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
}

function makeApp(): string {
  const app = mkdtempSync(join(tmpdir(), "ds-app-"));
  mkdirSync(join(app, "journal")); mkdirSync(join(app, "dashboard"));
  writeFileSync(join(app, "journal", `${day(-5)}.jsonl`), '{"tick":1}\n');
  writeFileSync(join(app, "journal", `${day(-2)}.jsonl`), '{"tick":2}\n');
  writeFileSync(join(app, "journal", `${day(-1)}.jsonl`), '{"tick":3}\n');
  writeFileSync(join(app, "journal", `${day(0)}.jsonl`), '{"tick":4}\n');
  writeFileSync(join(app, "journal", "dlmm-pending-readd.json"), '{"pending":true}');
  writeFileSync(join(app, "journal", "owner-holds.json"), "[]");
  writeFileSync(join(app, "dashboard", "metrics.json"), '{"samples":[]}');
  writeFileSync(join(app, ".env"), "STACKS_PRIVATE_KEY=never-backed-up\n");
  writeFileSync(join(app, ".env.rotation.backup.asc"), "never-backed-up");
  writeFileSync(join(app, "KILL"), "");
  return app;
}

function run(script: string, args: string[], env: Record<string, string>) {
  return spawnSync("bash", [script, ...args], { env: { ...process.env, ...env }, encoding: "utf8" });
}

test("backup --dry-run: journal days a day old go one by one, the rest in the snapshot; never .env or KILL", () => {
  const app = makeApp();
  const r = run(BACKUP, ["--dry-run"], { DEEPSTACK_APP: app });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /completed journal days \(2\)/); // day -5 and day -2
  for (const f of [`journal/${day(-1)}.jsonl`, `journal/${day(0)}.jsonl`, "journal/dlmm-pending-readd.json", "journal/owner-holds.json", "dashboard/metrics.json"]) {
    assert.ok(r.stdout.includes(`  ${f}\n`), `${f} should be in the snapshot`);
  }
  assert.doesNotMatch(r.stdout, /\.env|KILL|asc/);
  rmSync(app, { recursive: true, force: true });
});

function hasRealAge(): boolean {
  return spawnSync("sh", ["-c", "command -v age && command -v age-keygen"]).status === 0;
}

/** A stand-in `age` for when the real one isn't installed: base64 behind a recipient check. NOT encryption. */
function standInAge(dir: string): void {
  const p = join(dir, "age");
  writeFileSync(p, `#!/usr/bin/env bash
set -euo pipefail
mode=enc; rcpt=""; id=""; out=""
while [ $# -gt 1 ]; do case "$1" in -d) mode=dec; shift;; -R) rcpt="$2"; shift 2;; -i) id="$2"; shift 2;; -o) out="$2"; shift 2;; *) break;; esac; done
in="$1"
# like age, every encryption differs (a random nonce line), so identical input is never identical output
if [ "$mode" = enc ]; then { echo "STANDIN-AGE $(sort "$rcpt" | sha256sum | cut -c1-16)"; head -c 16 /dev/urandom | base64; base64 -w0 "$in"; echo; } > "$out"
else want=$(head -1 "$in" | cut -d' ' -f2); have=$(grep -o 'age1[a-z0-9]*' "$id" | sort | sha256sum | cut -c1-16)
  [ "$want" = "$have" ] || { echo "no identity matched" >&2; exit 1; }; tail -n +3 "$in" | base64 -d > "$out"; fi
`);
  chmodSync(p, 0o755);
}

test(`backup → restore round trip into a fresh app dir, and the restore refusals (${hasRealAge() ? "real age" : "STAND-IN age: age not installed, so no real encryption was tested"})`, () => {
  const work = mkdtempSync(join(tmpdir(), "ds-bk-"));
  const app = makeApp();
  const env: Record<string, string> = { DEEPSTACK_APP: app, BACKUP_REPO_DIR: join(work, "clone"), BACKUP_REMOTE: join(work, "remote.git"),
    BACKUP_RECIPIENTS: join(work, "recipients.txt"), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", DEEPSTACK_SERVICE: "ds-test-no-such-unit" };
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", env.BACKUP_REMOTE]);
  const idFile = join(work, "identity.txt"), wrongId = join(work, "wrong.txt");
  if (hasRealAge()) {
    execFileSync("age-keygen", ["-o", idFile], { stdio: "ignore" });
    execFileSync("age-keygen", ["-o", wrongId], { stdio: "ignore" });
    writeFileSync(env.BACKUP_RECIPIENTS, execFileSync("age-keygen", ["-y", idFile], { encoding: "utf8" }));
  } else {
    mkdirSync(join(work, "bin")); standInAge(join(work, "bin"));
    env.PATH = `${join(work, "bin")}:${process.env.PATH}`;
    writeFileSync(idFile, "# public key: age1standinfounderone\nAGE-SECRET-KEY-STANDIN\n");
    writeFileSync(wrongId, "# public key: age1someoneelse\nAGE-SECRET-KEY-OTHER\n");
    writeFileSync(env.BACKUP_RECIPIENTS, "age1standinfounderone\n");
  }

  let r = run(BACKUP, [], env);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /\+2 journal days/);
  const tree = execFileSync("git", ["-C", env.BACKUP_REMOTE, "ls-tree", "-r", "--name-only", "main"], { encoding: "utf8" }).trim().split("\n").sort();
  assert.deepEqual(tree, [`journal/${day(-2)}.jsonl.age`, `journal/${day(-5)}.jsonl.age`, "snapshot/state.tar.gz.age"].sort());
  const snap = execFileSync("git", ["-C", env.BACKUP_REMOTE, "show", "main:snapshot/state.tar.gz.age"]);
  assert.ok(!snap.includes("never-backed-up") && !snap.includes("pending"), "plaintext leaked into the repo");

  // A second run adds no journal day again; the snapshot is a new commit (git history = retention).
  r = run(BACKUP, [], env);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\+0 journal days/);
  assert.equal(execFileSync("git", ["-C", env.BACKUP_REMOTE, "rev-list", "--count", "main"], { encoding: "utf8" }).trim(), "2");

  // Restore into a fresh app dir.
  const fresh = mkdtempSync(join(tmpdir(), "ds-fresh-"));
  mkdirSync(join(fresh, "dashboard")); writeFileSync(join(fresh, "dashboard", "metrics.json"), '{"old":"july"}');
  const args = ["--identity", idFile, "--repo", env.BACKUP_REPO_DIR, "--app", fresh];
  r = run(RESTORE, args, env);
  assert.notEqual(r.status, 0); assert.match(r.stderr, /KILL not present/);
  writeFileSync(join(fresh, "KILL"), "");
  r = run(RESTORE, ["--identity", wrongId, "--repo", env.BACKUP_REPO_DIR, "--app", fresh], env);
  assert.notEqual(r.status, 0); assert.match(r.stderr, /does not decrypt/);
  assert.ok(!existsSync(join(fresh, "journal")), "nothing written after a failed decrypt");
  r = run(RESTORE, args, env);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const f of readdirSync(join(app, "journal"))) {
    assert.equal(readFileSync(join(fresh, "journal", f), "utf8"), readFileSync(join(app, "journal", f), "utf8"), f);
  }
  assert.equal(readFileSync(join(fresh, "dashboard", "metrics.json"), "utf8"), '{"samples":[]}');
  assert.ok(readdirSync(join(fresh, "dashboard")).some((f) => f.startsWith("metrics.json.pre-restore-")), "old metrics.json kept aside");
  assert.ok(!existsSync(join(fresh, ".env")) && !existsSync(join(fresh, ".env.rotation.backup.asc")));
  assert.match(r.stdout, /pending DLMM re-add was restored/);

  // Never merges into existing state.
  r = run(RESTORE, args, env);
  assert.notEqual(r.status, 0); assert.match(r.stderr, /journal is not empty/);

  for (const d of [work, app, fresh]) rmSync(d, { recursive: true, force: true });
});
