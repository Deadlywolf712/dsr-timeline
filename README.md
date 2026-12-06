# Dead Star Remake — Progress Timeline

One static progress page (`index.html`, `style.css`, `app.js`), one data file (`data/timeline.json`), and one command-line tool (`tools/log.mjs`) that updates, validates, commits, and pushes every change.

## Rule

**Never edit `data/timeline.json` by hand.** Always use `tools/log.mjs` so every update is validated, written atomically, recorded in the append-only change log, committed, and pushed.

## Lanes and Areas

Items in `data/timeline.json` belong to one of six lanes:

- `waiting-on-owner` — Waiting on you (open questions or picks for the owner)
- `on-its-way` — On its way (landing in flight)
- `building` — Being built
- `built` — Built, not landed
- `to-do` — To do (owed, nobody has started it yet)
- `follow-up` — Follow-ups

Each item may also carry an `area` and a `since` date (`YYYY-MM-DD`). Allowed areas:

`rules`, `physics`, `effects`, `graphics-and-speed`, `netcode`, `sound`, `interface`, `lessons`, `bots`, `tools-and-tests`, `hosting`, `decisions`

## Commands

Requires Node.js (no packages to install). Every command accepts `--no-push` to skip `git pull --rebase` and `git push`, and prints one summary line plus the page URL.

Exit codes:
- `0` — succeeded (and pushed, unless `--no-push` was given)
- `1` — refused (invalid input or invalid data file; nothing written)
- `2` — committed locally, but `git pull --rebase` or `git push` failed after one retry (the next run will push it)

### Record a landing in main (`landed`)

```bash
node tools/log.mjs landed \
  --at 2026-12-06T04:15:00Z \
  --from a8da2d2cf \
  --to b7c19e042 \
  --commits 14 \
  --title "Rules batch 1: AI escort squads and base defenders" \
  --detail "Twelve new pieces of game state reached main." \
  --proof "Playable match 4e12 passed." \
  --remove-item rules-batch-1
```

(`--remove-item` is optional and may be repeated if one landing finishes multiple items.)

### Create or update a work item (`set-item`)

```bash
node tools/log.mjs set-item \
  --id tip-double-chime \
  --lane on-its-way \
  --area sound \
  --since 2026-12-05 \
  --title "Game tip chime plays twice when two conditions change at once" \
  --state "Reviewed and merged to main-next." \
  --why "Waiting for the next playable match." \
  --detail "Matches the original, which plays the chime once per changed condition."
```

(`--detail`, `--area`, and `--since` are optional. When updating an existing item without them, its previous values are kept; pass `""` to clear them.)

### Import many items at once (`import`)

```bash
node tools/log.mjs import --file tools/import-2026-12-06.json
```

Applies all `set-item` entries from a JSON array (or `{ "note": "...", "items": [...] }`) in one validation pass, one commit, and one push. Any invalid entry refuses the whole file and reports which entry failed.

### Remove a work item (`remove-item`)

```bash
node tools/log.mjs remove-item \
  --id gate-scope-default \
  --reason "Owner decided to drop the loading speed-up."
```

### Add a change log note (`note`)

```bash
node tools/log.mjs note --text "Test server measurement finished; test lane is clear again."
```

### Set the "Right now" line (`now`)

```bash
node tools/log.mjs now --text "Rules batch 5 is on chunk 14 of 16 of its test run."
```

Replaces the single "Right now" line shown at the top of the page (stored as `now: { at, text }`, with `at` set to the current UTC time) and adds a `Now: ...` entry to the change log. The page shows how old the line is, redraws that every minute, and dims the line once it is older than 45 minutes; `check` then prints a WARN line (without failing). An open page re-reads the data file every minute, so nobody needs to reload.

### Validate the data file (`check`)

```bash
node tools/log.mjs check
```
