import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

// Exercise the CLI and real local commits with a tiny, disposable history.
// No remote or live timeline is involved.
test("completed work stays attached to its landing", t => {
  const root = realpathSync(tmpdir());
  const cwd = mkdtempSync(join(root, "timeline-check-"));
  t.after(() => {
    assert.equal(dirname(realpathSync(cwd)), root);
    assert.ok(basename(cwd).startsWith("timeline-check-"));
    rmSync(cwd, { recursive: true });
  });
  const env = { ...process.env, GIT_AUTHOR_NAME: "Timeline test", GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "Timeline test", GIT_COMMITTER_EMAIL: "test@example.invalid" };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[key];
  const invoke = (cmd, args) => spawnSync(cmd, args, { cwd, env, encoding: "utf8", windowsHide: true });
  const cli = (...args) => invoke(process.execPath, ["tools/log.mjs", ...args, "--no-push"]);
  const pass = result => assert.equal(result.status, 0, result.stderr || result.error?.message);
  pass(invoke("git", ["init", "--quiet"]));
  mkdirSync(join(cwd, "tools"));
  mkdirSync(join(cwd, "data"));
  copyFileSync(new URL("log.mjs", import.meta.url), join(cwd, "tools/log.mjs"));
  const file = join(cwd, "data/timeline.json");
  const data = () => JSON.parse(readFileSync(file, "utf8"));
  const at = "2026-01-01T00:00:00Z";
  const sample = id => ({ id, lane: "built", title: id, state: "Checked", why: "Reason", detail: "Tested", area: "rules" });
  const items = ["first", "second", "still-open"].map(sample);
  writeFileSync(file, JSON.stringify({ project: "Test", updated: at, landed: [], items, log: [] }));
  pass(cli("landed", "--at", at, "--from", "abc123", "--to", "def456", "--commits", "2",
    "--title", "Test release", "--detail", "Notes", "--proof", "Evidence", "--remove-item", "first"));
  assert.deepEqual(data().landed[0].completedItems, items.slice(0, 1));
  assert.deepEqual(data().items, items.slice(1));
  const original = readFileSync(file, "utf8");
  function link(rows) {
    writeFileSync(join(cwd, "links.json"), JSON.stringify(rows));
    return cli("link-landed", "--file", "links.json");
  }
  for (const rows of [
    [], [{ to: "deadbeef", ids: ["second"] }], [{ to: "def456", ids: ["second", "missing"] }],
    [{ to: "def456", ids: ["second", "second"] }], [{ to: "def456", ids: [] }]
  ]) {
    assert.equal(link(rows).status, 1);
    assert.equal(readFileSync(file, "utf8"), original);
  }
  pass(link([{ to: "def456", ids: ["second"] }]));
  const updated = data();
  assert.deepEqual(updated.items, [items[2]]);
  assert.deepEqual(updated.landed[0].completedItems, items.slice(0, 2));
  assert.equal(updated.landed[0].at, at);
  assert.deepEqual(updated.log.slice(0, 1), JSON.parse(original).log);
  assert.equal(updated.log.length, 2);
  assert.match(updated.log[1].what, /^Linked /);
  pass(cli("check"));
  updated.landed[0].completedItems[0].detail = false;
  writeFileSync(file, JSON.stringify(updated));
  assert.match(cli("check").stderr, /completedItems\[0\]\.detail/);
});
