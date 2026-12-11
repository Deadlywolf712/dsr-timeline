#!/usr/bin/env node
/**
 * Visual Effects Tracker generator for Dead Star Remake (GitHub Pages).
 *
 * Reads (READ ONLY — never modifies anything outside dsr-timeline/effects/):
 *   - Dead Star Effects Ledger:
 *       data/catalog.json, data/families.json, data/shots-plan.json, data/pages.json,
 *       data/hybrid-pilots*.json, data/rework-pilots.json, data/vault.json, OWNER-PICKS.md
 *   - Dead Star Effects Vault:
 *       VAULT-MANIFEST.json (manifest index only — ZERO disk hashing, ZERO walks)
 *   - Dead Star Remake git repo (via read-only git):
 *       main + tonight's landing commit (default 2da2bb20a)
 *   - fx-suite (single-file JSON reads only — ZERO scans, ZERO hashing):
 *       ~15 take records for mechanical Batch 2 vs Batch 3 detection +
 *       helpers/jug-cannon-punch-1208/metrics.json
 *
 * Writes (inside dsr-timeline/effects/ only):
 *   - effects/index.html              (lightweight phone-first map page, TEXT ONLY)
 *   - effects/data.json               (compact public summary/map JSON)
 *   - effects/ships/<slug>.html       (15 per-ship pages with every look & 7 facts)
 *   - effects/groups/<group>.html     (5 non-ship & shared-library pages)
 *
 * Usage:
 *   node tools/effects-tracker.mjs
 *   node tools/effects-tracker.mjs --plain-out <file>
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TIMELINE_ROOT = path.resolve(__dirname, '..');

const DEFAULTS = {
  ledgerDir: 'C:/Users/Deadlywolf/Desktop/Dead Star Effects Ledger',
  vaultDir: 'C:/Dead Star Effects Vault',
  gameRepo: 'C:/Users/Deadlywolf/Desktop/Dead Star Remake',
  fxSuiteDir: 'F:/DeadStarScratch/fx-suite',
  landingRef: '2da2bb20a',
  outDir: path.join(TIMELINE_ROOT, 'effects'),
};

function parseArgs(argv) {
  const opts = { ...DEFAULTS, plainOut: null, fullJsonOut: null, noWriteSite: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--ledger' && argv[i + 1]) opts.ledgerDir = argv[++i];
    else if (a === '--vault' && argv[i + 1]) opts.vaultDir = argv[++i];
    else if (a === '--game' && argv[i + 1]) opts.gameRepo = argv[++i];
    else if (a === '--fx-suite' && argv[i + 1]) opts.fxSuiteDir = argv[++i];
    else if (a === '--landing' && argv[i + 1]) opts.landingRef = argv[++i];
    else if (a === '--out' && argv[i + 1]) opts.outDir = argv[++i];
    else if (a === '--plain-out' && argv[i + 1]) opts.plainOut = argv[++i];
    else if (a === '--full-json' && argv[i + 1]) opts.fullJsonOut = argv[++i];
    else if (a === '--no-write-site') opts.noWriteSite = true;
  }
  return opts;
}

// ---------------------------------------------------------------------------
// Read-only helpers
// ---------------------------------------------------------------------------

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function safeReadJson(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function git(repo, args, allowFail = false) {
  try {
    return execFileSync('git', ['-C', repo, ...args], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (err) {
    if (allowFail) return null;
    throw err;
  }
}

function gitIsAncestor(repo, ancestor, descendant) {
  try {
    execFileSync('git', ['-C', repo, 'merge-base', '--is-ancestor', ancestor, descendant], {
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    return true;
  } catch {
    return false;
  }
}

function cleanSpaces(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatShortDate(iso) {
  const s = String(iso || '').slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

function formatUtcDateTime(iso) {
  const s = String(iso || '').trim();
  if (!s) return { text: 'not recorded', hasDate: false, hasTime: false, sortMs: 0 };
  const mFull = s.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (mFull) {
    const ms = Date.parse(s);
    return {
      text: `${mFull[1]} ${mFull[2]} UTC`,
      hasDate: true,
      hasTime: true,
      sortMs: Number.isFinite(ms) ? ms : 0,
    };
  }
  const mDate = s.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (mDate) {
    const ms = Date.parse(`${mDate[1]}T00:00:00Z`);
    return {
      text: `${mDate[1]} (time not recorded)`,
      hasDate: true,
      hasTime: false,
      sortMs: Number.isFinite(ms) ? ms : 0,
    };
  }
  return { text: 'not recorded', hasDate: false, hasTime: false, sortMs: 0 };
}

function formatComputedTime(now) {
  const d = now.getUTCDate();
  const mon = MONTHS[now.getUTCMonth()];
  const yr = now.getUTCFullYear();
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const ld = now.getDate();
  const lmon = MONTHS[now.getMonth()];
  const lyr = now.getFullYear();
  const lh24 = now.getHours();
  const lampm = lh24 >= 12 ? 'PM' : 'AM';
  const lh12 = lh24 % 12 || 12;
  const lmm = String(now.getMinutes()).padStart(2, '0');
  return {
    iso: now.toISOString(),
    display: `${ld} ${lmon} ${lyr}, ${lh12}:${lmm} ${lampm} (${d} ${mon} ${yr} ${hh}:${mm} UTC)`,
  };
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

// ---------------------------------------------------------------------------
// 0. Owner's 111 requirements (parsed live from Dead Star Effects Ledger/OWNER-REQUIREMENTS.md)
//    NEVER hardcoded, NEVER drifts from the ledger copy. Non-quote evidence notes
//    are sanitized for public page hygiene; owner quotes are kept verbatim (with
//    publicWords() swear-masking applied at file-write time).
// ---------------------------------------------------------------------------

const REQ_HEADING_MAP = [
  { match: /^1\.\s+NOTHING GETS LOST/i, id: 'nothing-gets-lost', title: 'Nothing gets lost' },
  { match: /^2\.\s+HOW A PAGE MUST READ/i, id: 'how-a-page-must-read', title: 'How a page must read' },
  { match: /^3\.\s+PLAYBACK AND COMPARING/i, id: 'playback-and-comparing', title: 'Playback and comparing' },
  { match: /^4\.\s+PICKING/i, id: 'picking', title: 'Picking' },
  { match: /^5\.\s+WHAT EVERY LOOK MUST KEEP/i, id: 'what-every-look-must-keep', title: 'What every look must keep' },
  { match: /^6\.\s+STYLE AND QUALITY/i, id: 'style-and-quality', title: 'Style and quality' },
  { match: /^7\.\s+VARIETY/i, id: 'variety', title: 'Variety' },
  { match: /^8\.\s+WHICH TOOLS/i, id: 'which-tools', title: 'Which tools' },
  { match: /^9\.\s+WHAT GOES INTO THE GAME/i, id: 'what-goes-into-the-game', title: 'What goes into the game and when' },
  { match: /^10\.\s+HOW THE EFFECTS WORK IS RUN/i, id: 'how-the-work-is-run', title: 'How the work is run' },
  { match: /^11\.\s+THINGS HE PRAISED/i, id: 'praised-and-kept', title: 'Praised and kept' },
  { match: /^12\.\s+THINGS HE REJECTED/i, id: 'rejected', title: 'Rejected' },
];

function sanitizePublicEvidence(text) {
  return String(text || '')
    .replace(/Desktop\/Dead Star Effects Ledger\/HEALTH\.txt/gi, 'the ledger health check')
    .replace(/Desktop\/Dead Star Effects Ledger/gi, 'the effects ledger folder')
    .replace(/\bDead Star Effects Ledger\b/gi, 'the effects ledger')
    .replace(/\bDead Star Effects Vault\b/gi, 'the second-copy vault')
    .replace(/\bfx-suite\s+LEDGER\.md\b/gi, 'the effects log')
    .replace(/\bfx-suite\b/gi, 'the effects suite')
    .replace(/\(catalogue\s+cov-\d+\)/gi, '(in the catalogue)')
    .replace(/\(catalogue\s+cov-\d+:\s*([^)]+)\)/gi, '(in the catalogue: $1)')
    .replace(/\bcov-\d+\b/gi, 'catalogue entry')
    .replace(/\bthe account in use\b/gi, 'the current login')
    .replace(/\bother claude\.ai accounts\b/gi, 'other logins')
    .replace(/\bclaude\.ai\b/gi, 'external page');
}

function dropSensitiveQuotes(text, droppedList) {
  const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
  const keyRe = /\b(?:sk-[a-zA-Z0-9]{10,}|AIza[a-zA-Z0-9_-]{10,}|ghp_[a-zA-Z0-9]{10,}|Bearer\s+[a-zA-Z0-9._-]{16,})\b/;
  return String(text || '').replace(/"([^"]+)"/g, (full, inner) => {
    if (emailRe.test(inner) || keyRe.test(inner)) {
      droppedList.push(inner.slice(0, 40));
      return '[quote omitted: contained email or key]';
    }
    return full;
  });
}

function parseOwnerRequirements(mdText) {
  if (!mdText || !mdText.trim()) {
    return {
      loaded: false,
      totalCount: 0,
      daysCount: 0,
      dateSpan: '',
      notMetCount: 0,
      partMetCount: 0,
      introBullets: [],
      howToRead: [],
      sections: [],
      conflicts: [],
      notMet: [],
      partMetNote: '',
      couldNotRead: [],
      droppedQuotes: [],
    };
  }

  const lines = mdText.split(/\r?\n/);
  const droppedQuotes = [];
  let mode = 'head';
  let currentSection = null;
  let currentItem = null;
  const sections = [];
  const introBullets = [];
  const howToRead = [];
  const conflicts = [];
  const notMet = [];
  let partMetNote = '';
  const couldNotRead = [];
  let daysCount = 0;
  let dateSpan = '';

  function finalizeItem() {
    if (!currentItem || !currentSection) return;
    const rawBlock = currentItem.rawLines.join('\n').trim();
    const num = currentItem.num;
    // Extract STATUS: (last occurrence)
    const statusIdx = rawBlock.lastIndexOf('STATUS:');
    let mainPart = statusIdx >= 0 ? rawBlock.slice(0, statusIdx).trim() : rawBlock;
    let statusRaw = statusIdx >= 0 ? rawBlock.slice(statusIdx + 'STATUS:'.length).trim() : 'NOT KNOWN';

    // Extract repeat count "(N times)" before STATUS
    let repeatCount = 1;
    const mRep = /\((\d+)\s+times?\)\.?$/.exec(mainPart);
    if (mRep) {
      repeatCount = Number(mRep[1]);
    }

    // Earliest date in quotes
    const dates = [...mainPart.matchAll(/\b(2026-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?)\b/g)].map((m) => m[1]).sort();
    const earliestDate = dates.length > 0 ? (dates[0].includes(':') ? `${dates[0]} UTC` : dates[0]) : 'date not recorded';

    // Split requirement sentence vs HIS WORDS
    const hwIdx = mainPart.indexOf('HIS WORDS');
    let summary = hwIdx >= 0 ? mainPart.slice(0, hwIdx).trim() : mainPart;
    let wordsPart = hwIdx >= 0 ? mainPart.slice(hwIdx).trim() : '';

    // Parse sub-bullets if present (items 110 & 111)
    const subBullets = [];
    if (wordsPart.includes('\n')) {
      const wLines = wordsPart.split(/\r?\n/);
      const headLines = [];
      for (const wl of wLines) {
        const bm = /^\s*-\s+(.*)$/.exec(wl);
        if (bm) {
          subBullets.push(sanitizePublicEvidence(dropSensitiveQuotes(bm[1].trim(), droppedQuotes)));
        } else if (wl.trim()) {
          headLines.push(wl.trim());
        }
      }
      wordsPart = headLines.join(' ');
    }

    summary = sanitizePublicEvidence(dropSensitiveQuotes(summary, droppedQuotes));
    wordsPart = sanitizePublicEvidence(dropSensitiveQuotes(wordsPart, droppedQuotes));
    statusRaw = sanitizePublicEvidence(dropSensitiveQuotes(statusRaw, droppedQuotes));

    let statusKey = 'not_known';
    let statusBadge = 'NOT KNOWN';
    if (/^BROKEN TODAY/i.test(statusRaw)) {
      statusKey = 'broken';
      statusBadge = 'BROKEN TODAY';
    } else if (/^KEPT TODAY\s+(in part|on the six family pages only)/i.test(statusRaw) || /BROKEN TODAY/i.test(statusRaw)) {
      statusKey = 'partial';
      statusBadge = 'KEPT IN PART';
    } else if (/^KEPT TODAY/i.test(statusRaw)) {
      statusKey = 'kept';
      statusBadge = 'KEPT TODAY';
    }

    currentSection.items.push({
      num,
      summary,
      wordsText: wordsPart,
      subBullets,
      earliestDate,
      repeatCount,
      statusKey,
      statusBadge,
      statusText: statusRaw,
    });
    currentItem = null;
  }

  for (const line of lines) {
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      finalizeItem();
      const heading = h2[1].trim();
      if (/^FOR THE OWNER/i.test(heading)) {
        mode = 'for_owner';
        currentSection = null;
      } else if (/^HOW TO READ/i.test(heading)) {
        mode = 'how_to_read';
        currentSection = null;
      } else if (/^CONFLICTS/i.test(heading)) {
        mode = 'conflicts';
        currentSection = null;
      } else if (/^NOT MET TODAY/i.test(heading)) {
        mode = 'not_met';
        currentSection = null;
      } else if (/^WHAT I COULD NOT READ/i.test(heading)) {
        mode = 'could_not_read';
        currentSection = null;
      } else {
        const mapped = REQ_HEADING_MAP.find((h) => h.match.test(heading));
        currentSection = {
          id: mapped ? mapped.id : slugify(heading),
          title: mapped ? mapped.title : heading,
          rawHeading: heading,
          items: [],
        };
        sections.push(currentSection);
        mode = 'section';
      }
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) continue;

    if (mode === 'for_owner') {
      const mDays = /from\s+(\d+)\s+different\s+days\s*\(([^)]+)\)/i.exec(trimmed);
      if (mDays) {
        daysCount = Number(mDays[1]);
        dateSpan = mDays[2];
      }
      if (trimmed.startsWith('- ')) {
        introBullets.push(sanitizePublicEvidence(dropSensitiveQuotes(trimmed.slice(2).trim(), droppedQuotes)));
      }
    } else if (mode === 'how_to_read') {
      if (trimmed.startsWith('- ')) {
        howToRead.push(sanitizePublicEvidence(dropSensitiveQuotes(trimmed.slice(2).trim(), droppedQuotes)));
      }
    } else if (mode === 'section') {
      const mItem = /^(\d+)\.\s+(.*)$/.exec(line);
      if (mItem) {
        finalizeItem();
        currentItem = { num: Number(mItem[1]), rawLines: [mItem[2]] };
      } else if (currentItem) {
        currentItem.rawLines.push(line);
      }
    } else if (mode === 'conflicts') {
      if (trimmed.startsWith('- ')) {
        conflicts.push(sanitizePublicEvidence(dropSensitiveQuotes(trimmed.slice(2).trim(), droppedQuotes)));
      }
    } else if (mode === 'not_met') {
      const mNm = /^(\d+)\.\s+(.*)$/.exec(trimmed);
      if (mNm) {
        const text = sanitizePublicEvidence(dropSensitiveQuotes(mNm[2].trim(), droppedQuotes));
        const mRef = /^Item\s+(\d+):/i.exec(text);
        notMet.push({
          rank: Number(mNm[1]),
          itemNum: mRef ? Number(mRef[1]) : null,
          text,
        });
      } else if (/^Met only in part:/i.test(trimmed)) {
        partMetNote = sanitizePublicEvidence(dropSensitiveQuotes(trimmed, droppedQuotes));
      }
    } else if (mode === 'could_not_read') {
      if (trimmed.startsWith('- ')) {
        couldNotRead.push(sanitizePublicEvidence(dropSensitiveQuotes(trimmed.slice(2).trim(), droppedQuotes)));
      }
    }
  }
  finalizeItem();

  const totalCount = sections.reduce((acc, s) => acc + s.items.length, 0);
  if (!daysCount) {
    const daySet = new Set();
    for (const s of sections) {
      for (const it of s.items) {
        const d = (it.earliestDate || '').slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d)) daySet.add(d);
      }
    }
    daysCount = daySet.size;
  }
  const partMetCount = partMetNote
    ? (partMetNote.replace(/\([^)]*\)/g, '').match(/\b\d+\b/g) || []).filter((n) => Number(n) <= totalCount).length
    : 0;

  return {
    loaded: true,
    totalCount,
    daysCount,
    dateSpan,
    notMetCount: notMet.length,
    partMetCount,
    introBullets,
    howToRead,
    sections,
    conflicts,
    notMet,
    partMetNote,
    couldNotRead,
    droppedQuotes,
  };
}

function buildPickGuardLookup(pickGuard) {
  const byTakeId = new Map();
  const byEffectAndScope = new Map();
  const byScope = new Map();
  const byOpenChoiceId = new Map();
  const byPickId = new Map();

  if (!pickGuard || !Array.isArray(pickGuard.byPick)) {
    return {
      loaded: false,
      raw: null,
      forPick: () => null,
      forTakeId: () => null,
      forOpenChoice: () => [],
      missingReport: () => null,
    };
  }

  for (const entry of pickGuard.byPick) {
    byPickId.set(entry.pick, entry);
    for (const tid of entry.takeIds || []) {
      if (!byTakeId.has(tid)) byTakeId.set(tid, entry);
    }
    const sc = cleanSpaces(entry.scope || '').toLowerCase();
    if (sc) {
      if (!byScope.has(sc)) byScope.set(sc, []);
      byScope.get(sc).push(entry);
      if (entry.effectId) {
        byEffectAndScope.set(`${entry.effectId}::${sc}`, entry);
      }
    }
    if (entry.openChoiceId) {
      if (!byOpenChoiceId.has(entry.openChoiceId)) byOpenChoiceId.set(entry.openChoiceId, []);
      byOpenChoiceId.get(entry.openChoiceId).push(entry);
    }
  }

  function formatGuard(entry) {
    if (!entry) return null;
    if (entry.status === 'not-required') {
      const reason = sanitizePublicEvidence(entry.notRequiredReason || 'not required: rejected by you');
      const cleanMissing = sanitizePublicEvidence(entry.missing || '');
      return {
        ok: false,
        notRequired: true,
        status: 'not-required',
        shortText: reason,
        detailText: cleanMissing ? `${reason} (${cleanMissing})` : reason,
      };
    }
    if (entry.ok) {
      const hasRebuilt = (entry.deps || []).some((d) => /(?:^|:)rebuilt-/.test(String(d.role || '')));
      return {
        ok: true,
        notRequired: false,
        status: 'whole',
        hasRebuilt,
        shortText: hasRebuilt
          ? 'whole (rebuilt, film-proven, catalogued & vaulted)'
          : 'whole (on disk, catalogued & vaulted)',
        detailText: hasRebuilt
          ? `All ${entry.depCount} raw/media/rebuilt files on disk, film-proven, catalogued and backed up in the vault.`
          : `All ${entry.depCount} raw/media files on disk, catalogued and backed up in the vault.`,
      };
    }
    const cleanMissing = sanitizePublicEvidence(entry.missing || 'missing required files');
    if (entry.status === 'missing-on-disk') {
      const firstClause = cleanMissing.split(';')[0].replace(/^MISSING ON DISK:\s*/i, '').trim();
      return {
        ok: false,
        status: 'missing-on-disk',
        shortText: `MISSING SOURCE ON DISK (${firstClause})`,
        detailText: cleanMissing,
      };
    }
    if (entry.rebuildableFromMasters) {
      return {
        ok: false,
        status: 'not-catalogued-or-vaulted',
        shortText: 'source masters on disk (rebuildable), not yet catalogued/vaulted',
        detailText: cleanMissing,
      };
    }
    if (entry.status === 'missing-take') {
      return {
        ok: false,
        status: 'missing-take',
        shortText: 'files on disk, take not yet in catalogue/vault',
        detailText: cleanMissing,
      };
    }
    return {
      ok: false,
      status: 'not-catalogued-or-vaulted',
      shortText: 'raw files on disk, not yet catalogued/vaulted',
      detailText: cleanMissing,
    };
  }

  return {
    loaded: true,
    raw: pickGuard,
    forTakeId(tid) {
      return formatGuard(byTakeId.get(tid) || null);
    },
    forPick(p) {
      if (!p) return null;
      if (p.takeId && byTakeId.has(p.takeId)) return formatGuard(byTakeId.get(p.takeId));
      const sc = cleanSpaces(p.scope || '').toLowerCase();
      if (p.effectId && sc && byEffectAndScope.has(`${p.effectId}::${sc}`)) {
        return formatGuard(byEffectAndScope.get(`${p.effectId}::${sc}`));
      }
      const list = sc ? byScope.get(sc) || [] : [];
      if (list.length === 1) return formatGuard(list[0]);
      if (list.length > 1) {
        const rawL = cleanSpaces(p.rawLook || p.look || '').toLowerCase();
        const hit = list.find((x) => cleanSpaces(x.look || '').toLowerCase() === rawL);
        return formatGuard(hit || list[0]);
      }
      return null;
    },
    forOpenChoice(oc) {
      if (!oc) return [];
      const entries = byOpenChoiceId.get(oc.id) || [];
      return entries.map((e) => ({
        pick: e.pick,
        sideLabel: e.sideLabel,
        takeId: (e.takeIds || [])[0] || null,
        guard: formatGuard(e),
      }));
    },
    missingReport(picksList) {
      const KNOWN_FIVE = new Set(['#23', '#29', '#41', '#44', '#46']);
      const pickBucketByTake = new Map();
      for (const p of picksList || []) {
        if (p.takeId) pickBucketByTake.set(p.takeId, p.bucket);
      }
      const items = [];
      const notRequiredItems = [];
      const rebuiltWhole = [];
      for (const entry of pickGuard.byPick) {
        const hasRebuilt = (entry.deps || []).some((d) => /(?:^|:)rebuilt-/.test(String(d.role || '')));
        if (entry.ok && hasRebuilt) {
          rebuiltWhole.push({
            pick: entry.pick,
            scope: entry.scope,
            look: cleanPublicLookName(entry.look, entry.take),
            take: entry.take,
            knownFive: KNOWN_FIVE.has(entry.pick),
            depCount: entry.depCount,
          });
          continue;
        }
        const isNotReq = entry.status === 'not-required';
        if (entry.status !== 'missing-on-disk' && !isNotReq) continue;
        const missingDeps = (entry.deps || []).filter((d) => !d.onDisk);
        const missingFiles = missingDeps.map((d) => sanitizePublicEvidence(d.relPath));
        const allPrunedFresh =
          missingFiles.length > 0 &&
          missingFiles.every((rp) => /^gen-trail\/cache\/(?:body|jet|glow|shed)\/f(?:vb|db|fb|v|d|f)-\d+\.png$/i.test(rp));
        const hasMotifField = missingFiles.some((rp) => /gt_field\//i.test(rp));

        let exactRebuild = 'not known';
        let rebuildFrom = 'missing source files; exact rebuildability not yet verified.';
        if (allPrunedFresh) {
          const seeds = new Set();
          for (const d of missingDeps) {
            if (/seed 1124/i.test(d.label || '')) seeds.add('1124');
            if (/seed 1125/i.test(d.label || '')) seeds.add('1125');
          }
          const seedLabel = seeds.size > 0 ? `recorded seed ${[...seeds].sort().join(' / ')}` : 'recorded seed';
          exactRebuild = 'yes';
          rebuildFrom = `EffectCraft headless AE render (${seedLabel}) + gen-trail/tools/gen_trail.py fit + surviving run record / define-backup set JSON (frame-by-frame proof against your picked film required before acceptance).`;
        } else if (hasMotifField) {
          exactRebuild = 'no';
          rebuildFrom = 'NOT RECOVERED (kept on disk, never substituted): soft_field() modulates the field texture with Python\'s unrecorded per-process hash(pid). Unlike #46 Warden (whose exact seed 582925880 was uniquely recovered from 10 shared candidates and 3 pairwise log distances), only 1 Justicar candidate uses this field with 1 two-decimal score (~1 in 10 of 2^31 seeds match, 0 isolating pairwise distances), so no single original hash can be proven. Closest replay stays on disk untouched (worst frame: faint diamond-shaped brightness ripple down the centre band on turn/boost; subtle at game size).';
        }

        const bucket = pickBucketByTake.get(entry.take) || (entry.kind === 'open-choice' ? 'open_choice' : 'unknown');
        const priorityRank =
          bucket === 'in_game' ? 0
            : bucket === 'lands_tonight' ? 1
            : bucket === 'batch2' ? 2
            : bucket === 'batch3' ? 3
            : bucket === 'refining' ? 4
            : entry.kind === 'pick' ? 5
            : 6;
        const queueLabel =
          bucket === 'in_game' ? 'In game'
            : bucket === 'lands_tonight' ? 'Lands tonight'
            : bucket === 'batch2' ? 'Looks batch 2'
            : bucket === 'batch3' ? 'Looks batch 3'
            : bucket === 'refining' ? 'Being refined'
            : entry.kind === 'open-choice' ? 'Open choice (either-or)'
            : 'Queued';

        const card = {
          pick: entry.pick,
          kind: entry.kind,
          scope: entry.scope,
          look: cleanPublicLookName(entry.look, entry.take),
          take: entry.take,
          knownFive: KNOWN_FIVE.has(entry.pick),
          originLabel: KNOWN_FIVE.has(entry.pick) ? 'Known 5 (from design check)' : 'Newly found by guard',
          queueLabel,
          priorityRank,
          missingFiles,
          missingSummary: sanitizePublicEvidence(entry.missing || ''),
          exactRebuild,
          rebuildFrom,
          ...(isNotReq ? { notRequired: true, notRequiredReason: sanitizePublicEvidence(entry.notRequiredReason || 'not required: rejected by you') } : {}),
        };
        if (isNotReq) notRequiredItems.push(card);
        else items.push(card);
      }
      items.sort((a, b) => a.priorityRank - b.priorityRank || a.pick.localeCompare(b.pick, undefined, { numeric: true }));
      notRequiredItems.sort((a, b) => a.pick.localeCompare(b.pick, undefined, { numeric: true }));
      return {
        missingCount: items.length,
        notRequiredCount: notRequiredItems.length,
        knownFiveRemainingCount: items.filter((x) => x.knownFive).length,
        newlyFoundCount: items.filter((x) => !x.knownFive).length,
        rebuiltWhole,
        items,
        notRequiredItems,
      };
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Read game state directly from git (main + tonight's landing commit)
// ---------------------------------------------------------------------------

function parseEngineLookDetails(engineTs) {
  const byLookSlug = {};
  const lookNameRe = /'([a-z0-9-]+)'\s*:\s*\{/g;
  const blockStart = engineTs.indexOf('const ENGINE_LOOKS');
  if (blockStart < 0) return byLookSlug;
  const sub = engineTs.slice(blockStart, engineTs.indexOf('export const ENGINE_LOOK_BY_SHIP', blockStart));
  const matches = [...sub.matchAll(lookNameRe)];
  for (let i = 0; i < matches.length; i++) {
    const slug = matches[i][1];
    const start = matches[i].index;
    const end = i + 1 < matches.length ? matches[i + 1].index : sub.length;
    const body = sub.slice(start, end);
    const textures = new Set();
    for (const tm of body.matchAll(/(?:jet|glow|ribbon|sparks|texture)\s*:\s*'([^']+)'/g)) {
      textures.add(tm[1]);
    }
    let maxParticles = 0;
    let layerCount = 0;
    for (const mm of body.matchAll(/\bmax\s*:\s*(\d+)/g)) {
      maxParticles += Number(mm[1]);
      layerCount++;
    }
    const hasMembrane = /\bmembrane\s*:/.test(body);
    byLookSlug[slug] = {
      textures: textures.size,
      maxParticles,
      layerCount,
      hasMembrane,
    };
  }
  return byLookSlug;
}

function inspectGameRef(gameRepo, ref) {
  const shortCommit = git(gameRepo, ['rev-parse', '--short=9', ref], true);
  if (!shortCommit) return null;

  const shipsTs = git(gameRepo, ['show', `${ref}:src/sim/data/ships.ts`], true) || '';
  const ships = [];
  const shipRe = /spec\(\s*(\d+)\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g;
  let sm;
  while ((sm = shipRe.exec(shipsTs)) !== null) {
    const key = sm[2];
    const parts = key.split('-');
    const clsRaw = parts[1] || '';
    const hullClass = clsRaw ? clsRaw[0].toUpperCase() + clsRaw.slice(1) : '';
    ships.push({ type: Number(sm[1]), key, name: sm[3], hullClass });
  }

  const engineTs = git(gameRepo, ['show', `${ref}:src/client/fx/fx-engine-looks.ts`], true) || '';
  const engineBlock = engineTs.match(/export const ENGINE_LOOK_BY_SHIP[\s\S]*?=\s*\{([\s\S]*?)\};/);
  const engineByShip = {};
  if (engineBlock) {
    const entryRe = /'([^']+)'\s*:\s*'([^']+)'/g;
    let em;
    while ((em = entryRe.exec(engineBlock[1])) !== null) {
      engineByShip[em[1]] = em[2];
    }
  }
  const engineLookDetails = parseEngineLookDetails(engineTs);

  const weaponTs = git(gameRepo, ['show', `${ref}:src/client/fx/fx-weapon-picks.ts`], true) || '';
  const weaponPicks = new Set();
  const weaponTexCounts = {};
  for (const [token, arrName] of [
    ['rb-swarm-3', 'LEVIATHAN_SWARM_TEXTURES'],
    ['rb-marksman-2', 'MARKSMAN_MISSILE_TEXTURES'],
    ['lab-grav-2', 'STINGER_GRAV_TEXTURES'],
  ]) {
    if (weaponTs.includes(token)) {
      weaponPicks.add(token);
      const m = weaponTs.match(new RegExp(`export const ${arrName}\\s*=\\s*\\[([^\\]]+)\\]`));
      weaponTexCounts[token] = m ? m[1].split(',').filter((x) => x.trim()).length : null;
    }
  }

  // Looks batches 2 and 3 (since landing 34 of 9 December): a picked shot or burst is recorded by its
  // take id in these two files, not in fx-weapon-picks.ts. Without this the book kept counting them as waiting.
  for (const f of ['fx-shot-looks.ts', 'fx-burst-looks.ts']) {
    const ts = git(gameRepo, ['show', `${ref}:src/client/fx/${f}`], true) || '';
    for (const m of ts.matchAll(/"id": *"([a-z0-9-]+)"/g)) weaponPicks.add(m[1]);
  }

  const fxFilesRaw = git(gameRepo, ['ls-tree', '--name-only', ref, 'src/client/fx/'], true) || '';
  const fxFiles = new Set(fxFilesRaw.split(/\r?\n/).filter(Boolean).map((p) => path.posix.basename(p)));

  const ringFileMap = {
    'rings-capture': 'ring-capture.ts',
    'rings-timebomb': 'ring-timebomb.ts',
    'rings-turret': 'ring-turret.ts',
    'rings-ability': 'ring-repair.ts',
    'rings-overdrive': 'ring-overdrive.ts',
    'rings-station': 'ring-station.ts',
  };
  const wiredRings = new Set();
  for (const [effectId, fileName] of Object.entries(ringFileMap)) {
    if (fxFiles.has(fileName)) wiredRings.add(effectId);
  }
  const hasAuroraWeave = fxFiles.has('aurora-weave.ts');
  const hasEmberLattice = fxFiles.has('ember-lattice.ts');

  return {
    ref,
    shortCommit,
    ships,
    engineByShip,
    engineLookDetails,
    weaponPicks,
    weaponTexCounts,
    wiredRings,
    hasAuroraWeave,
    hasEmberLattice,
  };
}

const ENGINE_LOOK_TO_TAKE_KEY = {
  'whip-lash': 'ex-07',
  'liquid-fire': 'ex-03',
  'arc-spine-wake': 'lab-lev-3',
  'particle-led': 'engineer-s1-28',
  'strand-weave': 'juggernaut-s1-30',
};
const TAKE_KEY_TO_ENGINE_LOOK = Object.fromEntries(
  Object.entries(ENGINE_LOOK_TO_TAKE_KEY).map(([k, v]) => [v, k]),
);

function isWiredInRef(gameState, { effectId, takeId, shipKey, scope }) {
  if (!gameState) return false;
  const key = takeId ? String(takeId).split('/').pop() : '';
  if (gameState.wiredRings.has(effectId)) return true;
  if (effectId === 'shield-walls-ember-lattice') {
    if (key === 'wl-turret-aurora-weave' || /turret shield wall/i.test(scope || '')) {
      return gameState.hasAuroraWeave;
    }
    if (key === 'wl-phalanx-ember-lattice' || /phalanx shield wall/i.test(scope || '')) {
      return gameState.hasEmberLattice;
    }
  }
  if (key && gameState.weaponPicks.has(key)) return true;
  if (shipKey && gameState.engineByShip[shipKey]) {
    const wiredLook = gameState.engineByShip[shipKey];
    if (!key) return true;
    // Since looks batch 3 (landing 35 of 9 December) an engine look can be named by its take id itself
    // (herald-s1-28, stinger-s1-10, warden-m1-29): the older looks keep their own names and the map above.
    return ENGINE_LOOK_TO_TAKE_KEY[wiredLook] === key || wiredLook === key;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 2. Plain hub page names (NO URLs, NO claude.ai links)
// ---------------------------------------------------------------------------

const FAMILY_PLAIN_NAME = {
  rings: 'the effects hub, rings page',
  fields: 'the effects hub, fields and cones page',
  'engines-ab': 'the effects hub, engine trails part 1 page',
  'engines-cde': 'the effects hub, engine trails part 2 page',
  'trails-other': 'the effects hub, any-ship engines and other trails page',
  shots: 'the effects hub, weapon shots page',
};

function buildHubPageLookup(familiesJson, shotsPlanJson) {
  const byEffect = new Map();
  const byShotScope = new Map();
  const publishedUnpickedEffects = new Set();

  for (const fam of familiesJson.families || []) {
    const plain = FAMILY_PLAIN_NAME[fam.id] || 'the effects hub';
    if (fam.id === 'shots') continue;
    for (const eid of fam.effects || []) {
      const mapped =
        eid === 'engine-general' ? 'cov-139'
          : eid === 'trail-warden-plasma' ? 'cov-122'
          : eid === 'trail-consul-plasma' ? 'cov-123'
          : eid;
      byEffect.set(mapped, plain);
      publishedUnpickedEffects.add(mapped);
    }
  }

  const shotsPlain = FAMILY_PLAIN_NAME.shots;
  for (const d of shotsPlanJson?.decisions || []) {
    if (!d.cat) continue;
    publishedUnpickedEffects.add(d.cat);
    if (Array.isArray(d.match) && d.match.length > 0) {
      byShotScope.set(`${d.cat}|${d.ship.toLowerCase()}`, shotsPlain);
    } else {
      byEffect.set(d.cat, shotsPlain);
    }
  }

  return {
    pageFor(effectId, shipName = null) {
      if (shipName) {
        const specific = byShotScope.get(`${effectId}|${shipName.toLowerCase()}`);
        if (specific) return specific;
      }
      return byEffect.get(effectId) || null;
    },
    publishedUnpickedEffects,
    shotsNewTakes: (familiesJson.families || []).find((f) => f.id === 'shots')?.newTakes || null,
  };
}

// ---------------------------------------------------------------------------
// 3. Mechanical Batch 2 vs Batch 3 check from fx-suite single take records
// ---------------------------------------------------------------------------

function collectStrings(obj, out = []) {
  if (typeof obj === 'string') out.push(obj);
  else if (Array.isArray(obj)) {
    for (const item of obj) collectStrings(item, out);
  } else if (obj && typeof obj === 'object') {
    for (const val of Object.values(obj)) collectStrings(val, out);
  }
  return out;
}

function checkTakeArtReadiness(fxSuiteDir, takeId) {
  if (!takeId || !fxSuiteDir || !fs.existsSync(fxSuiteDir)) {
    return { status: 'unknown', reason: 'take record source not available' };
  }
  const key = String(takeId).split('/').pop();
  let rec = null;
  let bakedMotifOk = false;

  if (takeId.startsWith('gen-shots/')) {
    const run = key.replace(/-\d+$/, '');
    const data = safeReadJson(path.join(fxSuiteDir, 'gen-shot', 'runs', run, 'candidates.json'));
    if (data) {
      const arr = Array.isArray(data) ? data : (data.candidates || []);
      rec = arr.find((x) => x && x.id === key) || null;
    }
  } else if (takeId.startsWith('gen-bursts/')) {
    const run = key.replace(/-\d+$/, '');
    const data = safeReadJson(path.join(fxSuiteDir, 'gen-burst', 'runs', run, 'candidates.json'));
    if (data) {
      const arr = Array.isArray(data) ? data : (data.candidates || []);
      rec = arr.find((x) => x && x.id === key) || null;
    }
  } else if (takeId.startsWith('trail-motifs/') || takeId.startsWith('gen-trails/')) {
    const motifSetPath = path.join(fxSuiteDir, 'gen-shot', 'pics-motif', 'sets', `${key}.json`);
    const trailBackupPath = path.join(fxSuiteDir, 'helpers', 'trail-motifs', 'work', 'define-backup-sets-trail', `${key}.json`);
    if (fs.existsSync(motifSetPath)) {
      rec = safeReadJson(motifSetPath);
      bakedMotifOk = ['gs_body_1x1', 'gs_halo_2x2', 'gs_trail_1x1'].every((sub) =>
        fs.existsSync(path.join(fxSuiteDir, 'gen-shot', 'pics-motif', 'options', sub, `${key}.png`)),
      );
    } else if (fs.existsSync(trailBackupPath)) {
      rec = safeReadJson(trailBackupPath);
    }
  } else if (takeId.startsWith('fx-engines/')) {
    const optsDir = path.join(fxSuiteDir, 'helpers', 'fx-engines', 'pics', 'options');
    const ok = ['ribbon', 'engine_jet', 'engine_glow', 'sparkle'].every((sub) =>
      fs.existsSync(path.join(optsDir, sub, `${key}.png`)),
    );
    return ok ? { status: 'batch2', missing: [] } : { status: 'batch3', missing: [`fx-engines/${key}`] };
  }

  if (!rec) return { status: 'unknown', reason: `take record for ${key} not found` };

  const strs = collectStrings(rec);
  const freshRefs = [...new Set(strs.flatMap((s) => s.match(/\bf(?:vb|db|fb|v|d|f)-\d+\b/g) || []))];
  const missingFresh = bakedMotifOk
    ? []
    : freshRefs.filter((r) => !fs.existsSync(path.join(fxSuiteDir, 'gen-trail', 'fresh', `${r}.png`)));

  const gtFieldRefs = strs.filter((s) => s.includes('gt_field/'));
  const missingField = gtFieldRefs.filter((s) => {
    const rel = s.replace(/^.*gt_field\//, 'gt_field/') + (s.endsWith('.png') ? '' : '.png');
    return !fs.existsSync(path.join(fxSuiteDir, 'gen-trail', 'pics', 'options', rel));
  });

  if (missingFresh.length > 0 || missingField.length > 0) {
    return { status: 'batch3', missing: [...missingFresh, ...missingField] };
  }
  return { status: 'batch2', missing: [] };
}

// ---------------------------------------------------------------------------
// 4. Clean public display names & owner words
// ---------------------------------------------------------------------------

function cleanPublicLookName(rawLook, takeId = null) {
  let s = cleanSpaces(rawLook);
  s = s.replace(/,\s*made by Gemini\b/gi, '');
  s = s.replace(/\s*\(made by Gemini\)/gi, '');
  s = s.replace(/\.png\b/gi, '');
  s = s.replace(/\bt_seedpod_single\b/gi, 'Seed Cannon field');
  s = s.replace(/\bplasmatrail_texture\b/gi, 'Plasma Trail');
  s = s.replace(/\bt_demon_crawler_color\b/gi, 'Crawler explosion');
  s = s.replace(/\bt_ice_neb_b\b/gi, 'Frozen nebula B');
  s = s.replace(/\bt_ice_neb_c\b/gi, 'Frozen nebula C');
  s = s.replace(/\bt_needlearmor_ring_bw_8x4\b/gi, 'Needle armor ring');
  s = s.replace(/\blens_flare\b/gi, 'round glow');
  s = s.replace(/\bstation_glow_01_d\b/gi, 'turret glow');
  s = s.replace(/\bshield-02-filaments\b/gi, 'Energy filaments');
  s = s.replace(/Energy filaments\s*\(\s*"Energy filaments"\s*\)/gi, 'Energy filaments');
  const key = takeId ? String(takeId).split('/').pop() : '';
  if (key) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(`\\s*\\(${escaped}\\)`, 'gi'), '');
    s = s.replace(new RegExp(`^${escaped}\\s*[:·-]\\s*`, 'i'), '');
  }
  s = cleanSpaces(s);
  return s || key || 'picked look';
}

function shortTakeKey(takeId, rawLook = '') {
  if (takeId) {
    const k = String(takeId).split('/').pop();
    if (/--t\d+$/i.test(k)) {
      const m = k.match(/--(t\d+)$/i);
      const numMatch = String(rawLook || '').match(/#\d+/);
      return numMatch ? `${numMatch[0]} ${m[1]}` : m[1];
    }
    return k;
  }
  const m = String(rawLook || '').match(/\b([a-z]{2}-\d{2}|seeker-helix-final|warden-zap-final|rb-[a-z0-9-]+|lab-[a-z0-9-]+|en-\d{2})\b/i);
  return m ? m[1] : null;
}

function extractOwnerQuote(words) {
  const s = cleanSpaces(words);
  if (!s) return null;
  if (/^Pressed Pick|^Owner pick|^Owner round-2|^11-\d{2} remaster|^Finished look|^Signed off|^Picked take/i.test(s)) {
    const quotes = [...s.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    return quotes.length ? quotes[0] : null;
  }
  if (/^"/.test(s) && /"$/.test(s) && s.indexOf('"', 1) === s.length - 1) {
    return s.slice(1, -1);
  }
  const firstQuote = s.match(/^"([^"]+)"/);
  if (firstQuote) return firstQuote[1];
  return s;
}

const REJECT_WORDS_RE = /\b(all fucking suck|none of them is as good as original|fucking terrible)\b/i;

// ---------------------------------------------------------------------------
// 5. Extract all 75 picks + 10 open choices (exact mirror of owner_picks_list.py)
// ---------------------------------------------------------------------------

const SET_LOOK_RE = /^(Silk & Embers|Explosions Kit|shield-02-filaments|Saw g2|Ring B)/;

const SHIP_KEY_BY_ENGINE_EFFECT = {
  'engine-marksman': 'racea-scout',
  'engine-bulldog': 'racea-raider',
  'engine-vindicator': 'racea-frigate',
  'engine-razor': 'raceb-scout',
  'engine-stalker': 'raceb-raider',
  'engine-leviathan': 'raceb-frigate',
  'engine-herald': 'racec-scout',
  'engine-warden': 'racec-raider',
  'engine-justicar': 'racec-frigate',
  'engine-stinger': 'raced-scout',
  'engine-engineer': 'raced-raider',
  'engine-juggernaut': 'raced-frigate',
  'engine-seeker': 'racee-scout',
  'engine-trader': 'racee-raider',
  'engine-consul': 'racee-frigate',
};

function extractAllPicksAndChoices(catalog, mainState, landingState, landingInMain, fxSuiteDir) {
  const effectsById = new Map(catalog.effects.map((e) => [e.id, e]));

  const allShipsHaveOwnEngine = Object.keys(SHIP_KEY_BY_ENGINE_EFFECT).every((eid) => {
    const e = effectsById.get(eid);
    if (!e) return false;
    const hasCurrentPick = (e.ownerMarks || []).some((m) => m.kind === 'pick' && m.status === 'current');
    return hasCurrentPick || (e.openChoices || []).length > 0 || Boolean(e.ownerPick);
  });

  function classifyUnlandedPick(effect, mark) {
    const effectId = effect ? effect.id : null;
    const shipKey = effectId ? SHIP_KEY_BY_ENGINE_EFFECT[effectId] : null;
    const takeId = mark.takeId || null;
    const scope = mark.scope || '';
    const words = mark.words || (effect?.ownerPick?.stopped ? extractOwnerQuote(effect.ownerPick.words) : null);

    if (isWiredInRef(mainState, { effectId, takeId, shipKey, scope })) {
      // A pick that is in the game as picked can still carry his note asking for something on top
      // (a refinement, more options). The note is never dropped from the book when the look lands.
      const owed = Boolean(words) && !REJECT_WORDS_RE.test(words) && !effect?.ownerPick?.stopped;
      return { bucket: 'in_game', reason: 'wired in main', ...(owed ? { quote: words, owedNote: true } : {}) };
    }
    if (!landingInMain && isWiredInRef(landingState, { effectId, takeId, shipKey, scope })) {
      return { bucket: 'lands_tonight', reason: 'wired in tonight landing' };
    }
    if (effect?.ownerPick?.stopped) {
      return { bucket: 'stopped', quote: words, reason: 'stopped in ledger' };
    }
    if (words && REJECT_WORDS_RE.test(words)) {
      return { bucket: 'stopped', quote: words, reason: 'owner rejected batch' };
    }
    if (words) {
      return { bucket: 'refining', quote: words, reason: 'owner note asks for refinement or more options' };
    }
    if (effectId === 'cov-139' && allShipsHaveOwnEngine) {
      return { bucket: 'unassigned', reason: 'all 15 playable ships already have a ship-specific engine pick or open choice' };
    }
    const artCheck = checkTakeArtReadiness(fxSuiteDir, takeId);
    if (artCheck.status === 'batch2') {
      return { bucket: 'batch2', reason: 'all pictures on disk or pure-Python rebuildable' };
    }
    if (artCheck.status === 'batch3') {
      return { bucket: 'batch3', missing: artCheck.missing, reason: 'pictures need rebuild before wiring' };
    }
    return { bucket: 'unknown', reason: artCheck.reason || 'cannot verify take record' };
  }

  const picks = [];
  const openChoices = [];
  const covered = new Set();
  const seenLooks = new Set();

  for (const e of catalog.effects) {
    if ((e.openChoices || []).length > 0) covered.add(e.id);
    for (const m of e.ownerMarks || []) {
      if (m.kind === 'pick' && m.status === 'current') {
        covered.add(e.id);
        const catalogInGame = (m.inGame || {}).value === 'in the game';
        const classification = catalogInGame
          ? { bucket: 'in_game', reason: 'in game per catalogue' }
          : classifyUnlandedPick(e, m);
        picks.push({
          effectId: e.id,
          scope: m.scope,
          look: cleanPublicLookName(m.look, m.takeId),
          rawLook: m.look,
          takeId: m.takeId || null,
          takeKey: shortTakeKey(m.takeId, m.look),
          date: formatShortDate(m.date),
          words: m.words || (e.ownerPick?.stopped ? extractOwnerQuote(e.ownerPick.words) : null),
          ...classification,
        });
        if (e.ownerPick && e.locked && catalogInGame) {
          seenLooks.add(e.ownerPick.look);
        }
      }
    }
    for (const oc of e.openChoices || []) {
      const shipKey = SHIP_KEY_BY_ENGINE_EFFECT[e.id] || null;
      const sides = (oc.sides || []).map((s) => {
        const inMainSide =
          (s.inGame || {}).value === 'in the game' ||
          isWiredInRef(mainState, { effectId: e.id, takeId: s.takeId, shipKey, scope: oc.scope });
        const landsTonightSide =
          !inMainSide &&
          !landingInMain &&
          isWiredInRef(landingState, { effectId: e.id, takeId: s.takeId, shipKey, scope: oc.scope });
        return {
          look: cleanPublicLookName(s.look, s.takeId),
          takeId: s.takeId || null,
          takeKey: shortTakeKey(s.takeId, s.look),
          date: formatShortDate(s.date),
          words: s.words || null,
          inMain: inMainSide,
          landsTonight: landsTonightSide,
        };
      });
      openChoices.push({
        id: oc.id,
        effectId: e.id,
        scope: oc.scope,
        question: oc.question,
        inGameNow: oc.inGameNow,
        sides,
        anyInMain: sides.some((s) => s.inMain),
        anyLandsTonight: sides.some((s) => s.landsTonight),
      });
    }
  }

  const om = catalog.ownerMarks || {};
  for (const m of om.marksWithoutEffect || []) {
    if (m.kind === 'pick' && m.status === 'current') {
      const inGame = (m.inGame || {}).value === 'in the game';
      picks.push({
        effectId: null,
        scope: m.scope,
        look: cleanPublicLookName(m.look, m.takeId),
        rawLook: m.look,
        takeId: m.takeId || null,
        takeKey: shortTakeKey(m.takeId, m.look),
        date: formatShortDate(m.date),
        words: m.words || null,
        bucket: inGame ? 'in_game' : 'unknown',
        reason: inGame ? 'in game per catalogue' : 'status not in catalogue',
      });
    }
  }

  for (const r of om.recordedPicksWithoutEffect || []) {
    const inGame = (r.inGame || {}).value === 'in the game';
    picks.push({
      effectId: null,
      scope: r.scope,
      look: cleanPublicLookName(r.look),
      rawLook: r.look,
      takeId: null,
      takeKey: shortTakeKey(null, r.look),
      date: formatShortDate(r.date),
      words: extractOwnerQuote(r.words),
      bucket: inGame ? 'in_game' : 'unknown',
      reason: inGame ? 'in game per catalogue' : 'status not in catalogue',
    });
  }

  const byLook = new Map();
  for (const e of catalog.effects) {
    const op = e.ownerPick;
    if (!op || op.fromPageMark) continue;
    if (!SET_LOOK_RE.test(op.look || '') && (covered.has(e.id) || seenLooks.has(op.look))) continue;
    if (!byLook.has(op.look)) byLook.set(op.look, []);
    byLook.get(op.look).push(e);
  }
  for (const [look, es] of byLook.entries()) {
    const e0 = es[0];
    const op = e0.ownerPick;
    const allLocked = es.every((x) => x.locked);
    const anyLocked = es.some((x) => x.locked);
    const isSet = SET_LOOK_RE.test(look);
    const scope = isSet
      ? cleanPublicLookName(look)
      : (e0.users || []).map((u) => u.replace(/ \((its probe|its drone|ship)\)$/, '')).filter((v, i, a) => a.indexOf(v) === i).slice(0, 3).join(', ');
    picks.push({
      effectId: isSet ? null : e0.id,
      allEffectIds: es.map((x) => x.id),
      setEffectIds: isSet ? es.map((x) => x.id) : null,
      usedByCount: isSet ? es.length : 1,
      scope,
      look: cleanPublicLookName(look),
      rawLook: look,
      takeId: op.takeId || null,
      takeKey: shortTakeKey(op.takeId, look),
      date: formatShortDate(op.date),
      words: extractOwnerQuote(op.words),
      bucket: allLocked ? 'in_game' : (anyLocked ? 'in_game' : 'unknown'),
      reason: allLocked ? 'in game per catalogue' : 'partial or unknown',
    });
  }

  return { picks, openChoices, allShipsHaveOwnEngine };
}

// ---------------------------------------------------------------------------
// 6. Enrich ALL 3,931 catalogue takes with the 7 required facts (ZERO guessing)
// ---------------------------------------------------------------------------

function describeMaker(take) {
  const m = String(take.maker || '').trim();
  const round = take.round || 'not recorded';
  const folder = String(take.folder || '');
  if (!m || m === 'unknown') {
    const why = take.makerReason ? ` (${cleanSpaces(take.makerReason)})` : '';
    return {
      bucket: 'not_recorded',
      bucketLabel: 'Not recorded',
      text: `not recorded${why}; run: ${round}`,
      recorded: false,
    };
  }
  if (m === 'gemini') {
    const isImgGen = /gemini-flipbooks|stills/i.test(folder) || /flipbooks|stills/i.test(round);
    return {
      bucket: 'gemini',
      bucketLabel: 'Gemini',
      text: `${isImgGen ? 'Gemini (image generator)' : 'Gemini'} — run: ${round}`,
      recorded: true,
    };
  }
  if (m === 'codex') {
    return {
      bucket: 'codex',
      bucketLabel: 'Codex',
      text: `Codex — run: ${round}`,
      recorded: true,
    };
  }
  const genLabels = {
    'gen-attack': 'EffectCraft / After Effects beam generator (gen-attack)',
    'pictures-generator': 'EffectCraft / After Effects picture generator',
    'gen-shots': 'EffectCraft / After Effects shots generator (gen-shots)',
    'trail-motifs': 'EffectCraft / After Effects trail-motifs generator',
    'gen-trails': 'EffectCraft / After Effects trails generator (gen-trails)',
    'fx-round2': 'EffectCraft remaster round 2 generator',
    'fx-engines': 'EffectCraft engines generator',
    'sheet-trial': 'EffectCraft sheet-trial generator',
    'gen-bursts': 'EffectCraft / After Effects bursts generator (gen-bursts)',
  };
  const label = genLabels[m] || m;
  return {
    bucket: 'effectcraft_ae',
    bucketLabel: 'EffectCraft / After Effects generators',
    text: `${label} — run: ${round}`,
    recorded: true,
  };
}

function describeStandard(take) {
  const st = String(take.standard || '').trim();
  const isoDate = String(take.date || '');
  const isDec6OrLater = isoDate >= '2026-12-06';

  if (!st || st === 'standard not recorded') {
    return {
      bucket: 'not_recorded',
      label: 'not recorded',
      recorded: false,
    };
  }
  if (st === 'current-standard') {
    if (isDec6OrLater && /^round[67]-/.test(take.round || '')) {
      return {
        bucket: 'highest_hybrid',
        label: 'Highest current standard (7 Dec Hybrid H1–H5)',
        recorded: true,
      };
    }
    if (isDec6OrLater) {
      return {
        bucket: 'highest_hybrid',
        label: 'Current standard (6–7 Dec)',
        recorded: true,
      };
    }
    return {
      bucket: 'current_pre_dec6',
      label: 'Current pick-page standard (made before 6 Dec review)',
      recorded: true,
    };
  }
  if (st === 'earlier-round') {
    if (isDec6OrLater) {
      return {
        bucket: 'earlier_pilot',
        label: 'Earlier 6–7 Dec pilot round (superseded by Hybrid Round 2/3)',
        recorded: true,
      };
    }
    return {
      bucket: 'earlier_pre_dec6',
      label: 'Earlier round (made before 6 Dec standard)',
      recorded: true,
    };
  }
  return { bucket: 'not_recorded', label: 'not recorded', recorded: false };
}

function buildVerdictIndex(catalog, picks) {
  const byTakeId = new Map();
  const addVerdict = (takeId, entry) => {
    if (!takeId) return;
    if (!byTakeId.has(takeId)) byTakeId.set(takeId, []);
    byTakeId.get(takeId).push(entry);
  };

  // Map every mark with an explicit takeId
  const allMarks = [];
  for (const e of catalog.effects) {
    for (const m of e.ownerMarks || []) allMarks.push({ ...m, _effect: e });
    for (const oc of e.openChoices || []) {
      for (const s of oc.sides || []) {
        if (s.takeId) {
          addVerdict(s.takeId, {
            kind: 'picked_open',
            label: 'Picked (one of two picks — open choice)',
            date: formatShortDate(s.date),
            words: s.words || null,
          });
        }
      }
    }
  }
  for (const m of catalog.ownerMarks?.marksWithoutEffect || []) allMarks.push({ ...m, _effect: null });

  const pickByTakeId = new Map(picks.filter((p) => p.takeId).map((p) => [p.takeId, p]));

  for (const m of allMarks) {
    if (!m.takeId) continue;
    const p = pickByTakeId.get(m.takeId);
    if (m.kind === 'pick' && m.status === 'current') {
      if (p && p.bucket === 'stopped') {
        addVerdict(m.takeId, {
          kind: 'rejected',
          label: 'Stopped / Rejected',
          date: formatShortDate(m.date),
          words: p.quote || m.words || null,
        });
      } else {
        addVerdict(m.takeId, {
          kind: 'picked',
          label: 'Picked (current pick)',
          date: formatShortDate(m.date),
          words: m.words || null,
        });
      }
    } else if (m.kind === 'pick' && (m.status === 'earlier' || m.status === 'part')) {
      addVerdict(m.takeId, {
        kind: 'earlier_pick',
        label: 'Earlier pick (replaced by your later pick)',
        date: formatShortDate(m.date),
        words: m.words || null,
      });
    } else if (m.kind === 'cleared') {
      addVerdict(m.takeId, {
        kind: 'earlier_pick',
        label: 'Earlier pick (cleared when you picked another)',
        date: formatShortDate(m.date),
        words: m.words || null,
      });
    } else if (m.kind === 'praise' || m.kind === 'like') {
      addVerdict(m.takeId, {
        kind: 'praised',
        label: m.kind === 'praise' ? 'Praised (Loved)' : 'Praised (Liked)',
        date: formatShortDate(m.date),
        words: m.words || null,
      });
    } else if (m.kind === 'maybe') {
      addVerdict(m.takeId, {
        kind: 'maybe',
        label: 'Maybe',
        date: formatShortDate(m.date),
        words: m.words || null,
      });
    } else if (m.kind === 'no') {
      addVerdict(m.takeId, {
        kind: 'rejected',
        label: 'Rejected (No)',
        date: formatShortDate(m.date),
        words: m.words || null,
      });
    } else if (m.kind === 'note') {
      addVerdict(m.takeId, {
        kind: 'note',
        label: 'Note',
        date: formatShortDate(m.date),
        words: m.words || null,
      });
    }
  }

  // Exact verified matches for round-2 beam picks (sd-02, st-01, dt-04) & seeker/warden finals whose takeId was null on the mark
  const exactBeamMatch = [
    { prefix: 'fx-round2/service-drones/service-drones-sd-02-', label: 'Picked (current pick)', date: '23 Nov 2026', words: null },
    { prefix: 'fx-round2/stinger-welding/stinger-welding-st-01-', label: 'Picked (current pick)', date: '23 Nov 2026', words: null },
    { prefix: 'fx-round2/defense-transfer/defense-transfer-dt-04-', label: 'Picked (current pick)', date: '23 Nov 2026', words: 'maybe a little thick and big? double check, it looks good though.' },
    { exact: 'gen-attack-sheet/seeker-helix-final/seeker-helix-final', label: 'Picked (current pick)', date: '16 Nov 2026', words: null },
    { exact: 'gen-attack-sheet/warden-zap-final/warden-zap-final', label: 'Picked (current pick)', date: '19 Nov 2026', words: null },
  ];

  // Exact Ether preset matches in pictures-options/* (only where mark look starts with "Ether preset ")
  const etherMarksBySlug = new Map();
  for (const m of allMarks) {
    if (!m.takeId && /^Ether preset\s+/i.test(m.look || '') && (m.kind === 'praise' || m.kind === 'maybe')) {
      const slug = m.look.replace(/^Ether preset\s+/i, '').trim().toLowerCase();
      etherMarksBySlug.set(`ether-${slug}`, {
        kind: m.kind === 'praise' ? 'praised' : 'maybe',
        label: m.kind === 'praise' ? 'Praised (Loved — Ether preset)' : 'Maybe (Ether preset)',
        date: formatShortDate(m.date),
        words: m.words || null,
      });
    }
  }

  return {
    forTake(take) {
      const list = [...(byTakeId.get(take.id) || [])];
      if (list.length === 0) {
        for (const bm of exactBeamMatch) {
          if ((bm.exact && take.id === bm.exact) || (bm.prefix && take.id.startsWith(bm.prefix))) {
            list.push({ kind: 'picked', label: bm.label, date: bm.date, words: bm.words });
            break;
          }
        }
      }
      if (list.length === 0 && take.folder && take.folder.startsWith('pictures/options/')) {
        const stem = String(take.takeKey || '').split('/').pop().toLowerCase().replace(/-native$/, '');
        if (etherMarksBySlug.has(stem)) {
          list.push(etherMarksBySlug.get(stem));
        }
      }
      if (list.length === 0) {
        return { kind: 'none', text: 'no verdict recorded', priority: 0 };
      }
      // Deduplicate and format
      const best =
        list.find((v) => v.kind === 'picked') ||
        list.find((v) => v.kind === 'picked_open') ||
        list.find((v) => v.kind === 'rejected') ||
        list.find((v) => v.kind === 'praised') ||
        list.find((v) => v.kind === 'maybe') ||
        list.find((v) => v.kind === 'earlier_pick') ||
        list[0];
      const dateStr = best.date ? ` (${best.date})` : '';
      const wordsStr = best.words ? ` — "${cleanSpaces(best.words)}"` : '';
      const priority =
        best.kind === 'picked' ? 4
          : best.kind === 'picked_open' ? 3
          : best.kind === 'rejected' ? 2
          : best.kind === 'praised' ? 1
          : 0;
      return {
        kind: best.kind,
        text: `${best.label}${dateStr}${wordsStr}`,
        priority,
      };
    },
  };
}

function buildAllTakesEnriched(catalog, picks, mainState, landingState, landingInMain, vaultSet, jugMetricsById, pickGuardLookup) {
  const verdictIndex = buildVerdictIndex(catalog, picks);
  const pickByTakeId = new Map(picks.filter((p) => p.takeId).map((p) => [p.takeId, p]));
  const batch3ByTakeId = new Map(
    picks.filter((p) => p.takeId && p.bucket === 'batch3').map((p) => [p.takeId, p.missing || []]),
  );

  // Build in-game / landing lookup for individual takes
  const ringInGameByEffect = new Map();
  const ringLandingByEffect = new Map();
  for (const p of picks) {
    if (p.effectId && p.effectId.startsWith('rings-') && p.takeId) {
      if (p.bucket === 'in_game') ringInGameByEffect.set(p.takeId, true);
      else if (p.bucket === 'lands_tonight') ringLandingByEffect.set(p.takeId, true);
    }
  }

  const enrichedById = new Map();
  const stats = {
    totalTakes: catalog.takes.length,
    byMaker: { gemini: 0, codex: 0, effectcraft_ae: 0, not_recorded: 0 },
    byStandard: { highest_hybrid: 0, current_pre_dec6: 0, earlier_pilot: 0, earlier_pre_dec6: 0, not_recorded: 0 },
    byVerdict: { picked: 0, picked_open: 0, praised: 0, maybe: 0, rejected: 0, earlier_pick: 0, note: 0, none: 0 },
    inGameNow: 0,
    landsTonight: 0,
    vaultFull: 0,
    vaultPartial: 0,
    vaultMissing: 0,
    missingFacts: {
      dateOrTime: 0,
      maker: 0,
      standard: 0,
      technique: 0,
      inGameCost: 0,
      budget60fps: 0,
      vaultCopy: 0,
    },
  };

  for (const take of catalog.takes) {
    // (1) Date & time (UTC)
    const dt = formatUtcDateTime(take.date);
    if (!dt.hasDate || !dt.hasTime) stats.missingFacts.dateOrTime++;

    // (2) Maker (tool, model/generator, run)
    const maker = describeMaker(take);
    stats.byMaker[maker.bucket] = (stats.byMaker[maker.bucket] || 0) + 1;
    if (!maker.recorded) stats.missingFacts.maker++;

    // (3) Quality standard
    const std = describeStandard(take);
    stats.byStandard[std.bucket] = (stats.byStandard[std.bucket] || 0) + 1;
    if (!std.recorded) stats.missingFacts.standard++;

    // (4) Owner verdict
    const verdict = verdictIndex.forTake(take);
    stats.byVerdict[verdict.kind] = (stats.byVerdict[verdict.kind] || 0) + 1;

    // (7) In the game now (computed per individual take — never bleeds onto unpicked challengers!)
    const key = String(take.id).split('/').pop();
    const shipKey = take.effect ? SHIP_KEY_BY_ENGINE_EFFECT[take.effect] : null;
    const pMatch = pickByTakeId.get(take.id);
    const isRingEffect = Boolean(take.effect && take.effect.startsWith('rings-'));
    const wiredMain =
      Boolean(take.isInGameLook) ||
      (pMatch && pMatch.bucket === 'in_game') ||
      ringInGameByEffect.has(take.id) ||
      (!isRingEffect && isWiredInRef(mainState, { effectId: take.effect, takeId: take.id, shipKey, scope: pMatch?.scope || '' }));
    const wiredTonight =
      !wiredMain &&
      !landingInMain &&
      ((pMatch && pMatch.bucket === 'lands_tonight') ||
        ringLandingByEffect.has(take.id) ||
        (!isRingEffect && isWiredInRef(landingState, { effectId: take.effect, takeId: take.id, shipKey, scope: pMatch?.scope || '' })));

    let inGameText = 'Not in the game';
    if (wiredMain) {
      inGameText = 'In the game now';
      stats.inGameNow++;
    } else if (wiredTonight) {
      inGameText = 'Lands tonight';
      stats.landsTonight++;
    }

    // (5) Technique, cost & 60 fps budget (STRICTLY RECORDED FACTS ONLY — NEVER GUESSED)
    const files = take.files || [];
    const totalBytes = files.reduce((acc, f) => acc + (Number(f.size) || 0), 0);
    const roles = new Set(files.map((f) => f.role));
    let techRecorded = false;
    let costRecorded = false;
    let budget60Recorded = false;
    let techText = '';

    const engSlug = TAKE_KEY_TO_ENGINE_LOOK[key];
    const engSpec = engSlug ? (mainState?.engineLookDetails?.[engSlug] || landingState?.engineLookDetails?.[engSlug]) : null;
    const jugMetric = jugMetricsById.get(key) || (take.id === 'jug-cannon-punch-1208/reference-and-recipe' ? jugMetricsById.get('ref-lab-jug-3') : null);

    if (jugMetric) {
      techRecorded = true;
      costRecorded = true;
      // metrics.json records 60 Hz capture peak counts (not per-take GPU ms against budget)
      techText =
        `Projectile particle recipe (${(jugMetric.diag?.usedOurs || []).filter((u) => u.includes('jug-take')).length || 2} pictures). ` +
        `Recorded 60 Hz capture: peak ${jugMetric.peak.effects} effects, ${jugMetric.peak.particles} particles, ${jugMetric.peak.trailRings} trail rings, max ${jugMetric.peak.maxTrailNodes} trail nodes (${jugMetric.frames} frames, ${(jugMetric.errors || []).length} errors). ` +
        `Per-take 60 fps GPU frame-time budget check: not recorded.`;
    } else if (engSpec && (wiredMain || wiredTonight)) {
      techRecorded = true;
      costRecorded = true;
      techText =
        `Custom engine recipe (trail ribbon + boost jet + thruster glow + ${engSpec.layerCount} shed particle layer${engSpec.layerCount === 1 ? '' : 's'}${engSpec.hasMembrane ? ' + braided membrane' : ''}); ` +
        `${engSpec.textures} pictures, capped at max ${engSpec.maxParticles} particles per engine. ` +
        `Per-take 60 fps GPU frame-time budget check: not recorded.`;
    } else if (landingState?.weaponPicks?.has(key) || mainState?.weaponPicks?.has(key)) {
      techRecorded = true;
      costRecorded = true;
      const tc = landingState?.weaponTexCounts?.[key] ?? mainState?.weaponTexCounts?.[key];
      techText =
        `Custom weapon particle/trail recipe (${tc ? `${tc} pictures` : 'pictures count not recorded'}, zero new shaders). ` +
        `Memory & per-take 60 fps GPU frame-time budget check: not recorded.`;
    } else if ((wiredMain || wiredTonight) && take.effect && take.effect.startsWith('rings-')) {
      techRecorded = true;
      techText =
        `Custom WebGPU ring/field shader mesh (pipeline manifest & zero-allocation hot-path verified). ` +
        `Per-take VRAM & 60 fps GPU frame-time budget check: not recorded.`;
    } else if ((wiredMain || wiredTonight) && take.effect === 'shield-walls-ember-lattice') {
      techRecorded = true;
      techText =
        `Custom WebGPU shield-wall shader + instanced mote sparks (pipeline manifest verified). ` +
        `Per-take VRAM & 60 fps GPU frame-time budget check: not recorded.`;
    } else if (take.family === 'flipbook' || roles.has('flipbook')) {
      techRecorded = true;
      techText =
        `Pre-drawn 2D flip-book texture sheet (texture swap on existing recipe, zero new shaders; archive: ${files.length} file${files.length === 1 ? '' : 's'}, ${formatBytes(totalBytes)}). ` +
        `In-game VRAM, draws & 60 fps budget check: not recorded.`;
    } else if (take.family === 'still' || take.family === 'picture-option') {
      techRecorded = true;
      techText =
        `Pre-drawn 2D picture texture (single texture swap, zero new shaders; archive: ${files.length} file${files.length === 1 ? '' : 's'}, ${formatBytes(totalBytes)}). ` +
        `In-game VRAM, draws & 60 fps budget check: not recorded.`;
    } else if (wiredMain && (take.family === 'beam' || take.family === 'zap' || take.family === 'structure-beam' || take.family === 'structure-state')) {
      techRecorded = true;
      techText =
        `Finished look wired in main (archive: ${files.length} file${files.length === 1 ? '' : 's'}, ${formatBytes(totalBytes)}). ` +
        `In-game pictures/memory, draws & 60 fps budget check: not recorded.`;
    } else {
      techText =
        `Technique: not recorded (preview archive only: ${files.length} file${files.length === 1 ? '' : 's'}, ${formatBytes(totalBytes)}). ` +
        `In-game pictures/memory, draws & 60 fps budget check: not recorded.`;
    }

    if (!techRecorded) stats.missingFacts.technique++;
    if (!costRecorded) stats.missingFacts.inGameCost++;
    if (!budget60Recorded) stats.missingFacts.budget60fps++;

    // (6) Files (ledger-relative name ONLY, NEVER a PC path) + Vault second copy
    const relFiles = files.map((f) => String(f.relPath || '').replace(/^[A-Za-z]:[/\\].*?fx-suite[/\\]/i, ''));
    const primaryLoc = relFiles.length === 1
      ? relFiles[0]
      : `${take.folder} (${relFiles.length} files: ${relFiles.map((r) => path.posix.basename(r)).slice(0, 3).join(', ')}${relFiles.length > 3 ? ', ...' : ''})`;

    let vaultHits = 0;
    if (vaultSet) {
      for (const rel of relFiles) {
        if (vaultSet.has(`fx-suite/${rel}`) || vaultSet.has(rel)) vaultHits++;
      }
    }
    let vaultText;
    if (!vaultSet) {
      vaultText = 'Second copy: not recorded (vault manifest unavailable)';
      stats.missingFacts.vaultCopy++;
    } else if (relFiles.length > 0 && vaultHits === relFiles.length) {
      vaultText = `Second copy: Yes (${vaultHits}/${relFiles.length} files in vault on separate drive)`;
      stats.vaultFull++;
    } else if (vaultHits > 0) {
      vaultText = `Second copy: Partial (${vaultHits}/${relFiles.length} files in vault)`;
      stats.vaultPartial++;
      stats.missingFacts.vaultCopy++;
    } else {
      vaultText = `Second copy: No (0/${relFiles.length} files in vault)`;
      stats.vaultMissing++;
      stats.missingFacts.vaultCopy++;
    }
    const guardHit = pickGuardLookup ? pickGuardLookup.forTakeId(take.id) : null;
    if (guardHit) {
      vaultText += ` — Raw build files guard: ${guardHit.ok ? 'whole (on disk, catalogued & vaulted)' : guardHit.detailText}`;
    } else {
      const missingDeps = batch3ByTakeId.get(take.id);
      if (missingDeps && missingDeps.length > 0) {
        vaultText += ` — Note: ${missingDeps.length} source picture${missingDeps.length === 1 ? '' : 's'} needed to wire were pruned and are queued for rebuild`;
      }
    }

    // Sanitize look display name (no internal raw PC paths or cov- ids)
    const displayName = cleanPublicLookName(take.name || take.takeKey || take.id, null);

    enrichedById.set(take.id, {
      id: take.id,
      effect: take.effect || 'unassigned',
      family: take.family || 'unassigned',
      round: take.round || 'not recorded',
      name: displayName,
      takeKey: take.takeKey || key,
      dateText: dt.text,
      sortMs: dt.sortMs,
      makerText: maker.text,
      makerBucket: maker.bucket,
      standardText: std.label,
      standardBucket: std.bucket,
      verdictKind: verdict.kind,
      verdictText: verdict.text,
      verdictPriority: verdict.priority,
      techText,
      filesText: primaryLoc,
      vaultText,
      inGameText,
      isLiveOrTonight: wiredMain || wiredTonight,
      isLive: wiredMain,
      isTonight: wiredTonight,
    });
  }

  return { enrichedById, stats };
}

// ---------------------------------------------------------------------------
// 7. Layout map: 15 ships in exact game order + non-ship groups
//    Each row ONLY binds a human game name to its catalogue effectId (and
//    optional scope/takePrefixes where one catalogue entry serves multiple weapons).
//    ZERO statuses are hand-typed!
// ---------------------------------------------------------------------------

const SHIP_LOADOUT_ROWS = {
  'racea-scout': [
    { label: 'Machine Guns — bullets', effectId: 'cov-103', markScope: 'Marksman Machine Guns bullets', shotShip: 'Marksman', takePrefixes: ['marksman-machine-guns'] },
    { label: 'Machine Guns — hit', effectId: 'cov-116', markScope: 'Marksman Machine Guns hit' },
    { label: 'Missile Launcher — missile', effectId: 'cov-147', markScope: 'Marksman Missile Launcher missile', shotShip: 'Marksman', takePrefixes: ['marksman-missile-launcher', 'rb-marksman'] },
    { label: 'Missile Launcher — explosion', effectId: 'cov-43' },
    { label: 'Quantum Shield', effectId: 'cov-162' },
    { label: 'Targeting Beacon', effectId: 'cov-187' },
    { label: 'Engines', effectId: 'engine-marksman' },
    { label: 'Death explosion', effectId: 'cov-54' },
  ],
  'racea-raider': [
    { label: 'Blast Cannon — shot', effectId: 'cov-104', shotShip: 'Bulldog' },
    { label: 'Blast Cannon — muzzle flash', effectId: 'cov-143', markScope: 'Bulldog Blast Cannon muzzle flash', takePrefixes: ['bulldog-muzzle'] },
    { label: 'Blast Cannon — hit', effectId: 'cov-114' },
    { label: 'Sniper Cannon — beam', effectId: 'cov-11' },
    { label: 'Sniper Cannon — charge', effectId: 'cov-98' },
    { label: 'Suppression Probe — field', effectId: 'cov-28' },
    { label: 'Time Bomb — fuse, warning & blast rings', effectId: 'rings-timebomb' },
    { label: 'Time Bomb — blast', effectId: 'cov-47', shotShip: 'Bulldog' },
    { label: 'Time Bomb — range ring', effectId: 'cov-185' },
    { label: 'Engines', effectId: 'engine-bulldog' },
    { label: 'Death explosion', effectId: 'cov-72' },
  ],
  'racea-frigate': [
    { label: 'Beam Cannon — beam', effectId: 'cov-12' },
    { label: 'Beam Cannon — charge', effectId: 'cov-89' },
    { label: 'Heavy Machine Gun — bullets', effectId: 'cov-103', markScope: 'Vindicator Heavy Machine Gun bullets', shotShip: 'Vindicator', takePrefixes: ['vindicator-heavy-machine-gun'] },
    { label: 'Heavy Machine Gun — hit', effectId: 'cov-115' },
    { label: 'Missile Turrets — missile', effectId: 'cov-147', markScope: 'Vindicator Missile Turrets missile', shotShip: 'Vindicator', takePrefixes: ['vindicator-missile-turrets'] },
    { label: 'Missile Turrets — explosion', effectId: 'cov-50' },
    { label: 'Quantum Shield', effectId: 'cov-161' },
    { label: 'Engines', effectId: 'engine-vindicator' },
    { label: 'Death explosion', effectId: 'cov-69', markScope: 'Vindicator death explosion' },
  ],
  'raceb-scout': [
    { label: 'Blade Launcher — missile', effectId: 'cov-148', shotShip: 'Razor' },
    { label: 'Blade Launcher — explosion', effectId: 'cov-51' },
    { label: 'Energy Saw — outer ring', effectId: 'cov-22' },
    { label: 'Energy Saw — inner blade', effectId: 'energy-saw-blade', shotShip: 'Razor' },
    { label: 'Shift Slicer — dash & warp', effectId: 'cov-132' },
    { label: 'Spy Probe — field', effectId: 'cov-26' },
    { label: 'Engines', effectId: 'engine-razor' },
    { label: 'Death explosion', effectId: 'cov-75' },
  ],
  'raceb-raider': [
    { label: 'Quill Blaster — quills', effectId: 'cov-110', shotShip: 'Stalker' },
    { label: 'Quill Blaster — hit', effectId: 'cov-117' },
    { label: 'Seed Cannon — seed pod', effectId: 'cov-102', shotShip: 'Stalker' },
    { label: 'Seed Cannon — field', effectId: 'cov-21' },
    { label: 'Seed Cannon — flash', effectId: 'cov-34' },
    { label: 'Seed Cannon — charge', effectId: 'cov-90' },
    { label: 'EMP Field — pulse & field', effectId: 'cov-32' },
    { label: 'EMP Field — charge', effectId: 'cov-83' },
    { label: 'Cloaking Membrane', effectId: 'cov-166' },
    { label: 'Engines', effectId: 'engine-stalker' },
    { label: 'Death explosion', effectId: 'cov-74' },
  ],
  'raceb-frigate': [
    { label: 'Rail Cannon — beam', effectId: 'cov-10' },
    { label: 'Rail Cannon — charge', effectId: 'cov-96' },
    { label: 'Swarm Launcher — pods', effectId: 'cov-112', shotShip: 'Leviathan' },
    { label: 'Swarm Launcher — explosion', effectId: 'cov-56' },
    { label: 'Cloaking Field', effectId: 'cov-167' },
    { label: 'Shift Maneuver — slow field & dash', effectId: 'cov-27' },
    { label: 'Engines', effectId: 'engine-leviathan' },
    { label: 'Death explosion', effectId: 'cov-79' },
  ],
  'racec-scout': [
    { label: 'EMP Spark — missile', effectId: 'cov-147', markScope: 'Herald EMP Spark missile', shotShip: 'Herald', takePrefixes: ['herald-emp-spark', 'rb-emp', 'rb-herald-emp'] },
    { label: 'EMP Spark — muzzle flash', effectId: 'cov-145' },
    { label: 'EMP Spark — explosion', effectId: 'cov-52' },
    { label: 'Shock Cannon — cone strike', effectId: 'cov-16' },
    { label: 'Shock Cannon — charge', effectId: 'cov-95' },
    { label: 'Absorption Barrier', effectId: 'cov-159' },
    { label: 'Repair Field — cone & rings', effectId: 'rings-ability' },
    { label: 'Engines', effectId: 'engine-herald' },
    { label: 'Death explosion', effectId: 'cov-77' },
  ],
  'racec-raider': [
    { label: 'Shock Launcher — electric ball', effectId: 'cov-101', shotShip: 'Warden' },
    { label: 'Shock Launcher — zap', effectId: 'cov-14' },
    { label: 'Plasma Trail', effectId: 'cov-122' },
    { label: 'Sabotage Pulse — cone', effectId: 'cov-19' },
    { label: 'Sabotage Pulse — charge', effectId: 'cov-93' },
    { label: 'Defense Probe — shield bubble', effectId: 'cov-160' },
    { label: 'Engines', effectId: 'engine-warden' },
    { label: 'Death explosion', effectId: 'cov-76' },
  ],
  'racec-frigate': [
    { label: 'Lightning Cannon — beam', effectId: 'cov-9' },
    { label: 'Lightning Cannon — charge', effectId: 'cov-87' },
    { label: 'Chain Lightning — beam', effectId: 'cov-6' },
    { label: 'Chain Lightning — charge', effectId: 'cov-97' },
    { label: 'Barrier Shields', effectId: 'cov-158' },
    { label: 'Repair Field — ring', effectId: 'rings-ability' },
    { label: 'Engines', effectId: 'engine-justicar' },
    { label: 'Death explosion', effectId: 'cov-69', markScope: '__none__', takePrefixes: ['frigate-death'] },
  ],
  'raced-scout': [
    { label: 'Welding Beam', effectId: 'cov-2', markScope: 'Stinger Welding Beam', takePrefixes: ['stinger-welding', 'st-'] },
    { label: 'Graviton Charge — shot', effectId: 'cov-109', shotShip: 'Stinger' },
    { label: 'Graviton Charge — blast', effectId: 'cov-24' },
    { label: 'Overdrive Field — cone', effectId: 'rings-overdrive' },
    { label: 'Service Drones — repair beam', effectId: 'cov-1' },
    { label: 'Engines', effectId: 'engine-stinger' },
    { label: 'Death explosion', effectId: 'cov-71' },
  ],
  'raced-raider': [
    { label: 'Engineer Beam', effectId: 'cov-2', markScope: 'Engineer Beam', takeExcludePrefixes: ['stinger-welding'] },
    { label: 'Turret Probe — bullets', effectId: 'cov-105', shotShip: 'Engineer' },
    { label: 'Fabrication Probe — repair field', effectId: 'cov-23' },
    { label: 'Proximity Mine — blast', effectId: 'cov-61', shotShip: 'Engineer' },
    { label: 'Proximity Mine — body', effectId: 'cov-175' },
    { label: 'Engines', effectId: 'engine-engineer' },
    { label: 'Death explosion', effectId: 'cov-78' },
  ],
  'raced-frigate': [
    { label: 'Energy Cannon — shot', effectId: 'cov-106', shotShip: 'Juggernaut' },
    { label: 'Graviton Field — cone', effectId: 'rings-ability' },
    { label: 'Overdrive Field — aura', effectId: 'rings-overdrive' },
    { label: 'Service Drones — repair beam', effectId: 'cov-1' },
    { label: 'Engines', effectId: 'engine-juggernaut' },
    { label: 'Death explosion', effectId: 'cov-80' },
  ],
  'racee-scout': [
    { label: 'Choking Beam', effectId: 'cov-8' },
    { label: 'Corrosive Bolts — shot', effectId: 'cov-108', shotShip: 'Seeker' },
    { label: 'Hunter Mine — saw outer ring', effectId: 'cov-22' },
    { label: 'Hunter Mine — saw inner blade', effectId: 'energy-saw-blade', shotShip: 'Razor' },
    { label: 'Hunter Mine — blast', effectId: 'cov-60', shotShip: 'Seeker' },
    { label: 'Engines', effectId: 'engine-seeker' },
    { label: 'Death explosion', effectId: 'cov-54' },
  ],
  'racee-raider': [
    { label: 'Leech Beam', effectId: 'cov-3', markScope: 'Trader Leech Beam' },
    { label: 'Grasping Missiles — missile', effectId: 'cov-149', shotShip: 'Trader' },
    { label: 'Grasping Missiles — explosion', effectId: 'cov-53' },
    { label: 'Defense Transfer — beam', effectId: 'cov-7' },
    { label: 'Repair Pulse', effectId: 'cov-33' },
    { label: 'Engines', effectId: 'engine-trader' },
    { label: 'Death explosion', effectId: 'cov-72' },
  ],
  'racee-frigate': [
    { label: 'Bolt Launcher — shot', effectId: 'cov-107', shotShip: 'Consul' },
    { label: 'Bolt Launcher — hit', effectId: 'cov-118' },
    { label: 'Plasma Cannon — shot', effectId: 'cov-111', shotShip: 'Consul' },
    { label: 'Plasma Cannon — trail', effectId: 'cov-123' },
    { label: 'Plasma Cannon — charge', effectId: 'cov-86' },
    { label: 'Leech Field — beams', effectId: 'cov-3', markScope: 'Trader Leech Beam' },
    { label: 'Leech Field — field visual', effectId: 'cov-30' },
    { label: 'Citadel — shield bubble', effectId: 'cov-159' },
    { label: 'Engines', effectId: 'engine-consul' },
    { label: 'Death explosion', effectId: 'cov-69', markScope: '__none__', takePrefixes: ['frigate-death'] },
  ],
};

const NON_SHIP_SECTIONS = [
  {
    id: 'stations',
    title: 'Stations & Outposts',
    rows: [
      { label: 'Outpost & Station Capture Rings', effectId: 'rings-capture' },
      { label: 'Research Station — pulse rings', effectId: 'rings-station' },
      { label: 'Research Station — shield tethers', effectId: 'research-station-shield-tethers' },
      { label: 'Research Station — barrier dome & core glow', effectId: 'shields-research-dome' },
      { label: 'Home Base — 16-segment outer barrier', effectId: 'shields-home-barrier' },
      { label: 'Sector Gates — barrier walls', effectId: 'shields-sector-walls' },
      { label: 'Maze Shock Gate — lightning arc & kill-zone fill', effectId: 'maze-shock-gate' },
      { label: 'Structure, Generator & Asteroid Blasts', effectId: 'structure-blasts' },
    ],
  },
  {
    id: 'turrets',
    title: 'Turrets & Defences',
    rows: [
      { label: 'Medium Turret Beam', effectId: 'turret-medium-beam' },
      { label: 'Small Turret Beam', effectId: 'turret-small-beam' },
      { label: 'Station / Outpost Defender Node Zap', effectId: 'defender-node-zap' },
      { label: 'Turret Invulnerability Dome', effectId: 'rings-turret' },
      { label: 'Turret & Mining Colony Shield Walls', effectId: 'shield-walls-ember-lattice', markScope: 'Turret shield wall', takeExcludePrefixes: ['wl-phalanx'] },
      { label: 'Medium EMP Turret — discharge cone', effectId: 'emp-turret-discharge' },
      { label: 'Turret Telegraph & Lock-On Cones', effectId: 'turret-telegraph-cones' },
      { label: 'Structure Defence Respawn Lamps', effectId: 'structure-respawn-lamps' },
      { label: 'Turret glow picture', pickScope: 'Turret glow picture (station_glow_01_d)' },
    ],
  },
  {
    id: 'ai-ships',
    title: 'Capital Ship & AI Ships',
    rows: [
      { label: 'Capital Ship — Arc Laser', effectId: 'capital-arc-laser' },
      { label: 'Capital Ship — Rail Cannon', effectId: 'capital-rail-cannon' },
      { label: 'Capital Ship — Leech Beam', effectId: 'capital-leech-beam' },
      { label: 'Capital Ship — Orb Zaps', effectId: 'capital-orb-zaps' },
      { label: 'Capital Ship — Orb fuse & warning rings', effectId: 'rings-timebomb' },
      { label: 'Capital Ship — destruction blasts', effectId: 'structure-blasts' },
      { label: 'Phalanx (AI Ship) — Shield Wall', effectId: 'shield-walls-ember-lattice', markScope: 'Phalanx shield wall', takeExcludePrefixes: ['wl-turret'] },
      { label: 'Other Old Empire AI Ships (escort & sector squads)', unknownReason: 'ai-ships-not-itemized' },
    ],
  },
  {
    id: 'shared',
    title: 'Shared Effects & Kits',
    rows: [
      { label: 'Any-ship engine look', effectId: 'cov-139' },
      { label: 'Shared weapon muzzle flashes', effectId: 'cov-143', markScope: '__none__', takeExcludePrefixes: ['bulldog-muzzle'] },
      { label: 'Silk & Embers flip-book style (across 54 effects)', setLookPrefix: 'Silk & Embers' },
      { label: 'Explosions Kit — ship deaths (11 effects)', setLookPrefix: 'Explosions Kit (ship deaths' },
      { label: 'Explosions Kit — blasts (6 effects)', setLookPrefix: 'Explosions Kit (blasts' },
      { label: 'Explosions Kit — impacts (19 effects)', setLookPrefix: 'Explosions Kit (impacts' },
      { label: 'Explosions Kit — structures, capital ship & asteroids (batch 5)', setLookPrefix: 'Explosions Kit (structures' },
      { label: 'Shield bubble texture — Energy filaments (13 effects)', setLookPrefix: 'shield-02-filaments' },
      { label: 'Shared round glow picture (engines & more)', pickScope: 'Round glow picture lens_flare (shared by engines and more)' },
      { label: 'Needle armor ring picture', pickScope: 'Needle armor ring picture (t_needlearmor_ring_bw_8x4)' },
      { label: 'Crawler explosion picture', pickScope: 'Crawler explosion picture (t_demon_crawler_color)' },
      { label: 'Frozen nebula picture B', pickScope: 'Frozen nebula picture (t_ice_neb_b)' },
      { label: 'Frozen nebula picture C', pickScope: 'Frozen nebula picture (t_ice_neb_c)' },
      { label: 'Repair sparks (ships & station nodes)', effectId: 'repair-sparks-baked' },
      { label: 'Cloak-break flash & pre-fire popflare', effectId: 'residual-flashes' },
      { label: 'Deployable status glows (bomb, mines, probes)', effectId: 'deployable-mesh-glows' },
      { label: 'Ship warp in / warp out', effectId: 'cov-129' },
      { label: 'Level-up pulse', effectId: 'cov-31' },
      { label: 'Weapon overheat / cooldown', effectId: 'cov-154' },
      { label: 'Ship hull debris chunks (all 15 ships)', effectId: 'cov-64' },
    ],
  },
];

// ---------------------------------------------------------------------------
// 8. Compute each effect row + attach its sorted list of takes (newest first)
// ---------------------------------------------------------------------------

function describeCurrentInGame(effect, shipKey = null, mainState = null) {
  if (!effect || !effect.inGame) return { text: 'not known yet', isOurs: false, isApprovedKit: false, isCustomPick: false };
  const ig = effect.inGame;
  if (ig.art === 'original') {
    return { text: 'the original', isOurs: false, isApprovedKit: false, isCustomPick: false };
  }
  const wk = ig.wiringKind || '';
  if (wk === 'finished-look' || wk === 'finished-structure-look' || wk === 'custom-engine-look' || wk === 'custom-code-look' || wk === 'custom-shader-look' || wk === 'state-map-swaps') {
    const lookName = effect.ownerPick ? cleanPublicLookName(effect.ownerPick.look, effect.ownerPick.takeId) : 'your pick';
    return { text: `your pick (${lookName})`, isOurs: true, isApprovedKit: false, isCustomPick: true };
  }
  if (wk === 'explosion-kit') {
    return { text: 'your approved Explosions Kit', isOurs: true, isApprovedKit: true, isCustomPick: false };
  }
  if (wk === 'flipbook-and-picture-swaps') {
    if (effect.ownerPick && /^Saw g2/i.test(effect.ownerPick.look || '')) {
      return { text: `your pick (${cleanPublicLookName(effect.ownerPick.look)})`, isOurs: true, isApprovedKit: false, isCustomPick: true };
    }
    return { text: 'your approved Silk & Embers style', isOurs: true, isApprovedKit: true, isCustomPick: false };
  }
  if (wk === 'pinned-signal-swap') {
    if (effect.ownerPick && /filaments/i.test(effect.ownerPick.look || '')) {
      return { text: 'your approved shield filaments', isOurs: true, isApprovedKit: true, isCustomPick: false };
    }
    return { text: 'our swapped pictures', isOurs: true, isApprovedKit: true, isCustomPick: false };
  }
  if (wk === 'baked-strips') {
    return { text: 'our baked repair sparks', isOurs: true, isApprovedKit: true, isCustomPick: false };
  }
  if (wk === 'generic-picture-swaps') {
    if (effect.family === 'engine' && shipKey && mainState?.engineByShip?.[shipKey]) {
      return { text: 'your pick', isOurs: true, isApprovedKit: false, isCustomPick: true };
    }
    return { text: 'shared pictures', isOurs: true, isApprovedKit: false, isCustomPick: false };
  }
  return { text: 'not known yet', isOurs: false, isApprovedKit: false, isCustomPick: false };
}

function sortTakesForDisplay(list) {
  // Pinned on top per owner's 12-08 rule: in-game look / picked look / open-choice pick / stopped pick,
  // then EVERY remaining look strictly NEWEST FIRST by UTC date and time.
  return [...list].sort((a, b) => {
    const aPin =
      (a.isLive ? 4 : a.isTonight ? 3 : 0) +
      (a.verdictKind === 'picked' || a.verdictKind === 'picked_open' ? 3 : a.verdictKind === 'rejected' ? 2 : 0);
    const bPin =
      (b.isLive ? 4 : b.isTonight ? 3 : 0) +
      (b.verdictKind === 'picked' || b.verdictKind === 'picked_open' ? 3 : b.verdictKind === 'rejected' ? 2 : 0);
    if (aPin !== bPin) return bPin - aPin;
    if (a.sortMs !== b.sortMs) return b.sortMs - a.sortMs;
    return a.id.localeCompare(b.id);
  });
}

function selectTakesForRow(rowDef, takesByEffect, accountedTakeIds) {
  if (!rowDef.effectId) return [];
  const all = takesByEffect.get(rowDef.effectId) || [];
  let filtered = all;
  if (Array.isArray(rowDef.takePrefixes) && rowDef.takePrefixes.length > 0) {
    filtered = all.filter((t) => {
      const hay = `${t.id} ${t.takeKey}`.toLowerCase();
      return rowDef.takePrefixes.some((p) => hay.includes(p.toLowerCase()));
    });
  } else if (Array.isArray(rowDef.takeExcludePrefixes) && rowDef.takeExcludePrefixes.length > 0) {
    filtered = all.filter((t) => {
      const hay = `${t.id} ${t.takeKey}`.toLowerCase();
      return !rowDef.takeExcludePrefixes.some((p) => hay.includes(p.toLowerCase()));
    });
  }
  for (const t of filtered) accountedTakeIds.add(t.id);
  return sortTakesForDisplay(filtered);
}

function slugify(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'effect';
}

function buildRow(rowDef, ctx) {
  const {
    effectsById,
    picks,
    openChoices,
    hubLookup,
    mainState,
    takesByEffect,
    pickGuardLookup,
    renderedPickIndices,
    renderedChoiceIds,
    accountedTakeIds,
    unknownReasons,
  } = ctx;

  function combineGuards(guards) {
    const valid = guards.filter(Boolean);
    if (valid.length === 0) return null;
    const anyMissingDisk = valid.find((g) => g.status === 'missing-on-disk');
    if (anyMissingDisk) return anyMissingDisk;
    const anyFailingReq = valid.find((g) => !g.ok && !g.notRequired);
    if (anyFailingReq) return anyFailingReq;
    const anyNotReq = valid.find((g) => g.notRequired);
    if (anyNotReq) return anyNotReq;
    return valid[0];
  }

  const anchor = slugify(rowDef.label);
  const takes = selectTakesForRow(rowDef, takesByEffect, accountedTakeIds);

  if (rowDef.unknownReason) {
    unknownReasons.push({
      label: rowDef.label,
      reason: 'The Effects Ledger catalogue does not itemize individual Old Empire AI ships (escort and sector squads) other than the Phalanx shield wall.',
    });
    return {
      anchor,
      label: rowDef.label,
      statusKey: 'no_looks',
      inGameNow: 'not known yet',
      pendingText: 'not known yet',
      takeKeys: [],
      quote: null,
      hubPage: null,
      isUnknown: true,
      takes,
    };
  }

  if (rowDef.pickScope || rowDef.setLookPrefix) {
    const idx = picks.findIndex((p) =>
      rowDef.pickScope ? p.scope === rowDef.pickScope : (p.rawLook || '').startsWith(rowDef.setLookPrefix),
    );
    if (idx < 0) {
      unknownReasons.push({ label: rowDef.label, reason: 'Matching pick record not found in catalogue.' });
      return {
        anchor,
        label: rowDef.label,
        statusKey: 'no_looks',
        inGameNow: 'not known yet',
        pendingText: 'not known yet',
        takeKeys: [],
        quote: null,
        hubPage: null,
        isUnknown: true,
        takes,
      };
    }
    renderedPickIndices.add(idx);
    const p = picks[idx];
    // Attach exact matching take from unassigned library if p.takeId exists
    const matchedTakes = [];
    if (p.takeId && ctx.enrichedById.has(p.takeId)) {
      matchedTakes.push(ctx.enrichedById.get(p.takeId));
      accountedTakeIds.add(p.takeId);
    }
    const guard = pickGuardLookup ? pickGuardLookup.forPick(p) : null;
    return {
      anchor,
      label: rowDef.label,
      statusKey: p.bucket === 'in_game' ? 'in_game' : 'no_looks',
      inGameNow: p.bucket === 'in_game' ? `your pick (${p.look})` : 'not known yet',
      pendingText: p.bucket === 'in_game' ? null : 'not known yet',
      takeKeys: p.takeKey ? [p.takeKey] : [],
      quote: null,
      hubPage: null,
      filesGuard: guard,
      isUnknown: p.bucket !== 'in_game',
      takes: matchedTakes,
    };
  }

  const effect = effectsById.get(rowDef.effectId);
  if (!effect) {
    unknownReasons.push({ label: rowDef.label, reason: 'Effect entry not found in catalogue.' });
    return {
      anchor,
      label: rowDef.label,
      statusKey: 'no_looks',
      inGameNow: 'not known yet',
      pendingText: 'not known yet',
      takeKeys: [],
      quote: null,
      hubPage: null,
      isUnknown: true,
      takes,
    };
  }

  const hubPage = hubLookup.pageFor(effect.id, rowDef.shotShip || null);

  // Open choice?
  const oc = openChoices.find((o) => o.effectId === effect.id);
  if (oc) {
    renderedChoiceIds.add(oc.id);
    const inGameDesc = oc.anyInMain
      ? `your pick (${oc.sides.find((s) => s.inMain).look})`
      : describeCurrentInGame(effect, null, mainState).text;
    const tonightSide = oc.sides.find((s) => s.landsTonight);
    const optNames = oc.sides.map((s) => `"${s.look}"`).join(' or ');
    const tonightNote = tonightSide ? ` (${tonightSide.look} lands tonight)` : '';
    const ocGuards = pickGuardLookup ? pickGuardLookup.forOpenChoice(oc).map((x) => x.guard) : [];
    return {
      anchor,
      label: rowDef.label,
      statusKey: 'waiting_owner',
      inGameNow: inGameDesc,
      pendingText: `you picked two looks: choose one — ${optNames}${tonightNote}`,
      takeKeys: oc.sides.map((s) => s.takeKey).filter(Boolean),
      quote: null,
      hubPage,
      filesGuard: combineGuards(ocGuards),
      isUnknown: false,
      takes,
    };
  }

  // Numbered picks?
  const matchedPickIndices = [];
  if (rowDef.markScope !== '__none__') {
    picks.forEach((p, idx) => {
      const matchesEffect = p.effectId === effect.id || (Array.isArray(p.allEffectIds) && !p.setEffectIds && p.allEffectIds.includes(effect.id));
      if (!matchesEffect) return;
      if (rowDef.markScope) {
        if (p.scope === rowDef.markScope) matchedPickIndices.push(idx);
      } else {
        matchedPickIndices.push(idx);
      }
    });
    picks.forEach((p, idx) => {
      if (p.setEffectIds && p.setEffectIds.includes(effect.id) && (/^Saw g2/i.test(p.rawLook || '') || effect.id === 'structure-blasts')) {
        matchedPickIndices.push(idx);
      }
    });
  }

  for (const idx of matchedPickIndices) renderedPickIndices.add(idx);

  if (matchedPickIndices.length > 0) {
    const matched = matchedPickIndices.map((idx) => picks[idx]);
    const primary = matched.find((p) => p.bucket !== 'in_game') || matched[0];
    const takeKeys = [...new Set(matched.map((p) => p.takeKey).filter(Boolean))];
    const igDesc = describeCurrentInGame(effect, null, mainState);
    const filesGuard = pickGuardLookup ? combineGuards(matched.map((p) => pickGuardLookup.forPick(p))) : null;

    if (primary.bucket === 'in_game') {
      const cleanLabels = [...new Set(matched.map((p) => p.look))].filter((lbl, _, arr) =>
        arr.length === 1 || !/^the built Corona Vortex/i.test(lbl),
      );
      const lookLabel = cleanLabels.join(' + ');
      return {
        anchor,
        label: rowDef.label,
        statusKey: 'in_game',
        inGameNow: `your pick (${lookLabel})`,
        pendingText: matched.some((p) => p.owedNote)
          ? 'in the game as you picked it; what you asked for on top of it is still owed'
          : null,
        takeKeys,
        quote: primary.words && effect.id === 'cov-7'
          ? primary.words
          : (matched.find((p) => p.owedNote) || {}).quote || null,
        hubPage: null,
        filesGuard,
        isUnknown: false,
        takes,
      };
    }
    if (primary.bucket === 'lands_tonight') {
      const curInGame =
        effect.id === 'shield-walls-ember-lattice' && /turret/i.test(primary.scope || '')
          ? 'the original'
          : igDesc.text;
      return {
        anchor,
        label: rowDef.label,
        statusKey: 'on_its_way',
        inGameNow: curInGame,
        pendingText: `your pick (${primary.look}), lands tonight`,
        takeKeys,
        quote: null,
        hubPage: null,
        filesGuard,
        isUnknown: false,
        takes,
      };
    }
    if (primary.bucket === 'batch2') {
      return {
        anchor,
        label: rowDef.label,
        statusKey: 'on_its_way',
        inGameNow: igDesc.text,
        pendingText: `your pick (${primary.look}), on its way (looks batch 2)`,
        takeKeys,
        quote: null,
        hubPage: null,
        filesGuard,
        isUnknown: false,
        takes,
      };
    }
    if (primary.bucket === 'batch3') {
      return {
        anchor,
        label: rowDef.label,
        statusKey: 'rebuilding',
        inGameNow: igDesc.text,
        pendingText: `your pick (${primary.look}), its pictures are being rebuilt (looks batch 3)`,
        takeKeys,
        quote: null,
        hubPage: null,
        filesGuard,
        isUnknown: false,
        takes,
      };
    }
    if (primary.bucket === 'refining') {
      return {
        anchor,
        label: rowDef.label,
        statusKey: 'waiting_owner',
        inGameNow: igDesc.text,
        pendingText: 'being refined the way you asked',
        takeKeys,
        quote: primary.quote || primary.words || null,
        hubPage,
        filesGuard,
        isUnknown: false,
        takes,
      };
    }
    if (primary.bucket === 'unassigned') {
      return {
        anchor,
        label: rowDef.label,
        statusKey: 'waiting_owner',
        inGameNow: 'shared engine pictures',
        pendingText: 'waiting on your call — all 15 ships already have their own engine pick or choice',
        takeKeys,
        quote: null,
        hubPage,
        filesGuard,
        isUnknown: false,
        takes,
      };
    }
    if (primary.bucket === 'stopped') {
      const curInGame = effect.id === 'cov-16' ? 'the original' : igDesc.text;
      return {
        anchor,
        label: rowDef.label,
        statusKey: 'stopped',
        inGameNow: curInGame,
        pendingText: 'you stopped this one',
        takeKeys,
        quote: primary.quote || primary.words || null,
        hubPage,
        filesGuard,
        isUnknown: false,
        takes,
      };
    }
    unknownReasons.push({ label: rowDef.label, reason: primary.reason || 'unclassified pick' });
    return {
      anchor,
      label: rowDef.label,
      statusKey: 'no_looks',
      inGameNow: igDesc.text,
      pendingText: 'not known yet',
      takeKeys,
      quote: null,
      hubPage,
      filesGuard,
      isUnknown: true,
      takes,
    };
  }

  // No specific pick on this row
  const igDesc = describeCurrentInGame(effect, null, mainState);
  const readyCount = takes.length || (effect.challengers || []).length;

  if (readyCount > 0) {
    const isActionableWait = !igDesc.isOurs || !igDesc.isApprovedKit || Boolean(hubPage);
    return {
      anchor,
      label: rowDef.label,
      statusKey: isActionableWait ? 'waiting_owner' : 'in_game',
      inGameNow: igDesc.text,
      pendingText: `${readyCount} look${readyCount === 1 ? '' : 's'} ready, no pick yet`,
      takeKeys: [],
      quote: null,
      hubPage: hubPage || 'not on a pick page yet',
      isUnknown: false,
      takes,
    };
  }

  if (igDesc.isCustomPick || igDesc.isApprovedKit) {
    return {
      anchor,
      label: rowDef.label,
      statusKey: 'in_game',
      inGameNow: igDesc.text,
      pendingText: null,
      takeKeys: [],
      quote: null,
      hubPage: null,
      isUnknown: false,
      takes,
    };
  }

  return {
    anchor,
    label: rowDef.label,
    statusKey: 'no_looks',
    inGameNow: igDesc.text,
    pendingText: 'no new looks made yet',
    takeKeys: [],
    quote: null,
    hubPage: null,
    isUnknown: false,
    takes,
  };
}

// ---------------------------------------------------------------------------
// 9. Waiting-on-You lists (10 either-or choices FIRST)
// ---------------------------------------------------------------------------

function buildWaitingOnOwner(picks, openChoices, catalog, hubLookup, mainState, pickGuardLookup) {
  const effectsById = new Map(catalog.effects.map((e) => [e.id, e]));
  const shotsNewTakes = hubLookup.shotsNewTakes;

  const eitherOr = openChoices.map((oc, idx) => {
    const effect = effectsById.get(oc.effectId);
    const shipGuess = (oc.scope || '').split(/\s+/)[0] || null;
    const hubPage = hubLookup.pageFor(oc.effectId, shipGuess) || 'the effects hub';
    const inGameNow = oc.anyInMain
      ? `your pick (${oc.sides.find((s) => s.inMain).look})`
      : describeCurrentInGame(effect, null, mainState).text;
    const tonightSide = oc.sides.find((s) => s.landsTonight);
    let extraNote = null;
    if (oc.id === 'oc-juggernaut-energy-cannon' && shotsNewTakes && (shotsNewTakes.ids || []).length > 0) {
      extraNote = `${shotsNewTakes.ids.length} newer brighter takes are also on the page.`;
    } else if (/redo both/i.test(oc.question || '')) {
      extraNote = 'You also asked to redo both Razor and Stalker trails ("Yes, redo both").';
    }
    const ocGuards = pickGuardLookup ? pickGuardLookup.forOpenChoice(oc) : [];
    return {
      number: idx + 1,
      title: oc.scope,
      statusText: 'you picked two looks: choose one',
      sides: oc.sides.map((s, si) => {
        const gHit = (s.takeId && pickGuardLookup ? pickGuardLookup.forTakeId(s.takeId) : null) || ocGuards[si]?.guard || null;
        return {
          label: si === 0 ? 'Option A' : 'Option B',
          look: s.look,
          takeKey: s.takeKey,
          date: s.date,
          words: s.words,
          inMain: s.inMain,
          landsTonight: s.landsTonight,
          filesGuard: gHit,
          _takeId: s.takeId || null,
        };
      }),
      inGameNow,
      tonightLook: tonightSide ? tonightSide.look : null,
      extraNote,
      hubPage,
      _id: oc.id,
      _effectId: oc.effectId,
    };
  });

  const refinements = picks
    .filter((p) => p.bucket === 'refining' || p.bucket === 'unassigned')
    .map((p) => {
      const effect = p.effectId ? effectsById.get(p.effectId) : null;
      const shipGuess = (p.scope || '').split(/\s+/)[0] || null;
      const hubPage = p.effectId ? (hubLookup.pageFor(p.effectId, shipGuess) || 'not on a pick page yet') : 'not on a pick page yet';
      return {
        title: p.scope,
        look: p.look,
        takeKey: p.takeKey,
        statusText: p.bucket === 'refining'
          ? 'being refined the way you asked'
          : 'waiting on your call — every ship already has its own engine pick or choice',
        quote: p.quote || p.words || null,
        inGameNow: p.bucket === 'unassigned'
          ? 'shared engine pictures'
          : (effect ? describeCurrentInGame(effect, null, mainState).text : 'shared engine pictures'),
        hubPage,
        _effectId: p.effectId || null,
        _takeId: p.takeId || null,
      };
    });

  const pickedEffectIds = new Set(picks.filter((p) => p.effectId).map((p) => p.effectId));
  const openChoiceEffectIds = new Set(openChoices.map((oc) => oc.effectId));

  const readyOnPages = [];
  const seenOnPages = new Set();
  for (const eid of hubLookup.publishedUnpickedEffects) {
    if (seenOnPages.has(eid) || pickedEffectIds.has(eid) || openChoiceEffectIds.has(eid)) continue;
    const e = effectsById.get(eid);
    if (!e || (e.challengers || []).length === 0) continue;
    seenOnPages.add(eid);
    const friendlyTitleMap = {
      'cov-47': 'Bulldog — Time Bomb blast',
      'energy-saw-blade': 'Razor Energy Saw & Seeker Hunter Mine — inner blade',
      'cov-60': 'Seeker — Hunter Mine blast',
      'cov-111': 'Consul — Plasma Cannon shot',
      'cov-123': 'Consul — Plasma Cannon trail',
    };
    const hubPage = hubLookup.pageFor(eid) || 'the effects hub';
    readyOnPages.push({
      title: friendlyTitleMap[eid] || cleanSpaces(e.name),
      readyCount: e.challengers.length,
      inGameNow: describeCurrentInGame(e, null, mainState).text,
      statusText: `${e.challengers.length} looks ready, no pick yet`,
      hubPage,
      _effectId: eid,
    });
  }

  const readyOffPages = [];
  const offPageNames = {
    'shields-home-barrier': 'Home Base — 16-segment outer barrier',
    'shields-sector-walls': 'Sector Gates — barrier walls',
    'shields-research-dome': 'Research Station — barrier dome & core glow',
    'emp-turret-discharge': 'Medium EMP Turret — discharge cone',
    'structure-respawn-lamps': 'Structure Defence Respawn Lamps',
    'residual-flashes': 'Cloak-break flash & pre-fire popflare',
    'deployable-mesh-glows': 'Deployable status glows (bomb, mines, probes)',
    'cov-160': 'Warden — Defense Probe shield bubble',
    'cov-185': 'Bulldog — Time Bomb range ring',
    'cov-83': 'Stalker — EMP Field charge',
  };
  for (const e of catalog.effects) {
    if (e.inGame?.art !== 'original') continue;
    if ((e.challengers || []).length === 0) continue;
    if (pickedEffectIds.has(e.id) || openChoiceEffectIds.has(e.id) || seenOnPages.has(e.id)) continue;
    readyOffPages.push({
      title: offPageNames[e.id] || cleanSpaces(e.name),
      readyCount: e.challengers.length,
      inGameNow: 'the original',
      statusText: `${e.challengers.length} looks ready, no pick yet`,
      hubPage: 'not on a pick page yet',
      _effectId: e.id,
    });
  }

  return { eitherOr, refinements, readyOnPages, readyOffPages };
}

// ---------------------------------------------------------------------------
// 10. Legend & Public-page hygiene sanitizer
// ---------------------------------------------------------------------------

const LEGEND = [
  { key: 'in_game', label: 'In the game', note: 'your pick or approved style plays right now' },
  { key: 'on_its_way', label: 'On its way', note: 'lands tonight or coming in looks batch 2' },
  { key: 'rebuilding', label: 'Rebuilding pictures', note: 'your pick, pictures being rebuilt (looks batch 3)' },
  { key: 'waiting_owner', label: 'Waiting on you', note: 'two picks to choose between, being refined, or ready looks' },
  { key: 'stopped', label: 'Stopped', note: 'you stopped or rejected this one' },
  { key: 'no_looks', label: 'No new looks yet', note: 'still original or shared pictures, no new looks made' },
];

function checkPublicText(label, text, isHtml) {
  const errors = [];
  if (isHtml && /<(img|video|audio|source|picture|iframe)\b/i.test(text)) {
    errors.push(`${label}: contains forbidden media tag (must be text only)`);
  }
  const stripped = isHtml
    ? text.replace(/https:\/\/fonts\.googleapis\.com\/css2\?[^"'\s]+/g, '')
    : text;
  if (isHtml && /https?:\/\//i.test(stripped)) {
    errors.push(`${label}: contains external http(s) URL other than Google Fonts`);
  }
  const forbidden = [
    ['claude.ai link', /claude\.ai/i],
    ['Windows drive path', /\b[A-Za-z]:[/\\]/],
    ['PC user/scratch path', /\b(Deadlywolf|DeadStarScratch|Dead Star Effects Ledger|Dead Star Effects Vault|fx-suite)\b/i],
    ['email address', /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/],
    ['IPv4 or localhost', /\b(?:\d{1,3}\.){3}\d{1,3}\b|\blocalhost\b/i],
    ['server/tunnel info', /\b(ngrok|trycloudflare|hetzner|server\s*ip|port\s*\d{4})\b/i],
    ['account/usage info', /\b(weekly limit|account in use|earlier account|usage quota)\b/i],
    ['internal catalog id', /\bcov-\d+\b/],
    ['internal race ship key', /\brace[a-e]-(?:scout|raider|frigate)\b/],
    ['original asset extension', /\.(?:cgpr|cfpr|ctxr|cmdl)\b/i],
    ['ranking/recommendation wording', /\b(recommended pick|best look|we recommend|top pick|ranked #)\b/i],
  ];
  for (const [name, re] of forbidden) {
    const m = stripped.match(re);
    if (m) errors.push(`${label}: matched forbidden ${name} ("${m[0]}")`);
  }
  return errors;
}

// ---------------------------------------------------------------------------
// 11. HTML & Plain-Text Renderers (lightweight multi-page phone-first design)
// ---------------------------------------------------------------------------

// The page is PUBLIC and carries the owner's own words. His words stay his words, but swear words are
// masked on the public page (the exact quotes live in the ledger folder on his PC). The coordinator's
// decision of 2026-12-09; remove this call only on the owner's word.
function publicWords(text) {
  return String(text)
    .replace(/(f)(uck|ucik|ukc|cuk|uk|uvckifnhg|uvck)([a-z]*)/gi, (m, a, b, c) => a + '***' + c)
    .replace(/(s)(hit)([a-z]*)/gi, (m, a, b, c) => a + '***' + c)
    .replace(/(b)(itch)([a-z]*)/gi, (m, a, b, c) => a + '****' + c)
    .replace(/(god)?(d)(amn)([a-z]*)/gi, (m, g, a, b, c) => (g || '') + a + '***' + c);
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const PAGE_CSS = `
    .fx-back {
      display: inline-flex;
      align-items: center;
      min-height: 2.3rem;
      margin-bottom: 0.55rem;
      color: var(--accent-way);
      text-decoration: none;
      font-size: 0.9rem;
      font-weight: 600;
    }
    .fx-back:hover, .fx-back:focus-visible { text-decoration: underline; outline: 2px solid var(--accent-way); outline-offset: 2px; }
    .fx-clock-note { margin: 0 0 0.7rem; font-size: 0.84rem; color: var(--text-muted); }

    .fx-summary {
      margin: 0.65rem 0 0.8rem;
      padding: 0.85rem 0.95rem;
      border: 1px solid var(--border);
      border-left: 5px solid var(--accent-main);
      border-radius: 0.55rem;
      background: var(--surface);
    }
    .fx-summary-looks { border-left-color: var(--accent-way); }
    .fx-summary-label {
      margin: 0 0 0.35rem;
      font-size: 0.76rem;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--text-muted);
    }
    .fx-summary p { margin: 0 0 0.38rem; font-size: 0.96rem; line-height: 1.46; color: var(--text); }
    .fx-summary p:last-child { margin-bottom: 0; }

    .fx-legend {
      margin: 0.75rem 0 0;
      padding: 0.7rem 0.85rem;
      border: 1px solid var(--border);
      border-radius: 0.5rem;
      background: var(--surface);
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 0.34rem;
      font-size: 0.86rem;
      color: var(--text-secondary);
    }
    .fx-legend-item { display: flex; align-items: baseline; gap: 0.5rem; line-height: 1.4; }
    .fx-legend-item strong { color: var(--text); white-space: nowrap; }

    .fx-dot {
      display: inline-block;
      width: 0.62rem;
      height: 0.62rem;
      border-radius: 50%;
      flex-shrink: 0;
      transform: translateY(0.05rem);
    }
    .fx-dot-in_game { background: var(--accent-main); }
    .fx-dot-on_its_way { background: var(--accent-way); }
    .fx-dot-rebuilding { background: var(--accent-building); }
    .fx-dot-waiting_owner { background: var(--owner-accent); }
    .fx-dot-stopped { background: var(--error-border); }
    .fx-dot-no_looks { background: var(--text-muted); }

    .fx-rules-section {
      padding: 0.9rem 0.95rem 1rem;
      border: 1px solid var(--border);
      border-left: 5px solid var(--accent-building);
      border-radius: 0.55rem;
      background: var(--surface);
    }
    .fx-rules-intro { margin: 0 0 0.65rem; font-size: 0.88rem; color: var(--text-secondary); line-height: 1.45; }
    .fx-rules-list { margin: 0; padding-left: 1.25rem; display: flex; flex-direction: column; gap: 0.55rem; }
    .fx-rules-list li { font-size: 0.89rem; line-height: 1.45; color: var(--text-secondary); overflow-wrap: anywhere; }
    .fx-rule-head { color: var(--text); font-weight: 700; }
    .fx-rule-date { font-family: var(--font-mono); font-size: 0.78rem; color: var(--text-muted); font-weight: 600; margin-left: 0.35rem; }
    .fx-rule-quote { display: block; margin-top: 0.14rem; color: var(--text); }

    .fx-wait-sub {
      margin: 1rem 0 0.5rem;
      font-size: 0.88rem;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #f3d28a;
    }
    .fx-wait-sub:first-of-type { margin-top: 0.2rem; }
    .fx-wait-title { font-size: 0.97rem; font-weight: 700; color: var(--owner-text); line-height: 1.35; }
    .fx-look-inline { font-weight: 400; color: #f3d28a; }
    .fx-wait-status { margin: 0.24rem 0 0.34rem; font-size: 0.91rem; color: var(--owner-accent); font-weight: 600; }
    .fx-options { margin: 0.24rem 0 0.38rem; padding-left: 1.15rem; font-size: 0.89rem; color: var(--owner-text); line-height: 1.44; }
    .fx-options li { margin-bottom: 0.2rem; }
    .fx-card-sub { margin: 0.2rem 0; font-size: 0.86rem; color: #e6cfa3; line-height: 1.4; }
    .fx-card-where { margin: 0.28rem 0 0; font-size: 0.86rem; color: var(--owner-text); }

    .fx-offpage-details {
      margin-top: 0.85rem;
      padding: 0.6rem 0.8rem;
      border: 1px dashed var(--owner-border);
      border-radius: 0.45rem;
      background: rgba(0, 0, 0, 0.16);
      font-size: 0.86rem;
      color: #e6cfa3;
    }
    .fx-offpage-details summary { cursor: pointer; font-weight: 700; color: var(--owner-text); padding: 0.15rem 0; }
    .fx-offpage-list { margin: 0.5rem 0 0; padding-left: 1.15rem; line-height: 1.48; }
    .fx-offpage-list li { margin-bottom: 0.22rem; }

    .fx-ship-jumps { margin-top: 0.55rem; }
    .fx-ship-jump { font-size: 0.8rem; padding: 0.2rem 0.5rem; min-height: 2rem; }

    .fx-group { margin-bottom: 1.5rem; scroll-margin-top: 0.9rem; }
    .fx-group-heading {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.45rem;
      margin: 0 0 0.45rem;
      padding: 0.4rem 0.65rem;
      border: 1px solid var(--border);
      border-radius: 0.45rem;
      background: var(--surface-raised);
      font-size: 1rem;
      font-weight: 700;
      color: var(--text);
    }
    .fx-group-left { display: inline-flex; align-items: center; gap: 0.45rem; flex-wrap: wrap; }
    .fx-class-chip {
      font-size: 0.74rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
      padding: 0.08rem 0.45rem;
      border: 1px solid var(--border);
      border-radius: 999px;
      background: var(--surface);
    }
    .fx-page-link {
      display: inline-flex;
      align-items: center;
      min-height: 2rem;
      padding: 0.15rem 0.55rem;
      border: 1px solid var(--accent-way);
      border-radius: 0.35rem;
      color: var(--accent-way);
      text-decoration: none;
      font-size: 0.8rem;
      font-weight: 700;
    }
    .fx-page-link:hover, .fx-page-link:focus-visible { background: #1d3a5c; color: #fff; outline: 2px solid var(--accent-way); outline-offset: 2px; }

    .fx-list {
      list-style: none;
      margin: 0;
      padding: 0;
      border: 1px solid var(--border);
      border-radius: 0.5rem;
      background: var(--surface);
      overflow: hidden;
    }
    .fx-row {
      display: flex;
      align-items: flex-start;
      gap: 0.6rem;
      padding: 0.55rem 0.75rem;
      border-top: 1px solid var(--border);
      min-width: 0;
      scroll-margin-top: 0.9rem;
    }
    .fx-row:first-child { border-top: 0; }
    .fx-row .fx-dot { margin-top: 0.38rem; }
    .fx-row-body { min-width: 0; flex: 1; overflow-wrap: anywhere; }
    .fx-row-top { font-size: 0.95rem; line-height: 1.35; display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.35rem; }
    .fx-name { font-weight: 700; color: var(--text); }
    .fx-name-link { color: var(--text); text-decoration: none; font-weight: 700; }
    .fx-name-link:hover, .fx-name-link:focus-visible { color: var(--accent-way); text-decoration: underline; }
    .fx-take {
      display: inline-block;
      font-family: var(--font-mono);
      font-size: 0.74rem;
      color: var(--text-muted);
      word-break: break-word;
    }
    .fx-looks-pill {
      display: inline-block;
      font-size: 0.74rem;
      font-weight: 600;
      color: var(--accent-way);
      text-decoration: none;
      padding: 0.04rem 0.4rem;
      border: 1px solid var(--border);
      border-radius: 999px;
      background: var(--surface-raised);
    }
    .fx-looks-pill:hover, .fx-looks-pill:focus-visible { border-color: var(--accent-way); color: #fff; }
    .fx-row-meta { margin-top: 0.14rem; font-size: 0.87rem; line-height: 1.4; color: var(--text-secondary); }
    .fx-now { color: var(--text-secondary); }
    .fx-sep { margin: 0 0.25rem; color: var(--text-muted); }
    .fx-st-on_its_way .fx-pending { color: var(--accent-way); font-weight: 600; }
    .fx-st-rebuilding .fx-pending { color: var(--accent-building); font-weight: 600; }
    .fx-st-waiting_owner .fx-pending { color: var(--owner-accent); font-weight: 600; }
    .fx-st-stopped .fx-pending { color: var(--error-text); font-weight: 600; }
    .fx-st-no_looks .fx-pending { color: var(--text-muted); }
    .fx-quote { color: var(--text); font-style: italic; }
    .fx-where { color: var(--text-muted); font-size: 0.83rem; }
    .fx-note { color: var(--text-muted); }

    /* Collapsed looks list on per-ship / per-group pages */
    .fx-looks-details {
      margin-top: 0.45rem;
      border: 1px solid var(--border);
      border-radius: 0.4rem;
      background: var(--bg);
    }
    .fx-looks-details summary {
      cursor: pointer;
      padding: 0.45rem 0.65rem;
      font-size: 0.85rem;
      font-weight: 700;
      color: var(--accent-way);
      min-height: 2.3rem;
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }
    .fx-looks-details summary:hover { color: var(--text); }
    .fx-take-list { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--border); }
    .fx-take-card {
      padding: 0.55rem 0.65rem;
      border-top: 1px solid var(--border);
      font-size: 0.84rem;
      line-height: 1.42;
      overflow-wrap: anywhere;
    }
    .fx-take-card:first-child { border-top: 0; }
    .fx-take-card.is-live { background: rgba(74, 222, 128, 0.06); }
    .fx-take-card.is-tonight { background: rgba(96, 165, 250, 0.06); }
    .fx-take-line {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0.35rem 0.5rem;
      margin-bottom: 0.3rem;
    }
    .fx-take-time {
      font-family: var(--font-mono);
      font-size: 0.77rem;
      font-weight: 700;
      color: var(--accent-way);
      white-space: nowrap;
    }
    .fx-take-title { font-weight: 700; color: var(--text); }
    .fx-badge {
      display: inline-block;
      padding: 0.03rem 0.4rem;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 700;
      border: 1px solid var(--border);
      background: var(--surface-raised);
      color: var(--text-secondary);
    }
    .fx-badge-live { border-color: var(--accent-main-border); background: var(--accent-main-bg); color: var(--accent-main); }
    .fx-badge-tonight { border-color: var(--accent-way); color: var(--accent-way); }
    .fx-badge-picked { border-color: var(--owner-border); background: var(--owner-bg); color: var(--owner-accent); }
    .fx-badge-rejected { border-color: var(--error-border); background: var(--error-bg); color: var(--error-text); }

    .fx-facts { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0.16rem; color: var(--text-secondary); }
    .fx-facts strong { color: var(--text); font-weight: 600; }

    .fx-group[hidden], .fx-row[hidden] { display: none; }
    .fx-footnote { margin: 1.5rem 0 0; font-size: 0.84rem; color: var(--text-muted); line-height: 1.45; }

    .fx-files-line { margin-top: 0.16rem; font-size: 0.82rem; line-height: 1.38; }
    .fx-files-ok { color: var(--accent-main); font-weight: 600; }
    .fx-files-muted { color: var(--text-secondary); font-weight: 600; }
    .fx-files-warn { color: var(--owner-accent); font-weight: 600; }
    .fx-files-miss { color: var(--error-text); font-weight: 700; }

    .fx-req-banner {
      margin: 0.65rem 0 0.8rem;
      padding: 0.8rem 0.95rem;
      border: 1px solid var(--border);
      border-left: 5px solid var(--error-border);
      border-radius: 0.55rem;
      background: var(--surface);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem 0.8rem;
    }
    .fx-req-banner p { margin: 0; font-size: 0.95rem; line-height: 1.44; color: var(--text); font-weight: 600; }
    .fx-req-item { padding: 0.55rem 0.7rem; border-top: 1px solid var(--border); font-size: 0.88rem; line-height: 1.46; color: var(--text-secondary); overflow-wrap: anywhere; }
    .fx-req-item:first-child { border-top: 0; }
    .fx-req-head-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.35rem 0.5rem; margin-bottom: 0.2rem; }
    .fx-req-num { font-family: var(--font-mono); font-size: 0.78rem; font-weight: 700; color: var(--accent-way); }
    .fx-req-summary { font-weight: 700; color: var(--text); }
    .fx-req-meta { font-family: var(--font-mono); font-size: 0.76rem; color: var(--text-muted); }
    .fx-req-words { margin: 0.2rem 0; color: var(--text); }
    .fx-req-status-line { margin: 0.22rem 0 0; font-size: 0.84rem; color: var(--text-secondary); }
    .fx-req-sub { margin: 0.28rem 0 0.2rem; padding-left: 1.15rem; color: var(--text); }
    .fx-req-sub li { margin-bottom: 0.2rem; }
    .fx-badge-broken { border-color: var(--error-border); background: var(--error-bg); color: var(--error-text); }
    .fx-badge-partial { border-color: var(--owner-border); background: var(--owner-bg); color: var(--owner-accent); }
    .fx-badge-kept { border-color: var(--accent-main-border); background: var(--accent-main-bg); color: var(--accent-main); }
    .fx-notmet-link { color: var(--accent-way); text-decoration: none; font-weight: 700; }
    .fx-notmet-link:hover, .fx-notmet-link:focus-visible { text-decoration: underline; }

    .fx-missing-section {
      padding: 0.9rem 0.95rem 1rem;
      border: 1px solid var(--border);
      border-left: 5px solid var(--error-border);
      border-radius: 0.55rem;
      background: var(--surface);
    }
    .fx-missing-card {
      padding: 0.55rem 0.7rem;
      border-top: 1px solid var(--border);
      font-size: 0.87rem;
      line-height: 1.44;
      color: var(--text-secondary);
      overflow-wrap: anywhere;
    }
    .fx-missing-card:first-child { border-top: 0; }
    .fx-missing-meta { margin: 0.18rem 0 0; font-size: 0.84rem; color: var(--text-secondary); }
    .fx-missing-meta strong { color: var(--text); }
    .fx-code-inline { font-family: var(--font-mono); font-size: 0.78rem; color: var(--text); }
`;

function renderFilesGuardHtml(guard, showFullDetail = false) {
  if (!guard) return '';
  const cls = guard.ok
    ? 'fx-files-ok'
    : guard.notRequired
      ? 'fx-files-muted'
      : guard.status === 'missing-on-disk'
        ? 'fx-files-miss'
        : 'fx-files-warn';
  const text = showFullDetail && !guard.ok ? guard.detailText : guard.shortText;
  return `\n              <div class="fx-files-line"><span class="${cls}">Files: ${esc(text)}</span></div>`;
}

function renderMapRowHtml(row, targetPage) {
  const takeHtml = row.takeKeys.length > 0
    ? `<span class="fx-take">${esc(row.takeKeys.join(', '))}</span>`
    : '';
  const looksPill = row.takes.length > 0
    ? `<a class="fx-looks-pill" href="${esc(targetPage)}#${esc(row.anchor)}">${row.takes.length} look${row.takes.length === 1 ? '' : 's'} &rarr;</a>`
    : '';
  const quoteHtml = row.quote
    ? ` <span class="fx-quote">&ldquo;${esc(row.quote)}&rdquo;</span>`
    : '';
  const pageHtml = row.hubPage
    ? ` <span class="fx-where">(${esc(row.hubPage)})</span>`
    : '';
  const pendingHtml = row.pendingText
    ? `<span class="fx-sep">&middot;</span> <span class="fx-pending">${esc(row.pendingText)}</span>${quoteHtml}${pageHtml}`
    : (row.quote ? `<span class="fx-sep">&middot;</span> <span class="fx-note">Your note:</span>${quoteHtml}` : '');

  const searchText = [row.label, row.inGameNow, row.pendingText, row.quote, row.hubPage, row.filesGuard?.shortText, ...row.takeKeys]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const nameEl = targetPage
    ? `<a class="fx-name-link" href="${esc(targetPage)}#${esc(row.anchor)}">${esc(row.label)}</a>`
    : `<span class="fx-name">${esc(row.label)}</span>`;

  const guardHtml = renderFilesGuardHtml(row.filesGuard, false);

  return `          <li class="fx-row fx-st-${esc(row.statusKey)}" data-status="${esc(row.statusKey)}" data-search="${esc(searchText)}">
            <span class="fx-dot fx-dot-${esc(row.statusKey)}" aria-hidden="true"></span>
            <div class="fx-row-body">
              <div class="fx-row-top">
                ${nameEl} ${takeHtml} ${looksPill}
              </div>
              <div class="fx-row-meta">
                <span class="fx-now">In game: ${esc(row.inGameNow)}</span> ${pendingHtml}
              </div>${guardHtml}
            </div>
          </li>`;
}

function renderTakeCardHtml(t) {
  const cls = t.isLive ? ' is-live' : t.isTonight ? ' is-tonight' : '';
  const badges = [];
  if (t.isLive) badges.push('<span class="fx-badge fx-badge-live">In the game</span>');
  else if (t.isTonight) badges.push('<span class="fx-badge fx-badge-tonight">Lands tonight</span>');
  if (t.verdictKind === 'picked' || t.verdictKind === 'picked_open') {
    badges.push('<span class="fx-badge fx-badge-picked">Your pick</span>');
  } else if (t.verdictKind === 'rejected') {
    badges.push('<span class="fx-badge fx-badge-rejected">Stopped / Rejected</span>');
  } else if (t.verdictKind === 'praised') {
    badges.push('<span class="fx-badge">Praised</span>');
  } else if (t.verdictKind === 'maybe') {
    badges.push('<span class="fx-badge">Maybe</span>');
  }

  return `              <li class="fx-take-card${cls}">
                <div class="fx-take-line">
                  <span class="fx-take-time">${esc(t.dateText)}</span>
                  <span class="fx-take-title">${esc(t.name)}</span>
                  <span class="fx-take">${esc(t.takeKey)}</span>
                  ${badges.join(' ')}
                </div>
                <ul class="fx-facts">
                  <li><strong>1. Made:</strong> ${esc(t.dateText)}</li>
                  <li><strong>2. Maker:</strong> ${esc(t.makerText)}</li>
                  <li><strong>3. Standard:</strong> ${esc(t.standardText)}</li>
                  <li><strong>4. Your verdict:</strong> ${esc(t.verdictText)}</li>
                  <li><strong>5. Tech &amp; game cost:</strong> ${esc(t.techText)}</li>
                  <li><strong>6. Files &amp; second copy:</strong> ${esc(t.filesText)} &middot; ${esc(t.vaultText)}</li>
                  <li><strong>7. In the game now:</strong> ${esc(t.inGameText)}</li>
                </ul>
              </li>`;
}

function renderDetailRowHtml(row) {
  const takeHtml = row.takeKeys.length > 0
    ? `<span class="fx-take">${esc(row.takeKeys.join(', '))}</span>`
    : '';
  const quoteHtml = row.quote
    ? ` <span class="fx-quote">&ldquo;${esc(row.quote)}&rdquo;</span>`
    : '';
  const pageHtml = row.hubPage
    ? ` <span class="fx-where">(${esc(row.hubPage)})</span>`
    : '';
  const pendingHtml = row.pendingText
    ? `<span class="fx-sep">&middot;</span> <span class="fx-pending">${esc(row.pendingText)}</span>${quoteHtml}${pageHtml}`
    : (row.quote ? `<span class="fx-sep">&middot;</span> <span class="fx-note">Your note:</span>${quoteHtml}` : '');

  const looksDetails = row.takes.length > 0
    ? `
              <details class="fx-looks-details">
                <summary>All ${row.takes.length} look${row.takes.length === 1 ? '' : 's'} made for this effect (newest first — tap to open)</summary>
                <ul class="fx-take-list">
${row.takes.map(renderTakeCardHtml).join('\n')}
                </ul>
              </details>`
    : '\n              <div class="fx-row-meta"><span class="fx-note">0 catalogue looks recorded for this effect.</span></div>';

  const guardHtml = renderFilesGuardHtml(row.filesGuard, true);

  return `          <li class="fx-row fx-st-${esc(row.statusKey)}" id="${esc(row.anchor)}">
            <span class="fx-dot fx-dot-${esc(row.statusKey)}" aria-hidden="true"></span>
            <div class="fx-row-body">
              <div class="fx-row-top">
                <span class="fx-name">${esc(row.label)}</span> ${takeHtml}
              </div>
              <div class="fx-row-meta">
                <span class="fx-now">In game: ${esc(row.inGameNow)}</span> ${pendingHtml}
              </div>${guardHtml}${looksDetails}
            </div>
          </li>`;
}

function renderSubPageHtml({ title, subtitle, computed, rows, prevLink, nextLink, extraSections = [] }) {
  const uniqueTakeCount = new Set([
    ...rows.flatMap((r) => r.takes.map((t) => t.id)),
    ...extraSections.flatMap((s) => s.takes.map((t) => t.id)),
  ]).size;

  const navLinks = [
    '<a class="jump-link" href="../index.html">&larr; Visual Effects Map</a>',
    prevLink ? `<a class="jump-link" href="${esc(prevLink.href)}">&larr; ${esc(prevLink.label)}</a>` : '',
    nextLink ? `<a class="jump-link" href="${esc(nextLink.href)}">${esc(nextLink.label)} &rarr;</a>` : '',
  ].filter(Boolean).join('\n        ');

  const mainList = rows.length > 0
    ? `      <ul class="fx-list">
${rows.map(renderDetailRowHtml).join('\n')}
      </ul>`
    : '';

  const extraHtml = extraSections
    .map((sec) => `      <section class="fx-group" id="${esc(sec.id)}">
        <h2 class="fx-group-heading">
          <span class="fx-group-left">${esc(sec.title)}</span>
          <span class="fx-class-chip">${sec.takes.length} looks</span>
        </h2>
        <details class="fx-looks-details">
          <summary>All ${sec.takes.length} looks in this round (newest first — tap to open)</summary>
          <ul class="fx-take-list">
${sec.takes.map(renderTakeCardHtml).join('\n')}
          </ul>
        </details>
      </section>`)
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <meta name="color-scheme" content="dark">
  <meta name="referrer" content="no-referrer">
  <title>${esc(title)} — Dead Star Remake Visual Effects</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;600;700&display=swap">
  <link rel="stylesheet" href="../../style.css">
  <style>${PAGE_CSS}</style>
</head>
<body>
  <div class="page">
    <header class="site-header">
      <a class="fx-back" href="../index.html">&larr; Back to Visual Effects map</a>
      <h1>${esc(title)}</h1>
      <p class="updated-line">${esc(subtitle)} &middot; <strong>${uniqueTakeCount}</strong> look${uniqueTakeCount === 1 ? '' : 's'} on this page &middot; Computed <strong>${esc(computed.display)}</strong></p>
      <p class="fx-clock-note">All look dates and times are in UTC (from each take's recorded file timestamp in the catalogue). Tap any effect's list to open every look ever made for it.</p>
      <nav class="jump-nav" aria-label="Page navigation">
        ${navLinks}
      </nav>
    </header>

    <main>
${mainList}
${extraHtml}
    </main>
  </div>
</body>
</html>
`;
}

function renderRequirementsPageHtml(ownerReqs, computed) {
  const statusBadgeCls = {
    kept: 'fx-badge-kept',
    broken: 'fx-badge-broken',
    partial: 'fx-badge-partial',
    not_known: '',
  };

  const navLinks = [
    '<a class="jump-link is-owner" href="#not-met-today">Not met today <span class="jump-count">' + ownerReqs.notMetCount + '</span></a>',
    ...ownerReqs.sections.map((s) => `<a class="jump-link" href="#${esc(s.id)}">${esc(s.title)} <span class="jump-count">${s.items.length}</span></a>`),
    `<a class="jump-link" href="#conflicts">Conflicts <span class="jump-count">${ownerReqs.conflicts.length}</span></a>`,
  ].join('\n        ');

  const notMetLis = ownerReqs.notMet
    .map((nm) => {
      const linkHtml = nm.itemNum
        ? `<a class="fx-notmet-link" href="#req-${nm.itemNum}">Item ${nm.itemNum}</a> &mdash; ${esc(nm.text.replace(/^Item\s+\d+:\s*/i, ''))}`
        : esc(nm.text);
      return `          <li class="fx-req-item"><span class="fx-req-num">#${nm.rank}</span> ${linkHtml}</li>`;
    })
    .join('\n');

  const sectionsHtml = ownerReqs.sections
    .map((sec) => {
      const itemsHtml = sec.items
        .map((it) => {
          const bCls = statusBadgeCls[it.statusKey] || '';
          const repLabel = `${it.repeatCount} time${it.repeatCount === 1 ? '' : 's'}`;
          const subsHtml = it.subBullets.length > 0
            ? `\n            <ul class="fx-req-sub">\n${it.subBullets.map((b) => `              <li>${esc(b)}</li>`).join('\n')}\n            </ul>`
            : '';
          return `          <li class="fx-req-item" id="req-${it.num}">
            <div class="fx-req-head-row">
              <span class="fx-req-num">#${it.num}</span>
              <span class="fx-req-summary">${esc(it.summary)}</span>
              <span class="fx-req-meta">${esc(it.earliestDate)} &middot; ${esc(repLabel)}</span>
              <span class="fx-badge ${bCls}">${esc(it.statusBadge)}</span>
            </div>
            <p class="fx-req-words">${esc(it.wordsText)}</p>${subsHtml}
            <p class="fx-req-status-line"><strong>Status today:</strong> ${esc(it.statusText)}</p>
          </li>`;
        })
        .join('\n');
      return `      <section class="fx-group" id="${esc(sec.id)}">
        <h2 class="fx-group-heading">
          <span class="fx-group-left">${esc(sec.title)}</span>
          <span class="fx-class-chip">${sec.items.length}</span>
        </h2>
        <ul class="fx-list">
${itemsHtml}
        </ul>
      </section>`;
    })
    .join('\n');

  const conflictsHtml = ownerReqs.conflicts
    .map((c) => `          <li class="fx-req-item">${esc(c)}</li>`)
    .join('\n');

  const couldNotReadHtml = ownerReqs.couldNotRead.length > 0
    ? `\n      <section class="fx-group" id="what-could-not-be-read">
        <h2 class="fx-group-heading"><span class="fx-group-left">What could not be read</span></h2>
        <ul class="fx-list">
${ownerReqs.couldNotRead.map((c) => `          <li class="fx-req-item">${esc(c)}</li>`).join('\n')}
        </ul>
      </section>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <meta name="color-scheme" content="dark">
  <meta name="referrer" content="no-referrer">
  <title>Everything You Said About Visual Effects — Dead Star Remake</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;600;700&display=swap">
  <link rel="stylesheet" href="../style.css">
  <style>${PAGE_CSS}</style>
</head>
<body>
  <div class="page">
    <header class="site-header">
      <a class="fx-back" href="index.html">&larr; Back to Visual Effects map</a>
      <h1>Everything you have said about visual effects</h1>
      <p class="updated-line"><strong>${ownerReqs.totalCount}</strong> requirements across <strong>${ownerReqs.daysCount}</strong> days${ownerReqs.dateSpan ? ` (${esc(ownerReqs.dateSpan)})` : ''} &middot; <strong>${ownerReqs.notMetCount}</strong> not met today &middot; Computed <strong>${esc(computed.display)}</strong></p>
      <p class="fx-clock-note">All times are UTC. Generated directly from the ledger's verbatim OWNER-REQUIREMENTS.md (swear words masked on this public page only; unmasked verbatim text lives in the ledger on your PC).</p>
      <section class="fx-summary" aria-label="Requirements overview">
        <p class="fx-summary-label">Overview</p>
${ownerReqs.introBullets.map((b) => `        <p>${esc(b)}</p>`).join('\n')}
      </section>
      <nav class="jump-nav" aria-label="Requirement sections">
        ${navLinks}
      </nav>
    </header>

    <main>
      <section class="fx-group" id="not-met-today">
        <h2 class="fx-group-heading">
          <span class="fx-group-left">Not met today (most repeated first)</span>
          <span class="fx-class-chip">${ownerReqs.notMetCount}</span>
        </h2>
        <ul class="fx-list">
${notMetLis}
        </ul>${ownerReqs.partMetNote ? `\n        <p class="fx-footnote">${esc(ownerReqs.partMetNote)}</p>` : ''}
      </section>

${sectionsHtml}

      <section class="fx-group" id="conflicts">
        <h2 class="fx-group-heading">
          <span class="fx-group-left">Conflicts (both kept above; the later one stands unless you say otherwise)</span>
          <span class="fx-class-chip">${ownerReqs.conflicts.length}</span>
        </h2>
        <ul class="fx-list">
${conflictsHtml}
        </ul>
      </section>${couldNotReadHtml}
    </main>
  </div>
</body>
</html>
`;
}

function renderIndexHtml(model) {
  const {
    computed,
    summaryLines,
    looksSummaryLines,
    ownerReqs,
    missingFilesReport,
    waiting,
    ships,
    nonShipSections,
    sharedLibraryCount,
    unmatchedNote,
  } = model;

  const waitingTotal = waiting.eitherOr.length + waiting.refinements.length + waiting.readyOnPages.length;

  const missingSectionHtml = missingFilesReport && (missingFilesReport.missingCount > 0 || (missingFilesReport.notRequiredCount || 0) > 0 || missingFilesReport.rebuiltWhole.length > 0)
    ? (() => {
        const nrItems = missingFilesReport.notRequiredItems || [];
        const rebuiltNote = missingFilesReport.rebuiltWhole.length > 0
          ? `<p class="fx-rules-intro"><strong>Already rebuilt, film-proven &amp; vaulted (${missingFilesReport.rebuiltWhole.length}):</strong> ${missingFilesReport.rebuiltWhole.map((r) => `${esc(r.pick)} ${esc(r.scope)} (${esc(r.take)}${r.knownFive ? ', known 5' : ''})`).join('; ')}.</p>`
          : '';
        const cardsHtml = missingFilesReport.items.length > 0
          ? `<ul class="fx-list">\n${missingFilesReport.items.map((m) => {
              const badgeCls = m.knownFive ? 'fx-badge-broken' : 'fx-badge-partial';
              const rebCls = m.exactRebuild === 'yes' ? 'fx-badge-kept' : 'fx-badge-partial';
              return `          <li class="fx-missing-card">
            <div class="fx-req-head-row">
              <span class="fx-req-num">${esc(m.pick)}</span>
              <span class="fx-req-summary">${esc(m.scope)}</span>
              <span class="fx-take">${esc(m.take)}</span>
              <span class="fx-badge ${badgeCls}">${esc(m.originLabel)}</span>
              <span class="fx-badge">${esc(m.queueLabel)}</span>
              <span class="fx-badge ${rebCls}">Exact rebuild: ${esc(m.exactRebuild)}</span>
            </div>
            <p class="fx-missing-meta"><strong>Missing file${m.missingFiles.length === 1 ? '' : 's'}:</strong> <span class="fx-code-inline">${esc(m.missingFiles.join(', '))}</span></p>
            <p class="fx-missing-meta"><strong>From what:</strong> ${esc(m.rebuildFrom)}</p>
          </li>`;
            }).join('\n')}\n        </ul>`
          : '';
        const notReqHtml = nrItems.length > 0
          ? `<p class="fx-rules-intro"><strong>Not required &mdash; rejected by you (${nrItems.length}, listed openly and not counted as a failure):</strong></p>
        <ul class="fx-list">\n${nrItems.map((m) => `          <li class="fx-missing-card">
            <div class="fx-req-head-row">
              <span class="fx-req-num">${esc(m.pick)}</span>
              <span class="fx-req-summary">${esc(m.scope)}</span>
              <span class="fx-take">${esc(m.take)}</span>
              <span class="fx-badge">Not required: rejected by you</span>
            </div>
            <p class="fx-missing-meta"><strong>Status:</strong> ${esc(m.notRequiredReason)}</p>
            <p class="fx-missing-meta"><strong>Missing file${m.missingFiles.length === 1 ? '' : 's'}:</strong> <span class="fx-code-inline">${esc(m.missingFiles.join(', '))}</span></p>
            <p class="fx-missing-meta"><strong>Detail:</strong> ${esc(m.rebuildFrom)}</p>
          </li>`).join('\n')}\n        </ul>`
          : '';
        const allUnrecovered = missingFilesReport.items.length > 0 && missingFilesReport.items.every((m) => m.exactRebuild === 'no');
        const sectionTitle = missingFilesReport.missingCount === 0
          ? nrItems.length > 0
            ? `Pick files guard: all required picks whole (${nrItems.length} not required)`
            : 'Pick files guard: all picks whole'
          : allUnrecovered
            ? 'Picked looks missing source files on disk (not recovered)'
            : 'Picked looks missing source files on disk (being rebuilt)';
        const introLine = missingFilesReport.missingCount === 0
          ? `0 required picks are missing files on disk (0 remaining from the 5 known picks).${nrItems.length > 0 ? ` ${nrItems.length} rejected look is listed openly below as not required.` : ''} Every required pick and open-choice side is whole on disk, catalogued, and backed up in the vault.`
          : `${missingFilesReport.missingCount} required picked ${missingFilesReport.missingCount === 1 ? 'look still has' : 'looks still have'} pruned source files missing on disk (${missingFilesReport.knownFiveRemainingCount} remaining from the 5 known picks + ${missingFilesReport.newlyFoundCount} newly found by the guard). Every surviving on-disk dependency of all other picked looks is catalogued and backed up in the vault. Ordered by game queue first.`;
        return `      <section class="timeline-section fx-missing-section" id="missing-files">
        <h2 class="section-heading">
          <span class="section-heading-title">${sectionTitle}</span>
          <span class="section-count">${missingFilesReport.missingCount}</span>
        </h2>
        <p class="fx-rules-intro">${introLine}</p>
        ${rebuiltNote}
        ${cardsHtml}
        ${notReqHtml}
      </section>\n\n`;
      })()
    : '';

  const legendHtml = LEGEND.map(
    (l) => `          <li class="fx-legend-item"><span class="fx-dot fx-dot-${esc(l.key)}" aria-hidden="true"></span><strong>${esc(l.label)}</strong> &mdash; ${esc(l.note)}</li>`,
  ).join('\n');

  const notMetMainHtml = (ownerReqs.notMet || [])
    .map((nm) => {
      const linkHtml = nm.itemNum
        ? `<a class="fx-notmet-link" href="requirements.html#req-${nm.itemNum}">Item ${nm.itemNum}</a>: ${esc(nm.text.replace(/^Item\s+\d+:\s*/i, ''))}`
        : esc(nm.text);
      return `          <li>${linkHtml}</li>`;
    })
    .join('\n');

  const eitherOrHtml = waiting.eitherOr
    .map((item) => {
      const sideLis = item.sides
        .map((s) => {
          const tag = s.inMain ? ' (in the game now)' : s.landsTonight ? ' (lands tonight)' : '';
          const tk = s.takeKey ? ` <span class="fx-take">${esc(s.takeKey)}</span>` : '';
          const w = s.words ? ` <span class="fx-quote">&ldquo;${esc(s.words)}&rdquo;</span>` : '';
          const fg = s.filesGuard
            ? ` <span class="${s.filesGuard.ok ? 'fx-files-ok' : s.filesGuard.status === 'missing-on-disk' ? 'fx-files-miss' : 'fx-files-warn'}">[Files: ${esc(s.filesGuard.shortText)}]</span>`
            : '';
          return `              <li><strong>${esc(s.label)}:</strong> ${esc(s.look)}${tk}${esc(tag)}${w}${fg}</li>`;
        })
        .join('\n');
      const extra = item.extraNote ? `\n            <p class="fx-card-sub">${esc(item.extraNote)}</p>` : '';
      return `          <li class="item-card fx-wait-card">
            <div class="fx-wait-title">${item.number}. ${esc(item.title)}</div>
            <p class="fx-wait-status">${esc(item.statusText)}</p>
            <ul class="fx-options">
${sideLis}
            </ul>
            <p class="fx-card-sub"><strong>In the game now:</strong> ${esc(item.inGameNow)}${item.tonightLook ? ` &middot; ${esc(item.tonightLook)} lands tonight` : ''}</p>${extra}
            <p class="fx-card-where"><strong>Where to pick:</strong> ${esc(item.hubPage)}</p>
          </li>`;
    })
    .join('\n');

  const refineHtml = waiting.refinements
    .map((item) => {
      const tk = item.takeKey ? ` <span class="fx-take">${esc(item.takeKey)}</span>` : '';
      const q = item.quote ? ` <span class="fx-quote">&ldquo;${esc(item.quote)}&rdquo;</span>` : '';
      return `          <li class="item-card fx-wait-card">
            <div class="fx-wait-title">${esc(item.title)} <span class="fx-look-inline">&mdash; ${esc(item.look)}</span>${tk}</div>
            <p class="fx-wait-status">${esc(item.statusText)}${q}</p>
            <p class="fx-card-sub"><strong>In the game now:</strong> ${esc(item.inGameNow)}</p>
            <p class="fx-card-where"><strong>Where to act:</strong> ${esc(item.hubPage)}</p>
          </li>`;
    })
    .join('\n');

  const readyOnPagesHtml = waiting.readyOnPages
    .map((item) => `          <li class="item-card fx-wait-card">
            <div class="fx-wait-title">${esc(item.title)}</div>
            <p class="fx-wait-status">${esc(item.statusText)}</p>
            <p class="fx-card-sub"><strong>In the game now:</strong> ${esc(item.inGameNow)}</p>
            <p class="fx-card-where"><strong>Where to pick:</strong> ${esc(item.hubPage)}</p>
          </li>`)
    .join('\n');

  const readyOffPagesHtml = waiting.readyOffPages
    .map((item) => `            <li><strong>${esc(item.title)}</strong> &mdash; ${esc(item.statusText)} (in the game now: ${esc(item.inGameNow)})</li>`)
    .join('\n');

  const shipsHtml = ships
    .map((ship, idx) => {
      const rowsHtml = ship.rows.map((r) => renderMapRowHtml(r, ship.page)).join('\n');
      return `      <article class="fx-group" id="ship-${esc(ship.slug)}" data-group="ship">
        <h3 class="fx-group-heading">
          <span class="fx-group-left">${idx + 1}. ${esc(ship.name)} <span class="fx-class-chip">${esc(ship.hullClass)}</span></span>
          <a class="fx-page-link" href="${esc(ship.page)}">All ${ship.uniqueLooks} looks &rarr;</a>
        </h3>
        <ul class="fx-list">
${rowsHtml}
        </ul>
      </article>`;
    })
    .join('\n');

  const nonShipHtml = nonShipSections
    .map((sec) => {
      const rowsHtml = sec.rows.map((r) => renderMapRowHtml(r, sec.page)).join('\n');
      const libraryExtra = sec.id === 'shared'
        ? `\n      <p class="fx-footnote">Plus <a class="fx-page-link" href="groups/shared-library.html">Shared Picture &amp; Flip-Book Library (${sharedLibraryCount} unassigned looks) &rarr;</a> (multi-effect flip-book styles, shared pictures and early lab trials, all accounted for with 7 facts each).</p>`
        : '';
      return `    <section class="timeline-section fx-group" id="sec-${esc(sec.id)}" data-group="other">
      <h2 class="section-heading">
        <span class="section-heading-title">${esc(sec.title)}</span>
        <a class="fx-page-link" href="${esc(sec.page)}">All ${sec.uniqueLooks} looks &rarr;</a>
      </h2>
      <ul class="fx-list">
${rowsHtml}
      </ul>${libraryExtra}
    </section>`;
    })
    .join('\n');

  const shipJumpLinks = ships
    .map((ship) => `        <a class="jump-link fx-ship-jump" href="#ship-${esc(ship.slug)}">${esc(ship.name)}</a>`)
    .join('\n');

  const unmatchedHtml = unmatchedNote
    ? `\n    <p class="fx-footnote">${esc(unmatchedNote)}</p>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <meta name="color-scheme" content="dark">
  <meta name="referrer" content="no-referrer">
  <title>Dead Star Remake — Visual Effects</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;600;700&display=swap">
  <link rel="stylesheet" href="../style.css">
  <style>${PAGE_CSS}</style>
</head>
<body>
  <div class="page">
    <nav class="tracker-links" aria-label="Where everything is">
      <a class="tracker-link" href="../">&larr; Timeline</a>
      <a class="tracker-link" href="../sound/">Sound</a>
      <a class="tracker-link is-current" href="./" aria-current="page">Effects</a>
      <a class="tracker-link" href="../ui/">UI &amp; HUD</a>
      <a class="tracker-link" href="../names/">Names</a>
      <a class="tracker-link" href="../models/">3D Models</a>
      <a class="tracker-link" href="../portraits/">Portraits</a>
    </nav>
    <header class="site-header">
      <h1>Dead Star Remake &mdash; Visual Effects</h1>
      <p class="updated-line">Computed <strong>${esc(computed.display)}</strong></p>
      <p class="fx-clock-note">All look dates and times on these pages are in UTC (from each take's recorded file timestamp in the catalogue). Tap any ship or effect to see every look ever made for it.</p>

      <section class="fx-summary" aria-label="Your picks summary">
        <p class="fx-summary-label">Where your 75 picks &amp; 10 open choices stand</p>
${summaryLines.map((line) => `        <p>${esc(line)}</p>`).join('\n')}
      </section>

      <section class="fx-req-banner" aria-label="Your requirements summary">
        <p>${ownerReqs.totalCount} things you have said about effects, on ${ownerReqs.daysCount} days: ${ownerReqs.notMetCount} are not met today</p>
        <a class="fx-page-link" href="requirements.html">Read all ${ownerReqs.totalCount} requirements &rarr;</a>
      </section>

      <section class="fx-summary fx-summary-looks" aria-label="All looks totals">
        <p class="fx-summary-label">Every look in the catalogue accounted for</p>
${looksSummaryLines.map((line) => `        <p>${esc(line)}</p>`).join('\n')}
      </section>

      <ul class="fx-legend" aria-label="Status legend">
${legendHtml}
      </ul>

      <nav class="jump-nav" aria-label="Sections">
        <a class="jump-link is-owner" href="#waiting-on-you">Waiting on you <span class="jump-count">${waitingTotal}</span></a>
        ${missingFilesReport && missingFilesReport.missingCount > 0 ? `<a class="jump-link" href="#missing-files">Missing files <span class="jump-count">${missingFilesReport.missingCount}</span></a>` : missingFilesReport && (missingFilesReport.notRequiredCount || 0) > 0 ? `<a class="jump-link" href="#missing-files">Files guard <span class="jump-count">${missingFilesReport.notRequiredCount} not req</span></a>` : ''}
        <a class="jump-link" href="#your-rules">Not met today <span class="jump-count">${ownerReqs.notMetCount}</span></a>
        <a class="jump-link" href="requirements.html">All ${ownerReqs.totalCount} requirements &rarr;</a>
        <a class="jump-link" href="#ships">15 Ships</a>
        <a class="jump-link" href="#sec-stations">Stations &amp; Outposts</a>
        <a class="jump-link" href="#sec-turrets">Turrets &amp; Defences</a>
        <a class="jump-link" href="#sec-ai-ships">Capital &amp; AI Ships</a>
        <a class="jump-link" href="#sec-shared">Shared Effects &amp; Kits</a>
      </nav>

      <section class="filter-bar" id="fx-filter-bar" aria-label="Filter effects">
        <div class="area-filters" role="group" aria-label="Filter by status">
          <button type="button" class="area-btn is-active" data-filter="all">All</button>
          <button type="button" class="area-btn" data-filter="waiting_owner">Waiting on you</button>
          <button type="button" class="area-btn" data-filter="on_its_way">On its way</button>
          <button type="button" class="area-btn" data-filter="rebuilding">Rebuilding</button>
          <button type="button" class="area-btn" data-filter="stopped">Stopped</button>
          <button type="button" class="area-btn" data-filter="in_game">In the game</button>
          <button type="button" class="area-btn" data-filter="no_looks">No new looks</button>
        </div>
        <div class="search-row">
          <label class="search-label" for="fx-search">Find</label>
          <input type="search" id="fx-search" class="search-input" placeholder="Ship, weapon, engine, ring…" autocomplete="off" spellcheck="false">
          <button type="button" id="fx-clear" class="clear-filters" hidden>Clear</button>
        </div>
        <p class="filter-status" id="fx-filter-status" hidden></p>
      </section>
    </header>

    <main>
${missingSectionHtml}      <section class="timeline-section fx-rules-section" id="your-rules">
        <h2 class="section-heading">
          <span class="section-heading-title">How every effects page must work (your rules) &mdash; Not met today</span>
          <a class="fx-page-link" href="requirements.html">All ${ownerReqs.totalCount} requirements (14 headings) &rarr;</a>
        </h2>
        <p class="fx-rules-intro">${ownerReqs.totalCount} things you have said about effects across ${ownerReqs.daysCount} days${ownerReqs.dateSpan ? ` (${esc(ownerReqs.dateSpan)})` : ''}. Below are all ${ownerReqs.notMetCount} requirements not met today, most repeated first; tap any item or the link above for the full dated list in your own words.</p>
        <ol class="fx-rules-list">
${notMetMainHtml}
        </ol>${ownerReqs.partMetNote ? `\n        <p class="fx-footnote">${esc(ownerReqs.partMetNote)}</p>` : ''}
      </section>

      <section class="timeline-section section-owner" id="waiting-on-you">
        <h2 class="section-heading">
          <span class="section-heading-title"><span class="section-dot" aria-hidden="true"></span>Waiting on you</span>
          <span class="section-count">${waitingTotal}</span>
        </h2>

        <h3 class="fx-wait-sub">Your 10 either-or choices (two picks from separate sessions — choose which one goes in)</h3>
        <ul class="card-list">
${eitherOrHtml}
        </ul>

        <h3 class="fx-wait-sub">Being refined or needing your call (${waiting.refinements.length})</h3>
        <ul class="card-list">
${refineHtml}
        </ul>

        <h3 class="fx-wait-sub">Ready looks on a pick page, no pick yet (${waiting.readyOnPages.length})</h3>
        <ul class="card-list">
${readyOnPagesHtml}
        </ul>

        <details class="fx-offpage-details">
          <summary>Also ready on disk, not on a pick page yet (${waiting.readyOffPages.length} original effects)</summary>
          <ul class="fx-offpage-list">
${readyOffPagesHtml}
          </ul>
        </details>
      </section>

      <section class="timeline-section" id="ships">
        <h2 class="section-heading">
          <span class="section-heading-title">By Ship (Game Order)</span>
          <span class="section-count">${ships.length}</span>
        </h2>
        <nav class="jump-nav fx-ship-jumps" aria-label="Jump to ship">
${shipJumpLinks}
        </nav>
        <div style="margin-top: 0.9rem;">
${shipsHtml}
        </div>
      </section>

${nonShipHtml}${unmatchedHtml}
    </main>
  </div>

  <script>
    (function () {
      const btns = Array.from(document.querySelectorAll('#fx-filter-bar .area-btn'));
      const input = document.getElementById('fx-search');
      const clearBtn = document.getElementById('fx-clear');
      const statusEl = document.getElementById('fx-filter-status');
      const rows = Array.from(document.querySelectorAll('.fx-row'));
      const groups = Array.from(document.querySelectorAll('.fx-group'));
      let activeStatus = 'all';

      function apply() {
        const q = (input.value || '').trim().toLowerCase();
        let shown = 0;
        for (const r of rows) {
          const stOk = activeStatus === 'all' || r.dataset.status === activeStatus;
          const qOk = !q || (r.dataset.search || '').includes(q);
          const vis = stOk && qOk;
          r.hidden = !vis;
          if (vis) shown++;
        }
        for (const g of groups) {
          const anyVis = g.querySelector('.fx-row:not([hidden])') !== null;
          g.hidden = !anyVis;
        }
        const filtering = activeStatus !== 'all' || q.length > 0;
        clearBtn.hidden = !filtering;
        statusEl.hidden = !filtering;
        if (filtering) {
          statusEl.textContent = 'Showing ' + shown + ' of ' + rows.length + ' effect lines.';
        }
      }

      for (const b of btns) {
        b.addEventListener('click', function () {
          activeStatus = b.dataset.filter || 'all';
          for (const x of btns) x.classList.toggle('is-active', x === b);
          apply();
        });
      }
      input.addEventListener('input', apply);
      clearBtn.addEventListener('click', function () {
        activeStatus = 'all';
        input.value = '';
        for (const x of btns) x.classList.toggle('is-active', x.dataset.filter === 'all');
        apply();
      });
    })();
  </script>
</body>
</html>
`;
}

function renderPlainTextReport(model) {
  const { computed, summaryLines, looksSummaryLines, ownerReqs, missingFilesReport, waiting, ships, nonShipSections, sharedLibraryCount, unmatchedNote } = model;
  const mark = {
    in_game: '[GREEN: In the game]',
    on_its_way: '[BLUE: On its way]',
    rebuilding: '[PURPLE: Rebuilding pictures]',
    waiting_owner: '[AMBER: Waiting on you]',
    stopped: '[RED: Stopped]',
    no_looks: '[GREY: No new looks yet]',
  };
  const out = [];
  out.push('DEAD STAR REMAKE — VISUAL EFFECTS');
  out.push(`Computed: ${computed.display}`);
  out.push('Clock: All look dates and times are in UTC (from each take\'s recorded file timestamp in the catalogue).');
  out.push('');
  out.push('WHERE YOUR 75 PICKS & 10 OPEN CHOICES STAND');
  for (const line of summaryLines) out.push(line);
  out.push(`${ownerReqs.totalCount} things you have said about effects, on ${ownerReqs.daysCount} days: ${ownerReqs.notMetCount} are not met today (full list: requirements.html)`);
  out.push('');
  out.push('EVERY LOOK IN THE CATALOGUE ACCOUNTED FOR');
  for (const line of looksSummaryLines) out.push(line);
  out.push('');
  out.push('LEGEND');
  for (const l of LEGEND) out.push(`- ${mark[l.key]} — ${l.note}`);
  out.push('');
  if (missingFilesReport && (missingFilesReport.missingCount > 0 || (missingFilesReport.notRequiredCount || 0) > 0 || missingFilesReport.rebuiltWhole.length > 0)) {
    out.push(`=== PICK FILES GUARD (${missingFilesReport.missingCount} REQUIRED MISSING, ${missingFilesReport.notRequiredCount || 0} NOT REQUIRED) ===`);
    if (missingFilesReport.rebuiltWhole.length > 0) {
      out.push(`Already rebuilt, film-proven & vaulted (${missingFilesReport.rebuiltWhole.length}): ${missingFilesReport.rebuiltWhole.map((r) => `${r.pick} ${r.scope} (${r.take})`).join('; ')}`);
    }
    for (const m of missingFilesReport.items) {
      out.push(`- ${m.pick} ${m.scope} [${m.take}] (${m.originLabel} | ${m.queueLabel}) — Exact rebuild: ${m.exactRebuild}`);
      out.push(`  Missing: ${m.missingFiles.join(', ')}`);
      out.push(`  From: ${m.rebuildFrom}`);
    }
    for (const m of missingFilesReport.notRequiredItems || []) {
      out.push(`- ${m.pick} ${m.scope} [${m.take}] — ${m.notRequiredReason}`);
      out.push(`  Missing: ${m.missingFiles.join(', ')}`);
    }
    out.push('');
  }
  out.push(`=== NOT MET TODAY — MOST REPEATED FIRST (${ownerReqs.notMetCount} of ${ownerReqs.totalCount} requirements -> requirements.html) ===`);
  for (const nm of ownerReqs.notMet || []) {
    out.push(`${nm.rank}. ${nm.text}`);
  }
  if (ownerReqs.partMetNote) out.push(ownerReqs.partMetNote);
  out.push('');
  const waitingTotal = waiting.eitherOr.length + waiting.refinements.length + waiting.readyOnPages.length;
  out.push(`=== WAITING ON YOU (${waitingTotal}) ===`);
  out.push('');
  out.push('Your 10 either-or choices (two picks from separate sessions — choose which one goes in):');
  for (const item of waiting.eitherOr) {
    out.push(`${item.number}. ${item.title} — ${item.statusText}`);
    for (const s of item.sides) {
      const tag = s.inMain ? ' [in the game now]' : s.landsTonight ? ' [lands tonight]' : '';
      const tk = s.takeKey ? ` [${s.takeKey}]` : '';
      const w = s.words ? ` — "${s.words}"` : '';
      out.push(`   - ${s.label}: ${s.look}${tk}${tag}${w}`);
    }
    out.push(`   In the game now: ${item.inGameNow}${item.tonightLook ? ` (${item.tonightLook} lands tonight)` : ''}`);
    if (item.extraNote) out.push(`   Note: ${item.extraNote}`);
    out.push(`   Where to pick: ${item.hubPage}`);
  }
  out.push('');
  out.push(`Being refined or needing your call (${waiting.refinements.length}):`);
  for (const item of waiting.refinements) {
    const tk = item.takeKey ? ` [${item.takeKey}]` : '';
    const q = item.quote ? ` — "${item.quote}"` : '';
    out.push(`- ${item.title} (${item.look}${tk}): ${item.statusText}${q}`);
    out.push(`  In the game now: ${item.inGameNow} | Where to act: ${item.hubPage}`);
  }
  out.push('');
  out.push(`Ready looks on a pick page, no pick yet (${waiting.readyOnPages.length}):`);
  for (const item of waiting.readyOnPages) {
    out.push(`- ${item.title}: ${item.statusText} | In the game now: ${item.inGameNow} | Where to pick: ${item.hubPage}`);
  }
  out.push('');
  out.push(`Also ready on disk, not on a pick page yet (${waiting.readyOffPages.length} original effects):`);
  for (const item of waiting.readyOffPages) {
    out.push(`- ${item.title}: ${item.statusText} (in the game now: ${item.inGameNow})`);
  }
  out.push('');
  out.push('=== BY SHIP (GAME ORDER) — MAP PAGE ===');
  ships.forEach((ship, idx) => {
    out.push('');
    out.push(`${idx + 1}. ${ship.name} (${ship.hullClass}) — [${ship.uniqueLooks} looks -> ${ship.page}]`);
    for (const r of ship.rows) {
      const tk = r.takeKeys.length ? ` [${r.takeKeys.join(', ')}]` : '';
      const q = r.quote ? ` "${r.quote}"` : '';
      const pg = r.hubPage ? ` (${r.hubPage})` : '';
      const lc = r.takes.length ? ` {${r.takes.length} look${r.takes.length === 1 ? '' : 's'}}` : '';
      const fg = r.filesGuard ? ` | Files: ${r.filesGuard.shortText}` : '';
      const tail = r.pendingText ? ` | ${r.pendingText}${q}${pg}` : (r.quote ? ` | Your note:${q}` : '');
      out.push(`  ${mark[r.statusKey]} ${r.label}${tk}${lc} — In game: ${r.inGameNow}${tail}${fg}`);
    }
  });
  for (const sec of nonShipSections) {
    out.push('');
    out.push(`=== ${sec.title.toUpperCase()} (${sec.rows.length} lines, ${sec.uniqueLooks} looks -> ${sec.page}) ===`);
    for (const r of sec.rows) {
      const tk = r.takeKeys.length ? ` [${r.takeKeys.join(', ')}]` : '';
      const q = r.quote ? ` "${r.quote}"` : '';
      const pg = r.hubPage ? ` (${r.hubPage})` : '';
      const lc = r.takes.length ? ` {${r.takes.length} look${r.takes.length === 1 ? '' : 's'}}` : '';
      const fg = r.filesGuard ? ` | Files: ${r.filesGuard.shortText}` : '';
      const tail = r.pendingText ? ` | ${r.pendingText}${q}${pg}` : (r.quote ? ` | Your note:${q}` : '');
      out.push(`  ${mark[r.statusKey]} ${r.label}${tk}${lc} — In game: ${r.inGameNow}${tail}${fg}`);
    }
    if (sec.id === 'shared') {
      out.push(`  Plus: Shared Picture & Flip-Book Library (${sharedLibraryCount} unassigned looks -> groups/shared-library.html)`);
    }
  }
  if (unmatchedNote) {
    out.push('');
    out.push(unmatchedNote);
  }

  // Sample of TWO FULL SHIPS with EVERY look & ALL 7 FACTS (Marksman + Vindicator — compact & rich!)
  const sampleShips = ships.filter((s) => s.slug === 'marksman' || s.slug === 'razor');
  out.push('');
  out.push('====================================================================');
  out.push('FULL LOOKS SAMPLE: TWO COMPLETE SHIP PAGES (EVERY LOOK, ALL 7 FACTS)');
  out.push('====================================================================');
  for (const ship of sampleShips) {
    out.push('');
    out.push(`--- SHIP PAGE SAMPLE: ${ship.name.toUpperCase()} (${ship.hullClass}) — ${ship.uniqueLooks} unique looks (${ship.page}) ---`);
    for (const r of ship.rows) {
      out.push('');
      out.push(`  * ${r.label} — In game: ${r.inGameNow}${r.pendingText ? ` | ${r.pendingText}` : ''} (${r.takes.length} looks)`);
      for (const t of r.takes) {
        out.push(`    - [${t.dateText}] ${t.name} (${t.takeKey}) — ${t.inGameText}`);
        out.push(`        1. Made: ${t.dateText}`);
        out.push(`        2. Maker: ${t.makerText}`);
        out.push(`        3. Standard: ${t.standardText}`);
        out.push(`        4. Your verdict: ${t.verdictText}`);
        out.push(`        5. Tech & game cost: ${t.techText}`);
        out.push(`        6. Files & second copy: ${t.filesText} | ${t.vaultText}`);
        out.push(`        7. In the game now: ${t.inGameText}`);
      }
    }
  }

  out.push('');
  out.push('--- LOOK COUNTS FOR ALL OTHER SHIP & GROUP PAGES ---');
  for (const ship of ships) {
    if (sampleShips.includes(ship)) continue;
    out.push(`  - ${ship.name} (${ship.hullClass}, ${ship.page}): ${ship.uniqueLooks} looks across ${ship.rows.length} effect lines`);
  }
  for (const sec of nonShipSections) {
    out.push(`  - ${sec.title} (${sec.page}): ${sec.uniqueLooks} looks across ${sec.rows.length} effect lines`);
  }
  out.push(`  - Shared Picture & Flip-Book Library (groups/shared-library.html): ${sharedLibraryCount} unassigned looks`);

  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const now = new Date();
  const computed = formatComputedTime(now);

  // 1. Read ledger & vault data (READ ONLY)
  const catalog = readJson(path.join(opts.ledgerDir, 'data', 'catalog.json'));
  const familiesJson = readJson(path.join(opts.ledgerDir, 'data', 'families.json'));
  const shotsPlanJson = readJson(path.join(opts.ledgerDir, 'data', 'shots-plan.json'));
  const pagesJson = safeReadJson(path.join(opts.ledgerDir, 'data', 'pages.json'));
  const ownerPicksMdPath = path.join(opts.ledgerDir, 'OWNER-PICKS.md');
  const ownerPicksMd = fs.existsSync(ownerPicksMdPath) ? fs.readFileSync(ownerPicksMdPath, 'utf8') : '';
  const ownerReqsMdPath = path.join(opts.ledgerDir, 'OWNER-REQUIREMENTS.md');
  const ownerReqsMd = fs.existsSync(ownerReqsMdPath) ? fs.readFileSync(ownerReqsMdPath, 'utf8') : '';
  const ownerReqs = parseOwnerRequirements(ownerReqsMd);
  const pickGuardRaw = safeReadJson(path.join(opts.ledgerDir, 'data', 'pick-guard.json'));
  const pickGuardLookup = buildPickGuardLookup(pickGuardRaw);
  const pickLogPath = path.join(opts.ledgerDir, 'data', 'pick-log.jsonl');
  const pickLogEvents = [];
  if (fs.existsSync(pickLogPath)) {
    for (const line of fs.readFileSync(pickLogPath, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t.startsWith('{')) continue;
      try { pickLogEvents.push(JSON.parse(t)); } catch { /* ignore malformed trailing line */ }
    }
  }
  const pickLogPublic = {
    totalEvents: pickLogEvents.length,
    latestAt: pickLogEvents.length ? pickLogEvents.map((e) => String(e.at || '')).sort().at(-1) : null,
    picksLogged: pickLogEvents.filter((e) => e.action === 'pick' || e.action === 'either-or').length,
    noneLogged: pickLogEvents.filter((e) => e.action === 'none').length,
    notesLogged: pickLogEvents.filter((e) => e.action === 'note').length,
  };

  const vaultManifest = safeReadJson(path.join(opts.vaultDir, 'VAULT-MANIFEST.json'));
  const vaultSet = vaultManifest && Array.isArray(vaultManifest.files)
    ? new Set(vaultManifest.files.map((f) => f.relDest))
    : null;

  const jugMetricsRaw = safeReadJson(path.join(opts.fxSuiteDir, 'helpers', 'jug-cannon-punch-1208', 'metrics.json'));
  const jugMetricsById = new Map(
    (Array.isArray(jugMetricsRaw) ? jugMetricsRaw : []).map((m) => [m.id, m]),
  );

  // 2. Read game repo state via git (READ ONLY)
  const mainState = inspectGameRef(opts.gameRepo, 'main');
  if (!mainState || mainState.ships.length !== 15) {
    throw new Error(`Could not read 15 ships from game repo main (got ${mainState?.ships?.length ?? 0})`);
  }
  const landingExists = Boolean(git(opts.gameRepo, ['rev-parse', '--verify', `${opts.landingRef}^{commit}`], true));
  const landingInMain = landingExists ? gitIsAncestor(opts.gameRepo, opts.landingRef, 'main') : false;
  const landingState = landingExists && !landingInMain ? inspectGameRef(opts.gameRepo, opts.landingRef) : null;

  const hubLookup = buildHubPageLookup(familiesJson, shotsPlanJson);
  const { picks, openChoices } = extractAllPicksAndChoices(catalog, mainState, landingState, landingInMain, opts.fxSuiteDir);

  // Cross-check counts against OWNER-PICKS.md
  const mdCountMatch = ownerPicksMd.match(/(\d+)\s+picks\b.*?;\s*(\d+)\s+open choices/);
  if (mdCountMatch) {
    const mdPicks = Number(mdCountMatch[1]);
    const mdOpen = Number(mdCountMatch[2]);
    if (picks.length !== mdPicks || openChoices.length !== mdOpen) {
      throw new Error(`Count mismatch against OWNER-PICKS.md: computed ${picks.length}/${openChoices.length} vs ${mdPicks}/${mdOpen}`);
    }
  }

  // 3. Enrich ALL 3,931 takes with all 7 facts
  const { enrichedById, stats: takeStats } = buildAllTakesEnriched(
    catalog,
    picks,
    mainState,
    landingState,
    landingInMain,
    vaultSet,
    jugMetricsById,
    pickGuardLookup,
  );
  const takesByEffect = new Map();
  for (const t of enrichedById.values()) {
    if (!takesByEffect.has(t.effect)) takesByEffect.set(t.effect, []);
    takesByEffect.get(t.effect).push(t);
  }

  // 4. Tally 75-pick buckets
  const counts = {
    totalPicks: picks.length,
    inGame: picks.filter((p) => p.bucket === 'in_game').length,
    landsTonight: picks.filter((p) => p.bucket === 'lands_tonight').length,
    batch2: picks.filter((p) => p.bucket === 'batch2').length,
    batch3: picks.filter((p) => p.bucket === 'batch3').length,
    refining: picks.filter((p) => p.bucket === 'refining').length,
    unassigned: picks.filter((p) => p.bucket === 'unassigned').length,
    stopped: picks.filter((p) => p.bucket === 'stopped').length,
    unknown: picks.filter((p) => p.bucket === 'unknown').length,
    openChoices: openChoices.length,
    openChoicesWithOneInGame: openChoices.filter((o) => o.anyInMain).length,
    openChoicesWithOneLandingTonight: openChoices.filter((o) => o.anyLandsTonight).length,
  };
  const bucketSum = counts.inGame + counts.landsTonight + counts.batch2 + counts.batch3 + counts.refining + counts.unassigned + counts.stopped + counts.unknown;
  if (bucketSum !== counts.totalPicks) {
    throw new Error(`Pick bucket sum mismatch: ${bucketSum} !== ${counts.totalPicks}`);
  }
  const onTheirWay = counts.landsTonight + counts.batch2 + counts.batch3;

  // 5. Build waiting-on-you + 15 ships + non-ship sections
  const waiting = buildWaitingOnOwner(picks, openChoices, catalog, hubLookup, mainState, pickGuardLookup);
  const waitingActionableCount = waiting.eitherOr.length + waiting.refinements.length + waiting.readyOnPages.length;

  const effectsById = new Map(catalog.effects.map((e) => [e.id, e]));
  const renderedPickIndices = new Set();
  const renderedChoiceIds = new Set();
  const accountedTakeIds = new Set();
  const unknownReasons = [];
  const ctx = {
    effectsById,
    picks,
    openChoices,
    hubLookup,
    mainState,
    takesByEffect,
    enrichedById,
    pickGuardLookup,
    renderedPickIndices,
    renderedChoiceIds,
    accountedTakeIds,
    unknownReasons,
  };

  const ships = mainState.ships.map((s) => {
    const slug = slugify(s.name);
    const defs = SHIP_LOADOUT_ROWS[s.key] || [];
    const rows = defs.map((d) => {
      const r = buildRow(d, ctx);
      r._rowDef = {
        effectId: d.effectId || null,
        markScope: d.markScope || null,
        pickScope: d.pickScope || null,
        setLookPrefix: d.setLookPrefix || null,
        shotShip: d.shotShip || null,
        takePrefixes: d.takePrefixes || null,
        takeExcludePrefixes: d.takeExcludePrefixes || null,
      };
      return r;
    });
    const uniqueLooks = new Set(rows.flatMap((r) => r.takes.map((t) => t.id))).size;
    return {
      type: s.type,
      slug,
      page: `ships/${slug}.html`,
      name: s.name,
      hullClass: s.hullClass,
      uniqueLooks,
      rows,
    };
  });

  const nonShipSections = NON_SHIP_SECTIONS.map((sec) => {
    const rows = sec.rows.map((d) => {
      const r = buildRow(d, ctx);
      r._rowDef = {
        effectId: d.effectId || null,
        markScope: d.markScope || null,
        pickScope: d.pickScope || null,
        setLookPrefix: d.setLookPrefix || null,
        shotShip: d.shotShip || null,
        takePrefixes: d.takePrefixes || null,
        takeExcludePrefixes: d.takeExcludePrefixes || null,
      };
      return r;
    });
    const uniqueLooks = new Set(rows.flatMap((r) => r.takes.map((t) => t.id))).size;
    return {
      id: sec.id,
      page: `groups/${sec.id}.html`,
      title: sec.title,
      uniqueLooks,
      rows,
    };
  });

  // Collect ALL remaining unassigned / unaccounted takes into Shared Picture & Flip-Book Library
  const remainingTakes = [...enrichedById.values()].filter((t) => !accountedTakeIds.has(t.id));
  for (const t of remainingTakes) accountedTakeIds.add(t.id);

  // Assert 100% coverage of all 75 picks, 10 open choices, AND all 3,931 takes!
  const missingPicks = picks
    .map((p, idx) => (renderedPickIndices.has(idx) ? null : `${idx}: ${p.scope} (${p.look})`))
    .filter(Boolean);
  const missingChoices = openChoices
    .filter((o) => !renderedChoiceIds.has(o.id))
    .map((o) => o.scope);
  if (missingPicks.length > 0 || missingChoices.length > 0) {
    throw new Error(`Unrendered owner items!\nMissing picks: ${missingPicks.join('; ')}\nMissing choices: ${missingChoices.join('; ')}`);
  }
  if (accountedTakeIds.size !== catalog.takes.length) {
    throw new Error(`Take coverage mismatch: ${accountedTakeIds.size} !== ${catalog.takes.length}`);
  }

  // Group remaining takes by round for groups/shared-library.html
  const remByRound = new Map();
  for (const t of remainingTakes) {
    const k = `${t.round} (${t.family})`;
    if (!remByRound.has(k)) remByRound.set(k, []);
    remByRound.get(k).push(t);
  }
  const sharedLibrarySections = [...remByRound.entries()]
    .map(([title, list]) => ({
      id: slugify(title),
      title,
      takes: sortTakesForDisplay(list),
    }))
    .sort((a, b) => (b.takes[0]?.sortMs || 0) - (a.takes[0]?.sortMs || 0));

  // 6. Top summary lines (picks + all-looks totals)
  const wayParts = [];
  if (counts.landsTonight > 0) wayParts.push(`${counts.landsTonight} land tonight`);
  if (counts.batch2 > 0) wayParts.push(`${counts.batch2} in looks batch 2`);
  if (counts.batch3 > 0) wayParts.push(`${counts.batch3} getting pictures rebuilt for looks batch 3`);
  const choiceProgress = [];
  if (counts.openChoicesWithOneInGame > 0) choiceProgress.push(`${counts.openChoicesWithOneInGame} already has one look in the game`);
  if (counts.openChoicesWithOneLandingTonight > 0) choiceProgress.push(`${counts.openChoicesWithOneLandingTonight} more have one look landing tonight`);

  const missingFilesReport = pickGuardLookup.loaded ? pickGuardLookup.missingReport(picks) : null;
  const guardSummaryLine = pickGuardLookup.loaded
    ? (() => {
        const g = pickGuardLookup.raw;
        const nrCnt = g.notRequiredCount || 0;
        const nrPart = nrCnt > 0 ? `, ${nrCnt} not required (rejected by you)` : '';
        if (g.ok) {
          return `${g.wholeCount} of ${g.picksChecked} whole${nrPart} (${g.numberedWholeCount}/${g.numberedPicksChecked} numbered picks, ${g.openChoiceLooksWholeCount}/${g.openChoiceLooksChecked} open-choice sides — all required picks have every file on disk with a second copy in the vault; 0 required picks missing files).`;
        }
        const mCnt = g.missingOnDiskCount;
        const allUnrec = Boolean(missingFilesReport && missingFilesReport.items.length > 0 && missingFilesReport.items.every((m) => m.exactRebuild === 'no'));
        const missPhrase = allUnrec
          ? `${mCnt} ${mCnt === 1 ? 'is' : 'are'} missing files and not recovered (never substituted)`
          : `${mCnt} ${mCnt === 1 ? 'is' : 'are'} missing files and ${mCnt === 1 ? 'is' : 'are'} being rebuilt`;
        const extraNeed = g.missingTakeCount + g.uncataloguedOrUnvaultedOnlyCount;
        return `${g.wholeCount} of ${g.picksChecked} whole${nrPart} (${g.numberedWholeCount}/${g.numberedPicksChecked} numbered picks, ${g.openChoiceLooksWholeCount}/${g.openChoiceLooksChecked} open-choice sides); ${missPhrase}${extraNeed > 0 ? ` (${extraNeed} more need catalogue/vault entries)` : ''}.`;
      })()
    : 'Files guard: not run yet (run the ledger health check).';

  const summaryLines = [
    `${counts.inGame} of your ${counts.totalPicks} picks are in the game right now.`,
    `${onTheirWay} of your ${counts.totalPicks} picks are on their way and need nothing from you (${wayParts.join(', ')}).`,
    `${waitingActionableCount} things wait for you: ${waiting.eitherOr.length} either-or choices (${choiceProgress.join('; ')}), ${waiting.refinements.length} picks waiting on your note or where they go, and ${waiting.readyOnPages.length} effects on pick pages with ready looks and no pick yet (${waiting.readyOffPages.length} more original effects have ready looks not on a pick page yet).`,
    `${counts.stopped} picks you stopped or rejected are held back until you ask for new looks.${counts.unknown > 0 ? ` ${counts.unknown} picks are not known yet.` : ''}`,
    guardSummaryLine,
  ];

  const pickedTakesCount = takeStats.byVerdict.picked + takeStats.byVerdict.picked_open;
  const looksSummaryLines = [
    `${takeStats.totalTakes.toLocaleString('en-US')} looks exist in the catalogue in all (${takeStats.vaultFull.toLocaleString('en-US')} have their second copy verified in the vault on a separate drive).`,
    `By maker: ${takeStats.byMaker.gemini.toLocaleString('en-US')} by Gemini, ${takeStats.byMaker.effectcraft_ae.toLocaleString('en-US')} by EffectCraft / After Effects generators, ${takeStats.byMaker.codex.toLocaleString('en-US')} by Codex, and ${takeStats.byMaker.not_recorded.toLocaleString('en-US')} maker not recorded.`,
    `By quality standard: ${takeStats.byStandard.highest_hybrid.toLocaleString('en-US')} meet the highest 7 Dec Hybrid standard (H1–H5), ${takeStats.byStandard.current_pre_dec6.toLocaleString('en-US')} meet the current pick-page standard (made before the 6 Dec review), ${(takeStats.byStandard.earlier_pilot + takeStats.byStandard.earlier_pre_dec6).toLocaleString('en-US')} are earlier rounds, and ${takeStats.byStandard.not_recorded.toLocaleString('en-US')} have standard not recorded.`,
    `Your verdicts on catalogued takes: ${pickedTakesCount} picked (${takeStats.byVerdict.picked} current picks, ${takeStats.byVerdict.picked_open} open-choice sides), ${takeStats.byVerdict.praised} praised, ${takeStats.byVerdict.maybe} maybe, ${takeStats.byVerdict.rejected} stopped/rejected, ${takeStats.byVerdict.earlier_pick} earlier picks replaced by your later picks. In the game: ${takeStats.inGameNow} catalogued takes live now${takeStats.landsTonight > 0 ? `, ${takeStats.landsTonight} landing tonight` : ''}.`,
  ];

  const unmatchedCount = (catalog.ownerMarks?.unmatched || []).length;
  const unmatchedNote = unmatchedCount > 0
    ? `Note: ${unmatchedCount} older ledger mark (station beams picture) is not linked to a single take in the catalogue yet; the Research Station shield tethers are already live in the game.`
    : null;

  const model = {
    schema: 'dead-star-effects-tracker-v3',
    computed,
    clockNote: 'All look dates and times are in UTC (from each take\'s recorded file timestamp in the catalogue).',
    counts: {
      picks: { ...counts, onTheirWay, waitingActionable: waitingActionableCount, readyOffPages: waiting.readyOffPages.length },
      looks: takeStats,
      pickGuard: pickGuardLookup.loaded
        ? {
            computedUtc: pickGuardLookup.raw.computedUtc,
            ok: pickGuardLookup.raw.ok,
            picksChecked: pickGuardLookup.raw.picksChecked,
            wholeCount: pickGuardLookup.raw.wholeCount,
            numberedWholeCount: pickGuardLookup.raw.numberedWholeCount,
            openChoiceLooksWholeCount: pickGuardLookup.raw.openChoiceLooksWholeCount,
            notRequiredCount: pickGuardLookup.raw.notRequiredCount || 0,
            notRequiredMissingOnDiskCount: pickGuardLookup.raw.notRequiredMissingOnDiskCount || 0,
            problemCount: pickGuardLookup.raw.problemCount,
            missingOnDiskCount: pickGuardLookup.raw.missingOnDiskCount,
            missingTakeCount: pickGuardLookup.raw.missingTakeCount,
            uncataloguedOrUnvaultedOnlyCount: pickGuardLookup.raw.uncataloguedOrUnvaultedOnlyCount,
            notRequired: (pickGuardLookup.raw.notRequired || []).map((nr) => ({
              pick: nr.pick,
              scope: nr.scope,
              take: nr.take,
              reason: sanitizePublicEvidence(nr.reason || ''),
              missing: sanitizePublicEvidence(nr.missing || ''),
            })),
          }
        : null,
      requirements: {
        totalCount: ownerReqs.totalCount,
        daysCount: ownerReqs.daysCount,
        notMetCount: ownerReqs.notMetCount,
        partMetCount: ownerReqs.partMetCount,
        droppedQuotes: ownerReqs.droppedQuotes.length,
      },
      hubPagesKnown: (pagesJson?.pages || []).length,
    },
    ownerReqs,
    missingFilesReport,
    summaryLines,
    looksSummaryLines,
    legend: LEGEND,
    waiting,
    ships,
    nonShipSections,
    sharedLibraryCount: remainingTakes.length,
    unmatchedNote,
    unknownReasons,
  };

  // Helper to strip private _* metadata fields from publicData so GitHub public hygiene stays strict
  function stripPrivateKeys(obj) {
    if (Array.isArray(obj)) return obj.map(stripPrivateKeys);
    if (obj && typeof obj === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(obj)) {
        if (k.startsWith('_')) continue;
        out[k] = stripPrivateKeys(v);
      }
      return out;
    }
    return obj;
  }

  // Optional full private JSON export for the owner's interactive Effects Ledger (same computation, two views!)
  if (opts.fullJsonOut) {
    const fullExport = {
      ...model,
      schema: 'dead-star-effects-tracker-full-v3',
      pickLog: pickLogPublic,
      sharedLibrarySections,
      picks,
      openChoices,
    };
    fs.mkdirSync(path.dirname(path.resolve(opts.fullJsonOut)), { recursive: true });
    fs.writeFileSync(opts.fullJsonOut, JSON.stringify(fullExport, null, 2) + '\n', 'utf8');
  }

  // Compact public data.json (strip full 3,931 take arrays, private _* keys, and full 111 requirement prose so index stays light)
  const publicData = {
    ...model,
    waiting: stripPrivateKeys(waiting),
    ownerReqs: {
      totalCount: ownerReqs.totalCount,
      daysCount: ownerReqs.daysCount,
      dateSpan: ownerReqs.dateSpan,
      notMetCount: ownerReqs.notMetCount,
      partMetCount: ownerReqs.partMetCount,
      notMet: ownerReqs.notMet,
      partMetNote: ownerReqs.partMetNote,
      page: 'requirements.html',
    },
    ships: ships.map((s) => ({
      ...s,
      rows: s.rows.map(({ takes, _rowDef, ...rest }) => ({ ...rest, looksCount: takes.length })),
    })),
    nonShipSections: nonShipSections.map((sec) => ({
      ...sec,
      rows: sec.rows.map(({ takes, _rowDef, ...rest }) => ({ ...rest, looksCount: takes.length })),
    })),
  };

  // 7. Generate all pages in memory & run strict public hygiene gate BEFORE writing
  const outputs = [];
  const dataJsonText = JSON.stringify(publicData, null, 2) + '\n';
  outputs.push({ rel: 'data.json', content: dataJsonText, isHtml: false });
  outputs.push({ rel: 'index.html', content: renderIndexHtml(model), isHtml: true });
  outputs.push({ rel: 'requirements.html', content: renderRequirementsPageHtml(ownerReqs, computed), isHtml: true });

  ships.forEach((ship, idx) => {
    const prev = idx > 0 ? { href: `${ships[idx - 1].slug}.html`, label: ships[idx - 1].name } : null;
    const next = idx + 1 < ships.length
      ? { href: `${ships[idx + 1].slug}.html`, label: ships[idx + 1].name }
      : { href: '../groups/stations.html', label: 'Stations & Outposts' };
    outputs.push({
      rel: ship.page,
      content: renderSubPageHtml({
        title: `${idx + 1}. ${ship.name} (${ship.hullClass})`,
        subtitle: `Every effect and every catalogued look for ${ship.name}`,
        computed,
        rows: ship.rows,
        prevLink: prev,
        nextLink: next,
      }),
      isHtml: true,
    });
  });

  nonShipSections.forEach((sec, idx) => {
    const prev = idx > 0
      ? { href: `${nonShipSections[idx - 1].id}.html`, label: nonShipSections[idx - 1].title }
      : { href: `../ships/${ships[ships.length - 1].slug}.html`, label: ships[ships.length - 1].name };
    const next = idx + 1 < nonShipSections.length
      ? { href: `${nonShipSections[idx + 1].id}.html`, label: nonShipSections[idx + 1].title }
      : { href: 'shared-library.html', label: 'Shared Picture & Flip-Book Library' };
    outputs.push({
      rel: sec.page,
      content: renderSubPageHtml({
        title: sec.title,
        subtitle: `Every effect and every catalogued look in ${sec.title}`,
        computed,
        rows: sec.rows,
        prevLink: prev,
        nextLink: next,
      }),
      isHtml: true,
    });
  });

  outputs.push({
    rel: 'groups/shared-library.html',
    content: renderSubPageHtml({
      title: 'Shared Picture & Flip-Book Library',
      subtitle: 'Multi-effect flip-book styles, shared picture options, stills and early lab trials (unassigned to one single ship)',
      computed,
      rows: [],
      prevLink: { href: 'shared.html', label: 'Shared Effects & Kits' },
      nextLink: null,
      extraSections: sharedLibrarySections,
    }),
    isHtml: true,
  });

  const plainText = renderPlainTextReport(model);

  const allErrors = [...checkPublicText('plain-text', plainText, false)];
  for (const o of outputs) {
    allErrors.push(...checkPublicText(o.rel, o.content, o.isHtml));
  }
  if (allErrors.length > 0) {
    throw new Error(`PUBLIC HYGIENE CHECK FAILED (${allErrors.length} issues):\n- ${allErrors.slice(0, 25).join('\n- ')}`);
  }

  // 8. Write all files under effects/ (unless --no-write-site was passed)
  if (!opts.noWriteSite) {
    fs.mkdirSync(path.join(opts.outDir, 'ships'), { recursive: true });
    fs.mkdirSync(path.join(opts.outDir, 'groups'), { recursive: true });
    for (const o of outputs) {
      fs.writeFileSync(path.join(opts.outDir, o.rel), publicWords(o.content), 'utf8');
    }
  }
  if (opts.plainOut) {
    fs.mkdirSync(path.dirname(path.resolve(opts.plainOut)), { recursive: true });
    fs.writeFileSync(opts.plainOut, plainText, 'utf8');
  }

  console.log(
    `effects-tracker: OK — wrote ${outputs.length} files | ` +
      `${counts.totalPicks} picks (${counts.inGame} in game, ${counts.landsTonight} tonight, ${counts.batch2} batch2, ${counts.batch3} batch3, ` +
      `${counts.refining} refining, ${counts.unassigned} unassigned, ${counts.stopped} stopped, ${counts.unknown} unknown) | ` +
      `${counts.openChoices} open choices | ${takeStats.totalTakes} looks accounted (100%) | ` +
      `missing facts: date=${takeStats.missingFacts.dateOrTime}, maker=${takeStats.missingFacts.maker}, ` +
      `std=${takeStats.missingFacts.standard}, tech=${takeStats.missingFacts.technique}, ` +
      `cost=${takeStats.missingFacts.inGameCost}, 60fps=${takeStats.missingFacts.budget60fps}, vault=${takeStats.missingFacts.vaultCopy}.`,
  );
}

main();
