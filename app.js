(function (root) {
  "use strict";

  var DATA_URL = "data/timeline.json";

  var LANE_SECTIONS = [
    { lane: "on-its-way", id: "on-its-way", title: "On its way", className: "section-on-its-way" },
    { lane: "built", id: "built", title: "Built, not landed", className: "section-built" },
    { lane: "building", id: "building", title: "Being built", className: "section-building" },
    { lane: "waiting-on-owner", id: "waiting-on-you", title: "Waiting on you", className: "section-owner", isOwner: true },
    { lane: "follow-up", id: "follow-ups", title: "Follow-ups", className: "section-follow-up" }
  ];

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

  function buildInMainSection(doc, landed) {
    var section = el(doc, "section", "timeline-section section-main");
    section.id = "in-main";
    var sorted = sortLandedNewestFirst(landed);
    section.appendChild(buildSectionHeading(doc, "In Main", sorted.length));

    if (sorted.length === 0) {
      section.appendChild(el(doc, "p", "empty-state", "nothing here"));
      return section;
    }

    var list = el(doc, "ol", "card-list");
    for (var i = 0; i < sorted.length; i++) {
      var entry = sorted[i];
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

      li.appendChild(card);
      list.appendChild(li);
    }

    section.appendChild(list);
    return section;
  }

  function buildItemCard(doc, item) {
    var hasDetail = typeof item.detail === "string" && item.detail.trim().length > 0;
    var card = el(doc, "article", hasDetail ? "item-card has-detail" : "item-card");
    if (item.id) card.setAttribute("data-item-id", String(item.id));

    var header = el(doc, "div", "item-header");
    header.appendChild(el(doc, "h3", "item-title", item.title));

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

      var setExpanded = function (open) {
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
    }

    return card;
  }

  function buildLaneSection(doc, spec, items) {
    var section = el(doc, "section", "timeline-section " + spec.className);
    section.id = spec.id;
    section.appendChild(buildSectionHeading(doc, spec.title, items.length));

    if (items.length === 0) {
      section.appendChild(el(doc, "p", "empty-state", "nothing here"));
      return section;
    }

    var list = el(doc, "ul", "card-list");
    for (var i = 0; i < items.length; i++) {
      var li = el(doc, "li");
      li.appendChild(buildItemCard(doc, items[i]));
      list.appendChild(li);
    }
    section.appendChild(list);
    return section;
  }

  function buildChangeLogSection(doc, logEntries) {
    var details = el(doc, "details", "changelog-section");
    details.id = "change-log";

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

  function renderTimeline(doc, data) {
    if (!data || !Array.isArray(data.landed) || !Array.isArray(data.items)) {
      throw new Error("The timeline data file is missing expected lists.");
    }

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
      updatedEl.appendChild(el(doc, "strong", "", "Last updated: "));
      if (data.updated) {
        updatedEl.appendChild(
          doc.createTextNode(formatUtc(data.updated) + " · " + formatLocal(data.updated))
        );
      } else {
        updatedEl.appendChild(doc.createTextNode("unknown"));
      }
    }

    var byLane = {};
    for (var l = 0; l < LANE_SECTIONS.length; l++) {
      byLane[LANE_SECTIONS[l].lane] = [];
    }
    for (var i = 0; i < data.items.length; i++) {
      var item = data.items[i];
      if (item && Object.prototype.hasOwnProperty.call(byLane, item.lane)) {
        byLane[item.lane].push(item);
      }
    }

    var logEntries = Array.isArray(data.log) ? data.log : [];

    var navCounts = [{ id: "in-main", title: "In Main", count: data.landed.length, isOwner: false }];
    for (var j = 0; j < LANE_SECTIONS.length; j++) {
      var spec = LANE_SECTIONS[j];
      navCounts.push({
        id: spec.id,
        title: spec.title,
        count: byLane[spec.lane].length,
        isOwner: Boolean(spec.isOwner)
      });
    }
    navCounts.push({ id: "change-log", title: "Change log", count: logEntries.length, isOwner: false });
    renderJumpNav(doc, doc.getElementById("jump-nav"), navCounts);

    var container = doc.getElementById("timeline-root");
    if (!container) return;
    clearNode(container);

    container.appendChild(buildInMainSection(doc, data.landed));
    for (var s = 0; s < LANE_SECTIONS.length; s++) {
      var laneSpec = LANE_SECTIONS[s];
      container.appendChild(buildLaneSection(doc, laneSpec, byLane[laneSpec.lane]));
    }
    container.appendChild(buildChangeLogSection(doc, logEntries));
  }

  function renderError(doc, reason) {
    var updatedEl = doc.getElementById("updated-line");
    if (updatedEl) {
      updatedEl.textContent = "Last updated: unavailable";
    }
    var navEl = doc.getElementById("jump-nav");
    if (navEl) clearNode(navEl);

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

  function boot() {
    if (typeof fetch !== "function") {
      renderError(document, "This browser cannot fetch the data file.");
      return;
    }

    fetch(DATA_URL, { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) {
          throw new Error("HTTP " + response.status + " " + response.statusText);
        }
        return response.json();
      })
      .then(function (data) {
        renderTimeline(document, data);
      })
      .catch(function (err) {
        var msg = err && err.message ? err.message : "Network or format error";
        renderError(document, msg);
      });
  }

  var api = {
    LANE_SECTIONS: LANE_SECTIONS,
    formatUtc: formatUtc,
    formatLocal: formatLocal,
    sortLandedNewestFirst: sortLandedNewestFirst,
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
