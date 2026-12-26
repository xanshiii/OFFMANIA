"use strict";
// Song Select: library list (carousel), selection, details panel, local leaderboard,
// keyboard navigation and launching a difficulty. Markup: #libraryDiv + templates in Custom.html.
//
// Selection model (globals in db.js, also read by settings.js):
//   HighlightedSetId    String(set.id) of the selected set, or null
//   SelectedDiffBySet   { [set.id]: difficulty index } remembered per set
// A set is always selected while any set is visible. Clicking a difficulty selects it;
// clicking the selected difficulty again (or Enter / Play) starts it.

var SongSelect = {
    visibleIds: [],       // String(set.id) in on-screen order, for keyboard navigation
    shownKey: null,       // "setId:diffIndex" currently shown in the details panel
    launching: false,     // a difficulty is loading (audio decode etc.)
    bgFront: "ssBgA"      // which background layer is visible
};
var DiffDetailsCache = {}; // "setId:diffIndex" -> parsed stats for the details panel

function refreshLibrary() {
    Promise.all([getAllBeatmapSets(), getAllBestScores()]).then(function (results) {
        LibrarySets = results[0];
        BestScoreCache = results[1];
        SongSelect.shownKey = null; // scores may have changed: redraw details + leaderboard
        renderLibrary();
    }).catch(function (err) {
        console.error("Failed to load beatmap library:", err);
    });
}

// ------------------------------------------------------------------ helpers

function hashHue(str) {
    var h = 0;
    str = String(str || "");
    for (var i = 0; i < str.length; i++) {
        h = (h << 5) - h + str.charCodeAt(i);
        h |= 0;
    }
    return Math.abs(h) % 360;
}

function setHue(set) {
    return hashHue((set.title || "") + "|" + (set.artist || ""));
}

// Two-letter monogram for generated cover art. Punctuation is skipped, so "Hello (BPM) 2024" -> "HB".
function initialsForTitle(title) {
    var words = String(title || "").split(/\s+/)
        .map(function (w) { return w.replace(/[^\p{L}\p{N}]/gu, ""); })
        .filter(Boolean);
    if (words.length === 0) return "?";
    if (words.length === 1) return Array.from(words[0]).slice(0, 2).join("").toUpperCase();
    return (Array.from(words[0])[0] + Array.from(words[1])[0]).toUpperCase();
}

function starRatingColor(rating) {
    rating = Number(rating) || 0;
    if (rating < 2) return "#4290FB";
    if (rating < 2.7) return "#4FC0FF";
    if (rating < 3.5) return "#4FFFD5";
    if (rating < 4.5) return "#7CFF4F";
    if (rating < 5.5) return "#F6F05C";
    if (rating < 6.5) return "#FF8068";
    if (rating < 7.5) return "#FF4E6F";
    if (rating < 8.5) return "#C645B8";
    return "#6563DE";
}

// Dark text on the light end of the spectrum, white on the dark end.
function starTextColor(rating) {
    return (Number(rating) || 0) >= 6.5 ? "#ffffff" : "rgba(0, 0, 0, 0.78)";
}

function applyStarStyle(el, rating) {
    el.style.setProperty("--star", starRatingColor(rating));
    el.style.setProperty("--star-fg", starTextColor(rating));
}

function topStarRating(set) {
    var diffs = set.difficulties || [];
    var top = 0;
    for (var i = 0; i < diffs.length; i++) {
        var r = Number(diffs[i].starRating) || 0;
        if (r > top) top = r;
    }
    return top;
}

function findSet(id) {
    if (id == null) return null;
    id = String(id);
    for (var i = 0; i < LibrarySets.length; i++) {
        if (String(LibrarySets[i].id) === id) return LibrarySets[i];
    }
    return null;
}

// Difficulty indices sorted by star rating, easiest first.
function diffOrderFor(set) {
    var diffs = set.difficulties || [];
    var order = diffs.map(function (d, i) { return i; });
    order.sort(function (a, b) {
        return (Number(diffs[a].starRating) || 0) - (Number(diffs[b].starRating) || 0);
    });
    return order;
}

// Remembered difficulty for a set, defaulting to the hardest one.
function ensureSelectedDiff(set) {
    var idx = SelectedDiffBySet[set.id];
    if (idx === undefined || !(set.difficulties || [])[idx]) {
        var order = diffOrderFor(set);
        idx = order.length ? order[order.length - 1] : 0;
        SelectedDiffBySet[set.id] = idx;
    }
    return idx;
}

function setCardFor(setId) {
    var list = UI.$("beatmapList");
    return list ? list.querySelector('.ss-set[data-set-id="' + String(setId).replace(/"/g, "") + '"]') : null;
}

function diffDisplayName(diff) {
    return diff.version || diff.filename || "Unknown";
}

function formatDuration(seconds) {
    if (seconds == null || isNaN(seconds)) return "--:--";
    seconds = Math.round(seconds);
    var m = Math.floor(seconds / 60);
    var s = seconds % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
}

function getSetDuration(set) {
    if (Object.prototype.hasOwnProperty.call(DurationCache, set.id)) {
        return Promise.resolve(DurationCache[set.id]);
    }
    var blob = (set.difficulties && set.difficulties[0] && set.difficulties[0].audioBlob) || set.audioBlob;
    if (!blob) {
        DurationCache[set.id] = null;
        return Promise.resolve(null);
    }
    return new Promise(function (resolve) {
        var url = URL.createObjectURL(blob);
        var probe = new Audio();
        probe.preload = "metadata";
        probe.onloadedmetadata = function () {
            var seconds = isFinite(probe.duration) ? probe.duration : null;
            DurationCache[set.id] = seconds;
            URL.revokeObjectURL(url);
            resolve(seconds);
        };
        probe.onerror = function () {
            DurationCache[set.id] = null;
            URL.revokeObjectURL(url);
            resolve(null);
        };
        probe.src = url;
    });
}

// BPM, key count, note/hold counts, OD and HP for the details panel. Parsed from the stored
// .osu text on first use and cached; failures leave fields null (shown as "--").
function getDiffDetails(set, diffIdx) {
    var key = set.id + ":" + diffIdx;
    if (DiffDetailsCache[key]) return DiffDetailsCache[key];
    var d = { keys: null, od: null, hp: null, notes: null, holds: null, bpm: null, bpmMin: null, bpmMax: null };
    var diff = (set.difficulties || [])[diffIdx];
    try {
        var parsed = parseOsuString(diff.osuText);
        var cs = Number(parsed.difficulty.CircleSize);
        d.keys = cs > 0 ? cs : 4;
        var od = Number(parsed.difficulty.OverallDifficulty);
        var hp = Number(parsed.difficulty.HPDrainRate);
        d.od = isNaN(od) ? null : od;
        d.hp = isNaN(hp) ? null : hp;
        var holds = 0;
        for (var i = 0; i < parsed.hitObjects.length; i++) {
            if ((parsed.hitObjects[i].type & 128) && parsed.hitObjects[i].endTime > 0) holds++;
        }
        d.holds = holds;
        d.notes = parsed.hitObjects.length - holds;
        var red = parsed.timingPoints.filter(function (tp) { return tp.uninherited; })
            .sort(function (a, b) { return a.time - b.time; });
        if (red.length) {
            var bpms = red.map(function (tp) { return 60000 / clampedBeatLength(tp); });
            d.bpmMin = Math.min.apply(null, bpms);
            d.bpmMax = Math.max.apply(null, bpms);
            d.bpm = 60000 / mostCommonBeatLength(red, parsed.hitObjects);
        }
    } catch (err) {
        console.warn("Could not read details for " + key + ":", err);
    }
    DiffDetailsCache[key] = d;
    return d;
}

function formatBpm(d) {
    if (d.bpm == null) return "--";
    var main = Math.round(d.bpm);
    var lo = Math.round(d.bpmMin), hi = Math.round(d.bpmMax);
    if (lo === hi) return String(main);
    return main + " <small>" + lo + "\u2013" + hi + "</small>";
}

function formatRelativeDate(ts) {
    var diff = Date.now() - ts;
    var min = 60000, hour = 60 * min, day = 24 * hour;
    if (diff < min) return "just now";
    if (diff < hour) return Math.floor(diff / min) + "m ago";
    if (diff < day) return Math.floor(diff / hour) + "h ago";
    if (diff < 7 * day) return Math.floor(diff / day) + "d ago";
    return new Date(ts).toLocaleDateString();
}

// ------------------------------------------------------------------ list rendering

function librarySearchQuery() {
    var el = UI.$("librarySearch");
    return el ? el.value.trim().toLowerCase() : "";
}

function setMatchesQuery(set, query) {
    if (!query) return true;
    var parts = [set.title, set.artist];
    (set.difficulties || []).forEach(function (d) { parts.push(d.version, d.creator); });
    var haystack = parts.join(" ").toLowerCase();
    // Every word must match somewhere, so "camellia insane" finds Camellia's Insane diffs.
    return query.split(/\s+/).every(function (word) { return haystack.indexOf(word) !== -1; });
}

function compareText(a, b) {
    return String(a || "").localeCompare(String(b || ""), undefined, { sensitivity: "base" });
}

function sortSets(sets, mode) {
    return sets.slice().sort(function (a, b) {
        switch (mode) {
            case "artist": return compareText(a.artist, b.artist) || compareText(a.title, b.title);
            case "date": return (Number(b.dateAdded) || 0) - (Number(a.dateAdded) || 0);
            case "diff": return topStarRating(b) - topStarRating(a);
            case "title":
            default: return compareText(a.title, b.title);
        }
    });
}

function renderLibrary() {
    var list = UI.$("beatmapList");
    if (!list) return;

    var query = librarySearchQuery();
    var sortMode = (UI.$("librarySort") || {}).value || "title";
    var groupMode = (UI.$("libraryGroup") || {}).value || "none";
    var total = LibrarySets.length;
    var filtered = LibrarySets.filter(function (set) { return setMatchesQuery(set, query); });

    var countEl = UI.$("libraryCount");
    if (countEl) {
        var noun = " beatmap" + (total === 1 ? "" : "s");
        countEl.textContent = query ? filtered.length + " of " + total + noun : total + noun;
    }

    UI.clear(list);
    SongSelect.visibleIds = [];

    if (total === 0) {
        list.appendChild(buildEmptyState("Your library is empty",
            "Import .osz beatmaps to start playing.", "Import beatmaps", "ssImport"));
        showDetails(null, "Import a beatmap to get started");
        return;
    }
    if (filtered.length === 0) {
        list.appendChild(buildEmptyState("No matches",
            "Nothing matches \u201c" + query + "\u201d.", "Clear search", "ssClearSearch"));
        showDetails(null, "No beatmaps match your search");
        return;
    }

    var sorted = sortSets(filtered, sortMode);
    var frag = document.createDocumentFragment();

    if (groupMode === "artist") {
        var groups = {}, names = [];
        sorted.forEach(function (set) {
            var name = String(set.artist || "Unknown Artist").trim() || "Unknown Artist";
            var k = name.toLowerCase();
            if (!groups[k]) { groups[k] = { name: name, sets: [] }; names.push(k); }
            groups[k].sets.push(set);
        });
        names.sort(function (a, b) { return compareText(groups[a].name, groups[b].name); });
        names.forEach(function (k) {
            var g = groups[k];
            frag.appendChild(UI.el("div", { class: "ss-group" }, [g.name, UI.el("span", { text: String(g.sets.length) })]));
            g.sets.forEach(function (set) { frag.appendChild(buildSetCard(set)); });
        });
    } else {
        sorted.forEach(function (set) { frag.appendChild(buildSetCard(set)); });
    }
    list.appendChild(frag);

    // Keep the current selection if it's still visible, otherwise select the first set.
    var keep = HighlightedSetId != null && SongSelect.visibleIds.indexOf(HighlightedSetId) !== -1;
    selectSet(keep ? HighlightedSetId : SongSelect.visibleIds[0], { scroll: "instant" });
    requestCarouselUpdate();
}

function buildEmptyState(title, text, buttonText, action) {
    return UI.el("div", { class: "ss-empty" }, [
        UI.el("div", { class: "ss-empty__title", text: title }),
        UI.el("div", { class: "ss-empty__text", text: text }),
        UI.el("button", { type: "button", class: "ui-btn ui-btn--primary", "data-action": action, text: buttonText })
    ]);
}

function buildSetCard(set) {
    var t = UI.clone("tplSetCard");
    var r = t.refs;
    var id = String(set.id);
    var hue = setHue(set);
    var order = diffOrderFor(set);

    t.root.dataset.setId = id;
    t.root.style.setProperty("--hue", hue);
    t.root.setAttribute("aria-label", (set.title || "Unknown Title") + " by " + (set.artist || "Unknown Artist"));
    r.initials.textContent = initialsForTitle(set.title);
    r.title.textContent = set.title || "Unknown Title";
    r.artist.textContent = set.artist || "Unknown Artist";

    var MAX_DOTS = 12;
    order.slice(0, MAX_DOTS).forEach(function (dIdx) {
        var diff = set.difficulties[dIdx];
        var dot = UI.el("span", { class: "ss-dot", title: diffDisplayName(diff) + "  \u2605 " + (Number(diff.starRating) || 0).toFixed(2) });
        applyStarStyle(dot, diff.starRating);
        r.dots.appendChild(dot);
    });
    if (order.length > MAX_DOTS) r.dots.appendChild(UI.el("span", { class: "ss-dots__more", text: "+" + (order.length - MAX_DOTS) }));

    var top = topStarRating(set);
    r.top.textContent = "\u2605 " + top.toFixed(2);
    applyStarStyle(r.top, top);

    r.len.textContent = "--:--";
    getSetDuration(set).then(function (seconds) { r.len.textContent = formatDuration(seconds); });

    SongSelect.visibleIds.push(id);
    return t.root;
}

function renderDiffRows(card, set) {
    var container = card.querySelector(".ss-set__diffs");
    UI.clear(container);
    var selected = ensureSelectedDiff(set);
    diffOrderFor(set).forEach(function (dIdx, i) {
        var diff = set.difficulties[dIdx];
        var rating = Number(diff.starRating) || 0;
        var t = UI.clone("tplDiffRow");
        t.root.dataset.diffIndex = String(dIdx);
        t.root.style.animationDelay = (i * 30) + "ms";
        applyStarStyle(t.root, rating);
        applyStarStyle(t.refs.star, rating);
        t.refs.star.textContent = "\u2605 " + rating.toFixed(2);
        t.refs.name.textContent = diffDisplayName(diff);
        t.refs.mapper.textContent = diff.creator ? "by " + diff.creator : "";
        var best = BestScoreCache[set.id + ":" + dIdx];
        if (best) {
            t.refs.grade.textContent = best.grade + "  " + Math.round(best.score).toLocaleString();
            t.refs.grade.style.setProperty("--grade", GRADE_COLORS[best.grade] || "#fff");
            t.refs.grade.title = "Best: " + (best.accuracy * 100).toFixed(2) + "%";
        }
        var isSel = dIdx === selected;
        t.root.classList.toggle("is-selected", isSel);
        t.root.setAttribute("aria-selected", isSel ? "true" : "false");
        container.appendChild(t.root);
    });
}

// ------------------------------------------------------------------ carousel

function updateCarousel() {
    var list = UI.$("beatmapList");
    if (!list || !list.firstElementChild) return;
    var lr = list.getBoundingClientRect();
    if (!lr.height) return;
    var center = lr.top + lr.height / 2;
    var maxDist = Math.max(lr.height / 2, 200);
    var maxIndent = 64;
    var items = list.children;
    for (var i = 0; i < items.length; i++) {
        var el = items[i];
        if (!el.classList.contains("ss-set") && !el.classList.contains("ss-group")) continue;
        var rect = el.getBoundingClientRect();
        if (rect.bottom < lr.top - 200 || rect.top > lr.bottom + 200) continue; // off-screen: leave as is
        var head = el.classList.contains("ss-set") ? el.firstElementChild.getBoundingClientRect() : rect;
        var dist = Math.abs(head.top + head.height / 2 - center);
        var t = Math.min(dist / maxDist, 1);
        el.style.setProperty("--curve", (maxIndent * (1 - Math.cos(t * Math.PI / 2))).toFixed(1) + "px");
    }
}

var carouselTicking = false;
function requestCarouselUpdate() {
    if (carouselTicking) return;
    carouselTicking = true;
    requestAnimationFrame(function () {
        updateCarousel();
        carouselTicking = false;
    });
}

function scrollSelectionIntoView(mode) {
    var card = setCardFor(HighlightedSetId);
    if (!card) return;
    var target = card.querySelector(".ss-diff.is-selected") || card;
    var smooth = mode === "smooth" && !UI.prefersReducedMotion();
    // With few rows the selected diff can sit far down; centring the card head keeps context.
    if (target !== card && card.offsetHeight < UI.$("beatmapList").clientHeight * 0.8) target = card;
    target.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
    requestCarouselUpdate();
}

// ------------------------------------------------------------------ selection + details

// opts.diffIndex: also select this difficulty. opts.scroll: "smooth" | "instant" | falsy.
function selectSet(id, opts) {
    opts = opts || {};
    var set = findSet(id);
    if (!set) { showDetails(null); return; }

    var prevCard = UI.$("beatmapList").querySelector(".ss-set.is-selected");
    HighlightedSetId = String(set.id);
    if (opts.diffIndex !== undefined) SelectedDiffBySet[set.id] = opts.diffIndex;
    var diffIdx = ensureSelectedDiff(set);

    var card = setCardFor(set.id);
    if (prevCard && prevCard !== card) {
        prevCard.classList.remove("is-selected");
        UI.clear(prevCard.querySelector(".ss-set__diffs"));
    }
    if (card) {
        card.classList.add("is-selected");
        renderDiffRows(card, set);
    }

    var key = set.id + ":" + diffIdx;
    if (key !== SongSelect.shownKey) {
        SongSelect.shownKey = key;
        showDetails(set);
    }
    if (opts.scroll) scrollSelectionIntoView(opts.scroll);
    requestCarouselUpdate();
}

function setBackgroundHue(hue) {
    var front = UI.$(SongSelect.bgFront);
    var backId = SongSelect.bgFront === "ssBgA" ? "ssBgB" : "ssBgA";
    var back = UI.$(backId);
    if (!front || !back) return;
    var neutral = hue == null;
    var value = neutral ? "" : String(hue);
    if (front.dataset.hue === value) return;
    back.dataset.hue = value;
    back.classList.toggle("is-neutral", neutral);
    if (!neutral) back.style.setProperty("--hue", value);
    back.classList.add("is-active");
    front.classList.remove("is-active");
    SongSelect.bgFront = backId;
}

// set === null shows the empty state (emptyText explains why).
function showDetails(set, emptyText) {
    var playBtn = UI.$("ssPlayBtn");
    var heroArt = UI.$("ssHeroArt");
    var starEl = UI.$("selectedStarsText");

    if (!set) {
        SongSelect.shownKey = null;
        UI.$("selectedTitleText").textContent = "No beatmap selected";
        UI.$("selectedArtistText").textContent = emptyText || "";
        UI.$("ssMapperText").textContent = "";
        UI.$("ssDiffName").textContent = "";
        UI.$("ssHeroInitials").textContent = "?";
        heroArt.style.removeProperty("--hue");
        starEl.style.visibility = "hidden";
        ["selectedDurationText"].forEach(function (id) { UI.$(id).textContent = "--:--"; });
        ["ssStatBpm", "ssStatKeys", "ssStatNotes", "ssStatHolds", "ssStatOdHp"].forEach(function (id) { UI.$(id).textContent = "--"; });
        UI.$("ssRankingDiff").textContent = "";
        clearLocalLeaderboard(emptyText ? "Nothing to show yet." : undefined);
        setBackgroundHue(null);
        if (playBtn) playBtn.disabled = true;
        return;
    }

    var diffIdx = ensureSelectedDiff(set);
    var diff = set.difficulties[diffIdx];
    var rating = Number(diff.starRating) || 0;
    var hue = setHue(set);

    UI.$("selectedTitleText").textContent = set.title || "Unknown Title";
    UI.$("selectedArtistText").textContent = set.artist || "Unknown Artist";
    var mapper = UI.$("ssMapperText");
    UI.clear(mapper);
    if (diff.creator) mapper.append("mapped by ", UI.el("b", { text: diff.creator }));
    UI.$("ssDiffName").textContent = diffDisplayName(diff);
    UI.$("ssHeroInitials").textContent = initialsForTitle(set.title);
    heroArt.style.setProperty("--hue", hue);
    starEl.style.visibility = "";
    starEl.textContent = "\u2605 " + rating.toFixed(2);
    applyStarStyle(starEl, rating);
    setBackgroundHue(hue);

    var d = getDiffDetails(set, diffIdx);
    UI.$("ssStatBpm").innerHTML = formatBpm(d); // numbers only, built by formatBpm
    UI.$("ssStatKeys").textContent = d.keys != null ? d.keys + "K" : "--";
    UI.$("ssStatNotes").textContent = d.notes != null ? d.notes.toLocaleString() : "--";
    UI.$("ssStatHolds").textContent = d.holds != null ? d.holds.toLocaleString() : "--";
    UI.$("ssStatOdHp").textContent = (d.od != null ? d.od : "--") + " / " + (d.hp != null ? d.hp : "--");

    var durEl = UI.$("selectedDurationText");
    durEl.textContent = "--:--";
    var key = SongSelect.shownKey;
    getSetDuration(set).then(function (seconds) {
        if (SongSelect.shownKey === key) durEl.textContent = formatDuration(seconds);
    });

    UI.$("ssRankingDiff").textContent = diffDisplayName(diff);
    renderLocalLeaderboard(set);
    if (playBtn) playBtn.disabled = false;
}

// Kept for callers outside this file (settings.js after clearing scores).
function updateSelectedInfoPanel(set) {
    SongSelect.shownKey = null;
    selectSet(set.id);
}

async function getTopScoresForDiff(setId, diffIndex, limit) {
    var rows = await beatmapDb.table(SCORES_STORE_NAME)
        .where("[setId+diffIndex]").equals([setId, diffIndex]).toArray();
    rows.sort(function (a, b) { return b.score - a.score; });
    return limit ? rows.slice(0, limit) : rows;
}

function renderLocalLeaderboard(set) {
    var list = UI.$("localLeaderboardList");
    if (!list) return;
    var diffIdx = ensureSelectedDiff(set);

    getTopScoresForDiff(set.id, diffIdx, 10).then(function (rows) {
        // Selection may have moved on while the query ran.
        if (HighlightedSetId !== String(set.id) || SelectedDiffBySet[set.id] !== diffIdx) return;
        UI.clear(list);
        if (!rows.length) {
            list.appendChild(UI.el("div", { class: "ss-ranking__empty", text: "No local scores yet.\nPlay this difficulty to set the first record!" }));
            list.lastChild.style.whiteSpace = "pre-line";
            return;
        }
        rows.forEach(function (r, i) {
            var t = UI.clone("tplRankRow");
            t.root.style.animationDelay = (i * 35) + "ms";
            t.refs.pos.textContent = "#" + (i + 1);
            t.refs.grade.textContent = r.grade;
            t.refs.grade.style.setProperty("--grade", GRADE_COLORS[r.grade] || "#fff");
            t.refs.score.textContent = Math.round(r.score).toLocaleString();
            t.refs.sub.append(r.maxCombo + "x");
            if (r.isFullCombo) t.refs.sub.append(" ", UI.el("span", { class: "ss-fc", text: "FC" }));
            t.refs.sub.append("  \u00b7  " + formatRelativeDate(r.playedAt));
            t.refs.sub.title = new Date(r.playedAt).toLocaleString();
            t.refs.acc.textContent = (r.accuracy * 100).toFixed(2) + "%";
            list.appendChild(t.root);
        });
    }).catch(function (err) {
        console.error("Failed to load local leaderboard:", err);
    });
}

function clearLocalLeaderboard(text) {
    var list = UI.$("localLeaderboardList");
    if (!list) return;
    UI.clear(list);
    list.appendChild(UI.el("div", { class: "ss-ranking__empty", text: text || "Select a beatmap to see its local ranking." }));
}

// ------------------------------------------------------------------ navigation

// Up/Down: through difficulties, continuing into the neighbouring set (wraps around).
function moveDiffSelection(delta) {
    var ids = SongSelect.visibleIds;
    if (!ids.length) return;
    var si = ids.indexOf(HighlightedSetId);
    var set = findSet(HighlightedSetId);
    if (si === -1 || !set) { selectSet(ids[0], { scroll: "smooth" }); return; }
    var order = diffOrderFor(set);
    var pos = order.indexOf(ensureSelectedDiff(set)) + delta;
    if (pos >= 0 && pos < order.length) {
        selectSet(set.id, { diffIndex: order[pos], scroll: "smooth" });
        return;
    }
    var next = findSet(ids[(si + (delta > 0 ? 1 : -1) + ids.length) % ids.length]);
    var nextOrder = diffOrderFor(next);
    selectSet(next.id, { diffIndex: delta > 0 ? nextOrder[0] : nextOrder[nextOrder.length - 1], scroll: "smooth" });
}

// Left/Right: previous/next set, keeping that set's remembered difficulty (wraps around).
function moveSetSelection(delta) {
    var ids = SongSelect.visibleIds;
    if (!ids.length) return;
    var si = ids.indexOf(HighlightedSetId);
    var ni = si === -1 ? 0 : (si + delta + ids.length) % ids.length;
    selectSet(ids[ni], { scroll: "smooth" });
}

function selectRandomSet() {
    var ids = SongSelect.visibleIds;
    if (!ids.length) return;
    var pool = ids.length > 1 ? ids.filter(function (id) { return id !== HighlightedSetId; }) : ids;
    selectSet(pool[Math.floor(Math.random() * pool.length)], { scroll: "smooth" });
}

function playSelectedDifficulty() {
    if (SongSelect.launching) return;
    var set = findSet(HighlightedSetId);
    if (!set || SongSelect.visibleIds.indexOf(String(set.id)) === -1) return;
    var diffIdx = ensureSelectedDiff(set);
    var btn = UI.$("ssPlayBtn");
    SongSelect.launching = true;
    if (btn) btn.classList.add("is-busy");
    Promise.resolve(selectDifficulty(set.id, diffIdx)).catch(function (err) {
        console.error(err);
    }).then(function () {
        SongSelect.launching = false;
        if (btn) btn.classList.remove("is-busy");
    });
}

function confirmDeleteSet(set) {
    var n = (set.difficulties || []).length;
    UI.confirm({
        title: "Delete \u201c" + (set.title || "Unknown Title") + "\u201d?",
        message: "Removes " + n + " difficult" + (n === 1 ? "y" : "ies") + " and the audio from your library. Local scores are kept.",
        confirmText: "Delete",
        danger: true
    }).then(function (ok) {
        if (!ok) return;
        var id = String(set.id);
        if (HighlightedSetId === id) {
            // Move the selection to a neighbour so the list doesn't jump back to the top.
            var ids = SongSelect.visibleIds, i = ids.indexOf(id);
            HighlightedSetId = ids[i + 1] || ids[i - 1] || null;
        }
        deleteBeatmapSet(set.id).then(function () {
            refreshLibrary();
            UI.toast("Deleted \u201c" + (set.title || "Unknown Title") + "\u201d", { type: "success" });
        }).catch(function (err) {
            console.error("Failed to delete beatmap set:", err);
            UI.toast("Couldn't delete the beatmap. See console for details.", { type: "error" });
        });
    });
}

function setIdFromEl(el) {
    var card = el.closest(".ss-set");
    return card ? card.dataset.setId : null;
}

UI.actions.register({
    ssSearch: function () { renderLibrary(); },
    ssFilterChange: function () { renderLibrary(); },
    ssClearSearch: function () {
        var input = UI.$("librarySearch");
        input.value = "";
        renderLibrary();
        input.focus();
    },
    ssSelectSet: function (el) {
        var id = setIdFromEl(el);
        if (id !== HighlightedSetId) selectSet(id, { scroll: "smooth" });
    },
    ssPickDiff: function (el) {
        var id = setIdFromEl(el);
        var idx = Number(el.dataset.diffIndex);
        var set = findSet(id);
        if (!set) return;
        if (id === HighlightedSetId && ensureSelectedDiff(set) === idx) playSelectedDifficulty();
        else selectSet(id, { diffIndex: idx });
    },
    ssDeleteSet: function (el) {
        var set = findSet(setIdFromEl(el));
        if (set) confirmDeleteSet(set);
    },
    ssPlay: function () { playSelectedDifficulty(); },
    ssRandom: function () { selectRandomSet(); },
    ssImport: function () { showImport(); },
    ssSettings: function () { showSettings(); }
});

// Keyboard shortcuts, active only on the song select screen with no modal open.
function onSongSelectKeydown(e) {
    if (e.defaultPrevented || !UI.screens.is("songSelect") || UI.modals.anyOpen() || UI.isInDialog(e.target)) return;
    if (e.altKey || e.metaKey) return;
    var search = UI.$("librarySearch");
    var inSearch = e.target === search;

    if ((e.ctrlKey && e.key.toLowerCase() === "f") || (!inSearch && e.key === "/")) {
        e.preventDefault();
        search.focus();
        search.select();
        return;
    }
    if (e.ctrlKey) return;
    // Other text fields / selects keep their own keys.
    if (!inSearch && UI.isTypingTarget(e.target)) return;

    switch (e.key) {
        case "ArrowDown": e.preventDefault(); moveDiffSelection(1); return;
        case "ArrowUp": e.preventDefault(); moveDiffSelection(-1); return;
        case "ArrowRight": if (inSearch) return; e.preventDefault(); moveSetSelection(1); return;
        case "ArrowLeft": if (inSearch) return; e.preventDefault(); moveSetSelection(-1); return;
        case "Enter":
            // Let Enter activate a focused button (e.g. Settings) instead of starting the map.
            if (!inSearch && e.target.closest && e.target.closest("button")) return;
            e.preventDefault();
            playSelectedDifficulty();
            return;
        case "F2": e.preventDefault(); selectRandomSet(); return;
        case "Escape":
            if (inSearch) {
                e.preventDefault();
                if (search.value) { search.value = ""; renderLibrary(); } else search.blur();
            }
            return;
    }
    // Typing anywhere starts a search (lazer behaviour). The key itself lands in the input.
    if (!inSearch && e.key.length === 1 && e.key !== " ") search.focus();
}

function initSongSelect() {
    var list = UI.$("beatmapList");
    if (list) list.addEventListener("scroll", requestCarouselUpdate, { passive: true });
    window.addEventListener("resize", requestCarouselUpdate);
    window.addEventListener("keydown", onSongSelectKeydown);
}

// ------------------------------------------------------------------ launching

async function selectDifficulty(setId, diffIndex) {
    var set = LibrarySets.find(function (s) { return s.id === setId; });
    if (!set) return;
    var diff = set.difficulties[diffIndex];
    if (!diff) return;

    try {
        setBeatmapFromText(diff.osuText);
    } catch (err) {
        UI.toast("Couldn't read this beatmap: " + err.message, { type: "error" });
        console.error(err);
        return;
    }
    CurrentBeatmapMeta = {
        title: set.title || "Unknown Title",
        artist: set.artist || "Unknown Artist",
        creator: diff.creator || "Unknown",
        version: diff.version || diff.filename || "",
        starRating: Number(diff.starRating) || 0
    };
    CurrentSetId = set.id;
    CurrentDiffIndex = diffIndex;

    var audioBlob = diff.audioBlob || set.audioBlob;
    if (!audioBlob) {
        UI.toast("This difficulty has no audio. Try importing the beatmap again.", { type: "error" });
        return;
    }

    try {
        await audio1.load(audioBlob);
    } catch (err) {
        UI.toast("Couldn't decode the audio: " + err.message, { type: "error" });
        console.error(err);
        return;
    }

    try {
        await pixiReady;
    } catch (err) {
        UI.toast("The WebGL renderer couldn't start: " + err.message, { type: "error", duration: 0 });
        return;
    }

    UI.modals.close("settings");
    launchGameplay(); // switches to the gameplay screen in applyGameSettings()
}
