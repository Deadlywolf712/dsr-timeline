#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const VALID_LANES = [
  "on-its-way",
  "built",
  "building",
  "to-do",
  "waiting-on-owner",
  "follow-up"
];

const VALID_AREAS = [
  "rules",
  "physics",
  "effects",
  "graphics-and-speed",
  "netcode",
  "sound",
  "interface",
  "lessons",
  "bots",
  "tools-and-tests",
  "hosting",
  "decisions"
];

const VALID_LANE_SET = new Set(VALID_LANES);
const VALID_AREA_SET = new Set(VALID_AREAS);
// Rough sizes at our pace: small = an hour or two, medium = about half a day, large = a day or more.
const VALID_SIZES = ["small", "medium", "large"];
const VALID_SIZE_SET = new Set(VALID_SIZES);
const IMPORT_ALLOWED_KEYS = new Set(["id", "lane", "title", "state", "why", "detail", "area", "since", "size"]);

const UTC_ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SHA_RE = /^[0-9a-fA-F]{4,40}$/;
const INT_RE = /^\d+$/;

const LOCAL_GIT_TIMEOUT_MS = 15_000;
const NETWORK_GIT_TIMEOUT_MS = 30_000;
// The page dims the "Right now" line, and `check` warns, once it is older than this.
const NOW_STALE_MINUTES = 45;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const DATA_PATH = path.join(REPO_ROOT, "data", "timeline.json");

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidDate(value) {
  if (typeof value !== "string") return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() + 1 === month &&
    d.getUTCDate() === day
  );
}

function isValidUtcIso(value) {
  if (typeof value !== "string") return false;
  const match = UTC_ISO_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const ms = match[7] ? Number(match[7].padEnd(3, "0")) : 0;

  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;

  const d = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms));
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() + 1 === month &&
    d.getUTCDate() === day &&
    d.getUTCHours() === hour &&
    d.getUTCMinutes() === minute &&
    d.getUTCSeconds() === second &&
    d.getUTCMilliseconds() === ms
  );
}

function nowUtcIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function singleLine(text) {
  return String(text).replace(/\r?\n+/g, " ").trim();
}

function validateTimelineData(data) {
  const errors = [];
  const itemLists = [["items", data.items]];
  if (!isPlainObject(data)) {
    return ["Root JSON value must be an object."];
  }

  if (!isNonEmptyString(data.project)) {
    errors.push("Missing or empty top-level 'project' string.");
  }
  if (data.note !== undefined && typeof data.note !== "string") {
    errors.push("Top-level 'note' must be a string when present.");
  }
  if (!isValidUtcIso(data.updated)) {
    errors.push("Top-level 'updated' must be a valid UTC ISO timestamp (YYYY-MM-DDTHH:MM:SSZ).");
  }
  if (data.now !== undefined) {
    if (!isPlainObject(data.now)) {
      errors.push("Top-level 'now' must be an object with 'at' and 'text' when present.");
    } else {
      if (!isValidUtcIso(data.now.at)) {
        errors.push("now.at must be a valid UTC ISO timestamp (YYYY-MM-DDTHH:MM:SSZ).");
      }
      if (!isNonEmptyString(data.now.text)) {
        errors.push("now.text must be a non-empty string.");
      }
    }
  }

  if (!Array.isArray(data.landed)) {
    errors.push("Top-level 'landed' must be an array.");
  } else {
    for (let i = 0; i < data.landed.length; i++) {
      const entry = data.landed[i];
      const prefix = `landed[${i}]`;
      if (!isPlainObject(entry)) {
        errors.push(`${prefix} must be an object.`);
        continue;
      }
      if (!isValidUtcIso(entry.at)) {
        errors.push(`${prefix}.at must be a valid UTC ISO timestamp.`);
      }
      if (typeof entry.from !== "string" || !SHA_RE.test(entry.from)) {
        errors.push(`${prefix}.from must be a 4-40 char hex commit id.`);
      }
      if (typeof entry.to !== "string" || !SHA_RE.test(entry.to)) {
        errors.push(`${prefix}.to must be a 4-40 char hex commit id.`);
      }
      if (typeof entry.commits !== "number" || !Number.isInteger(entry.commits) || entry.commits < 0) {
        errors.push(`${prefix}.commits must be a non-negative integer.`);
      }
      if (!isNonEmptyString(entry.title)) {
        errors.push(`${prefix}.title must be a non-empty string.`);
      }
      if (!isNonEmptyString(entry.detail)) {
        errors.push(`${prefix}.detail must be a non-empty string.`);
      }
      if (!isNonEmptyString(entry.proof)) {
        errors.push(`${prefix}.proof must be a non-empty string.`);
      }
      if (entry.completedItems !== undefined) {
        itemLists.push([prefix + ".completedItems", entry.completedItems]);
      }
    }
  }

  if (data.playtest !== undefined) {
    const entry = data.playtest;
    if (!isPlainObject(entry) || !isValidUtcIso(entry.at) || !isNonEmptyString(entry.proof) ||
        !isNonEmptyString(entry.to) || !SHA_RE.test(entry.to)) {
      errors.push("A playtest needs a verified UTC time, a landing commit and a check result.");
    } else if (Array.isArray(data.landed)) {
      const matches = data.landed.filter(row => row?.to === entry.to);
      if (matches.length !== 1) errors.push("The playtest must identify exactly one recorded landing.");
      else if (entry.at < matches[0].at || entry.at > data.updated) {
        errors.push("The playtest check must be between the landing and the timeline update.");
      }
    }
  }

  for (const [name, items] of itemLists) {
    if (!Array.isArray(items)) {
      errors.push(name + " must be an array.");
      continue;
    }
    const seenIds = new Set();
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const prefix = `${name}[${i}]`;
      if (!isPlainObject(item)) {
        errors.push(`${prefix} must be an object.`);
        continue;
      }
      if (!isNonEmptyString(item.id)) {
        errors.push(`${prefix}.id must be a non-empty string.`);
      } else if (seenIds.has(item.id)) {
        errors.push(`Duplicate item id '${item.id}' at ${prefix}.`);
      } else {
        seenIds.add(item.id);
      }
      if (typeof item.lane !== "string" || !VALID_LANE_SET.has(item.lane)) {
        errors.push(`${prefix}.lane '${item.lane}' is invalid (allowed: ${VALID_LANES.join(", ")}).`);
      }
      if (item.area !== undefined) {
        if (typeof item.area !== "string" || !VALID_AREA_SET.has(item.area)) {
          errors.push(`${prefix}.area '${item.area}' is invalid (allowed: ${VALID_AREAS.join(", ")}).`);
        }
      }
      if (item.since !== undefined) {
        if (!isValidDate(item.since)) {
          errors.push(`${prefix}.since '${item.since}' must be a valid YYYY-MM-DD date.`);
        }
      }
      if (item.size !== undefined) {
        if (typeof item.size !== "string" || !VALID_SIZE_SET.has(item.size)) {
          errors.push(`${prefix}.size '${item.size}' is invalid (allowed: ${VALID_SIZES.join(", ")}).`);
        }
      }
      if (!isNonEmptyString(item.title)) {
        errors.push(`${prefix}.title must be a non-empty string.`);
      }
      if (!isNonEmptyString(item.state)) {
        errors.push(`${prefix}.state must be a non-empty string.`);
      }
      if (!isNonEmptyString(item.why)) {
        errors.push(`${prefix}.why must be a non-empty string.`);
      }
      if (typeof item.detail !== "string") {
        errors.push(`${prefix}.detail must be a string.`);
      }
    }
  }

  if (!Array.isArray(data.log)) {
    errors.push("Top-level 'log' must be an array.");
  } else {
    for (let i = 0; i < data.log.length; i++) {
      const entry = data.log[i];
      const prefix = `log[${i}]`;
      if (!isPlainObject(entry)) {
        errors.push(`${prefix} must be an object.`);
        continue;
      }
      if (!isValidUtcIso(entry.at)) {
        errors.push(`${prefix}.at must be a valid UTC ISO timestamp.`);
      }
      if (!isNonEmptyString(entry.what)) {
        errors.push(`${prefix}.what must be a non-empty string.`);
      }
    }
  }

  return errors;
}

function readTimelineFile(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    throw new Error(`Could not read data/timeline.json: ${err.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in data/timeline.json: ${err.message}`);
  }
  const errors = validateTimelineData(parsed);
  if (errors.length > 0) {
    throw new Error(`Existing data/timeline.json failed validation: ${errors.join(" ; ")}`);
  }
  return { raw, data: parsed };
}

function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  const tmpName = `.timeline.json.tmp.${process.pid}.${crypto.randomBytes(6).toString("hex")}`;
  const tmpPath = path.join(dir, tmpName);
  const content = JSON.stringify(data, null, 2) + "\n";

  let fd = null;
  try {
    fd = fs.openSync(tmpPath, "wx", 0o644);
    fs.writeFileSync(fd, content, "utf8");
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch (_closeErr) {
        // ignore cleanup error
      }
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch (_unlinkErr) {
      // ignore cleanup error
    }
    throw new Error(`Atomic write failed: ${err.message}`);
  }
}

function runGit(args, { network = false } = {}) {
  const fullArgs = [
    "-c", "credential.interactive=never",
    ...(network ? ["-c", "http.lowSpeedLimit=1", "-c", "http.lowSpeedTime=30"] : []),
    ...args
  ];

  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GCM_INTERACTIVE: "never",
    GIT_ASKPASS: "",
    SSH_ASKPASS: "",
    GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || "ssh -o BatchMode=yes -o ConnectTimeout=30"
  };

  const result = spawnSync("git", fullArgs, {
    cwd: REPO_ROOT,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: network ? NETWORK_GIT_TIMEOUT_MS : LOCAL_GIT_TIMEOUT_MS,
    windowsHide: true
  });

  const timedOut = Boolean(result.error && result.error.code === "ETIMEDOUT");
  const stderr = (result.stderr || "").trim();
  const stdout = (result.stdout || "").trim();
  const detail = timedOut
    ? `timed out after ${(network ? NETWORK_GIT_TIMEOUT_MS : LOCAL_GIT_TIMEOUT_MS) / 1000}s`
    : result.error
      ? result.error.message
      : singleLine(stderr || stdout || `exit ${result.status}`);

  return {
    ok: !result.error && result.status === 0,
    status: result.status,
    timedOut,
    stdout,
    stderr,
    detail
  };
}

function derivePageUrlFromRemote(remoteUrl) {
  if (!remoteUrl) return null;
  let match = /^https?:\/\/github\.com\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(remoteUrl);
  if (!match) {
    match = /^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i.exec(remoteUrl);
  }
  if (!match) {
    match = /^ssh:\/\/git@github\.com\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(remoteUrl);
  }
  if (!match) return null;
  const owner = match[1];
  const repo = match[2];
  if (repo.toLowerCase() === `${owner.toLowerCase()}.github.io`) {
    return `https://${owner.toLowerCase()}.github.io/`;
  }
  return `https://${owner.toLowerCase()}.github.io/${repo}/`;
}

function getPageUrl() {
  const configured = runGit(["config", "--get", "dsr-timeline.page-url"]);
  if (configured.ok && configured.stdout) {
    return configured.stdout;
  }
  const remote = runGit(["remote", "get-url", "origin"]);
  if (remote.ok && remote.stdout) {
    const derived = derivePageUrlFromRemote(remote.stdout);
    if (derived) return derived;
  }
  return "(page URL not configured)";
}

function abortRebaseIfInProgress() {
  const gitDirRes = runGit(["rev-parse", "--git-dir"]);
  if (!gitDirRes.ok || !gitDirRes.stdout) return;
  const gitDir = path.resolve(REPO_ROOT, gitDirRes.stdout);
  if (fs.existsSync(path.join(gitDir, "rebase-merge")) || fs.existsSync(path.join(gitDir, "rebase-apply"))) {
    runGit(["rebase", "--abort"]);
  }
}

function commitAndMaybePush(commitMessage, noPush, previousRaw) {
  const addRes = runGit(["add", "--", "data/timeline.json"]);
  if (!addRes.ok) {
    if (previousRaw !== undefined) {
      try {
        fs.writeFileSync(DATA_PATH, previousRaw, "utf8");
      } catch (_restoreErr) {
        // ignore restore error
      }
    }
    return { ok: false, exitCode: 1, reason: `git add failed: ${addRes.detail}` };
  }

  const commitRes = runGit(["commit", "--cleanup=verbatim", "-m", commitMessage, "--", "data/timeline.json"]);
  if (!commitRes.ok) {
    if (previousRaw !== undefined) {
      try {
        fs.writeFileSync(DATA_PATH, previousRaw, "utf8");
        runGit(["reset", "--", "data/timeline.json"]);
      } catch (_restoreErr) {
        // ignore restore error
      }
    }
    return { ok: false, exitCode: 1, reason: `git commit failed: ${commitRes.detail}` };
  }

  if (noPush) {
    return { ok: true, exitCode: 0, pushed: false };
  }

  let lastReason = "unknown push error";
  for (let attempt = 1; attempt <= 2; attempt++) {
    const pullRes = runGit(["pull", "--rebase", "--autostash"], { network: true });
    if (!pullRes.ok) {
      abortRebaseIfInProgress();
      lastReason = `git pull --rebase failed (attempt ${attempt}/2): ${pullRes.detail}`;
      continue;
    }

    const pushRes = runGit(["push"], { network: true });
    if (pushRes.ok) {
      return { ok: true, exitCode: 0, pushed: true };
    }
    lastReason = `git push failed (attempt ${attempt}/2): ${pushRes.detail}`;
  }

  return { ok: false, exitCode: 2, pushed: false, reason: lastReason };
}

function applyItemUpsert(items, input) {
  const existingIdx = items.findIndex((item) => item.id === input.id);
  const prev = existingIdx === -1 ? null : items[existingIdx];

  const nextItem = {
    id: input.id,
    lane: input.lane
  };

  if (input.area !== undefined) {
    if (input.area !== "") nextItem.area = input.area;
  } else if (prev && prev.area !== undefined) {
    nextItem.area = prev.area;
  }

  if (input.since !== undefined) {
    if (input.since !== "") nextItem.since = input.since;
  } else if (prev && prev.since !== undefined) {
    nextItem.since = prev.since;
  }

  if (input.size !== undefined) {
    if (input.size !== "") nextItem.size = input.size;
  } else if (prev && prev.size !== undefined) {
    nextItem.size = prev.size;
  }

  nextItem.title = input.title;
  nextItem.state = input.state;
  nextItem.why = input.why;
  nextItem.detail = input.detail !== undefined ? input.detail : (prev ? prev.detail : "");

  if (existingIdx === -1) {
    items.push(nextItem);
    return { action: "added", prevLane: null, item: nextItem };
  }
  const prevLane = prev.lane;
  items[existingIdx] = nextItem;
  return {
    action: prevLane !== nextItem.lane ? "moved" : "updated",
    prevLane,
    item: nextItem
  };
}

function validateImportPayload(rawParsed) {
  let entries;
  let customNote = null;

  if (Array.isArray(rawParsed)) {
    entries = rawParsed;
  } else if (isPlainObject(rawParsed) && Array.isArray(rawParsed.items)) {
    entries = rawParsed.items;
    if (rawParsed.note !== undefined) {
      if (!isNonEmptyString(rawParsed.note)) {
        return { ok: false, errors: ["Top-level 'note' must be a non-empty string when present."] };
      }
      customNote = singleLine(rawParsed.note);
    }
  } else {
    return { ok: false, errors: ["Import JSON must be an array of items or an object with an 'items' array."] };
  }

  if (entries.length === 0) {
    return { ok: false, errors: ["Import file contains no items."] };
  }

  const errors = [];
  const seenIds = new Set();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const idLabel = isPlainObject(entry) && isNonEmptyString(entry.id) ? ` (id='${entry.id}')` : "";
    const prefix = `entry[${i}]${idLabel}`;

    if (!isPlainObject(entry)) {
      errors.push(`${prefix} must be an object.`);
      continue;
    }

    for (const key of Object.keys(entry)) {
      if (!IMPORT_ALLOWED_KEYS.has(key)) {
        errors.push(`${prefix} has unknown field '${key}'.`);
      }
    }

    if (!isNonEmptyString(entry.id)) {
      errors.push(`${prefix}.id must be a non-empty string.`);
    } else if (seenIds.has(entry.id)) {
      errors.push(`${prefix} duplicates id '${entry.id}' earlier in the import file.`);
    } else {
      seenIds.add(entry.id);
    }

    if (typeof entry.lane !== "string" || !VALID_LANE_SET.has(entry.lane)) {
      errors.push(`${prefix}.lane '${entry.lane}' is invalid (allowed: ${VALID_LANES.join(", ")}).`);
    }

    if (entry.area !== undefined && entry.area !== "") {
      if (typeof entry.area !== "string" || !VALID_AREA_SET.has(entry.area)) {
        errors.push(`${prefix}.area '${entry.area}' is invalid (allowed: ${VALID_AREAS.join(", ")}).`);
      }
    }

    if (entry.since !== undefined && entry.since !== "") {
      if (!isValidDate(entry.since)) {
        errors.push(`${prefix}.since '${entry.since}' must be a valid YYYY-MM-DD date.`);
      }
    }

    if (entry.size !== undefined && entry.size !== "") {
      if (typeof entry.size !== "string" || !VALID_SIZE_SET.has(entry.size)) {
        errors.push(`${prefix}.size '${entry.size}' is invalid (allowed: ${VALID_SIZES.join(", ")}).`);
      }
    }

    if (!isNonEmptyString(entry.title)) {
      errors.push(`${prefix}.title must be a non-empty string.`);
    }
    if (!isNonEmptyString(entry.state)) {
      errors.push(`${prefix}.state must be a non-empty string.`);
    }
    if (!isNonEmptyString(entry.why)) {
      errors.push(`${prefix}.why must be a non-empty string.`);
    }
    if (entry.detail !== undefined && typeof entry.detail !== "string") {
      errors.push(`${prefix}.detail must be a string when present.`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, entries, customNote };
}

function parseFlags(argv, spec) {
  const values = {};
  const multi = {};
  let noPush = false;

  for (const key of spec.multi || []) {
    multi[key] = [];
  }

  const allowedValueFlags = new Set([...(spec.required || []), ...(spec.optional || []), ...(spec.multi || [])]);

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--no-push") {
      noPush = true;
      continue;
    }
    if (!token.startsWith("--")) {
      throw new Error(`Unexpected argument '${token}'.`);
    }

    let flagName;
    let inlineValue;
    const eqIndex = token.indexOf("=");
    if (eqIndex !== -1) {
      flagName = token.slice(2, eqIndex);
      inlineValue = token.slice(eqIndex + 1);
    } else {
      flagName = token.slice(2);
    }

    if (!allowedValueFlags.has(flagName)) {
      throw new Error(`Unknown option '--${flagName}'.`);
    }

    let value;
    if (inlineValue !== undefined) {
      value = inlineValue;
    } else {
      if (i + 1 >= argv.length) {
        throw new Error(`Option '--${flagName}' requires a value.`);
      }
      value = argv[++i];
    }

    if (Object.prototype.hasOwnProperty.call(multi, flagName)) {
      multi[flagName].push(value);
    } else {
      if (Object.prototype.hasOwnProperty.call(values, flagName)) {
        throw new Error(`Option '--${flagName}' was given more than once.`);
      }
      values[flagName] = value;
    }
  }

  for (const req of spec.required || []) {
    if (!Object.prototype.hasOwnProperty.call(values, req)) {
      throw new Error(`Missing required option '--${req}'.`);
    }
  }

  return { values, multi, noPush };
}

function summarizeTimeline(data) {
  const counts = {};
  for (const lane of VALID_LANES) counts[lane] = 0;
  for (const item of data.items) {
    counts[item.lane] = (counts[item.lane] || 0) + 1;
  }
  const laneParts = VALID_LANES.map((lane) => `${lane}: ${counts[lane]}`).join(", ");
  return `${data.landed.length} landed, ${data.items.length} items (${laneParts}), ${data.log.length} log entries, updated ${data.updated}`;
}

function summarizeSizes(data) {
  const parts = [];
  for (const lane of VALID_LANES) {
    const laneItems = data.items.filter((item) => item.lane === lane);
    if (laneItems.length === 0 || lane === "waiting-on-owner") continue;
    const count = (size) => laneItems.filter((item) => item.size === size).length;
    const unsized = laneItems.filter((item) => item.size === undefined).length;
    parts.push(`${lane} ${laneItems.length} (large ${count("large")}, medium ${count("medium")}, small ${count("small")}, not sized ${unsized})`);
  }
  return parts.join("; ");
}

// Reads a size-item --file payload: an array of { id, size, why } or { note, items: [...] }.
function validateSizePayload(rawParsed, items) {
  let entries;
  let note = null;
  if (Array.isArray(rawParsed)) {
    entries = rawParsed;
  } else if (isPlainObject(rawParsed) && Array.isArray(rawParsed.items)) {
    entries = rawParsed.items;
    if (rawParsed.note !== undefined) {
      if (!isNonEmptyString(rawParsed.note)) {
        return { ok: false, errors: ["Top-level 'note' must be a non-empty string when present."] };
      }
      note = singleLine(rawParsed.note);
    }
  } else {
    return { ok: false, errors: ["Size file must be an array of { id, size, why } or an object with an 'items' array."] };
  }
  if (entries.length === 0) {
    return { ok: false, errors: ["Size file contains no items."] };
  }
  const knownIds = new Set(items.map((item) => item.id));
  const seen = new Set();
  const errors = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const prefix = `entry[${i}]${isPlainObject(entry) && isNonEmptyString(entry.id) ? ` (id='${entry.id}')` : ""}`;
    if (!isPlainObject(entry)) {
      errors.push(`${prefix} must be an object.`);
      continue;
    }
    for (const key of Object.keys(entry)) {
      if (key !== "id" && key !== "size" && key !== "why") errors.push(`${prefix} has unknown field '${key}'.`);
    }
    if (!isNonEmptyString(entry.id)) {
      errors.push(`${prefix}.id must be a non-empty string.`);
    } else if (!knownIds.has(entry.id)) {
      errors.push(`${prefix}: item not found.`);
    } else if (seen.has(entry.id)) {
      errors.push(`${prefix} appears twice.`);
    } else {
      seen.add(entry.id);
    }
    if (typeof entry.size !== "string" || !VALID_SIZE_SET.has(entry.size)) {
      errors.push(`${prefix}.size '${entry.size}' is invalid (allowed: ${VALID_SIZES.join(", ")}).`);
    }
    if (!isNonEmptyString(entry.why)) {
      errors.push(`${prefix}.why must be a non-empty string.`);
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, entries, note };
}

// Returns a copy of `data` whose 'now' is `nowEntry`, placed right after 'updated'
// so the data file reads top-down.
function withNowEntry(data, nowEntry) {
  const out = {};
  for (const key of Object.keys(data)) {
    if (key === "now") continue;
    out[key] = data[key];
    if (key === "updated") out.now = nowEntry;
  }
  if (out.now === undefined) out.now = nowEntry;
  return out;
}

// Keep the notes on the landing where the work reached main. Only the
// active list contributes to outstanding work. Reopened items can have a
// separate history in a later landing.
function finishItems(data, entry, ids) {
  for (const id of ids) {
    const at = data.items.findIndex(item => item.id === id);
    if (at < 0) throw new Error(`No active item with id '${id}'.`);
    (entry.completedItems ??= []).push(data.items.splice(at, 1)[0]);
  }
}

function saveLanding(nextData, previousRaw, now, logLine, noPush, pageUrl) {
  nextData.updated = now;
  nextData.log.push({ at: now, what: logLine });

  const errors = validateTimelineData(nextData);
  if (errors.length > 0) {
    throw new Error(`Refused change: ${errors.join(" ; ")}`);
  }

  writeJsonAtomic(DATA_PATH, nextData);
  const gitRes = commitAndMaybePush(logLine, noPush, previousRaw);
  if (!gitRes.ok) {
    if (gitRes.exitCode === 2) {
      console.error(`COMMITTED LOCALLY (push failed, retry on next run): ${logLine} — ${gitRes.reason} | ${pageUrl}`);
    } else {
      console.error(`ERROR: ${gitRes.reason} | ${pageUrl}`);
    }
    return gitRes.exitCode;
  }

  const syncLabel = noPush ? "committed locally (--no-push)" : "committed and pushed";
  console.log(`OK (${syncLabel}): ${logLine} | ${pageUrl}`);
  return 0;
}

function formatUsage() {
  return [
    "Usage: node tools/log.mjs <command> [options] [--no-push]",
    "Commands:",
    "  landed --at <UTC ISO> --from <sha> --to <sha> --commits <n> --title <text> --detail <text> --proof <text> [--remove-item <id>]",
    "  link-landed --file <json>   (attach active items to recorded landings)",
    "  playtest --at <UTC ISO> --to <landed sha> --proof <live check result>",
    "  set-item --id <id> --lane <on-its-way|built|building|to-do|waiting-on-owner|follow-up> --title <text> --state <text> --why <text> [--detail <text>] [--area <area>] [--since <YYYY-MM-DD>] [--size <small|medium|large>]",
    "  size-item --id <id> --size <small|medium|large> --why <one line>   (changes only the size)",
    "  size-item --file <json>   (many sizes in one commit: [{ \"id\", \"size\", \"why\" }] or { \"note\", \"items\": [...] })",
    "  import --file <json>",
    "  remove-item --id <id> --reason <text>",
    "  note --text <text>",
    "  now --text <text>   (replaces the 'Right now' line at the top of the page)",
    "  check",
    `Areas: ${VALID_AREAS.join(", ")}`
  ].join("\n");
}

function handleCommand(argv) {
  const pageUrl = getPageUrl();

  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
    console.log(formatUsage());
    return 0;
  }

  const command = argv[0];
  const rest = argv.slice(1);

  if (command === "check") {
    parseFlags(rest, { required: [], optional: [] });
    const { data } = readTimelineFile(DATA_PATH);
    console.log(`OK: ${summarizeTimeline(data)} | ${pageUrl}`);
    console.log(`SIZES: ${summarizeSizes(data)}`);
    if (data.now !== undefined) {
      const ageMs = Date.now() - Date.parse(data.now.at);
      if (ageMs > NOW_STALE_MINUTES * 60_000) {
        const minutes = Math.floor(ageMs / 60_000);
        console.log(`WARN: the 'Right now' line is ${minutes} minutes old (refresh it with: node tools/log.mjs now --text "...")`);
      }
    }
    return 0;
  }

  if (command === "link-landed") {
    const { values, noPush } = parseFlags(rest, { required: ["file"] });
    const rows = JSON.parse(fs.readFileSync(path.resolve(values.file), "utf8"));
    if (!Array.isArray(rows) || rows.length === 0) throw new Error("Expected a nonempty list of landings.");
    const { raw, data } = readTimelineFile(DATA_PATH);
    let count = 0;
    const linked = new Set();
    for (const row of rows) {
      if (!isPlainObject(row) || !isNonEmptyString(row.to) || !Array.isArray(row.ids) ||
          !row.ids.length || !row.ids.every(isNonEmptyString)) {
        throw new Error("Each entry needs a landing commit and one or more item IDs.");
      }
      const matches = data.landed.filter(entry => entry.to === row.to);
      if (matches.length !== 1) throw new Error(`Expected exactly one recorded landing for '${row.to}'.`);
      finishItems(data, matches[0], row.ids);
      linked.add(row.to);
      count += row.ids.length;
    }
    // A history correction contributes no new closures to today's progress.
    const note = `Linked ${count} completed ${count === 1 ? "item" : "items"} to past work in ${[...linked].join(", ")}.`;
    return saveLanding(data, raw, nowUtcIso(), note, noPush, pageUrl);
  }

  if (command === "landed") {
    const { values, multi, noPush } = parseFlags(rest, {
      required: ["at", "from", "to", "commits", "title", "detail", "proof"],
      multi: ["remove-item"]
    });

    if (!isValidUtcIso(values.at)) {
      throw new Error(`Invalid --at UTC ISO timestamp: '${values.at}'. Expected YYYY-MM-DDTHH:MM:SSZ.`);
    }
    if (!SHA_RE.test(values.from)) {
      throw new Error(`Invalid --from commit id: '${values.from}'.`);
    }
    if (!SHA_RE.test(values.to)) {
      throw new Error(`Invalid --to commit id: '${values.to}'.`);
    }
    if (!INT_RE.test(values.commits)) {
      throw new Error(`Invalid --commits integer: '${values.commits}'.`);
    }
    const commits = Number(values.commits);
    if (!Number.isSafeInteger(commits) || commits < 0) {
      throw new Error(`Invalid --commits integer: '${values.commits}'.`);
    }

    const { raw: previousRaw, data } = readTimelineFile(DATA_PATH);
    const nextData = structuredClone(data);

    const removeIds = multi["remove-item"];
    nextData.landed.push({
      at: values.at,
      from: values.from,
      to: values.to,
      commits,
      title: values.title,
      detail: values.detail,
      proof: values.proof
    });
    finishItems(nextData, nextData.landed.at(-1), removeIds);

    const now = nowUtcIso();
    const commitWord = commits === 1 ? "commit" : "commits";
    const removedSuffix = removeIds.length > 0 ? ` [removed ${removeIds.join(", ")}]` : "";
    const logLine = `Landed ${values.from}..${values.to} (${commits} ${commitWord}): ${singleLine(values.title)}${removedSuffix}`;
    return saveLanding(nextData, previousRaw, now, logLine, noPush, pageUrl);
  }

  if (command === "set-item") {
    const { values, noPush } = parseFlags(rest, {
      required: ["id", "lane", "title", "state", "why"],
      optional: ["detail", "area", "since", "size"]
    });

    if (!VALID_LANE_SET.has(values.lane)) {
      throw new Error(`Unknown --lane '${values.lane}'. Allowed: ${VALID_LANES.join(", ")}.`);
    }
    if (values.area !== undefined && values.area !== "" && !VALID_AREA_SET.has(values.area)) {
      throw new Error(`Unknown --area '${values.area}'. Allowed: ${VALID_AREAS.join(", ")}.`);
    }
    if (values.since !== undefined && values.since !== "" && !isValidDate(values.since)) {
      throw new Error(`Invalid --since date '${values.since}'. Expected YYYY-MM-DD.`);
    }
    if (values.size !== undefined && values.size !== "" && !VALID_SIZE_SET.has(values.size)) {
      throw new Error(`Unknown --size '${values.size}'. Allowed: ${VALID_SIZES.join(", ")}.`);
    }

    const { raw: previousRaw, data } = readTimelineFile(DATA_PATH);
    const nextData = structuredClone(data);
    const result = applyItemUpsert(nextData.items, values);

    let logLine;
    if (result.action === "added") {
      logLine = `Added item ${values.id} (${values.lane}): ${singleLine(values.title)}`;
    } else if (result.action === "moved") {
      logLine = `Moved item ${values.id} (${result.prevLane} -> ${values.lane}): ${singleLine(values.title)}`;
    } else {
      logLine = `Updated item ${values.id} (${values.lane}): ${singleLine(values.title)}`;
    }

    const now = nowUtcIso();
    nextData.updated = now;
    nextData.log.push({ at: now, what: logLine });

    const errors = validateTimelineData(nextData);
    if (errors.length > 0) {
      throw new Error(`Refused change: ${errors.join(" ; ")}`);
    }

    writeJsonAtomic(DATA_PATH, nextData);
    const gitRes = commitAndMaybePush(logLine, noPush, previousRaw);
    if (!gitRes.ok) {
      if (gitRes.exitCode === 2) {
        console.error(`COMMITTED LOCALLY (push failed, retry on next run): ${logLine} — ${gitRes.reason} | ${pageUrl}`);
      } else {
        console.error(`ERROR: ${gitRes.reason} | ${pageUrl}`);
      }
      return gitRes.exitCode;
    }

    const syncLabel = noPush ? "committed locally (--no-push)" : "committed and pushed";
    console.log(`OK (${syncLabel}): ${logLine} | ${pageUrl}`);
    return 0;
  }

  if (command === "import") {
    const { values, noPush } = parseFlags(rest, {
      required: ["file"]
    });

    const importPath = path.resolve(process.cwd(), values.file);
    let importRaw;
    try {
      importRaw = fs.readFileSync(importPath, "utf8");
    } catch (err) {
      throw new Error(`Could not read import file '${path.basename(importPath)}': ${err.message}`);
    }

    let importParsed;
    try {
      importParsed = JSON.parse(importRaw);
    } catch (err) {
      throw new Error(`Invalid JSON in import file '${path.basename(importPath)}': ${err.message}`);
    }

    const checked = validateImportPayload(importParsed);
    if (!checked.ok) {
      const preview = checked.errors.slice(0, 8).join(" ; ");
      const more = checked.errors.length > 8 ? ` (+${checked.errors.length - 8} more)` : "";
      throw new Error(`Refused import '${path.basename(importPath)}': ${preview}${more}`);
    }

    const { raw: previousRaw, data } = readTimelineFile(DATA_PATH);
    const nextData = structuredClone(data);

    let added = 0;
    let updated = 0;
    let moved = 0;
    for (const entry of checked.entries) {
      const res = applyItemUpsert(nextData.items, entry);
      if (res.action === "added") added++;
      else if (res.action === "moved") moved++;
      else updated++;
    }

    const now = nowUtcIso();
    const parts = [];
    if (added > 0) parts.push(`${added} added`);
    if (updated > 0) parts.push(`${updated} updated`);
    if (moved > 0) parts.push(`${moved} moved`);
    const countsText = parts.join(", ") || "0 changes";
    const fileLabel = path.basename(importPath);
    const logLine = checked.customNote
      ? `Imported ${checked.entries.length} items from ${fileLabel} (${countsText}): ${checked.customNote}`
      : `Imported ${checked.entries.length} items from ${fileLabel} (${countsText})`;

    nextData.updated = now;
    nextData.log.push({ at: now, what: logLine });

    const errors = validateTimelineData(nextData);
    if (errors.length > 0) {
      throw new Error(`Refused import: ${errors.join(" ; ")}`);
    }

    writeJsonAtomic(DATA_PATH, nextData);
    const gitRes = commitAndMaybePush(logLine, noPush, previousRaw);
    if (!gitRes.ok) {
      if (gitRes.exitCode === 2) {
        console.error(`COMMITTED LOCALLY (push failed, retry on next run): ${logLine} — ${gitRes.reason} | ${pageUrl}`);
      } else {
        console.error(`ERROR: ${gitRes.reason} | ${pageUrl}`);
      }
      return gitRes.exitCode;
    }

    const syncLabel = noPush ? "committed locally (--no-push)" : "committed and pushed";
    console.log(`OK (${syncLabel}): ${logLine} | ${pageUrl}`);
    return 0;
  }

  if (command === "size-item") {
    const { values, noPush } = parseFlags(rest, {
      optional: ["id", "size", "why", "file"]
    });

    const { raw: previousRaw, data } = readTimelineFile(DATA_PATH);
    const nextData = structuredClone(data);
    let logLine;

    if (values.file !== undefined) {
      if (values.id !== undefined || values.size !== undefined || values.why !== undefined) {
        throw new Error("Use either --file, or --id with --size and --why, not both.");
      }
      const sizePath = path.resolve(process.cwd(), values.file);
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(sizePath, "utf8"));
      } catch (err) {
        throw new Error(`Could not read size file '${path.basename(sizePath)}': ${err.message}`);
      }
      const checked = validateSizePayload(parsed, nextData.items);
      if (!checked.ok) {
        const preview = checked.errors.slice(0, 8).join(" ; ");
        const more = checked.errors.length > 8 ? ` (+${checked.errors.length - 8} more)` : "";
        throw new Error(`Refused size file '${path.basename(sizePath)}': ${preview}${more}`);
      }
      const tally = { large: 0, medium: 0, small: 0 };
      let changed = 0;
      for (const entry of checked.entries) {
        const item = nextData.items.find((it) => it.id === entry.id);
        if (item.size !== entry.size) changed++;
        item.size = entry.size;
        tally[entry.size]++;
      }
      const counts = `${tally.large} large, ${tally.medium} medium, ${tally.small} small; ${changed} changed`;
      logLine = `Sized ${checked.entries.length} items (${counts})${checked.note ? `: ${checked.note}` : ""}`;
    } else {
      for (const req of ["id", "size", "why"]) {
        if (values[req] === undefined) throw new Error(`Missing required option '--${req}' (or give --file).`);
      }
      if (!VALID_SIZE_SET.has(values.size)) {
        throw new Error(`Unknown --size '${values.size}'. Allowed: ${VALID_SIZES.join(", ")}.`);
      }
      if (!isNonEmptyString(values.why)) {
        throw new Error("Option '--why' must be non-empty.");
      }
      const item = nextData.items.find((it) => it.id === values.id);
      if (!item) {
        throw new Error(`Item '${values.id}' not found.`);
      }
      const was = item.size === undefined ? "not sized" : item.size;
      item.size = values.size;
      logLine = `Sized item ${values.id} as ${values.size} (was ${was}): ${singleLine(values.why)}`;
    }

    const now = nowUtcIso();
    nextData.updated = now;
    nextData.log.push({ at: now, what: logLine });

    const errors = validateTimelineData(nextData);
    if (errors.length > 0) {
      throw new Error(`Refused change: ${errors.join(" ; ")}`);
    }

    writeJsonAtomic(DATA_PATH, nextData);
    const gitRes = commitAndMaybePush(logLine, noPush, previousRaw);
    if (!gitRes.ok) {
      if (gitRes.exitCode === 2) {
        console.error(`COMMITTED LOCALLY (push failed, retry on next run): ${logLine} — ${gitRes.reason} | ${pageUrl}`);
      } else {
        console.error(`ERROR: ${gitRes.reason} | ${pageUrl}`);
      }
      return gitRes.exitCode;
    }

    const syncLabel = noPush ? "committed locally (--no-push)" : "committed and pushed";
    console.log(`OK (${syncLabel}): ${logLine} | ${pageUrl}`);
    return 0;
  }

  if (command === "remove-item") {
    const { values, noPush } = parseFlags(rest, {
      required: ["id", "reason"]
    });

    if (!isNonEmptyString(values.reason)) {
      throw new Error("Option '--reason' must be non-empty.");
    }

    const { raw: previousRaw, data } = readTimelineFile(DATA_PATH);
    const nextData = structuredClone(data);
    const existingIdx = nextData.items.findIndex((item) => item.id === values.id);
    if (existingIdx === -1) {
      throw new Error(`Item '${values.id}' not found.`);
    }

    const [removed] = nextData.items.splice(existingIdx, 1);
    const now = nowUtcIso();
    const logLine = `Removed item ${values.id} (${singleLine(removed.title)}): ${singleLine(values.reason)}`;
    nextData.updated = now;
    nextData.log.push({ at: now, what: logLine });

    const errors = validateTimelineData(nextData);
    if (errors.length > 0) {
      throw new Error(`Refused change: ${errors.join(" ; ")}`);
    }

    writeJsonAtomic(DATA_PATH, nextData);
    const gitRes = commitAndMaybePush(logLine, noPush, previousRaw);
    if (!gitRes.ok) {
      if (gitRes.exitCode === 2) {
        console.error(`COMMITTED LOCALLY (push failed, retry on next run): ${logLine} — ${gitRes.reason} | ${pageUrl}`);
      } else {
        console.error(`ERROR: ${gitRes.reason} | ${pageUrl}`);
      }
      return gitRes.exitCode;
    }

    const syncLabel = noPush ? "committed locally (--no-push)" : "committed and pushed";
    console.log(`OK (${syncLabel}): ${logLine} | ${pageUrl}`);
    return 0;
  }

  if (command === "note") {
    const { values, noPush } = parseFlags(rest, {
      required: ["text"]
    });

    if (!isNonEmptyString(values.text)) {
      throw new Error("Option '--text' must be non-empty.");
    }

    const { raw: previousRaw, data } = readTimelineFile(DATA_PATH);
    const nextData = structuredClone(data);
    const now = nowUtcIso();
    nextData.updated = now;
    nextData.log.push({ at: now, what: values.text });

    const errors = validateTimelineData(nextData);
    if (errors.length > 0) {
      throw new Error(`Refused change: ${errors.join(" ; ")}`);
    }

    writeJsonAtomic(DATA_PATH, nextData);
    const gitRes = commitAndMaybePush(values.text, noPush, previousRaw);
    const summaryText = singleLine(values.text);
    if (!gitRes.ok) {
      if (gitRes.exitCode === 2) {
        console.error(`COMMITTED LOCALLY (push failed, retry on next run): ${summaryText} — ${gitRes.reason} | ${pageUrl}`);
      } else {
        console.error(`ERROR: ${gitRes.reason} | ${pageUrl}`);
      }
      return gitRes.exitCode;
    }

    const syncLabel = noPush ? "committed locally (--no-push)" : "committed and pushed";
    console.log(`OK (${syncLabel}): ${summaryText} | ${pageUrl}`);
    return 0;
  }

  if (command === "now" || command === "playtest") {
    const playtest = command === "playtest";
    const { values, noPush } = parseFlags(rest, {
      required: playtest ? ["at", "to", "proof"] : ["text"]
    });

    const text = singleLine(playtest ? values.proof : values.text);
    if (!isNonEmptyString(text)) throw new Error("Supply a non-empty update.");
    const { raw: previousRaw, data } = readTimelineFile(DATA_PATH);
    const now = nowUtcIso();
    const nextData = playtest ? structuredClone(data) : withNowEntry(structuredClone(data), { at: now, text });
    let logLine = `Now: ${text}`;
    if (playtest) {
      // A rollback can point to an earlier landing. The verification itself is still new.
      if (data.playtest && values.at <= data.playtest.at) {
        throw new Error("The verification time must be newer than the last live check.");
      }
      nextData.playtest = { at: values.at, to: values.to, proof: text };
      logLine = `Verified private server ${values.to} at ${values.at} · ${text}`;
    }
    nextData.updated = now;
    nextData.log.push({ at: now, what: logLine });

    const errors = validateTimelineData(nextData);
    if (errors.length > 0) {
      throw new Error(`Refused change: ${errors.join(" ; ")}`);
    }

    writeJsonAtomic(DATA_PATH, nextData);
    const gitRes = commitAndMaybePush(logLine, noPush, previousRaw);
    if (!gitRes.ok) {
      if (gitRes.exitCode === 2) {
        console.error(`COMMITTED LOCALLY (push failed, retry on next run): ${logLine} — ${gitRes.reason} | ${pageUrl}`);
      } else {
        console.error(`ERROR: ${gitRes.reason} | ${pageUrl}`);
      }
      return gitRes.exitCode;
    }

    const syncLabel = noPush ? "committed locally (--no-push)" : "committed and pushed";
    console.log(`OK (${syncLabel}): ${logLine} | ${pageUrl}`);
    return 0;
  }

  throw new Error(`Unknown command '${command}'. Run with --help for usage.`);
}

process.on("uncaughtException", (err) => {
  console.error(`ERROR: ${singleLine(err && err.message ? err.message : String(err))}`);
  process.exit(1);
});

process.on("unhandledRejection", (err) => {
  console.error(`ERROR: ${singleLine(err && err.message ? err.message : String(err))}`);
  process.exit(1);
});

try {
  const code = handleCommand(process.argv.slice(2));
  process.exit(code);
} catch (err) {
  const pageUrl = getPageUrl();
  console.error(`ERROR: ${singleLine(err && err.message ? err.message : String(err))} | ${pageUrl}`);
  process.exit(1);
}
