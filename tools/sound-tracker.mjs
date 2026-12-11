#!/usr/bin/env node
// Sound tracker: one public page that says where every game sound stands.
//
//   node tools/sound-tracker.mjs [--text <file>]
//
// Writes sound/index.html and sound/data.json in this repo. Every status is computed, none is typed by hand:
//   - the Sound Ledger folder (read only): its page plan and registry, each pick page's sounds and their original
//     files, the owner's picks of record, and the audio key of every original (same recording = one sound);
//   - the original game's sound catalogue (text only: titles, which ships use a sound, its files);
//   - the Sound Kit's ship jobs (read only): the sounds of a set being built that has no page yet;
//   - the game's main line, read through git only: the ship order and names, and the picks wired into the game.
// Nothing is written anywhere but sound/ (and the --text file). The page holds no audio, no links to private pages,
// no paths of the machine it was built on.
//
// Locations (defaults under the home folder; each can be given as a flag):
//   --ledger <dir>      Desktop/Dead Star Sound Ledger
//   --catalog <file>    Desktop/Dead Star Originals/sound/ledger/ledger.json
//   --kit-output <dir>  Documents/SoundCraft AI/Output
//   --game-repo <dir>   Desktop/Dead Star Remake      --game-ref <ref>   main
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(REPO_ROOT, "sound");
const HOME = os.homedir();

function flag(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const LEDGER = flag("--ledger", path.join(HOME, "Desktop", "Dead Star Sound Ledger"));
const CATALOG = flag("--catalog", path.join(HOME, "Desktop", "Dead Star Originals", "sound", "ledger", "ledger.json"));
const KIT_OUTPUT = flag("--kit-output", path.join(HOME, "Documents", "SoundCraft AI", "Output"));
const GAME_REPO = flag("--game-repo", path.join(HOME, "Desktop", "Dead Star Remake"));
const GAME_REF = flag("--game-ref", "main");
const TEXT_OUT = flag("--text", null);

const problems = []; // why a line says "not known yet", and anything the data could not say (printed, kept in data.json)

function readJson(file, fallback = undefined) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (fallback !== undefined) return fallback;
    throw new Error(`cannot read ${path.basename(file)}: ${err.message}`);
  }
}

function git(args) {
  const r = spawnSync("git", ["-C", GAME_REPO, ...args], { encoding: "utf8", windowsHide: true, maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error((r.stderr || "").trim().split("\n").pop() || `git ${args[0]} failed`);
  return r.stdout;
}

const refOf = (p) => {
  const b = path.basename(String(p || "")).toLowerCase();
  return b.endsWith(".ogg") ? b.slice(0, -4) : null;
};

// ---- the game's main line (through git) ----------------------------------------------------------------------------

let gameCommit = null;
let wired = null; // ref -> { page, pick }
let shipOrder = null; // [name, ...] in the game's order
try {
  gameCommit = git(["rev-parse", "--verify", `${GAME_REF}^{commit}`]).trim();
  const swaps = JSON.parse(git(["show", `${gameCommit}:src/client/sound-remasters.generated.json`])).swaps || {};
  wired = new Map(Object.entries(swaps).map(([ref, s]) => [ref.toLowerCase(), { page: String(s.page).replace(/^page-/, ""), pick: s.pick, id: s.id }]));
  const ships = git(["show", `${gameCommit}:src/sim/data/ships.ts`]);
  const found = [...ships.matchAll(/spec\(\s*(\d+)\s*,\s*'[^']+'\s*,\s*'([^']+)'\s*\)/g)]
    .map((m) => [Number(m[1]), m[2]])
    .sort((a, b) => a[0] - b[0])
    .map((x) => x[1]);
  if (found.length === 15) shipOrder = found;
  else problems.push(`the game's ship list gave ${found.length} ships, not 15; the catalogue's order is used`);
} catch (err) {
  problems.push(`the game's main line could not be read (${err.message}); whether a pick is in the game is not known`);
}

// ---- the Sound Ledger (read only) ----------------------------------------------------------------------------------

const plan = readJson(path.join(LEDGER, "data", "page-plan.json")).pages || [];
const registry = readJson(path.join(LEDGER, "data", "pages.json")).pages || [];
const standing = readJson(path.join(LEDGER, "data", "standing-candidates.json"));
const picksBook = readJson(path.join(LEDGER, "data", "picks.json"), { sounds: {} }).sounds || {};
const audioKeysDoc = readJson(path.join(LEDGER, "data", "original-audio-keys.json"), {});
const audioKeys = audioKeysDoc.files || {};
const audioKeysByRef = audioKeysDoc.byRef || {};

const published = new Set(registry.filter((e) => e.link && e.folder).map((e) => e.folder.replace(/^site\/page-/, "")));
const planBySlug = new Map(plan.map((p) => [p.slug, p]));
const pageCache = new Map();
function pageData(slug) {
  if (!pageCache.has(slug)) {
    const dir = path.join(LEDGER, "site", `page-${slug}`);
    const pj = readJson(path.join(dir, "page.json"), null);
    const src = readJson(path.join(dir, "sources.json"), null);
    pageCache.set(slug, pj && src ? { pj, src: src.sounds || {} } : null);
  }
  return pageCache.get(slug);
}
const refOfSound = (slug, soundId) => refOf(pageData(slug)?.src[soundId]?.original);

function pageLabel(slug) {
  if (slug === "remaster-ten-1") return "the first ten-variations page";
  if (slug === "remaster-proof-warpout") return "the warp-out page";
  if (slug === "remaster-every-ship") return "the page of sounds every ship shares";
  if (slug.startsWith("remaster-ship-")) {
    const n = slug.slice("remaster-ship-".length).replace(/-/g, " ");
    return `the ${n.replace(/\b\w/g, (c) => c.toUpperCase())} page`;
  }
  // any other page (interface, turrets, environment...): its own set name, as its page.json gives it
  const set = pageData(slug)?.pj?.set;
  if (set) return `the ${set} page`;
  return "an earlier page";
}
const takeOf = (pick) => String(pick || "").split(":").pop();

// The owner's picks of record that the game's sound builder uses.
const picked = new Map(); // ref -> { page, pick }
for (const e of standing.picked || []) {
  const slug = path.basename(e.page).replace(/^page-/, "");
  const book = readJson(path.join(LEDGER, e.picks_file), { picks: [] });
  for (const it of book.picks || []) {
    const ref = refOfSound(slug, it.sound_id);
    if (!ref) problems.push(`a pick on ${pageLabel(slug)} has no original file on record`);
    else if (it.pick && !picked.has(ref)) picked.set(ref, { page: slug, pick: it.pick, id: it.sound_id });
  }
}
// "None of these" with no pick: the owner left the sound off.
const leftByYou = new Map();
for (const [sid, v] of Object.entries(picksBook)) {
  if (v.none && !v.pick && v.page) {
    const ref = refOfSound(v.page, sid);
    if (ref) leftByYou.set(ref, { page: v.page });
  }
}

// Sounds on the pages that wait for his picks, and on pages built but not up yet.
const waitingSlugs = plan
  .filter((p) => String(p.hubGroup || "").startsWith("Waiting") && !p.hubReplaced && published.has(p.slug))
  .map((p) => p.slug);
const offered = new Map(); // ref -> { page, takes }
for (const slug of waitingSlugs) {
  const d = pageData(slug);
  if (!d) {
    problems.push(`${pageLabel(slug)} has no page files in the ledger`);
    continue;
  }
  for (const s of d.pj.sounds || []) {
    const ref = refOf(d.src[s.id]?.original);
    if (ref && !offered.has(ref)) offered.set(ref, { page: slug, takes: (s.built || []).length, id: s.id });
  }
}
const building = new Map(); // ref -> set name
for (const name of fs.readdirSync(path.join(LEDGER, "site"))) {
  const slug = name.replace(/^page-/, "");
  if (!name.startsWith("page-remaster-") || published.has(slug) || planBySlug.get(slug)?.hubReplaced) continue;
  const d = pageData(slug);
  if (!d || d.pj.kind !== "built") continue;
  for (const s of d.pj.sounds || []) {
    const ref = refOf(d.src[s.id]?.original);
    if (ref) building.set(ref, d.pj.set || slug);
  }
}

// ---- the Sound Kit's ship jobs (read only) -------------------------------------------------------------------------

const jobs = new Map(); // set name -> { date, dir }
try {
  for (const name of fs.readdirSync(KIT_OUTPUT)) {
    const m = /^Remaster Ship (.+) (\d{4}-\d{2}-\d{2})$/.exec(name);
    if (m && (!jobs.has(m[1]) || jobs.get(m[1]).date < m[2])) jobs.set(m[1], { date: m[2], dir: name });
  }
} catch {
  problems.push("the Sound Kit's jobs could not be read; no sound is shown as being built");
}
for (const [set, job] of jobs) {
  const k = set.toLowerCase().replace(/\s+/g, "-");
  if (published.has(`remaster-ship-${k}`) || published.has(`remaster-${k}`)) continue;
  const sum = readJson(path.join(KIT_OUTPUT, job.dir, "REMASTER-SUMMARY.json"), null);
  if (!sum) continue;
  for (const s of sum.sounds || []) {
    const ref = (s.ref || refOf(s.orig_path) || "").toLowerCase();
    if (ref) building.set(ref, set);
  }
}

// ---- the catalogue: every sound, by ship and group -----------------------------------------------------------------

const catalog = readJson(CATALOG);
const catalogGroups = Object.values(catalog.pages || {}).flatMap((p) => Object.keys(p.groups || {}));
const shipNames = shipOrder || catalogGroups.filter((g) => !["Every ship"].includes(g)).slice(0, 15);
const otherGroups = catalogGroups.filter((g) => !shipNames.includes(g) && g !== "Every ship");
const groupOrder = [...shipNames, "Every ship", ...otherGroups];
for (const r of catalog.rows) {
  for (const g of r.groups || [r.group]) if (!groupOrder.includes(g)) groupOrder.push(g);
}

function cleanTitle(title, group) {
  let t = String(title || "");
  let also = null;
  const m = /\s*\(also:\s*([^)]*)\)?\s*$/.exec(t);
  if (m) {
    also = m[1].replace(/…$/, "").trim();
    t = t.slice(0, m.index);
  }
  const c = /^([^:]{1,90}):\s+(.+)$/.exec(t);
  if (c && group && c[1].split(/,\s*|\s+and\s+/).includes(group)) t = c[2];
  return { title: t.trim(), also };
}

const fileByRef = new Map(); // ref -> basename(a.file).toLowerCase() when catalogue file is not <ref>.ogg (e.g. music-*.ogg)
const audioKeyOf = (ref) => {
  if (audioKeys[`${ref}.ogg`]) return audioKeys[`${ref}.ogg`];
  const f = fileByRef.get(ref);
  if (f && audioKeys[f]) return audioKeys[f];
  const mapped = audioKeysByRef[ref];
  if (Array.isArray(mapped) && mapped.length && audioKeys[mapped[0]]) return audioKeys[mapped[0]];
  return null;
};
const recOf = (ref) => {
  const k = audioKeyOf(ref);
  return k ? `pcm:${k.pcm}` : `ref:${ref}`;
};
const fileInfo = new Map(); // ref -> { group (first), name for "same recording as" }
const groups = groupOrder.map((name) => ({ name, lines: [] }));
const byName = new Map(groups.map((g) => [g.name, g]));
let noKey = 0;
for (const r of catalog.rows) {
  const owners = r.groups && r.groups.length ? r.groups : [r.group];
  for (const a of r.audio || []) {
    const ref = String(a.ref || "").toLowerCase();
    if (!ref) continue;
    const clipBase = path.basename(String(a.file || "")).toLowerCase();
    if (clipBase && !fileByRef.has(ref)) fileByRef.set(ref, clipBase);
    const label = a.label ? ` (${a.label})` : "";
    if (!fileInfo.has(ref)) {
      // How another line names this sound: "the Vindicator's heavy machine gun firing (part 1)".
      const own = `${cleanTitle(r.title, r.group).title}${label}`;
      const name = shipNames.includes(r.group)
        ? `the ${r.group}'s ${own}`
        : r.group === "Every ship"
          ? `${own} (every ship)`
          : `${own.replace(/^([^:]{1,90}):\s+/, "$1 ")}, in ${r.group}`;
      fileInfo.set(ref, { name });
      if (!audioKeyOf(ref)) noKey += 1;
    }
    for (const g of owners) {
      const grp = byName.get(g);
      if (grp.lines.some((l) => l.ref === ref)) continue;
      const { title, also } = cleanTitle(r.title, g);
      const others = owners.filter((o) => o !== g);
      grp.lines.push({ ref, title: `${title}${label}`, also, others });
    }
  }
}
if (noKey) problems.push(`${noKey} catalogue files have no audio key, so a same recording under another name cannot be found for them`);
for (const ref of offered.keys()) {
  if (!fileInfo.has(ref)) problems.push(`a sound on ${pageLabel(offered.get(ref).page)} is not in the catalogue (file ${ref})`);
}

// ---- one status per sound ------------------------------------------------------------------------------------------

const STATUS = {
  "in-game": { mark: "in-game", legend: "in the game: your pick" },
  "on-its-way": { mark: "on-its-way", legend: "your pick, on its way into the game" },
  waiting: { mark: "waiting", legend: "waiting for your pick" },
  building: { mark: "building", legend: "being built" },
  "not-built": { mark: "not-built", legend: "not built yet" },
  "left-off": { mark: "left-off", legend: "left off by you" },
};

function ownStatus(ref) {
  if (wired && wired.has(ref)) {
    const w = wired.get(ref);
    return { kind: "in-game", text: "in the game: your pick", detail: `take ${takeOf(w.pick)}, ${pageLabel(w.page.replace(/^page-/, ""))}` };
  }
  if (picked.has(ref)) {
    const p = picked.get(ref);
    if (!wired) return { kind: "unknown", text: "not known yet", detail: `your pick: take ${takeOf(p.pick)}, ${pageLabel(p.page)}` };
    return { kind: "on-its-way", text: "your pick, on its way into the game", detail: `take ${takeOf(p.pick)}, ${pageLabel(p.page)}` };
  }
  if (offered.has(ref)) {
    const o = offered.get(ref);
    return { kind: "waiting", text: `waiting for your pick: ${o.takes} takes ready, on ${pageLabel(o.page)}`, detail: "" };
  }
  if (leftByYou.has(ref)) return { kind: "left-off", text: "left off by you", detail: `you chose None of these, ${pageLabel(leftByYou.get(ref).page)}` };
  return null;
}

// Every recording's best-placed file: in the game, picked, waiting, left off, being built (in that order).
const rank = { "in-game": 0, "on-its-way": 1, unknown: 1, waiting: 2, "left-off": 3 };
const recHome = new Map(); // recording -> { ref, st }
for (const ref of fileInfo.keys()) {
  const st = ownStatus(ref) || (building.has(ref) ? { kind: "building", text: "being built", detail: `the ${building.get(ref)} set` } : null);
  if (!st) continue;
  const rec = recOf(ref);
  const cur = recHome.get(rec);
  const r = rank[st.kind] ?? 4;
  if (!cur || r < (rank[cur.st.kind] ?? 4)) recHome.set(rec, { ref, st });
}
const firstOfRec = new Map(); // recording -> first file in page order (for sounds nobody has built yet)
for (const g of groups) for (const l of g.lines) if (!firstOfRec.has(recOf(l.ref))) firstOfRec.set(recOf(l.ref), l.ref);

// How a page names one of its sounds, without take counts, "also" lists or leading ship names.
function shortTitle(t) {
  return String(t || "")
    .replace(/^(?:\d+\s+TAKES\s+\([^)]+\)|FROM FIRST PAGE\s+\([^)]+\))\s+[—-]\s+/, "")
    .replace(/\s*\(also:[^)]*\)/g, "")
    .replace(/^(?:[A-Z][a-z]+(?:\/[A-Z][a-z]+)?(?:,\s*|\s+and\s+)?)+:\s+/, "")
    .trim();
}
// "heavy machine gun firing (part 1, variant 1 of 3) on the Vindicator page", or the catalogue's name.
function homeName(ref) {
  const at = (wired && wired.get(ref)) || picked.get(ref) || offered.get(ref);
  const s = at && (pageData(at.page)?.pj.sounds || []).find((x) => x.id === at.id);
  return s ? `${shortTitle(s.title)} on ${pageLabel(at.page)}` : fileInfo.get(ref).name;
}
const sameDetail = {
  "in-game": (h) => `your pick there: ${h.st.detail.replace(/,.*$/, "")}, in the game; the game does not play it for this file yet`,
  "on-its-way": (h) => `your pick there: ${h.st.detail.replace(/,.*$/, "")}, on its way into the game`,
  unknown: (h) => `your pick there: ${h.st.detail.replace(/^your pick: /, "").replace(/,.*$/, "")}; whether it is in the game is not known yet`,
  waiting: (h) => `that sound waits for your pick (${offered.get(h.ref).takes} takes ready)`,
  "left-off": () => "you left that sound off",
};

for (const g of groups) {
  for (const l of g.lines) {
    const rec = recOf(l.ref);
    let st = ownStatus(l.ref);
    if (!st) {
      const home = recHome.get(rec);
      if (home && home.ref !== l.ref && home.st.kind !== "building") {
        st = {
          kind: "same",
          mark: home.st.kind === "unknown" ? "unknown" : home.st.kind,
          text: `same recording as ${homeName(home.ref)}: your pick there counts here`,
          detail: sameDetail[home.st.kind](home),
        };
      } else if (building.has(l.ref)) {
        st = { kind: "building", text: "being built", detail: `the ${building.get(l.ref)} set` };
      } else if (home && home.ref !== l.ref) {
        st = { kind: "same", mark: "building", text: `same recording as ${homeName(home.ref)}: your pick there counts here`, detail: `that sound is being built (${home.st.detail})` };
      } else if (firstOfRec.get(rec) !== l.ref) {
        st = { kind: "same", mark: "not-built", text: `same recording as ${homeName(firstOfRec.get(rec))}: your pick there counts here`, detail: "that sound is not built yet" };
      } else {
        st = { kind: "not-built", text: "not built yet", detail: "" };
      }
    }
    l.status = st.kind;
    l.mark = st.mark || (st.kind === "unknown" ? "unknown" : st.kind);
    l.statusText = st.text;
    l.detail = [st.detail, l.others.length ? `also used by ${l.others.join(", ")}` : "", l.also ? `also plays for: ${l.also}` : ""]
      .filter(Boolean)
      .join(" · ");
  }
}

// ---- counts (a recording counts once, whatever its file names or ships) --------------------------------------------

const allRecs = new Set([...fileInfo.keys()].map(recOf));
const recsWith = (pred) => new Set([...fileInfo.keys()].filter(pred).map(recOf));
const pickedRecs = recsWith((r) => picked.has(r) || (wired && wired.has(r)));
const inGameRecs = wired ? recsWith((r) => wired.has(r)) : null;
const waitingRecs = recsWith((r) => offered.has(r));
const leftRecs = recsWith((r) => leftByYou.has(r));
const toBuild = [...allRecs].filter((x) => !pickedRecs.has(x) && !waitingRecs.has(x) && !leftRecs.has(x));
const buildingRecs = recsWith((r) => building.has(r));
const toBuildNow = toBuild.filter((x) => buildingRecs.has(x)).length;
const computed = new Date();
const counts = {
  picked: pickedRecs.size,
  inGame: inGameRecs ? inGameRecs.size : null,
  waiting: waitingRecs.size,
  waitingPages: waitingSlugs.length,
  toBuild: toBuild.length,
  beingBuilt: toBuildNow,
  leftOffByYou: leftRecs.size,
  recordings: allRecs.size,
  files: fileInfo.size,
};

// ---- output --------------------------------------------------------------------------------------------------------

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n) => String(n).padStart(2, "0");
const when = `${computed.getUTCDate()} ${MONTHS[computed.getUTCMonth()]} ${computed.getUTCFullYear()}, ${pad(computed.getUTCHours())}:${pad(computed.getUTCMinutes())} UTC`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const topLines = [
  `${plural(counts.picked, "sound has", "sounds have")} your pick.`,
  counts.inGame === null ? "In the game: not known yet." : `${counts.inGame} of them ${counts.inGame === 1 ? "is" : "are"} in the game.`,
  `${plural(counts.waiting, "sound waits", "sounds wait")} for your pick, on ${plural(counts.waitingPages, "page", "pages")}.`,
  `${plural(counts.toBuild, "sound is", "sounds are")} still to be built (${counts.beingBuilt} being built now).`,
];
const howTo =
  "One line per sound, by ship in the game's order, then the sounds every ship shares and the rest. " +
  "A sound two ships share is listed under both. A recording counts once in the numbers above, even when two names or two ships use it. " +
  'A line that says "same recording as" carries the mark of that sound.';
const legend = Object.values(STATUS).map((s) => ({ mark: s.mark, text: s.legend }));
const anchor = (name) => `g-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
const groupTitle = (name) => (name === "Every ship" ? "Sounds every ship shares" : name);
const sections = groups
  .filter((g) => g.lines.length)
  .map((g) => {
    const tally = {};
    for (const l of g.lines) tally[l.mark] = (tally[l.mark] || 0) + 1;
    const summary = legend.filter((x) => tally[x.mark]).map((x) => `${tally[x.mark]} ${x.text}`);
    if (tally.unknown) summary.push(`${tally.unknown} not known yet`);
    return { name: groupTitle(g.name), anchor: anchor(g.name), summary, lines: g.lines };
  });

const data = {
  about: "Where every Dead Star sound stands. Generated by tools/sound-tracker.mjs; never edit by hand.",
  computedUtc: computed.toISOString().replace(/\.\d+Z$/, "Z"),
  gameCommit: gameCommit ? gameCommit.slice(0, 9) : null,
  counts,
  legend,
  problems,
  groups: sections.map((s) => ({
    name: s.name,
    sounds: s.lines.map((l, i) => ({ n: i + 1, title: l.title, status: l.status, mark: l.mark, statusText: l.statusText, detail: l.detail, file: l.ref })),
  })),
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <meta name="color-scheme" content="dark">
  <meta name="referrer" content="no-referrer">
  <title>Dead Star Remake — Sound: where every sound is</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;600;700&display=swap">
  <link rel="stylesheet" href="../style.css">
  <style>
    .back-link { display: inline-flex; align-items: center; min-height: 44px; margin-bottom: 0.6rem; color: var(--accent-way); font-weight: 600; text-decoration: none; }
    .snd-top { margin: 0.6rem 0 0.9rem; padding: 0.7rem 0.9rem; border: 1px solid var(--owner-border); border-radius: 10px; background: var(--owner-bg); }
    .snd-top p { margin: 0.15rem 0; font-size: 1.05rem; color: var(--owner-text); }
    .snd-legend { list-style: none; margin: 0.8rem 0 0; padding: 0; display: grid; gap: 0.25rem; font-size: 0.93rem; color: var(--text-secondary); }
    .snd-legend li { display: flex; align-items: center; gap: 0.5rem; }
    .mark { flex: none; width: 0.8rem; height: 0.8rem; border-radius: 50%; display: inline-block; border: 2px solid transparent; }
    .mark.in-game { background: var(--accent-main); }
    .mark.on-its-way { background: var(--accent-way); }
    .mark.waiting { background: var(--owner-accent); }
    .mark.building { background: var(--accent-building); }
    .mark.not-built { border-color: var(--text-muted); }
    .mark.left-off { background: var(--error-border); }
    .mark.unknown { border-color: var(--text-muted); border-style: dashed; }
    .snd-group { margin: 0 0 2rem; }
    .snd-group h2 { font-size: 1.25rem; margin: 0; }
    .snd-sum { margin: 0 0 0.6rem; font-size: 0.88rem; color: var(--text-muted); }
    .snd-list { list-style: none; margin: 0; padding: 0; }
    .snd { display: grid; grid-template-columns: 0.8rem 2.1rem minmax(0, 1fr); column-gap: 0.45rem; padding: 0.45rem 0; border-bottom: 1px solid var(--border); }
    .snd .mark { margin-top: 0.42rem; }
    .snd-num { color: var(--text-muted); text-align: right; font-variant-numeric: tabular-nums; }
    .snd-body { min-width: 0; overflow-wrap: anywhere; }
    .snd-title { color: var(--text); font-weight: 600; }
    .snd-status { display: block; color: var(--text-secondary); font-size: 0.95rem; }
    .snd-detail { display: block; color: var(--text-muted); font-size: 0.8rem; }
    .snd-foot { margin-top: 2rem; font-size: 0.85rem; color: var(--text-muted); }
  </style>
</head>
<body>
  <div class="page">
    <nav class="tracker-links" aria-label="Where everything is">
      <a class="tracker-link" href="../">&larr; Timeline</a>
      <a class="tracker-link is-current" href="./" aria-current="page">Sound</a>
      <a class="tracker-link" href="../effects/">Effects</a>
      <a class="tracker-link" href="../ui/">UI &amp; HUD</a>
      <a class="tracker-link" href="../names/">Names</a>
      <a class="tracker-link" href="../models/">3D Models</a>
      <a class="tracker-link" href="../portraits/">Portraits</a>
    </nav>
    <header class="site-header">
      <h1>Sound: where every sound is</h1>
      <p class="updated-line">Computed <strong>${esc(when)}</strong> from the sound ledger and the game's main line.</p>
      <section class="snd-top" aria-label="Counts">
${topLines.map((t) => `        <p>${esc(t)}</p>`).join("\n")}
      </section>
      <p class="how-to-read">${esc(howTo)}</p>
      <ul class="snd-legend" aria-label="What the marks mean">
${legend.map((x) => `        <li><span class="mark ${x.mark}" aria-hidden="true"></span>${esc(x.text)}</li>`).join("\n")}
      </ul>
      <nav class="jump-nav" aria-label="Ships and groups">
${sections.map((s) => `        <a class="jump-link" href="#${s.anchor}">${esc(s.name)} <span class="jump-count">${s.lines.length}</span></a>`).join("\n")}
      </nav>
    </header>
    <main>
${sections
  .map(
    (s) => `      <section class="snd-group" id="${s.anchor}">
        <div class="section-heading"><h2>${esc(s.name)}</h2><span class="section-count">${s.lines.length}</span></div>
        <p class="snd-sum">${esc(s.summary.join(" · "))}</p>
        <ol class="snd-list">
${s.lines
  .map(
    (l, i) =>
      `          <li class="snd"><span class="mark ${l.mark}" aria-hidden="true"></span><span class="snd-num">${i + 1}.</span><span class="snd-body"><span class="snd-title">${esc(l.title)}</span><span class="snd-status">${esc(l.statusText)}</span>${l.detail || l.ref ? `<span class="snd-detail">${esc([l.detail, `file ${l.ref}`].filter(Boolean).join(" · "))}</span>` : ""}</span></li>`,
  )
  .join("\n")}
        </ol>
      </section>`,
  )
  .join("\n")}
    </main>
    <p class="snd-foot">Built by tools/sound-tracker.mjs from the sound ledger, the original game's sound list (titles only), the sound studio's running jobs, and the game's main line${gameCommit ? ` (${esc(gameCommit.slice(0, 9))})` : ""}. No audio is on this page.</p>
  </div>
</body>
</html>
`;

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, "index.html"), html);
fs.writeFileSync(path.join(OUT_DIR, "data.json"), `${JSON.stringify(data, null, 1)}\n`);

if (TEXT_OUT) {
  const out = [
    "Sound: where every sound is",
    `Computed ${when} from the sound ledger and the game's main line.`,
    "",
    ...topLines,
    "",
    howTo,
    "",
    "Marks:",
    ...legend.map((x) => `  [${x.mark}] ${x.text}`),
    "",
    `Jump to: ${sections.map((s) => `${s.name} (${s.lines.length})`).join(", ")}`,
  ];
  for (const s of sections) {
    out.push("", `== ${s.name} (${s.lines.length}) ==`, s.summary.join(" · "));
    s.lines.forEach((l, i) => {
      out.push(`${String(i + 1).padStart(3)}. [${l.mark}] ${l.title}`);
      out.push(`       ${l.statusText}`);
      out.push(`       (grey) ${[l.detail, `file ${l.ref}`].filter(Boolean).join(" · ")}`);
    });
  }
  out.push("", `Built by tools/sound-tracker.mjs ... the game's main line${gameCommit ? ` (${gameCommit.slice(0, 9)})` : ""}. No audio is on this page.`);
  fs.writeFileSync(TEXT_OUT, `${out.join("\n")}\n`);
}

console.log(
  `sound tracker: ${counts.files} files, ${counts.recordings} recordings; picked ${counts.picked}, in the game ${counts.inGame ?? "not known"}, ` +
    `waiting ${counts.waiting} on ${counts.waitingPages} pages, to build ${counts.toBuild} (${counts.beingBuilt} being built), left off by you ${counts.leftOffByYou}` +
    (problems.length ? `\nnot known / could not say:\n  - ${problems.join("\n  - ")}` : ""),
);
