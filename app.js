(function (root) {
  "use strict";

  var DATA_URL = "data/timeline.json";
  // An open tab re-reads the data file this often, and the "Right now" age is redrawn as often.
  var REFRESH_MS = 60 * 1000;
  // The "Right now" line is shown as stale once it is older than this.
  var NOW_STALE_MINUTES = 90;
  var MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // Rough sizes at our pace: the same three words as the tool.
  var SIZE_DEFS = [
    { id: "large", label: "Large", hint: "a day or more", pips: 3 },
    { id: "medium", label: "Medium", hint: "about half a day", pips: 2 },
    { id: "small", label: "Small", hint: "an hour or two", pips: 1 }
  ];
  var SIZE_NOTE =
    "Sizes are rough: small = an hour or two of work at our pace, medium = about half a day, large = a day or more.";
  // The progress strip counts landings from this day on.
  var PROGRESS_SINCE_ISO = "2026-12-05T00:00:00Z";
  var PROGRESS_SINCE_LABEL = "5 December";
  // The page's first fill (the already-known list put on the page at once) is not counted as added.
  var FIRST_FILL_END_ISO = "2026-12-06T04:10:00Z";
  var DAY_MS = 24 * 60 * 60 * 1000;
  var READ_BY_KEY = "dsr-timeline.read-by";

  var LANE_SECTIONS = [
    { lane: "waiting-on-owner", id: "waiting-on-you", title: "Waiting on you", className: "section-owner", isOwner: true },
    { lane: "on-its-way", id: "on-its-way", title: "On its way", className: "section-on-its-way" },
    { lane: "building", id: "building", title: "Being built", className: "section-building" },
    { lane: "built", id: "built", title: "Built, not landed", className: "section-built" },
    { lane: "to-do", id: "to-do", title: "To do", className: "section-to-do", sizeView: true, sizeNote: SIZE_NOTE },
    {
      lane: "follow-up",
      id: "follow-ups",
      title: "Follow-ups",
      className: "section-follow-up",
      sizeView: true,
      sizeNote: "Follow-ups are small unless marked, and none of them blocks a landing. " + SIZE_NOTE
    }
  ];

  var AREA_DEFS = [
    { id: "rules", label: "Rules" },
    { id: "physics", label: "Physics" },
    { id: "effects", label: "Effects" },
    { id: "graphics-and-speed", label: "Graphics & speed" },
    { id: "netcode", label: "Netcode" },
    { id: "sound", label: "Sound" },
    { id: "interface", label: "Interface" },
    { id: "lessons", label: "Lessons" },
    { id: "bots", label: "Bots" },
    { id: "tools-and-tests", label: "Tools & tests" },
    { id: "hosting", label: "Hosting" },
    { id: "decisions", label: "Decisions" }
  ];

  var AREA_LABELS = {};
  for (var aIdx = 0; aIdx < AREA_DEFS.length; aIdx++) {
    AREA_LABELS[AREA_DEFS[aIdx].id] = AREA_DEFS[aIdx].label;
  }
  AREA_LABELS.other = "Other";

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function parseDate(iso) {
    if (typeof iso !== "string") return null;
    var ms = Date.parse(iso);
    if (Number.isNaN(ms)) return null;
    return new Date(ms);
  }

  function formatUtc(iso) {
    var d = parseDate(iso);
    if (!d) return typeof iso === "string" ? iso : "unknown time";
    return (
      d.getUTCFullYear() + "-" +
      pad2(d.getUTCMonth() + 1) + "-" +
      pad2(d.getUTCDate()) + " " +
      pad2(d.getUTCHours()) + ":" +
      pad2(d.getUTCMinutes()) + " UTC"
    );
  }

  function formatLocal(iso) {
    var d = parseDate(iso);
    if (!d) return typeof iso === "string" ? iso : "unknown time";
    try {
      return new Intl.DateTimeFormat(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short"
      }).format(d);
    } catch (_err) {
      return d.toLocaleString();
    }
  }

  function formatNowStamp(atMs, nowMs) {
    var d = new Date(atMs);
    var n = new Date(nowMs);
    var hhmm = pad2(d.getUTCHours()) + ":" + pad2(d.getUTCMinutes()) + " UTC";
    var sameDay =
      d.getUTCFullYear() === n.getUTCFullYear() &&
      d.getUTCMonth() === n.getUTCMonth() &&
      d.getUTCDate() === n.getUTCDate();
    return sameDay ? hhmm : d.getUTCDate() + " " + MONTHS_SHORT[d.getUTCMonth()] + " " + hhmm;
  }

  function formatAgeWords(minutes) {
    if (minutes < 120) return minutes === 1 ? "1 minute" : minutes + " minutes";
    var hours = Math.floor(minutes / 60);
    if (hours < 48) return hours + " hours";
    return Math.floor(hours / 24) + " days";
  }

  // What the "Right now" banner shows for data.now at time nowMs; null when there is no line.
  function describeNow(nowEntry, nowMs) {
    if (!nowEntry || typeof nowEntry !== "object") return null;
    if (typeof nowEntry.text !== "string" || nowEntry.text.trim().length === 0) return null;
    var text = nowEntry.text.trim();
    var atMs = typeof nowEntry.at === "string" ? Date.parse(nowEntry.at) : NaN;
    if (Number.isNaN(atMs)) {
      return { text: text, at: null, ageLine: "", stale: false };
    }
    var ageMs = Math.max(0, nowMs - atMs);
    var minutes = Math.floor(ageMs / 60000);
    var stale = ageMs > NOW_STALE_MINUTES * 60000;
    var stamp = "as of " + formatNowStamp(atMs, nowMs);
    var ageLine;
    if (stale) {
      ageLine = stamp + " (this line is " + formatAgeWords(minutes) + " old)";
    } else if (minutes === 0) {
      ageLine = stamp + " (just now)";
    } else {
      ageLine = stamp + " (" + formatAgeWords(minutes) + " ago)";
    }
    return { text: text, at: nowEntry.at, ageLine: ageLine, stale: stale };
  }

  function formatCount(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function plural(n, one, many) {
    return formatCount(n) + " " + (n === 1 ? one : many);
  }

  function utcDayStart(ms) {
    var d = new Date(ms);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  function formatDayLabel(ms) {
    var d = new Date(ms);
    return d.getUTCDate() + " " + MONTHS_SHORT[d.getUTCMonth()];
  }

  // One UTC day of the change log. Closed = an item taken off the list by a landing or by
  // remove-item; added = a new item (an import counts its "N added", except the page's first fill).
  function countDay(logEntries, dayStartMs) {
    var res = { closed: 0, added: 0 };
    var firstFillEnd = Date.parse(FIRST_FILL_END_ISO);
    for (var i = 0; i < logEntries.length; i++) {
      var entry = logEntries[i];
      if (!entry || typeof entry.what !== "string") continue;
      var ms = Date.parse(entry.at);
      if (Number.isNaN(ms) || ms < dayStartMs || ms >= dayStartMs + DAY_MS) continue;
      var what = entry.what;
      if (what.indexOf("Removed item ") === 0) {
        res.closed++;
      } else if (what.indexOf("Landed ") === 0) {
        var removed = /\[removed ([^\]]*)\]\s*$/.exec(what);
        if (removed) {
          res.closed += removed[1].split(",").filter(function (s) {
            return s.trim().length > 0;
          }).length;
        }
      } else if (what.indexOf("Added item ") === 0) {
        res.added++;
      } else if (what.indexOf("Imported ") === 0 && ms >= firstFillEnd) {
        var imported = /\((\d+) added\b/.exec(what);
        if (imported) res.added += Number(imported[1]);
      }
    }
    return res;
  }

  function computeProgress(data, nowMs) {
    var sinceMs = Date.parse(PROGRESS_SINCE_ISO);
    var todayStart = utcDayStart(nowMs);
    var out = { landings: 0, commits: 0, landingsToday: 0, days: [], firstFillAdded: 0, firstLogMs: null };

    var landed = Array.isArray(data.landed) ? data.landed : [];
    for (var i = 0; i < landed.length; i++) {
      var ms = Date.parse(landed[i] && landed[i].at);
      if (Number.isNaN(ms) || ms < sinceMs) continue;
      out.landings++;
      if (typeof landed[i].commits === "number") out.commits += landed[i].commits;
      if (ms >= todayStart) out.landingsToday++;
    }

    var log = Array.isArray(data.log) ? data.log : [];
    var firstFillEnd = Date.parse(FIRST_FILL_END_ISO);
    for (var j = 0; j < log.length; j++) {
      var at = Date.parse(log[j] && log[j].at);
      if (Number.isNaN(at)) continue;
      if (out.firstLogMs === null || at < out.firstLogMs) out.firstLogMs = at;
      var what = log[j].what;
      if (at < firstFillEnd && typeof what === "string" && what.indexOf("Imported ") === 0) {
        var fill = /\((\d+) added\b/.exec(what);
        if (fill) out.firstFillAdded += Number(fill[1]);
      }
    }

    for (var back = 0; back < 2; back++) {
      var start = todayStart - back * DAY_MS;
      var counts = countDay(log, start);
      out.days.push({
        label: back === 0 ? "Today" : "Yesterday",
        start: start,
        recorded: out.firstLogMs !== null && out.firstLogMs < start + DAY_MS,
        partialFrom: out.firstLogMs !== null && out.firstLogMs > start && out.firstLogMs < start + DAY_MS ? out.firstLogMs : null,
        closed: counts.closed,
        added: counts.added
      });
    }

    var left = {
      todo: { total: 0, large: 0, medium: 0, small: 0, none: 0 },
      followUps: 0,
      followUpsBigger: 0,
      waiting: 0,
      onTheWay: { total: 0, built: 0, building: 0, onItsWay: 0 }
    };
    var items = Array.isArray(data.items) ? data.items : [];
    for (var k = 0; k < items.length; k++) {
      var item = items[k];
      if (!item) continue;
      if (item.lane === "to-do") {
        left.todo.total++;
        if (item.size === "large" || item.size === "medium" || item.size === "small") left.todo[item.size]++;
        else left.todo.none++;
      } else if (item.lane === "follow-up") {
        left.followUps++;
        if (item.size === "large" || item.size === "medium") left.followUpsBigger++;
      } else if (item.lane === "waiting-on-owner") {
        left.waiting++;
      } else if (item.lane === "built") {
        left.onTheWay.total++;
        left.onTheWay.built++;
      } else if (item.lane === "building") {
        left.onTheWay.total++;
        left.onTheWay.building++;
      } else if (item.lane === "on-its-way") {
        left.onTheWay.total++;
        left.onTheWay.onItsWay++;
      }
    }
    out.left = left;
    return out;
  }

  function normalizeArea(item) {
    if (item && typeof item.area === "string" && Object.prototype.hasOwnProperty.call(AREA_LABELS, item.area)) {
      return item.area;
    }
    return "other";
  }

  function areaLabel(areaId) {
    return Object.prototype.hasOwnProperty.call(AREA_LABELS, areaId) ? AREA_LABELS[areaId] : "Other";
  }

  function el(doc, tag, className, text) {
    var node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function renderVersions(doc, data) {
    var box = doc.getElementById("versions");
    if (!box) return;
    var check = data && data.playtest;
    var changes = data && Array.isArray(data.landed) ? sortLandedNewestFirst(data.landed) : [];
    var live = check && changes.find(function (e) { return e.to === check.to; });
    if (!live || !parseDate(check.at) || !check.proof) {
      clearNode(box);
      box.setAttribute("hidden", "");
      return;
    }
    function label(entry) {
      var match = /^Landing\s+\d+\b/i.exec(entry.title);
      return match ? match[0] : entry.to;
    }
    var main = changes[0];
    function datedLabel(text, at) {
      var value = el(doc, "strong", "", text);
      var day = el(doc, "time", "", formatUtc(at).slice(0, 10) + " UTC");
      day.setAttribute("datetime", at);
      day.setAttribute("title", formatLocal(at));
      value.appendChild(day);
      return value;
    }
    var build = /^Build\s+\d+\b/i.exec(check.proof);
    var summary = el(doc, "summary");
    summary.appendChild(el(doc, "span", "versions-live", "Live server"));
    summary.appendChild(datedLabel(build ? build[0] : label(live), check.at));
    summary.appendChild(el(doc, "span", "versions-main", "Main"));
    summary.appendChild(datedLabel(label(main), main.at));
    summary.appendChild(el(doc, "span", "versions-more", "Verification"));
    var proof = el(doc, "p", "", check.proof);
    var stamp = el(doc, "time", "", "Checked " + formatUtc(check.at));
    stamp.setAttribute("datetime", check.at);
    stamp.setAttribute("title", formatLocal(check.at));
    clearNode(box);
    box.appendChild(summary);
    box.appendChild(proof);
    box.appendChild(stamp);
    box.appendChild(el(doc, "code", "", live.to));
    box.removeAttribute("hidden");
  }

  function getNowBanner(doc) {
    var banner = doc.getElementById("now-banner");
    if (banner) return banner;
    // A cached older index.html has no slot for the banner: add one under "Last updated".
    var updatedEl = doc.getElementById("updated-line");
    if (!updatedEl || !updatedEl.parentNode) return null;
    banner = el(doc, "section", "now-banner");
    banner.id = "now-banner";
    banner.setAttribute("aria-label", "Right now");
    banner.setAttribute("hidden", "");
    updatedEl.parentNode.insertBefore(banner, updatedEl.nextSibling);
    return banner;
  }

  function renderNowBanner(doc, data, nowMs) {
    var banner = getNowBanner(doc);
    if (!banner) return;
    var info = describeNow(data && data.now, typeof nowMs === "number" ? nowMs : Date.now());
    clearNode(banner);
    if (!info) {
      banner.className = "now-banner";
      banner.setAttribute("hidden", "");
      return;
    }
    banner.className = info.stale ? "now-banner is-stale" : "now-banner";

    var heading = el(doc, "p", "now-heading");
    var pulse = el(doc, "span", "now-pulse");
    pulse.setAttribute("aria-hidden", "true");
    heading.appendChild(pulse);
    heading.appendChild(doc.createTextNode("Right now"));
    banner.appendChild(heading);

    banner.appendChild(el(doc, "p", "now-text", info.text));

    if (info.ageLine) {
      var ageP = el(doc, "p", "now-age");
      var timeEl = el(doc, "time", "", info.ageLine);
      timeEl.setAttribute("datetime", String(info.at));
      timeEl.setAttribute("title", formatLocal(info.at));
      ageP.appendChild(timeEl);
      banner.appendChild(ageP);
    }
    banner.removeAttribute("hidden");
  }

  // These three records are maintained by tools/log.mjs, so their text and evidence
  // have the same history as the work cards. A missing record never counts as a pass.
  var releaseGoals = [
    ["release-goal-play", "Rules and human crews"],
    ["release-goal-playback", "Smooth online play"],
    ["release-goal-proof", "Replay and release checks"]
  ];

  function renderReleasePlan(doc, data) {
    var box = doc.getElementById("release-checklist");
    if (!box) return;
    var rows = releaseGoals.map(function (spec) {
      var card = data && data.items.find(function (item) { return item.id === spec[0]; });
      return { id: spec[0], title: spec[1], card: card, done: !!card && card.lane === "built" };
    });
    var expanded = {};
    box.querySelectorAll("details[open]").forEach(function (row) { expanded[row.id] = true; });
    clearNode(box);
    if (!rows.some(function (row) { return row.card; })) {
      box.setAttribute("hidden", "");
      return;
    }
    box.removeAttribute("hidden");
    var head = el(doc, "div", "plan-heading");
    head.appendChild(el(doc, "h2", "", "Release checklist"));
    var count = rows.filter(function (row) { return !row.done; }).length;
    head.appendChild(el(doc, "span", "plan-count", count ? count + " open" : "Checks complete"));
    box.appendChild(head);

    rows.forEach(function (row) {
      var item = row.card;
      var details = el(doc, "details", "plan-row" + (row.done ? " verified" : ""));
      details.id = row.id;
      details.open = !!expanded[row.id];
      var summary = el(doc, "summary");
      var badge = el(doc, "span", "plan-state", row.done ? "Verified" : item ? "Open" : "Unreported");
      summary.appendChild(badge);
      var copy = el(doc, "span");
      copy.appendChild(el(doc, "strong", "", item ? item.title : row.title));
      copy.appendChild(el(doc, "span", "plan-task", item ? item.state : "Awaiting an update."));
      summary.appendChild(copy);
      details.appendChild(summary);
      if (item && item.detail) details.appendChild(el(doc, "p", "", item.detail));
      if (item && item.why) details.appendChild(el(doc, "p", "", item.why));
      box.appendChild(details);
    });
    var later = el(doc, "div", "plan-later");
    later.appendChild(el(doc, "strong", "", "Longer-term work"));
    later.appendChild(el(doc, "span", "", "Finish the models, visual effects, interface and sound selections. Use verified replays to check the Rust simulation and matched scenes to check the wgpu renderer."));
    box.appendChild(later);
  }

  function getProgressStrip(doc) {
    var strip = doc.getElementById("progress-strip");
    if (strip) return strip;
    // A cached older index.html has no slot for the strip: add one under the "Right now" banner.
    var anchor = getNowBanner(doc);
    if (!anchor || !anchor.parentNode) return null;
    strip = el(doc, "section", "progress-strip");
    strip.id = "progress-strip";
    strip.setAttribute("aria-label", "Progress");
    strip.setAttribute("hidden", "");
    anchor.parentNode.insertBefore(strip, anchor.nextSibling);
    return strip;
  }

  function buildJumpKey(doc, text, sectionId) {
    var a = el(doc, "a", "progress-key", text);
    a.setAttribute("href", "#" + sectionId);
    return a;
  }

  function renderProgressStrip(doc, data, nowMs) {
    var strip = getProgressStrip(doc);
    if (!strip) return;
    clearNode(strip);
    if (!data || !Array.isArray(data.landed) || !Array.isArray(data.items)) {
      strip.setAttribute("hidden", "");
      return;
    }
    var p = computeProgress(data, typeof nowMs === "number" ? nowMs : Date.now());

    // (a) Landings since the start date, and the commits they carried.
    var landedBlock = el(doc, "div", "progress-block");
    landedBlock.appendChild(el(doc, "p", "progress-label", "Landed in main since " + PROGRESS_SINCE_LABEL));
    var big = el(doc, "p", "progress-big");
    big.appendChild(el(doc, "strong", "", plural(p.landings, "landing", "landings")));
    big.appendChild(doc.createTextNode(" carrying " + plural(p.commits, "commit", "commits")));
    landedBlock.appendChild(big);
    if (p.landingsToday > 0) {
      landedBlock.appendChild(
        el(doc, "p", "progress-sub", formatCount(p.landingsToday) + " of them today (UTC)")
      );
    }
    strip.appendChild(landedBlock);

    // (b) Closed and added, today and yesterday (UTC days).
    var dayBlock = el(doc, "div", "progress-block");
    dayBlock.appendChild(el(doc, "p", "progress-label", "Items closed and added"));
    var dayList = el(doc, "ul", "progress-list");
    for (var d = 0; d < p.days.length; d++) {
      var day = p.days[d];
      var li = el(doc, "li");
      li.appendChild(el(doc, "span", "progress-day", day.label + " (" + formatDayLabel(day.start) + " UTC)"));
      if (!day.recorded) {
        var startText = p.firstLogMs !== null ? formatDayLabel(p.firstLogMs) : "later";
        li.appendChild(el(doc, "span", "progress-none", "not recorded: this page started on " + startText));
      } else {
        li.appendChild(el(doc, "strong", "progress-closed", plural(day.closed, "closed", "closed")));
        li.appendChild(doc.createTextNode(" \u00b7 "));
        li.appendChild(el(doc, "strong", "progress-added", plural(day.added, "added", "added")));
        if (day.partialFrom !== null) {
          var from = new Date(day.partialFrom);
          li.appendChild(
            el(doc, "span", "progress-none", " (from " + pad2(from.getUTCHours()) + ":" + pad2(from.getUTCMinutes()) + " UTC, when this page started)")
          );
        }
      }
      dayList.appendChild(li);
    }
    dayBlock.appendChild(dayList);
    var dayFoot = "Closed = taken off the list: finished in a landing, done, decided, or merged into another item.";
    if (p.firstFillAdded > 0) {
      dayFoot += " The " + formatCount(p.firstFillAdded) + " already-known items put on the page when it started are not counted as added.";
    }
    dayBlock.appendChild(el(doc, "p", "progress-foot", dayFoot));
    strip.appendChild(dayBlock);

    // (c) What is left.
    var left = p.left;
    var leftBlock = el(doc, "div", "progress-block");
    leftBlock.appendChild(el(doc, "p", "progress-label", "What is left"));
    var leftList = el(doc, "ul", "progress-list");

    var todoLi = el(doc, "li");
    todoLi.appendChild(buildJumpKey(doc, "To do " + formatCount(left.todo.total), "to-do"));
    var todoParts = [left.todo.large + " large", left.todo.medium + " medium", left.todo.small + " small"];
    if (left.todo.none > 0) todoParts.push(left.todo.none + " not sized yet");
    todoLi.appendChild(doc.createTextNode(todoParts.join(" \u00b7 ")));
    leftList.appendChild(todoLi);

    var fuLi = el(doc, "li");
    fuLi.appendChild(buildJumpKey(doc, "Follow-ups " + formatCount(left.followUps), "follow-ups"));
    var fuText = "small, never block";
    if (left.followUpsBigger > 0) fuText += " (" + left.followUpsBigger + " marked bigger)";
    fuLi.appendChild(doc.createTextNode(fuText));
    leftList.appendChild(fuLi);

    var waitLi = el(doc, "li");
    waitLi.appendChild(buildJumpKey(doc, "Waiting on you " + formatCount(left.waiting), "waiting-on-you"));
    waitLi.appendChild(doc.createTextNode("your decisions"));
    leftList.appendChild(waitLi);

    var wayLi = el(doc, "li");
    wayLi.appendChild(buildJumpKey(doc, "On the way to main " + formatCount(left.onTheWay.total), "built"));
    var wayParts = ["built " + left.onTheWay.built, "being built " + left.onTheWay.building];
    if (left.onTheWay.onItsWay > 0) wayParts.push("landing " + left.onTheWay.onItsWay);
    wayLi.appendChild(doc.createTextNode(wayParts.join(" \u00b7 ")));
    leftList.appendChild(wayLi);

    leftBlock.appendChild(leftList);
    leftBlock.appendChild(el(doc, "p", "progress-foot", SIZE_NOTE + " No finish date: the list still grows as new things are found."));
    strip.appendChild(leftBlock);

    strip.removeAttribute("hidden");
  }

  function sizeDef(sizeId) {
    for (var i = 0; i < SIZE_DEFS.length; i++) {
      if (SIZE_DEFS[i].id === sizeId) return SIZE_DEFS[i];
    }
    return null;
  }

  function buildSizeChip(doc, sizeId) {
    var def = sizeDef(sizeId);
    if (!def) return null;
    var chip = el(doc, "span", "size-chip size-" + def.id);
    chip.setAttribute("title", def.label + ": " + def.hint + " of work (rough)");
    var pips = el(doc, "span", "size-pips");
    pips.setAttribute("aria-hidden", "true");
    for (var p = 0; p < 3; p++) {
      pips.appendChild(el(doc, "span", p < def.pips ? "size-pip is-on" : "size-pip"));
    }
    chip.appendChild(pips);
    chip.appendChild(doc.createTextNode(def.id));
    return chip;
  }

  function readSavedReadBy() {
    try {
      var saved = root.localStorage ? root.localStorage.getItem(READ_BY_KEY) : null;
      return saved === "size" ? "size" : "area";
    } catch (_err) {
      return "area";
    }
  }

  function saveReadBy(value) {
    try {
      if (root.localStorage) root.localStorage.setItem(READ_BY_KEY, value);
    } catch (_err) {
      // private mode or storage off: the choice lasts until the page is reloaded
    }
  }

  function parseQueryWords(query) {
    if (typeof query !== "string") return [];
    return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  }

  function matchesWords(textParts, words) {
    if (words.length === 0) return true;
    var haystack = textParts.join(" ").toLowerCase();
    for (var i = 0; i < words.length; i++) {
      if (haystack.indexOf(words[i]) === -1) return false;
    }
    return true;
  }

  function itemMatchesFilter(item, areaFilter, words) {
    var itemArea = normalizeArea(item);
    if (areaFilter !== "all" && itemArea !== areaFilter) {
      return false;
    }
    if (words.length === 0) return true;
    return matchesWords(
      [
        item.title || "",
        item.state || "",
        item.why || "",
        item.detail || "",
        item.id || "",
        itemArea,
        areaLabel(itemArea),
        item.since || ""
      ],
      words
    );
  }

  function matchingWork(entry, areaFilter, words) {
    var work = Array.isArray(entry.completedItems) ? entry.completedItems : [];
    return work.filter(function (item) { return itemMatchesFilter(item, areaFilter, words); });
  }

  function landedMatchesFilter(entry, areaFilter, words) {
    if (areaFilter === "all" && words.length === 0) return true;
    if (matchingWork(entry, areaFilter, words).length) return true;
    if (areaFilter !== "all") return false;
    return matchesWords(
      [
        entry.title || "",
        entry.detail || "",
        entry.proof || "",
        entry.from || "",
        entry.to || "",
        entry.at || ""
      ],
      words
    );
  }

  function buildSectionHeading(doc, title, count) {
    var h2 = el(doc, "h2", "section-heading");
    var titleWrap = el(doc, "span", "section-heading-title");
    titleWrap.appendChild(el(doc, "span", "section-dot"));
    titleWrap.appendChild(doc.createTextNode(title));
    h2.appendChild(titleWrap);

    var countBadge = el(doc, "span", "section-count", String(count));
    countBadge.setAttribute("aria-label", count === 1 ? "1 item" : count + " items");
    h2.appendChild(countBadge);
    return h2;
  }

  function buildLabeledLine(doc, className, label, value) {
    var p = el(doc, "p", className);
    p.appendChild(el(doc, "span", "field-label", label + " "));
    p.appendChild(doc.createTextNode(String(value)));
    return p;
  }

  function sortLandedNewestFirst(landed) {
    return landed
      .map(function (entry, index) {
        var ms = Date.parse(entry && entry.at);
        return { entry: entry, index: index, ms: Number.isNaN(ms) ? -Infinity : ms };
      })
      .sort(function (a, b) {
        if (b.ms !== a.ms) return b.ms - a.ms;
        return b.index - a.index;
      })
      .map(function (wrap) {
        return wrap.entry;
      });
  }

  function buildLandedWork(doc, entry, areaFilter, words) {
    var filtered = areaFilter !== "all" || words.length > 0;
    var matches = matchingWork(entry, areaFilter, words);
    // A search can also find the landing itself by title or commit.
    var items = matches.length ? matches : entry.completedItems;
    if (!Array.isArray(items) || !items.length) return null;
    var details = el(doc, "details", "landed-work");
    var count = matches.length && filtered ? " matching " : " completed ";
    details.appendChild(el(doc, "summary", "", items.length + count + (items.length === 1 ? "item" : "items")));
    var opened = doc.__landingDetails || (doc.__landingDetails = Object.create(null));
    details.open = filtered ? matches.length > 0 : !!opened[entry.to];
    if (!filtered) details.addEventListener("toggle", function () { opened[entry.to] = details.open; });
    items.forEach(function (item) {
      var section = el(doc, "section");
      section.setAttribute("data-completed-id", item.id);
      section.appendChild(el(doc, "span", "item-area-tag", areaLabel(normalizeArea(item))));
      section.appendChild(el(doc, "h4", "", item.title));
      [item.state, item.why, item.detail].forEach(function (note) {
        if (note) section.appendChild(el(doc, "p", "", note));
      });
      details.appendChild(section);
    });
    return details;
  }

  function buildInMainSection(doc, landed, areaFilter, words) {
    var section = el(doc, "section", "timeline-section section-main");
    section.id = "in-main";
    var sorted = sortLandedNewestFirst(landed);
    var visible = sorted.filter(function (entry) {
      return landedMatchesFilter(entry, areaFilter, words);
    });

    section.appendChild(buildSectionHeading(doc, "In Main", visible.length));

    if (visible.length === 0) {
      section.appendChild(el(doc, "p", "empty-state", "nothing here"));
      return section;
    }

    var list = el(doc, "ol", "card-list");
    for (var i = 0; i < visible.length; i++) {
      var entry = visible[i];
      var li = el(doc, "li");
      var card = el(doc, "article", "landed-card");

      var meta = el(doc, "div", "landed-meta");
      var timeEl = el(doc, "time", "landed-time", formatLocal(entry.at));
      if (entry.at) {
        timeEl.setAttribute("datetime", String(entry.at));
        timeEl.setAttribute("title", formatUtc(entry.at));
      }
      meta.appendChild(timeEl);

      var commitsGroup = el(doc, "div", "landed-commits-group");
      var commitLabel = entry.commits === 1 ? "1 commit" : String(entry.commits) + " commits";
      commitsGroup.appendChild(el(doc, "span", "commit-count", commitLabel));
      commitsGroup.appendChild(el(doc, "code", "commit-range", String(entry.from) + " \u2192 " + String(entry.to)));
      meta.appendChild(commitsGroup);
      card.appendChild(meta);

      card.appendChild(el(doc, "h3", "landed-title", entry.title));
      card.appendChild(el(doc, "p", "landed-detail", entry.detail));
      card.appendChild(buildLabeledLine(doc, "landed-proof", "Proof:", entry.proof));
      var work = buildLandedWork(doc, entry, areaFilter, words);
      if (work) card.appendChild(work);

      li.appendChild(card);
      list.appendChild(li);
    }

    section.appendChild(list);
    return section;
  }

  function buildItemCard(doc, item, opts) {
    var hasDetail = typeof item.detail === "string" && item.detail.trim().length > 0;
    var card = el(doc, "article", hasDetail ? "item-card has-detail" : "item-card");
    if (item.id) card.setAttribute("data-item-id", String(item.id));
    card.setAttribute("data-area", normalizeArea(item));

    var header = el(doc, "div", "item-header");
    var titleBlock = el(doc, "div", "item-title-block");
    titleBlock.appendChild(el(doc, "h4", "item-title", item.title));
    var sizeChip = buildSizeChip(doc, item.size);
    var showArea = Boolean(opts && opts.showArea);
    var hasSince = typeof item.since === "string" && item.since.trim().length > 0;
    if (sizeChip || showArea || hasSince) {
      var tags = el(doc, "div", "item-tags");
      if (sizeChip) tags.appendChild(sizeChip);
      if (showArea) tags.appendChild(el(doc, "span", "item-area-tag", areaLabel(normalizeArea(item))));
      if (hasSince) tags.appendChild(el(doc, "span", "item-since", "since " + item.since.trim()));
      titleBlock.appendChild(tags);
    }
    header.appendChild(titleBlock);

    var toggleBtn = null;
    if (hasDetail) {
      toggleBtn = el(doc, "button", "detail-toggle", "Detail");
      toggleBtn.setAttribute("type", "button");
      toggleBtn.setAttribute("aria-expanded", "false");
      header.appendChild(toggleBtn);
    }
    card.appendChild(header);

    card.appendChild(buildLabeledLine(doc, "item-line", "State:", item.state));
    card.appendChild(buildLabeledLine(doc, "item-line", "Why it waits:", item.why));

    if (hasDetail) {
      var detailPanel = el(doc, "div", "item-detail", item.detail);
      card.appendChild(detailPanel);

      var openItems = doc.__timelineOpenItems || (doc.__timelineOpenItems = {});
      var setExpanded = function (open) {
        if (item.id) openItems[item.id] = open;
        if (open) {
          card.classList.add("is-open");
          toggleBtn.setAttribute("aria-expanded", "true");
          toggleBtn.textContent = "Hide detail";
        } else {
          card.classList.remove("is-open");
          toggleBtn.setAttribute("aria-expanded", "false");
          toggleBtn.textContent = "Detail";
        }
      };

      toggleBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        setExpanded(!card.classList.contains("is-open"));
      });

      card.addEventListener("click", function () {
        var selection = root.getSelection ? String(root.getSelection()) : "";
        if (selection.length > 0) return;
        setExpanded(!card.classList.contains("is-open"));
      });

      // Keep a card open across re-renders (filters, and the page's own refresh every minute).
      if (item.id && openItems[item.id]) setExpanded(true);
    }

    return card;
  }

  function groupItemsByArea(items) {
    var buckets = {};
    for (var i = 0; i < items.length; i++) {
      var areaId = normalizeArea(items[i]);
      if (!Object.prototype.hasOwnProperty.call(buckets, areaId)) {
        buckets[areaId] = [];
      }
      buckets[areaId].push(items[i]);
    }

    var ordered = [];
    for (var j = 0; j < AREA_DEFS.length; j++) {
      var id = AREA_DEFS[j].id;
      if (buckets[id] && buckets[id].length > 0) {
        ordered.push({ id: id, label: AREA_DEFS[j].label, items: buckets[id] });
      }
    }
    if (buckets.other && buckets.other.length > 0) {
      ordered.push({ id: "other", label: AREA_LABELS.other, items: buckets.other });
    }
    return ordered;
  }

  // Largest first; in the follow-up list an unmarked item counts as small.
  function groupItemsBySize(items, unsizedAsSmall) {
    var buckets = { large: [], medium: [], small: [], none: [] };
    for (var i = 0; i < items.length; i++) {
      var size = items[i].size;
      if (size === "large" || size === "medium" || size === "small") buckets[size].push(items[i]);
      else if (unsizedAsSmall) buckets.small.push(items[i]);
      else buckets.none.push(items[i]);
    }
    var ordered = [];
    for (var j = 0; j < SIZE_DEFS.length; j++) {
      var def = SIZE_DEFS[j];
      if (buckets[def.id].length === 0) continue;
      var hint = def.hint;
      if (def.id === "small" && unsizedAsSmall) hint += " (unmarked follow-ups count as small)";
      ordered.push({ id: def.id, label: def.label, hint: hint, items: buckets[def.id] });
    }
    if (buckets.none.length > 0) {
      ordered.push({ id: "none", label: "Not sized yet", hint: "", items: buckets.none });
    }
    return ordered;
  }

  function buildReadByToggle(doc, sectionId, readBy, onReadBy) {
    var wrap = el(doc, "div", "read-by");
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "Read this list by");
    wrap.appendChild(el(doc, "span", "read-by-label", "Read by"));
    var choices = [
      { id: "area", label: "Area" },
      { id: "size", label: "Size, large first" }
    ];
    for (var i = 0; i < choices.length; i++) {
      (function (choice) {
        var active = choice.id === readBy;
        var btn = el(doc, "button", active ? "read-by-btn is-active" : "read-by-btn", choice.label);
        btn.setAttribute("type", "button");
        btn.setAttribute("data-read-by", choice.id);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
        btn.addEventListener("click", function () {
          if (!active) onReadBy(choice.id, sectionId);
        });
        wrap.appendChild(btn);
      })(choices[i]);
    }
    return wrap;
  }

  function buildLaneSection(doc, spec, items, readBy, onReadBy) {
    var section = el(doc, "section", "timeline-section " + spec.className);
    section.id = spec.id;
    section.appendChild(buildSectionHeading(doc, spec.title, items.length));

    var bySize = Boolean(spec.sizeView) && readBy === "size";
    if (spec.sizeView) {
      section.appendChild(el(doc, "p", "size-note", spec.sizeNote));
      if (items.length > 0 && typeof onReadBy === "function") {
        section.appendChild(buildReadByToggle(doc, spec.id, bySize ? "size" : "area", onReadBy));
      }
    }

    if (items.length === 0) {
      section.appendChild(el(doc, "p", "empty-state", "nothing here"));
      return section;
    }

    var groups = bySize ? groupItemsBySize(items, spec.lane === "follow-up") : groupItemsByArea(items);
    for (var g = 0; g < groups.length; g++) {
      var group = groups[g];
      var groupWrap = el(doc, "div", "area-group");
      groupWrap.setAttribute(bySize ? "data-size" : "data-area", group.id);

      var subHeading = el(doc, "h3", "area-heading");
      subHeading.appendChild(el(doc, "span", "area-heading-name", group.label));
      if (bySize && group.hint) subHeading.appendChild(el(doc, "span", "area-heading-hint", group.hint));
      subHeading.appendChild(el(doc, "span", "area-count", String(group.items.length)));
      groupWrap.appendChild(subHeading);

      var list = el(doc, "ul", "card-list");
      for (var i = 0; i < group.items.length; i++) {
        var li = el(doc, "li");
        li.appendChild(buildItemCard(doc, group.items[i], { showArea: bySize }));
        list.appendChild(li);
      }
      groupWrap.appendChild(list);
      section.appendChild(groupWrap);
    }

    return section;
  }

  function buildChangeLogSection(doc, logEntries) {
    var details = el(doc, "details", "changelog-section");
    details.id = "change-log";
    // Keep the change log open across re-renders.
    if (doc.__timelineChangelogOpen) details.setAttribute("open", "");
    details.addEventListener("toggle", function () {
      doc.__timelineChangelogOpen = details.open;
    });

    var summary = el(doc, "summary", "changelog-summary");
    summary.appendChild(el(doc, "span", "changelog-summary-label", "Change log"));
    var badge = el(doc, "span", "section-count", String(logEntries.length));
    badge.setAttribute("aria-label", logEntries.length === 1 ? "1 entry" : logEntries.length + " entries");
    summary.appendChild(badge);
    details.appendChild(summary);

    var body = el(doc, "div", "changelog-body");
    if (logEntries.length === 0) {
      body.appendChild(el(doc, "p", "empty-state", "nothing here"));
    } else {
      var list = el(doc, "ol", "changelog-list");
      for (var i = logEntries.length - 1; i >= 0; i--) {
        var entry = logEntries[i];
        var li = el(doc, "li", "changelog-entry");
        var timeText = formatUtc(entry.at) + " (" + formatLocal(entry.at) + ")";
        li.appendChild(el(doc, "span", "changelog-time", timeText));
        li.appendChild(el(doc, "span", "changelog-what", entry.what));
        list.appendChild(li);
      }
      body.appendChild(list);
    }
    details.appendChild(body);
    return details;
  }

  function renderJumpNav(doc, navEl, counts) {
    if (!navEl) return;
    clearNode(navEl);
    for (var i = 0; i < counts.length; i++) {
      var item = counts[i];
      var a = el(doc, "a", item.isOwner ? "jump-link is-owner" : "jump-link");
      a.setAttribute("href", "#" + item.id);
      a.appendChild(doc.createTextNode(item.title));
      a.appendChild(el(doc, "span", "jump-count", String(item.count)));
      navEl.appendChild(a);
    }
  }

  function formatTotalsLine(landedCount, laneCounts) {
    var landingWord = landedCount === 1 ? "landing" : "landings";
    return (
      "In main: " + landedCount + " " + landingWord +
      "; on its way " + (laneCounts["on-its-way"] || 0) +
      "; being built " + (laneCounts.building || 0) +
      "; built " + (laneCounts.built || 0) +
      "; to do " + (laneCounts["to-do"] || 0) +
      "; waiting on you " + (laneCounts["waiting-on-owner"] || 0) +
      "; follow-ups " + (laneCounts["follow-up"] || 0)
    );
  }

  function computeAreaCounts(items) {
    var counts = { all: items.length };
    for (var i = 0; i < AREA_DEFS.length; i++) {
      counts[AREA_DEFS[i].id] = 0;
    }
    counts.other = 0;
    for (var j = 0; j < items.length; j++) {
      var areaId = normalizeArea(items[j]);
      counts[areaId] = (counts[areaId] || 0) + 1;
    }
    return counts;
  }

  function renderAreaButtons(doc, container, areaCounts, activeArea, onSelect) {
    if (!container) return;
    clearNode(container);

    var buttonsSpec = [{ id: "all", label: "All", count: areaCounts.all }];
    for (var i = 0; i < AREA_DEFS.length; i++) {
      var def = AREA_DEFS[i];
      buttonsSpec.push({ id: def.id, label: def.label, count: areaCounts[def.id] || 0 });
    }
    if (areaCounts.other > 0) {
      buttonsSpec.push({ id: "other", label: AREA_LABELS.other, count: areaCounts.other });
    }

    for (var b = 0; b < buttonsSpec.length; b++) {
      (function (spec) {
        var classes = "area-btn";
        if (spec.id === activeArea) classes += " is-active";
        if (spec.id !== "all" && spec.count === 0) classes += " is-empty";

        var btn = el(doc, "button", classes);
        btn.setAttribute("type", "button");
        btn.setAttribute("data-area-filter", spec.id);
        btn.setAttribute("aria-pressed", spec.id === activeArea ? "true" : "false");
        btn.appendChild(doc.createTextNode(spec.label));
        btn.appendChild(el(doc, "span", "area-btn-count", String(spec.count)));
        btn.addEventListener("click", function () {
          onSelect(spec.id);
        });
        container.appendChild(btn);
      })(buttonsSpec[b]);
    }
  }

  function renderTimeline(doc, data, filterState) {
    if (!data || !Array.isArray(data.landed) || !Array.isArray(data.items)) {
      throw new Error("The timeline data file is missing expected lists.");
    }

    var state = filterState || { area: "all", query: "" };
    if (typeof state.area !== "string" || !state.area) state.area = "all";
    if (typeof state.query !== "string") state.query = "";
    if (state.readBy !== "area" && state.readBy !== "size") state.readBy = readSavedReadBy();

    var words = parseQueryWords(state.query);
    var isFiltered = state.area !== "all" || words.length > 0;

    var projectName = typeof data.project === "string" && data.project.trim()
      ? data.project.trim()
      : "Dead Star Remake";

    var headingEl = doc.getElementById("project-name");
    if (headingEl) headingEl.textContent = projectName;
    if (typeof doc.title === "string") {
      doc.title = projectName + " — Progress Timeline";
    }

    var updatedEl = doc.getElementById("updated-line");
    if (updatedEl) {
      clearNode(updatedEl);
      updatedEl.appendChild(el(doc, "strong", "", "Progress updated "));
      if (data.updated) {
        updatedEl.appendChild(
          doc.createTextNode(formatUtc(data.updated) + " \u00b7 " + formatLocal(data.updated))
        );
      } else {
        updatedEl.appendChild(doc.createTextNode("unknown"));
      }
    }

    renderVersions(doc, data);
    renderReleasePlan(doc, data);
    renderNowBanner(doc, data, Date.now());
    renderProgressStrip(doc, data, Date.now());

    var allLaneCounts = {};
    var visibleByLane = {};
    for (var l = 0; l < LANE_SECTIONS.length; l++) {
      var laneKey = LANE_SECTIONS[l].lane;
      allLaneCounts[laneKey] = 0;
      visibleByLane[laneKey] = [];
    }

    var totalVisibleItems = 0;
    for (var i = 0; i < data.items.length; i++) {
      var item = data.items[i];
      if (!item || !Object.prototype.hasOwnProperty.call(visibleByLane, item.lane)) continue;
      allLaneCounts[item.lane]++;
      if (itemMatchesFilter(item, state.area, words)) {
        visibleByLane[item.lane].push(item);
        totalVisibleItems++;
      }
    }

    var totalsEl = doc.getElementById("totals-line");
    if (totalsEl) {
      totalsEl.textContent = formatTotalsLine(data.landed.length, allLaneCounts);
    }

    var logEntries = Array.isArray(data.log) ? data.log : [];
    var visibleLandedCount = data.landed.filter(function (entry) {
      return landedMatchesFilter(entry, state.area, words);
    }).length;

    var navCounts = [{ id: "in-main", title: "In Main", count: visibleLandedCount, isOwner: false }];
    for (var j = 0; j < LANE_SECTIONS.length; j++) {
      var spec = LANE_SECTIONS[j];
      navCounts.push({
        id: spec.id,
        title: spec.title,
        count: visibleByLane[spec.lane].length,
        isOwner: Boolean(spec.isOwner)
      });
    }
    navCounts.push({ id: "change-log", title: "Change log", count: logEntries.length, isOwner: false });
    renderJumpNav(doc, doc.getElementById("jump-nav"), navCounts);

    var filterBar = doc.getElementById("filter-bar");
    if (filterBar) {
      filterBar.removeAttribute("hidden");
    }

    var areaCounts = computeAreaCounts(data.items);
    renderAreaButtons(doc, doc.getElementById("area-filters"), areaCounts, state.area, function (nextArea) {
      state.area = nextArea;
      renderTimeline(doc, data, state);
    });

    var filterCtx = doc.__timelineFilterCtx || (doc.__timelineFilterCtx = {});
    filterCtx.data = data;
    filterCtx.state = state;

    var searchInput = doc.getElementById("search-input");
    if (searchInput && !searchInput.__timelineBound) {
      searchInput.__timelineBound = true;
      searchInput.addEventListener("input", function () {
        filterCtx.state.query = searchInput.value || "";
        renderTimeline(doc, filterCtx.data, filterCtx.state);
      });
    }

    var clearBtn = doc.getElementById("clear-filters");
    if (clearBtn) {
      if (isFiltered) clearBtn.removeAttribute("hidden");
      else clearBtn.setAttribute("hidden", "");

      if (!clearBtn.__timelineBound) {
        clearBtn.__timelineBound = true;
        clearBtn.addEventListener("click", function () {
          filterCtx.state.area = "all";
          filterCtx.state.query = "";
          if (searchInput) searchInput.value = "";
          renderTimeline(doc, filterCtx.data, filterCtx.state);
        });
      }
    }

    var filterStatus = doc.getElementById("filter-status");
    if (filterStatus) {
      if (isFiltered) {
        var filterDesc = [];
        if (state.area !== "all") filterDesc.push("area: " + areaLabel(state.area));
        if (words.length > 0) filterDesc.push("search: " + state.query.trim());
        filterStatus.textContent =
          "Showing " + totalVisibleItems + " of " + data.items.length + " active items and " +
          visibleLandedCount + (visibleLandedCount === 1 ? " landing" : " landings") + " (" + filterDesc.join(", ") + ")";
        filterStatus.removeAttribute("hidden");
      } else {
        filterStatus.textContent = "";
        filterStatus.setAttribute("hidden", "");
      }
    }

    var container = doc.getElementById("timeline-root");
    if (!container) return;
    clearNode(container);

    // Switching a list between area and size keeps that list's switch where the reader's eye is.
    var readByTop = function (sectionId) {
      var sectionEl = doc.getElementById(sectionId);
      var toggle = sectionEl && sectionEl.querySelector ? sectionEl.querySelector(".read-by") : null;
      return toggle && toggle.getBoundingClientRect ? toggle.getBoundingClientRect().top : null;
    };
    var onReadBy = function (next, sectionId) {
      var before = readByTop(sectionId);
      state.readBy = next;
      saveReadBy(next);
      renderTimeline(doc, filterCtx.data, state);
      var after = readByTop(sectionId);
      if (before !== null && after !== null && typeof root.scrollBy === "function") {
        root.scrollBy(0, after - before);
      }
      var sectionEl = doc.getElementById(sectionId);
      var pressed = sectionEl && sectionEl.querySelector
        ? sectionEl.querySelector('.read-by-btn[data-read-by="' + next + '"]')
        : null;
      if (pressed && pressed.focus) pressed.focus({ preventScroll: true });
    };

    container.appendChild(buildInMainSection(doc, data.landed, state.area, words));
    for (var s = 0; s < LANE_SECTIONS.length; s++) {
      var laneSpec = LANE_SECTIONS[s];
      container.appendChild(buildLaneSection(doc, laneSpec, visibleByLane[laneSpec.lane], state.readBy, onReadBy));
    }
    container.appendChild(buildChangeLogSection(doc, logEntries));
  }

  function renderError(doc, reason) {
    renderVersions(doc, null);
    renderReleasePlan(doc, null);
    var updatedEl = doc.getElementById("updated-line");
    if (updatedEl) {
      updatedEl.textContent = "Progress update unavailable";
    }
    var totalsEl = doc.getElementById("totals-line");
    if (totalsEl) totalsEl.textContent = "";
    var navEl = doc.getElementById("jump-nav");
    if (navEl) clearNode(navEl);
    var filterBar = doc.getElementById("filter-bar");
    if (filterBar) filterBar.setAttribute("hidden", "");
    var nowBanner = doc.getElementById("now-banner");
    if (nowBanner) {
      clearNode(nowBanner);
      nowBanner.setAttribute("hidden", "");
    }
    var progressStrip = doc.getElementById("progress-strip");
    if (progressStrip) {
      clearNode(progressStrip);
      progressStrip.setAttribute("hidden", "");
    }

    var container = doc.getElementById("timeline-root");
    if (!container) return;
    clearNode(container);

    var box = el(doc, "div", "error-box");
    box.setAttribute("role", "alert");
    box.appendChild(el(doc, "h2", "", "Could not load the timeline data"));
    box.appendChild(
      el(
        doc,
        "p",
        "",
        "The page tried to read " + DATA_URL + " and failed. Try reloading in a moment."
      )
    );
    if (reason) {
      box.appendChild(el(doc, "p", "", "Details: " + String(reason)));
    }
    container.appendChild(box);
  }

  var lastDataText = null;
  var loadInFlight = false;

  function redrawNowAge() {
    var ctx = document.__timelineFilterCtx;
    if (ctx && ctx.data) {
      renderNowBanner(document, ctx.data, Date.now());
      renderProgressStrip(document, ctx.data, Date.now());
    }
  }

  // Fetches the data file (the query string gets past every cache) and re-renders only
  // when it changed, keeping the reader's filters, open cards and scroll position.
  function loadAndRender() {
    if (loadInFlight) return;
    loadInFlight = true;

    fetch(DATA_URL + "?t=" + Date.now(), { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) {
          throw new Error("HTTP " + response.status + " " + response.statusText);
        }
        return response.text();
      })
      .then(function (text) {
        loadInFlight = false;
        if (text === lastDataText) {
          redrawNowAge();
          return;
        }
        var data = JSON.parse(text);
        var ctx = document.__timelineFilterCtx;
        var state = ctx && ctx.state ? ctx.state : { area: "all", query: "" };
        var scrollY = root.pageYOffset || 0;
        renderTimeline(document, data, state);
        lastDataText = text;
        if (scrollY > 0 && typeof root.scrollTo === "function" && Math.abs((root.pageYOffset || 0) - scrollY) > 1) {
          root.scrollTo(0, scrollY);
        }
      })
      .catch(function (err) {
        loadInFlight = false;
        if (lastDataText === null) {
          var msg = err && err.message ? err.message : "Network or format error";
          renderError(document, msg);
        } else {
          // Keep showing the last good copy; the next refresh tries again.
          redrawNowAge();
        }
      });
  }

  function onPageResumed() {
    if (document.hidden) return;
    redrawNowAge();
    loadAndRender();
  }

  function boot() {
    if (typeof fetch !== "function") {
      renderError(document, "This browser cannot fetch the data file.");
      return;
    }

    loadAndRender();

    // An open tab keeps itself current: the data is re-read every minute while the tab is
    // visible, and at once when a phone or a background tab comes back to it.
    root.setInterval(function () {
      redrawNowAge();
      if (!document.hidden) loadAndRender();
    }, REFRESH_MS);
    document.addEventListener("visibilitychange", onPageResumed);
    root.addEventListener("pageshow", function (ev) {
      if (ev && ev.persisted) onPageResumed();
    });
  }

  var api = {
    LANE_SECTIONS: LANE_SECTIONS,
    AREA_DEFS: AREA_DEFS,
    formatUtc: formatUtc,
    formatLocal: formatLocal,
    formatTotalsLine: formatTotalsLine,
    sortLandedNewestFirst: sortLandedNewestFirst,
    renderVersions: renderVersions,
    renderReleasePlan: renderReleasePlan,
    describeNow: describeNow,
    renderNowBanner: renderNowBanner,
    computeProgress: computeProgress,
    renderProgressStrip: renderProgressStrip,
    renderTimeline: renderTimeline,
    renderError: renderError,
    boot: boot
  };

  root.TimelineApp = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }

  if (typeof document !== "undefined" && !root.__TIMELINE_NO_AUTO_BOOT__) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", boot);
    } else {
      boot();
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
