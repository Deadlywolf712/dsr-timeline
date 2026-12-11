#!/usr/bin/env node
/**
 * Public Name Ledger Tracker generator for Dead Star Remake (GitHub Pages, 5th page: /names/).
 *
 * Strictly TEXT-ONLY public output: ZERO local PC paths, ZERO verbatim proprietary lore blocks.
 *
 * Reads (READ ONLY):
 *   - Dead Star Name Ledger: site/data.json + data/local-db/names/picks.json (if present)
 *   - Dead Star Remake git repo: short HEAD commit (read-only)
 *
 * Writes (inside dsr-timeline/names/ only):
 *   - names/data.json
 *   - names/index.html
 *
 * Usage:
 *   node tools/names-tracker.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TIMELINE_ROOT = path.resolve(__dirname, '..');

const DEFAULTS = {
  ledgerDir: 'C:/Users/Deadlywolf/Desktop/Dead Star Name Ledger',
  gameRepo: 'C:/Users/Deadlywolf/Desktop/Dead Star Remake',
  outDir: path.join(TIMELINE_ROOT, 'names'),
};

function safeReadJson(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function gitShortHead(repo) {
  try {
    return execFileSync('git', ['-C', repo, 'rev-parse', '--short=9', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }).trim();
  } catch {
    return 'unknown';
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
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

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/** Strip any local Windows drive or user-home paths before writing public output. */
function sanitizePublic(text) {
  return String(text || '')
    .replace(/[A-Za-z]:[\\/][^\s,;)]+/g, '(local path)')
    .replace(/~\/Desktop\/[^\s,;)]+/g, '(local path)');
}

function statusOf(pick) {
  if (!pick) return 'pending';
  if (pick.status === 'approved') return 'approved';
  if (pick.status === 'needs_thought') return 'needs_thought';
  return pick.replacement ? 'approved' : 'pending';
}

function statusLabel(st) {
  if (st === 'approved') return 'Approved';
  if (st === 'needs_thought') return 'Needs Thought';
  return 'Pending';
}

function riskLabel(r) {
  if (r === 'high') return 'High Risk';
  if (r === 'medium') return 'Medium Risk';
  return 'Low Risk';
}

function main() {
  const ledgerDataPath = path.join(DEFAULTS.ledgerDir, 'site', 'data.json');
  const ledger = safeReadJson(ledgerDataPath);
  if (!ledger || !Array.isArray(ledger.entries)) {
    throw new Error(`Name Ledger data not found at ${ledgerDataPath}. Build the Name Ledger first.`);
  }

  const picksDbPath = path.join(DEFAULTS.ledgerDir, 'data', 'local-db', 'names', 'picks.json');
  const picks = safeReadJson(picksDbPath, {}) || {};

  const now = new Date();
  const computed = formatComputedTime(now);
  const gameCommit = gitShortHead(DEFAULTS.gameRepo);

  // Build public text-only entries (using safe publicOriginal, zero local paths)
  const publicEntries = ledger.entries.map((e) => {
    const pk = picks[e.id] || null;
    const st = statusOf(pk);
    const replacement = pk?.replacement ? sanitizePublic(pk.replacement) : '';
    const note = pk?.note ? sanitizePublic(pk.note) : '';
    const topSuggestion = Array.isArray(e.suggestions) && e.suggestions.length ? sanitizePublic(e.suggestions[0]) : '';
    return {
      id: e.id,
      category: e.category,
      subGroup: sanitizePublic(e.subGroup),
      original: sanitizePublic(e.publicOriginal || e.original),
      risk: e.risk,
      riskLabel: riskLabel(e.risk),
      whereUi: sanitizePublic(e.whereUi || e.where),
      sourceFile: sanitizePublic(e.sourceFile || ''),
      status: st,
      statusLabel: statusLabel(st),
      replacement,
      topSuggestion,
      note,
    };
  });

  // Category summaries
  const categories = (ledger.categories || []).map((c) => {
    const items = publicEntries.filter((x) => x.category === c.id);
    const approved = items.filter((x) => x.status === 'approved').length;
    const needsThought = items.filter((x) => x.status === 'needs_thought').length;
    return {
      id: c.id,
      title: sanitizePublic(c.title),
      shortTitle: sanitizePublic(c.shortTitle),
      description: sanitizePublic(c.description),
      total: items.length,
      high: items.filter((x) => x.risk === 'high').length,
      medium: items.filter((x) => x.risk === 'medium').length,
      low: items.filter((x) => x.risk === 'low').length,
      approved,
      needsThought,
      pending: items.length - approved - needsThought,
    };
  });

  // Core Glossary summary
  const coreTerms = (ledger.coreTerms || []).map((ct) => {
    const pk = picks[ct.entryId] || null;
    const st = statusOf(pk);
    return {
      id: ct.id,
      label: sanitizePublic(ct.label),
      original: sanitizePublic(ct.original),
      entryId: ct.entryId,
      status: st,
      statusLabel: statusLabel(st),
      replacement: pk?.replacement ? sanitizePublic(pk.replacement) : '',
      topSuggestion: sanitizePublic(ct.suggestions?.[0] || ct.defaultHighlight || ''),
      referenceCount: ct.referenceCount || 0,
    };
  });

  const approvedCount = publicEntries.filter((x) => x.status === 'approved').length;
  const needsThoughtCount = publicEntries.filter((x) => x.status === 'needs_thought').length;
  const pendingCount = publicEntries.length - approvedCount - needsThoughtCount;
  const highEntries = publicEntries.filter((x) => x.risk === 'high');
  const highApproved = highEntries.filter((x) => x.status === 'approved').length;

  const counts = {
    total: publicEntries.length,
    high: highEntries.length,
    medium: publicEntries.filter((x) => x.risk === 'medium').length,
    low: publicEntries.filter((x) => x.risk === 'low').length,
    approved: approvedCount,
    needsThought: needsThoughtCount,
    pending: pendingCount,
    highApproved,
    highRemaining: highEntries.length - highApproved,
    categories: categories.length,
    coreTerms: coreTerms.length,
    coreTermsLocked: coreTerms.filter((c) => c.status === 'approved').length,
  };

  const publicData = {
    schema: 'dsr-names-public-v1',
    computedAt: computed.iso,
    computedDisplay: computed.display,
    gameCommit,
    counts,
    categories,
    coreTerms,
    entries: publicEntries,
  };

  fs.mkdirSync(DEFAULTS.outDir, { recursive: true });
  fs.writeFileSync(path.join(DEFAULTS.outDir, 'data.json'), JSON.stringify(publicData, null, 2) + '\n', 'utf8');

  const renderEntryRow = (e) => {
    const searchText = [
      e.original, e.replacement, e.topSuggestion, e.subGroup, e.riskLabel, e.statusLabel,
      e.whereUi, e.sourceFile, e.note,
    ].join(' ').toLowerCase();
    const renameHtml = e.status === 'approved' && e.replacement
      ? `<span class="nm-arrow">→ ${esc(e.replacement)}</span>`
      : (e.status === 'needs_thought' && e.replacement
        ? `<span class="nm-arrow nm-arrow-draft">→ ${esc(e.replacement)} (draft)</span>`
        : `<span class="nm-sugg">Lead idea: ${esc(e.topSuggestion)}</span>`);
    const noteHtml = e.note ? `<div class="nm-note"><strong>Note:</strong> &ldquo;${esc(e.note)}&rdquo;</div>` : '';
    return `          <li class="nm-row nm-st-${e.status}" data-risk="${e.risk}" data-status="${e.status}" data-search="${esc(searchText)}">
            <span class="nm-dot nm-dot-${e.status}" aria-hidden="true"></span>
            <div class="nm-row-body">
              <div class="nm-row-top">
                <span class="nm-orig">${esc(e.original)}</span>
                ${renameHtml}
                <span class="nm-chip nm-risk-${e.risk}">${esc(e.riskLabel)}</span>
                <span class="nm-chip">${esc(e.subGroup)}</span>
                <span class="nm-chip nm-chip-st-${e.status}">${esc(e.statusLabel)}</span>
              </div>
              <div class="nm-meta">
                <span><strong>Shown in:</strong> ${esc(e.whereUi)}</span>
                <span><strong>Source:</strong> <span class="nm-code">${esc(e.sourceFile)}</span></span>
              </div>
              ${noteHtml}
            </div>
          </li>`;
  };

  const approvedList = publicEntries.filter((x) => x.status === 'approved' && x.replacement);

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <meta name="color-scheme" content="dark">
  <meta name="referrer" content="no-referrer">
  <title>Dead Star Remake — Name Ledger</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;600;700&display=swap">
  <link rel="stylesheet" href="../style.css">
  <style>
    .nm-summary {
      margin: 0.65rem 0 0.85rem;
      padding: 0.85rem 0.95rem;
      border: 1px solid var(--border);
      border-left: 5px solid var(--accent-way);
      border-radius: 0.55rem;
      background: var(--surface);
    }
    .nm-summary-label {
      margin: 0 0 0.35rem;
      font-size: 0.76rem;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--text-muted);
    }
    .nm-summary p { margin: 0 0 0.36rem; font-size: 0.96rem; line-height: 1.46; color: var(--text); }
    .nm-summary p:last-child { margin-bottom: 0; }

    .nm-legend {
      margin: 0.75rem 0 0;
      padding: 0.7rem 0.85rem;
      border: 1px solid var(--border);
      border-radius: 0.5rem;
      background: var(--surface);
      list-style: none;
      display: flex;
      flex-wrap: wrap;
      gap: 0.45rem 1.1rem;
      font-size: 0.86rem;
      color: var(--text-secondary);
    }
    .nm-legend li { display: inline-flex; align-items: center; gap: 0.45rem; }
    .nm-dot { display: inline-block; width: 0.65rem; height: 0.65rem; border-radius: 50%; flex-shrink: 0; }
    .nm-dot-approved { background: var(--accent-main); }
    .nm-dot-needs_thought { background: var(--owner-accent); }
    .nm-dot-pending { border: 2px solid var(--text-muted); }

    .nm-list {
      list-style: none;
      margin: 0;
      padding: 0;
      border: 1px solid var(--border);
      border-radius: 0.5rem;
      background: var(--surface);
      overflow: hidden;
    }
    .nm-row {
      display: flex;
      align-items: flex-start;
      gap: 0.6rem;
      padding: 0.65rem 0.8rem;
      border-top: 1px solid var(--border);
      min-width: 0;
    }
    .nm-row:first-child { border-top: 0; }
    .nm-row .nm-dot { margin-top: 0.42rem; }
    .nm-row-body { min-width: 0; flex: 1; overflow-wrap: anywhere; }
    .nm-row-top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.35rem; font-size: 0.95rem; line-height: 1.38; }
    .nm-orig { font-weight: 700; color: var(--text); }
    .nm-arrow {
      font-weight: 700;
      color: var(--accent-main);
      padding: 0.08rem 0.45rem;
      border-radius: 0.35rem;
      border: 1px solid rgba(74, 222, 128, 0.35);
      background: rgba(74, 222, 128, 0.08);
    }
    .nm-arrow-draft {
      color: var(--owner-accent);
      border-color: rgba(251, 191, 36, 0.4);
      background: rgba(251, 191, 36, 0.09);
    }
    .nm-sugg { font-size: 0.84rem; color: var(--text-secondary); }
    .nm-chip {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 0.09rem 0.42rem;
      border-radius: 999px;
      border: 1px solid var(--border);
      color: var(--text-secondary);
      white-space: nowrap;
    }
    .nm-risk-high { color: var(--error-text); border-color: rgba(248, 113, 113, 0.45); background: rgba(248, 113, 113, 0.08); }
    .nm-risk-medium { color: var(--owner-accent); border-color: rgba(251, 191, 36, 0.42); background: rgba(251, 191, 36, 0.08); }
    .nm-risk-low { color: var(--text-muted); }
    .nm-chip-st-approved { color: var(--accent-main); border-color: rgba(74, 222, 128, 0.4); background: rgba(74, 222, 128, 0.08); }
    .nm-chip-st-needs_thought { color: var(--owner-accent); border-color: rgba(251, 191, 36, 0.42); background: rgba(251, 191, 36, 0.08); }
    .nm-chip-st-pending { color: var(--text-muted); }

    .nm-meta {
      margin-top: 0.25rem;
      display: flex;
      flex-wrap: wrap;
      gap: 0.2rem 0.9rem;
      font-size: 0.82rem;
      color: var(--text-muted);
    }
    .nm-code { font-family: var(--font-mono); font-size: 0.78rem; color: var(--accent-way); }
    .nm-note { margin-top: 0.26rem; font-size: 0.85rem; color: var(--owner-accent); }

    .nm-table-wrap {
      overflow-x: auto;
      border: 1px solid var(--border);
      border-radius: 0.5rem;
      background: var(--surface);
    }
    .nm-table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
    .nm-table th, .nm-table td { padding: 0.52rem 0.72rem; text-align: left; border-top: 1px solid var(--border); vertical-align: top; }
    .nm-table thead th { border-top: 0; font-size: 0.76rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); background: var(--bg); }
    .nm-num { font-family: var(--font-mono); font-weight: 700; text-align: right; white-space: nowrap; }
    .nm-row[hidden] { display: none; }
    .nm-foot { margin-top: 1.8rem; font-size: 0.84rem; color: var(--text-muted); line-height: 1.48; }
  </style>
</head>
<body>
  <div class="page">
    <nav class="tracker-links" aria-label="Where everything is">
      <a class="tracker-link" href="../">&larr; Timeline</a>
      <a class="tracker-link" href="../sound/">Sound</a>
      <a class="tracker-link" href="../effects/">Effects</a>
      <a class="tracker-link" href="../ui/">UI &amp; HUD</a>
      <a class="tracker-link is-current" href="./" aria-current="page">Names</a>
      <a class="tracker-link" href="../models/">3D Models</a>
      <a class="tracker-link" href="../portraits/">Portraits</a>
    </nav>

    <header class="site-header">
      <h1>Names: IP-safe rename ledger</h1>
      <p class="updated-line">Computed <strong>${esc(computed.display)}</strong> from the local Name Ledger and game commit <code>${esc(gameCommit)}</code>.</p>

      <section class="nm-summary" aria-label="Name ledger counts">
        <p class="nm-summary-label">Player-facing string audit (text-only public book)</p>
        <p><strong>${counts.total}</strong> player-facing UI names, labels, banners, medals, tips, and dialogue groups audited across <strong>${counts.categories}</strong> categories — internal code keys stay unchanged.</p>
        <p>Risk breakdown: <strong>${counts.high}</strong> High-Risk must-rename · <strong>${counts.medium}</strong> Medium-Risk paraphrase · <strong>${counts.low}</strong> Low-Risk optional/generic.</p>
        <p>Rename progress: <strong>${counts.approved}</strong> approved (${counts.highApproved}/${counts.high} high-risk) · <strong>${counts.needsThought}</strong> needs thought · <strong>${counts.pending}</strong> pending. Core Glossary locked: <strong>${counts.coreTermsLocked}/${counts.coreTerms}</strong>.</p>
      </section>

      <ul class="nm-legend" aria-label="Status legend">
        <li><span class="nm-dot nm-dot-approved" aria-hidden="true"></span><strong>Approved</strong> (${counts.approved})</li>
        <li><span class="nm-dot nm-dot-needs_thought" aria-hidden="true"></span><strong>Needs Thought</strong> (${counts.needsThought})</li>
        <li><span class="nm-dot nm-dot-pending" aria-hidden="true"></span><strong>Pending</strong> (${counts.pending})</li>
      </ul>

      <nav class="jump-nav" aria-label="Sections">
        <a class="jump-link is-owner" href="#core-glossary">Core Glossary <span class="jump-count">${counts.coreTermsLocked}/${counts.coreTerms}</span></a>
        <a class="jump-link" href="#category-summary">Category Tally <span class="jump-count">${counts.categories}</span></a>
        <a class="jump-link" href="#approved-renames">Approved Renames <span class="jump-count">${approvedList.length}</span></a>
${categories.map((c) => `        <a class="jump-link" href="#cat-${esc(c.id)}">${esc(c.shortTitle)} <span class="jump-count">${c.total}</span></a>`).join('\n')}
      </nav>

      <section class="filter-bar" aria-label="Filter name entries">
        <div class="area-filters" role="group" aria-label="Filter by risk or status">
          <button type="button" class="area-btn is-active" data-filter="all">All (${counts.total})</button>
          <button type="button" class="area-btn" data-filter="risk:high">High Risk (${counts.high})</button>
          <button type="button" class="area-btn" data-filter="risk:medium">Medium (${counts.medium})</button>
          <button type="button" class="area-btn" data-filter="risk:low">Low (${counts.low})</button>
          <button type="button" class="area-btn" data-filter="st:approved">Approved (${counts.approved})</button>
          <button type="button" class="area-btn" data-filter="st:needs_thought">Needs Thought (${counts.needsThought})</button>
          <button type="button" class="area-btn" data-filter="st:pending">Pending (${counts.pending})</button>
        </div>
        <div class="search-row">
          <label class="search-label" for="nm-search">Find</label>
          <input type="search" id="nm-search" class="search-input" placeholder="Original name, approved rename, ship, screen, source file…" autocomplete="off" spellcheck="false">
          <button type="button" id="nm-clear" class="clear-filters" hidden>Clear</button>
        </div>
        <p class="filter-status" id="nm-filter-status" hidden></p>
      </section>
    </header>

    <main>
      <section class="timeline-section section-owner" id="core-glossary">
        <h2 class="section-heading">
          <span class="section-heading-title"><span class="section-dot" aria-hidden="true"></span>Consistent Core Terms Glossary</span>
          <span class="section-count">${counts.coreTermsLocked} / ${counts.coreTerms} locked</span>
        </h2>
        <div class="nm-table-wrap">
          <table class="nm-table">
            <thead>
              <tr>
                <th>Core Term</th>
                <th>Current String</th>
                <th>Approved Rename / Lead Idea</th>
                <th>Status</th>
                <th class="nm-num">Refs</th>
              </tr>
            </thead>
            <tbody>
${coreTerms.map((ct) => `              <tr>
                <td><strong>${esc(ct.label)}</strong></td>
                <td>${esc(ct.original)}</td>
                <td>${ct.status === 'approved' && ct.replacement ? `<span class="nm-arrow">→ ${esc(ct.replacement)}</span>` : `<span class="nm-sugg">Lead idea: ${esc(ct.topSuggestion)}</span>`}</td>
                <td><span class="nm-chip nm-chip-st-${ct.status}">${esc(ct.statusLabel)}</span></td>
                <td class="nm-num">${ct.referenceCount}</td>
              </tr>`).join('\n')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="timeline-section" id="category-summary">
        <h2 class="section-heading">
          <span class="section-heading-title">Summary by Category</span>
          <span class="section-count">${counts.total}</span>
        </h2>
        <div class="nm-table-wrap">
          <table class="nm-table">
            <thead>
              <tr>
                <th>Category</th>
                <th class="nm-num">Total</th>
                <th class="nm-num">High</th>
                <th class="nm-num">Med</th>
                <th class="nm-num">Low</th>
                <th class="nm-num">Approved</th>
                <th class="nm-num">Pending</th>
              </tr>
            </thead>
            <tbody>
${categories.map((c) => `              <tr>
                <td><a href="#cat-${esc(c.id)}"><strong>${esc(c.title)}</strong></a></td>
                <td class="nm-num">${c.total}</td>
                <td class="nm-num">${c.high}</td>
                <td class="nm-num">${c.medium}</td>
                <td class="nm-num">${c.low}</td>
                <td class="nm-num">${c.approved}</td>
                <td class="nm-num">${c.pending}</td>
              </tr>`).join('\n')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="timeline-section" id="approved-renames">
        <h2 class="section-heading">
          <span class="section-heading-title">Approved Renames</span>
          <span class="section-count">${approvedList.length}</span>
        </h2>
${approvedList.length
    ? `        <div class="nm-table-wrap">
          <table class="nm-table">
            <thead>
              <tr>
                <th>Original</th>
                <th>Approved Replacement</th>
                <th>Category</th>
                <th>Risk</th>
              </tr>
            </thead>
            <tbody>
${approvedList.map((e) => `              <tr>
                <td><strong>${esc(e.original)}</strong></td>
                <td><span class="nm-arrow">→ ${esc(e.replacement)}</span></td>
                <td>${esc(e.subGroup)}</td>
                <td><span class="nm-chip nm-risk-${e.risk}">${esc(e.riskLabel)}</span></td>
              </tr>`).join('\n')}
            </tbody>
          </table>
        </div>`
    : `        <div class="nm-summary"><p>No renames approved yet. Open the interactive <strong>Name Ledger</strong> in Local Pick Studio to review suggestions (starting with <strong>Cannon Control → Data Center</strong>) and click Approve.</p></div>`}
      </section>

${categories.map((c) => {
    const items = publicEntries.filter((x) => x.category === c.id);
    return `      <section class="timeline-section" id="cat-${esc(c.id)}">
        <h2 class="section-heading">
          <span class="section-heading-title">${esc(c.title)}</span>
          <span class="section-count">${c.approved}/${c.total} approved</span>
        </h2>
        <ul class="nm-list">
${items.map(renderEntryRow).join('\n')}
        </ul>
      </section>`;
  }).join('\n\n')}
    </main>

    <p class="nm-foot">This public page is strictly text-only with zero local disk paths. Interactive 1-click suggestion picking, custom replacement entry, and JSON export live in the private Local Pick Studio Name Ledger.</p>
  </div>

  <script>
  (() => {
    const rows = [...document.querySelectorAll('.nm-row[data-risk]')];
    const btns = [...document.querySelectorAll('.area-btn[data-filter]')];
    const input = document.getElementById('nm-search');
    const clear = document.getElementById('nm-clear');
    const status = document.getElementById('nm-filter-status');
    let filter = 'all';

    function apply() {
      const q = input.value.trim().toLowerCase();
      const words = q ? q.split(/\\s+/) : [];
      clear.hidden = !q && filter === 'all';
      let shown = 0;
      for (const r of rows) {
        let okF = true;
        if (filter.startsWith('risk:')) okF = r.dataset.risk === filter.slice(5);
        else if (filter.startsWith('st:')) okF = r.dataset.status === filter.slice(3);
        const hay = r.dataset.search || '';
        const okQ = words.every((w) => hay.includes(w));
        const show = okF && okQ;
        r.hidden = !show;
        if (show) shown++;
      }
      if (filter === 'all' && !q) {
        status.hidden = true;
      } else {
        status.hidden = false;
        status.textContent = 'Showing ' + shown + ' of ' + rows.length + ' player-facing strings.';
      }
    }

    for (const b of btns) {
      b.addEventListener('click', () => {
        filter = b.dataset.filter;
        for (const x of btns) x.classList.toggle('is-active', x === b);
        apply();
      });
    }
    input.addEventListener('input', apply);
    clear.addEventListener('click', () => {
      filter = 'all';
      input.value = '';
      for (const x of btns) x.classList.toggle('is-active', x.dataset.filter === 'all');
      apply();
    });
  })();
  </script>
</body>
</html>
`;

  fs.writeFileSync(path.join(DEFAULTS.outDir, 'index.html'), html, 'utf8');
  console.log(
    `Names public tracker built cleanly:\n` +
    `  Total: ${counts.total} (High: ${counts.high}, Medium: ${counts.medium}, Low: ${counts.low})\n` +
    `  Status: ${counts.approved} approved, ${counts.needsThought} needs thought, ${counts.pending} pending\n` +
    `  Core Glossary: ${counts.coreTermsLocked}/${counts.coreTerms} locked\n` +
    `  Output: ${path.join(DEFAULTS.outDir, 'index.html')} & data.json`
  );
}

main();
