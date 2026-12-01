// The dashboard page's Content-Security-Policy (DSA-21 / roadmap D4). The page is public and
// renders numbers fetched from a gist, so it may run only its own script and talk only to the
// hosts it needs. The inline script is allowed by its sha256 hash: editing the script changes
// the hash, and this test then names the new value to put in the meta tag.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1] ?? "";
const directive = (name) => (csp.split(";").map((d) => d.trim().split(/\s+/)).find((d) => d[0] === name) ?? []).slice(1);

test("CSP: present, default deny, and the inline script is allowed by its exact hash", () => {
  assert.ok(csp, "index.html has a Content-Security-Policy meta tag");
  assert.deepEqual(directive("default-src"), ["'none'"]);
  const scripts = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1, "one inline script");
  const hash = `'sha256-${createHash("sha256").update(scripts[0], "utf8").digest("base64")}'`;
  assert.ok(directive("script-src").includes(hash), `put ${hash} in script-src (the inline script changed)`);
  assert.ok(!directive("script-src").includes("'unsafe-inline'"));
});

test("CSP: connect-src covers exactly the hosts the page fetches", () => {
  const hosts = new Set(["'self'"]);
  for (const m of html.matchAll(/(api|metricsMirror):\s*"(https:\/\/[^/"]+)/g)) hosts.add(m[2]);
  assert.deepEqual(new Set(directive("connect-src")), hosts);
});

test("no inline event-handler attributes (the CSP would block them)", () => {
  assert.doesNotMatch(html, /<[^>]+\son[a-z]+=/i);
});
