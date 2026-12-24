# Dead Star Remake — Progress Timeline

One static progress page (`index.html`, `style.css`, `app.js`), one data file (`data/timeline.json`), and one command-line tool (`tools/log.mjs`) that updates, validates, commits, and pushes every change.

## Rule

**Never edit `data/timeline.json` by hand.** Always use `tools/log.mjs` so every update is validated, written atomically, recorded in the append-only change log, committed, and pushed.

## Release checklist

The overview uses three ordinary work items, `release-goal-play`, `release-goal-playback` and `release-goal-proof`. Use `set-item` or `import` to keep the next open check in each state and supporting evidence in its detail. Move one to `built` when its whole check has passed on the candidate. A missing item stays unreported. The live build and latest merge come from the separate playtest and landing records.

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

`--remove-item` moves the full item into the landing. Repeat this flag for every completed item. The page keeps the notes searchable in **In Main** and excludes them from the active work count.

### Link completed items to earlier landings

Run `node tools/log.mjs link-landed --file completed.json` with the exact recorded commit and item IDs for each landing.

```json
[{ "to": "b7c19e042", "ids": ["rules-batch-1"] }]
```

Only link work after verifying which landing included it. The command checks every target and ID before writing. A history correction keeps the original landing and playtest times and adds no new closures to today’s count.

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

### Size a work item (`size-item`)

Items may carry a rough `size`: `small` (about an hour or two of work at our pace), `medium` (about half a day) or `large` (a day or more); no size = not sized yet (follow-ups count as small unless marked). `set-item` accepts `--size` too; `size-item` changes only the size and logs it:

```bash
node tools/log.mjs size-item --id triage-f12 --size small --why "One rule: drones read the last update's guard centre."
node tools/log.mjs size-item --file sizes.json   # [{ "id", "size", "why" }] or { "note", "items": [...] }: one commit
```

`check` prints a `SIZES:` line with the counts per lane. The page shows a size chip on each item, lets To do and Follow-ups be read by size (large first), and shows a progress strip under the "Right now" line: landings since 5 December, items closed and added today and yesterday (UTC, from the change log), and what is left by size.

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

### Record a verified private server build (`playtest`)

After the hosted browser joins, launches and confirms the build, record its exact landing ID and the UTC time the check finished.

```sh
node tools/log.mjs playtest --to 579e7a5fb --at 2026-12-13T00:15:30Z --proof "Chrome launched a ship and confirmed the expected build."
```

The server entry stays on that landing as Main moves forward. After a rollback, use the restored landing and the new verification time. Keep server addresses, local paths and private logs out of the public proof.

### Set the "Right now" line (`now`)

```bash
node tools/log.mjs now --text "Rules batch 5 is on chunk 14 of 16 of its test run."
```

Replaces the single "Right now" line shown at the top of the page (stored as `now: { at, text }`, with `at` set to the current UTC time) and adds a `Now: ...` entry to the change log. The page shows how old the line is, redraws that every minute, and dims the line once it is older than 90 minutes. At that point `check` prints a WARN line without failing. An open page re-reads the data file every minute, so nobody needs to reload.

### Validate the data file (`check`)

```bash
node tools/log.mjs check
```

## Sound: where every sound is (`sound/`)

`sound/index.html` and `sound/data.json` are generated; never edit them by hand. Regenerate with:

```bash
node tools/sound-tracker.mjs
```

It reads, and never changes, the Sound Ledger folder (pages, picks, the audio key of every original), the original game's sound list (titles and which ships use a sound), the sound studio's ship jobs (what is being built), and the game's `main` line through git (ship order and names, the picks wired into the game). Every status on the page is computed from those. The page holds no audio and no links to private pages. Folder flags: `--ledger`, `--catalog`, `--kit-output`, `--game-repo`, `--game-ref`.
