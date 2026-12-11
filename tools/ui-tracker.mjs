#!/usr/bin/env node
/**
 * Public UI Tracker generator for Dead Star Remake (GitHub Pages, 4th page: /ui/).
 *
 * Strictly TEXT-ONLY public output: ZERO raw images, ZERO proprietary art, ZERO local PC paths.
 *
 * Reads (READ ONLY):
 *   - Dead Star UI Ledger: site/data.json + data/local-db/ui/reviews.json (if present)
 *   - dsr-timeline: data/timeline.json
 *   - Dead Star Remake git repo: short HEAD commit (read-only)
 *
 * Writes (inside dsr-timeline/ui/ only):
 *   - ui/data.json
 *   - ui/index.html
 *
 * Usage:
 *   node tools/ui-tracker.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TIMELINE_ROOT = path.resolve(__dirname, '..');

const DEFAULTS = {
  ledgerDir: 'C:/Users/Deadlywolf/Desktop/Dead Star UI Ledger',
  gameRepo: 'C:/Users/Deadlywolf/Desktop/Dead Star Remake',
  outDir: path.join(TIMELINE_ROOT, 'ui'),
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

function reviewLabel(status) {
  if (status === 'approved') return 'Approved';
  if (status === 'needs_polish') return 'Needs Polish';
  if (status === 'redesign') return 'Redesign';
  return 'Unreviewed';
}

function main() {
  const ledgerDataPath = path.join(DEFAULTS.ledgerDir, 'site', 'data.json');
  const ledger = safeReadJson(ledgerDataPath);
  if (!ledger || !Array.isArray(ledger.items)) {
    throw new Error(`UI Ledger data not found at ${ledgerDataPath}. Build the UI Ledger first.`);
  }

  const reviewsDbPath = path.join(DEFAULTS.ledgerDir, 'data', 'local-db', 'ui', 'reviews.json');
  const reviews = safeReadJson(reviewsDbPath, {}) || {};
  const timeline = safeReadJson(path.join(TIMELINE_ROOT, 'data', 'timeline.json'), { items: [] });
  const timelineById = new Map((timeline.items || []).map((it) => [it.id, it]));

  const now = new Date();
  const computed = formatComputedTime(now);
  const gameCommit = gitShortHead(DEFAULTS.gameRepo);

  // Build public text-only item rows
  const publicItems = ledger.items.map((it) => {
    const rv = reviews[it.id] || {};
    const status = ['approved', 'needs_polish', 'redesign'].includes(rv.status) ? rv.status : 'unreviewed';
    const liveTimeline = (it.timelineItems || [])
      .map((t) => timelineById.get(t.id) || t)
      .filter(Boolean)
      .map((t) => ({
        id: t.id,
        lane: t.lane || '',
        title: sanitizePublic(t.title),
      }));
    return {
      id: it.id,
      section: it.section,
      category: it.category,
      title: sanitizePublic(it.title),
      buildStatus: sanitizePublic(it.buildStatus),
      description: sanitizePublic(it.description),
      sourceFiles: (it.sourceFiles || []).map((f) => sanitizePublic(f)),
      shotCount: Array.isArray(it.shots) ? it.shots.length : 0,
      hasOriginalRef: Array.isArray(it.origRefs) && it.origRefs.length > 0,
      reviewStatus: status,
      reviewLabel: reviewLabel(status),
      note: sanitizePublic(rv.note || ''),
      timelineItems: liveTimeline,
    };
  });

  // Summarize hardcoded assets by group (text-only: counts + source paths + review tally)
  const assetGroupsMap = new Map();
  for (const a of ledger.assets || []) {
    if (!assetGroupsMap.has(a.group)) {
      assetGroupsMap.set(a.group, {
        id: a.group,
        label: a.groupLabel.replace(/\s*\(\d+\)\s*$/, ''),
        kind: a.kind,
        count: 0,
        sources: new Set(),
        approved: 0,
        needsPolish: 0,
        redesign: 0,
      });
    }
    const g = assetGroupsMap.get(a.group);
    g.count++;
    const srcClean = sanitizePublic(String(a.sourcePath || '').split('→')[0].trim());
    if (srcClean) g.sources.add(srcClean);
    const rv = reviews[a.id]?.status;
    if (rv === 'approved') g.approved++;
    else if (rv === 'needs_polish') g.needsPolish++;
    else if (rv === 'redesign') g.redesign++;
  }
  const assetGroups = [...assetGroupsMap.values()].map((g) => ({
    id: g.id,
    label: g.label,
    kind: g.kind,
    count: g.count,
    sources: [...g.sources].slice(0, 6),
    approved: g.approved,
    needsPolish: g.needsPolish,
    redesign: g.redesign,
  }));

  // Public fonts list (text-only)
  const publicFonts = (ledger.fonts || []).map((f) => ({
    family: f.family,
    filename: f.filename,
    role: f.role,
    active: !!f.active,
    sourcePath: sanitizePublic(f.sourcePath),
  }));

  // Open UI timeline items (all area === 'interface' + linked items currently in timeline.json)
  const linkedIds = new Set();
  for (const it of publicItems) for (const t of it.timelineItems) linkedIds.add(t.id);
  const openTimeline = (timeline.items || [])
    .filter((it) => it.area === 'interface' || linkedIds.has(it.id))
    .map((it) => ({
      id: it.id,
      lane: it.lane,
      area: it.area || '',
      size: it.size || '',
      since: it.since || '',
      title: sanitizePublic(it.title),
      state: sanitizePublic(it.state),
      linkedScreens: publicItems.filter((p) => p.timelineItems.some((x) => x.id === it.id)).map((p) => p.title),
    }));

  const screens = publicItems.filter((x) => x.section === 'screens');
  const hudPieces = publicItems.filter((x) => x.section === 'hud');
  const counts = {
    screensAndMenus: screens.length,
    hudPieces: hudPieces.length,
    totalItems: publicItems.length,
    screenshotsTracked: publicItems.reduce((s, x) => s + x.shotCount, 0),
    hardcodedAssets: (ledger.assets || []).length,
    hardcodedAssetGroups: assetGroups.length,
    fonts: publicFonts.length,
    designTokens: ledger.counts?.designTokens ?? 0,
    originalRefScreens: ledger.counts?.originalScreens ?? 0,
    originalRefTextures: ledger.counts?.originalTextures ?? 0,
    approved: publicItems.filter((x) => x.reviewStatus === 'approved').length,
    needsPolish: publicItems.filter((x) => x.reviewStatus === 'needs_polish').length,
    redesign: publicItems.filter((x) => x.reviewStatus === 'redesign').length,
    unreviewed: publicItems.filter((x) => x.reviewStatus === 'unreviewed').length,
    openTimelineItems: openTimeline.length,
  };

  const publicData = {
    schema: 'dsr-ui-public-v1',
    computedAt: computed.iso,
    computedDisplay: computed.display,
    gameCommit,
    counts,
    items: publicItems,
    assetGroups,
    fonts: publicFonts,
    openTimeline,
  };

  fs.mkdirSync(DEFAULTS.outDir, { recursive: true });
  fs.writeFileSync(path.join(DEFAULTS.outDir, 'data.json'), JSON.stringify(publicData, null, 2) + '\n', 'utf8');

  const renderItemRow = (it) => {
    const tlLinks = it.timelineItems.length
      ? `<div class="ui-tl-row">Open timeline: ${it.timelineItems.map((t) => `<a class="ui-tl-pill" href="../" title="${esc(t.lane)}">[${esc(t.lane)}] ${esc(t.title)}</a>`).join(' ')}</div>`
      : '';
    const noteRow = it.note ? `<div class="ui-note"><strong>Your note:</strong> &ldquo;${esc(it.note)}&rdquo;</div>` : '';
    const searchText = [it.title, it.category, it.buildStatus, it.reviewLabel, it.description, ...it.sourceFiles, it.note, ...it.timelineItems.map((t) => `${t.id} ${t.title}`)].join(' ').toLowerCase();
    return `          <li class="ui-row ui-st-${it.reviewStatus}" data-status="${it.reviewStatus}" data-tl="${it.timelineItems.length ? '1' : '0'}" data-search="${esc(searchText)}">
            <span class="ui-dot ui-dot-${it.reviewStatus}" aria-hidden="true"></span>
            <div class="ui-row-body">
              <div class="ui-row-top">
                <span class="ui-name">${esc(it.title)}</span>
                <span class="ui-chip">${esc(it.category)}</span>
                <span class="ui-chip ui-chip-build">${esc(it.buildStatus)}</span>
                <span class="ui-chip ui-chip-rv-${it.reviewStatus}">${esc(it.reviewLabel)}</span>
              </div>
              <p class="ui-desc">${esc(it.description)}</p>
              <div class="ui-meta">
                <span><strong>Captures:</strong> ${it.shotCount} shot${it.shotCount === 1 ? '' : 's'}${it.hasOriginalRef ? ' · Original reference paired' : ''}</span>
                <span><strong>Source:</strong> <span class="ui-code">${esc(it.sourceFiles.join(', '))}</span></span>
              </div>
              ${noteRow}
              ${tlLinks}
            </div>
          </li>`;
  };

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <meta name="color-scheme" content="dark">
  <meta name="referrer" content="no-referrer">
  <title>Dead Star Remake — UI &amp; HUD</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;600;700&display=swap">
  <link rel="stylesheet" href="../style.css">
  <style>
    .ui-summary {
      margin: 0.65rem 0 0.85rem;
      padding: 0.85rem 0.95rem;
      border: 1px solid var(--border);
      border-left: 5px solid var(--accent-way);
      border-radius: 0.55rem;
      background: var(--surface);
    }
    .ui-summary-label {
      margin: 0 0 0.35rem;
      font-size: 0.76rem;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--text-muted);
    }
    .ui-summary p { margin: 0 0 0.36rem; font-size: 0.96rem; line-height: 1.46; color: var(--text); }
    .ui-summary p:last-child { margin-bottom: 0; }

    .ui-legend {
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
    .ui-legend li { display: inline-flex; align-items: center; gap: 0.45rem; }
    .ui-dot {
      display: inline-block;
      width: 0.65rem;
      height: 0.65rem;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .ui-dot-approved { background: var(--accent-main); }
    .ui-dot-needs_polish { background: var(--owner-accent); }
    .ui-dot-redesign { background: var(--error-border); }
    .ui-dot-unreviewed { border: 2px solid var(--text-muted); }

    .ui-list {
      list-style: none;
      margin: 0;
      padding: 0;
      border: 1px solid var(--border);
      border-radius: 0.5rem;
      background: var(--surface);
      overflow: hidden;
    }
    .ui-row {
      display: flex;
      align-items: flex-start;
      gap: 0.6rem;
      padding: 0.65rem 0.8rem;
      border-top: 1px solid var(--border);
      min-width: 0;
    }
    .ui-row:first-child { border-top: 0; }
    .ui-row .ui-dot { margin-top: 0.42rem; }
    .ui-row-body { min-width: 0; flex: 1; overflow-wrap: anywhere; }
    .ui-row-top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.35rem; font-size: 0.96rem; line-height: 1.35; }
    .ui-name { font-weight: 700; color: var(--text); }
    .ui-chip {
      display: inline-block;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 0.04rem 0.44rem;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface-raised);
      color: var(--text-secondary);
    }
    .ui-chip-build { color: var(--accent-way); }
    .ui-chip-rv-approved { border-color: var(--accent-main-border); background: var(--accent-main-bg); color: var(--accent-main); }
    .ui-chip-rv-needs_polish { border-color: var(--owner-border); background: var(--owner-bg); color: var(--owner-accent); }
    .ui-chip-rv-redesign { border-color: var(--error-border); background: var(--error-bg); color: var(--error-text); }
    .ui-desc { margin: 0.22rem 0 0.28rem; font-size: 0.88rem; color: var(--text-secondary); line-height: 1.42; }
    .ui-meta { display: flex; flex-direction: column; gap: 0.14rem; font-size: 0.82rem; color: var(--text-muted); }
    .ui-meta strong { color: var(--text-secondary); }
    .ui-code { font-family: var(--font-mono); font-size: 0.77rem; color: var(--text-secondary); }
    .ui-note { margin-top: 0.26rem; font-size: 0.86rem; color: var(--owner-text); }
    .ui-tl-row { margin-top: 0.32rem; font-size: 0.82rem; color: var(--text-secondary); display: flex; flex-wrap: wrap; gap: 0.3rem; align-items: center; }
    .ui-tl-pill {
      display: inline-block;
      padding: 0.08rem 0.45rem;
      border-radius: 0.35rem;
      border: 1px solid var(--border);
      background: var(--surface-raised);
      color: var(--accent-way);
      text-decoration: none;
      font-size: 0.78rem;
      font-weight: 600;
    }
    .ui-tl-pill:hover, .ui-tl-pill:focus-visible { border-color: var(--accent-way); text-decoration: underline; }
    .ui-table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 0.5rem; background: var(--surface); }
    .ui-table { width: 100%; border-collapse: collapse; font-size: 0.86rem; text-align: left; }
    .ui-table th, .ui-table td { padding: 0.52rem 0.7rem; border-top: 1px solid var(--border); vertical-align: top; }
    .ui-table thead th { border-top: 0; background: var(--surface-raised); font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); }
    .ui-num { font-family: var(--font-mono); font-weight: 700; text-align: right; white-space: nowrap; }
    .ui-row[hidden] { display: none; }
    .ui-foot { margin-top: 1.8rem; font-size: 0.84rem; color: var(--text-muted); line-height: 1.48; }
  </style>
</head>
<body>
  <div class="page">
    <nav class="tracker-links" aria-label="Where everything is">
      <a class="tracker-link" href="../">&larr; Timeline</a>
      <a class="tracker-link" href="../sound/">Sound</a>
      <a class="tracker-link" href="../effects/">Effects</a>
      <a class="tracker-link is-current" href="./" aria-current="page">UI &amp; HUD</a>
      <a class="tracker-link" href="../names/">Names</a>
      <a class="tracker-link" href="../models/">3D Models</a>
      <a class="tracker-link" href="../portraits/">Portraits</a>
    </nav>

    <header class="site-header">
      <h1>UI &amp; HUD: where every screen and piece stands</h1>
      <p class="updated-line">Computed <strong>${esc(computed.display)}</strong> from the local UI ledger and game commit <code>${esc(gameCommit)}</code>.</p>

      <section class="ui-summary" aria-label="UI counts summary">
        <p class="ui-summary-label">Complete UI &amp; HUD inventory (text-only public book)</p>
        <p><strong>${counts.screensAndMenus}</strong> screens &amp; menus and <strong>${counts.hudPieces}</strong> in-game HUD pieces tracked (${counts.screenshotsTracked} captured screenshots paired with ${counts.originalRefScreens} original screen references in the private Local Pick Studio).</p>
        <p><strong>${counts.hardcodedAssets}</strong> hardcoded UI assets extracted across ${counts.hardcodedAssetGroups} families (ship emblems, procedural HUD glyphs, scoreboard/medal icons, vector key hints, GPU HUD templates, in-world rings), plus <strong>${counts.fonts}</strong> bundled web fonts and <strong>${counts.designTokens}</strong> UI design tokens.</p>
        <p>Your visual review status: <strong>${counts.approved}</strong> approved · <strong>${counts.needsPolish}</strong> needs polish · <strong>${counts.redesign}</strong> redesign · <strong>${counts.unreviewed}</strong> unreviewed. Open UI timeline items: <strong>${counts.openTimelineItems}</strong>.</p>
      </section>

      <ul class="ui-legend" aria-label="Review status legend">
        <li><span class="ui-dot ui-dot-approved" aria-hidden="true"></span><strong>Approved</strong></li>
        <li><span class="ui-dot ui-dot-needs_polish" aria-hidden="true"></span><strong>Needs Polish</strong></li>
        <li><span class="ui-dot ui-dot-redesign" aria-hidden="true"></span><strong>Redesign</strong></li>
        <li><span class="ui-dot ui-dot-unreviewed" aria-hidden="true"></span><strong>Unreviewed</strong></li>
      </ul>

      <nav class="jump-nav" aria-label="Sections">
        <a class="jump-link is-owner" href="#open-timeline">Open UI Timeline <span class="jump-count">${counts.openTimelineItems}</span></a>
        <a class="jump-link" href="#screens-menus">Screens &amp; Menus <span class="jump-count">${counts.screensAndMenus}</span></a>
        <a class="jump-link" href="#hud-pieces">In-Game HUD Pieces <span class="jump-count">${counts.hudPieces}</span></a>
        <a class="jump-link" href="#hardcoded-assets">Hardcoded Assets <span class="jump-count">${counts.hardcodedAssets}</span></a>
        <a class="jump-link" href="#fonts-tokens">Fonts &amp; Tokens <span class="jump-count">${counts.fonts}</span></a>
      </nav>

      <section class="filter-bar" aria-label="Filter UI items">
        <div class="area-filters" role="group" aria-label="Filter by status">
          <button type="button" class="area-btn is-active" data-filter="all">All (${counts.totalItems})</button>
          <button type="button" class="area-btn" data-filter="timeline">Open Timeline</button>
          <button type="button" class="area-btn" data-filter="unreviewed">Unreviewed (${counts.unreviewed})</button>
          <button type="button" class="area-btn" data-filter="approved">Approved (${counts.approved})</button>
          <button type="button" class="area-btn" data-filter="needs_polish">Needs Polish (${counts.needsPolish})</button>
          <button type="button" class="area-btn" data-filter="redesign">Redesign (${counts.redesign})</button>
        </div>
        <div class="search-row">
          <label class="search-label" for="ui-search">Find</label>
          <input type="search" id="ui-search" class="search-input" placeholder="Screen, HUD piece, file name, timeline ID…" autocomplete="off" spellcheck="false">
          <button type="button" id="ui-clear" class="clear-filters" hidden>Clear</button>
        </div>
        <p class="filter-status" id="ui-filter-status" hidden></p>
      </section>
    </header>

    <main>
      <section class="timeline-section section-owner" id="open-timeline">
        <h2 class="section-heading">
          <span class="section-heading-title"><span class="section-dot" aria-hidden="true"></span>Open UI &amp; HUD Timeline Items</span>
          <span class="section-count">${openTimeline.length}</span>
        </h2>
        <ul class="ui-list">
${openTimeline.map((t) => `          <li class="ui-row">
            <div class="ui-row-body">
              <div class="ui-row-top">
                <span class="ui-name">${esc(t.title)}</span>
                <span class="ui-chip">${esc(t.lane)}</span>
                ${t.area ? `<span class="ui-chip">${esc(t.area)}</span>` : ''}
                ${t.size ? `<span class="ui-chip">${esc(t.size)}</span>` : ''}
                <span class="ui-code">${esc(t.id)}</span>
              </div>
              <p class="ui-desc">${esc(t.state)}</p>
              ${t.linkedScreens.length ? `<div class="ui-meta"><span><strong>Affects:</strong> ${esc(t.linkedScreens.join(', '))}</span></div>` : ''}
            </div>
          </li>`).join('\n')}
        </ul>
      </section>

      <section class="timeline-section" id="screens-menus">
        <h2 class="section-heading">
          <span class="section-heading-title">Screens &amp; Menus</span>
          <span class="section-count">${screens.length}</span>
        </h2>
        <ul class="ui-list">
${screens.map(renderItemRow).join('\n')}
        </ul>
      </section>

      <section class="timeline-section" id="hud-pieces">
        <h2 class="section-heading">
          <span class="section-heading-title">In-Game HUD Pieces</span>
          <span class="section-count">${hudPieces.length}</span>
        </h2>
        <ul class="ui-list">
${hudPieces.map(renderItemRow).join('\n')}
        </ul>
      </section>

      <section class="timeline-section" id="hardcoded-assets">
        <h2 class="section-heading">
          <span class="section-heading-title">Hardcoded UI Assets Inventory (Text Summary)</span>
          <span class="section-count">${counts.hardcodedAssets}</span>
        </h2>
        <div class="ui-table-wrap">
          <table class="ui-table">
            <thead>
              <tr>
                <th>Asset Family</th>
                <th>Format</th>
                <th class="ui-num">Count</th>
                <th>Source Files</th>
                <th>Reviewed</th>
              </tr>
            </thead>
            <tbody>
${assetGroups.map((g) => `              <tr>
                <td><strong>${esc(g.label)}</strong></td>
                <td>${esc(g.kind)}</td>
                <td class="ui-num">${g.count}</td>
                <td><span class="ui-code">${esc(g.sources.join(', '))}</span></td>
                <td>${g.approved + g.needsPolish + g.redesign > 0 ? `${g.approved} OK · ${g.needsPolish} Polish · ${g.redesign} Redo` : '—'}</td>
              </tr>`).join('\n')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="timeline-section" id="fonts-tokens">
        <h2 class="section-heading">
          <span class="section-heading-title">Bundled Web Fonts &amp; Design Tokens</span>
          <span class="section-count">${publicFonts.length} fonts · ${counts.designTokens} tokens</span>
        </h2>
        <div class="ui-table-wrap">
          <table class="ui-table">
            <thead>
              <tr>
                <th>Font Family</th>
                <th>Status</th>
                <th>Role</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
${publicFonts.map((f) => `              <tr>
                <td><strong>${esc(f.family)}</strong></td>
                <td>${f.active ? '<span class="ui-chip ui-chip-rv-approved">Active Theme</span>' : '<span class="ui-chip">Legacy Stand-In</span>'}</td>
                <td>${esc(f.role)}</td>
                <td><span class="ui-code">${esc(f.sourcePath)}</span></td>
              </tr>`).join('\n')}
            </tbody>
          </table>
        </div>
      </section>
    </main>

    <p class="ui-foot">This public page is strictly text-only (no raw game screenshots or proprietary textures are published). Visual review of all ${counts.screenshotsTracked} screenshots, ${counts.hardcodedAssets} hardcoded assets, and ${counts.originalRefTextures} original reference textures lives in the private Local Pick Studio UI Ledger.</p>
  </div>

  <script>
  (() => {
    const rows = [...document.querySelectorAll('.ui-row[data-status]')];
    const btns = [...document.querySelectorAll('.area-btn[data-filter]')];
    const input = document.getElementById('ui-search');
    const clear = document.getElementById('ui-clear');
    const status = document.getElementById('ui-filter-status');
    let filter = 'all';

    function apply() {
      const q = input.value.trim().toLowerCase();
      const words = q ? q.split(/\\s+/) : [];
      clear.hidden = !q && filter === 'all';
      let shown = 0;
      for (const r of rows) {
        const st = r.dataset.status;
        const tl = r.dataset.tl === '1';
        const okSt = filter === 'all' || (filter === 'timeline' ? tl : st === filter);
        const hay = r.dataset.search || '';
        const okQ = words.every((w) => hay.includes(w));
        const show = okSt && okQ;
        r.hidden = !show;
        if (show) shown++;
      }
      if (filter === 'all' && !q) {
        status.hidden = true;
      } else {
        status.hidden = false;
        status.textContent = 'Showing ' + shown + ' of ' + rows.length + ' UI screens and HUD pieces.';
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
    `UI public tracker built cleanly:\n` +
    `  Screens & Menus: ${counts.screensAndMenus} · HUD Pieces: ${counts.hudPieces} · Hardcoded Assets: ${counts.hardcodedAssets}\n` +
    `  Reviews: ${counts.approved} approved, ${counts.needsPolish} needs polish, ${counts.redesign} redesign, ${counts.unreviewed} unreviewed\n` +
    `  Open UI timeline items: ${counts.openTimelineItems}\n` +
    `  Output: ${path.join(DEFAULTS.outDir, 'index.html')} & data.json`
  );
}

main();
