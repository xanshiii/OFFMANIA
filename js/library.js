"use strict";
// Song select: library rendering, carousel, selected song panel, local leaderboard and difficulty selection.

function refreshLibrary() {
    Promise.all([getAllBeatmapSets(), getAllBestScores()]).then(function (results) {
        LibrarySets = results[0];
        BestScoreCache = results[1];
        renderLibrary();
    }).catch(function (err) {
        console.error("Failed to load beatmap library:", err);
    });
}

function hashHue(str) {
    var h = 0;
    str = String(str || "");
    for (var i = 0; i < str.length; i++) {
        h = (h << 5) - h + str.charCodeAt(i);
        h |= 0;
    }
    return Math.abs(h) % 360;
}

function initialsForTitle(title) {
    var words = String(title || "?").trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return "?";
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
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

function topStarRating(set) {
    var diffs = set.difficulties || [];
    var top = 0;
    for (var i = 0; i < diffs.length; i++) {
        var r = Number(diffs[i].starRating) || 0;
        if (r > top) top = r;
    }
    return top;
}

function renderLibrary() {
    var list = document.getElementById("beatmapList");
    if (!list) return;
    list.innerHTML = "";

    var searchEl = document.getElementById("librarySearch");
    var sortEl = document.getElementById("librarySort");
    var query = searchEl ? searchEl.value.trim().toLowerCase() : "";
    var sortMode = sortEl ? sortEl.value : "title";

    var countEl = document.getElementById("libraryCount");
    var total = LibrarySets.length;

    var filteredSets = LibrarySets.filter(function (set) {
        if (!query) return true;
        var haystack = (String(set.title || "") + " " + String(set.artist || "")).toLowerCase();
        return haystack.indexOf(query) !== -1;
    });

    if (countEl) {
        if (query) {
            countEl.textContent = filteredSets.length + " of " + total + " beatmap" + (total === 1 ? "" : "s");
        } else {
            countEl.textContent = total + " beatmap" + (total === 1 ? "" : "s");
        }
    }

    if (total === 0) {
        var empty = document.createElement("div");
        empty.className = "emptyHint";
        empty.innerHTML =
            '<div class="emptyIcon">&#127925;</div>' +
            '<div>No beatmaps imported yet.</div>' +
            '<button type="button" class="emptyAction" onclick="showImport()">+ Import your first beatmap</button>';
        list.appendChild(empty);
        return;
    }

    if (filteredSets.length === 0) {
        var noMatch = document.createElement("div");
        noMatch.className = "emptyHint";
        noMatch.innerHTML =
            '<div class="emptyIcon">&#128269;</div>' +
            '<div>No beatmaps match &ldquo;' + escapeHtml(query) + '&rdquo;.</div>';
        list.appendChild(noMatch);
        return;
    }

    var sortedSets = filteredSets.slice().sort(function (a, b) {
        switch (sortMode) {
            case "artist":
                return String(a.artist || "").localeCompare(String(b.artist || ""), undefined, { sensitivity: "base" });
            case "date":
                return (Number(b.dateAdded) || 0) - (Number(a.dateAdded) || 0);
            case "diff":
                return topStarRating(b) - topStarRating(a);
            case "title":
            default:
                return String(a.title || "").localeCompare(String(b.title || ""), undefined, { sensitivity: "base" });
        }
    });

    sortedSets.forEach(function (set) {
        var hue = hashHue((set.title || "") + "|" + (set.artist || ""));
        var diffCount = (set.difficulties || []).length;
        var topRating = topStarRating(set);
        var topColor = starRatingColor(topRating);

        var panel = document.createElement("div");
        panel.className = "beatmapPanel";
        panel.style.setProperty("--hue", hue);
        panel.dataset.setId = set.id;

        var header = document.createElement("div");
        header.className = "beatmapHeader";

        var infoEl = document.createElement("div");
        infoEl.className = "beatmapInfo";

        var titleEl = document.createElement("div");
        titleEl.className = "beatmapTitle";
        titleEl.textContent = set.title || "Unknown Title";

        var artistEl = document.createElement("div");
        artistEl.className = "beatmapArtist";
        artistEl.textContent = "Artist: " + (set.artist || "Unknown Artist");

        var metaEl = document.createElement("div");
        metaEl.className = "beatmapMeta";

        var diffCountChip = document.createElement("span");
        diffCountChip.className = "metaChip";
        diffCountChip.textContent = "Difficulties: " + diffCount;
        metaEl.appendChild(diffCountChip);

        var durationChip = document.createElement("span");
        durationChip.className = "metaChip";
        durationChip.textContent = "Duration: --:--";
        metaEl.appendChild(durationChip);
        getSetDuration(set).then(function (seconds) {
            if (!document.body.contains(durationChip)) return;
            durationChip.textContent = "Duration: " + formatDuration(seconds);
        });

        infoEl.appendChild(titleEl);
        infoEl.appendChild(artistEl);
        infoEl.appendChild(metaEl);

        var delBtn = document.createElement("button");
        delBtn.className = "deleteSetBtn";
        delBtn.textContent = "\u00D7";
        delBtn.title = "Remove from library";
        delBtn.addEventListener("animationend", function () {
            delBtn.classList.remove("confirmDelete");
        });
        delBtn.onclick = function (ev) {
            ev.stopPropagation();
            if (delBtn.classList.contains("confirmDelete")) {
                deleteBeatmapSet(set.id).then(refreshLibrary);
                return;
            }
            delBtn.classList.add("confirmDelete");
        };

        header.appendChild(infoEl);
        header.appendChild(delBtn);
        header.onclick = function () { toggleBeatmapPanel(panel, set); };
        panel.appendChild(header);

        if (HighlightedSetId === String(set.id)) {
            panel.classList.add("expanded", "centered");
        }

        var diffList = document.createElement("div");
        diffList.className = "diffList";

        var diffOrder = (set.difficulties || []).map(function (diff, dIdx) { return dIdx; });
        diffOrder.sort(function (ia, ib) {
            var ra = Number(set.difficulties[ia].starRating) || 0;
            var rb = Number(set.difficulties[ib].starRating) || 0;
            return ra - rb;
        });

        if (SelectedDiffBySet[set.id] === undefined) {
            var topIdx = diffOrder.length ? diffOrder[diffOrder.length - 1] : 0;
            SelectedDiffBySet[set.id] = topIdx;
        }

        diffOrder.forEach(function (dIdx) {
            var diff = set.difficulties[dIdx];
            var rating = Number(diff.starRating) || 0;
            var color = starRatingColor(rating);
            var isSelected = SelectedDiffBySet[set.id] === dIdx;

            var diffRow = document.createElement("div");
            diffRow.className = "diffRow" + (isSelected ? " selected" : "");
            diffRow.style.setProperty("--star-color", color);

            var nameEl = document.createElement("span");
            nameEl.className = "diffName";
            nameEl.textContent = (isSelected ? "Selected " : "Unselected ") +
                (diff.version || diff.filename) + " by " + (diff.creator || "Unknown");

            var starEl = document.createElement("span");
            starEl.className = "diffStar";
            starEl.textContent = "Stars:" + rating.toFixed(2);

            diffRow.appendChild(nameEl);

            var best = BestScoreCache[set.id + ":" + dIdx];
            if (best) {
                var gradeEl = document.createElement("span");
                gradeEl.className = "diffStar";
                gradeEl.style.color = GRADE_COLORS[best.grade] || "#fff";
                gradeEl.textContent = best.grade + " " + Math.round(best.score).toLocaleString();
                diffRow.appendChild(gradeEl);
            }

            diffRow.appendChild(starEl);
            diffRow.onclick = function (ev) {
                ev.stopPropagation();
                SelectedDiffBySet[set.id] = dIdx;
                selectDifficulty(set.id, dIdx);
            };
            diffList.appendChild(diffRow);
        });
        panel.appendChild(diffList);

        list.appendChild(panel);
    });

    requestAnimationFrame(function () { requestAnimationFrame(updateCarousel); });
}

function toggleBeatmapPanel(panel, set) {
    var list = document.getElementById("beatmapList");
    var isExpanding = !panel.classList.contains("expanded");

    if (list) {
        list.querySelectorAll(".beatmapPanel.expanded").forEach(function (p) {
            if (p !== panel) p.classList.remove("expanded", "centered");
        });
    }

    panel.classList.toggle("expanded", isExpanding);
    panel.classList.toggle("centered", isExpanding);

    if (isExpanding) {
        HighlightedSetId = String(set.id);
        updateSelectedInfoPanel(set);
    } else if (HighlightedSetId === String(set.id)) {
        HighlightedSetId = null;
        clearLocalLeaderboard();
    }
}

function updateCarousel() {
    var list = document.getElementById("beatmapList");
    if (!list) return;
    var panels = list.querySelectorAll(".beatmapPanel");
    if (panels.length === 0) return;

    var screenCenter = window.innerHeight / 2;
    var maxDist = Math.max(window.innerHeight / 2, 200);
    var maxIndent = 90; 

    panels.forEach(function (panel) {
        var rect = panel.getBoundingClientRect();
        var panelCenter = rect.top + rect.height / 2;
        var dist = Math.abs(panelCenter - screenCenter);
        var t = Math.min(dist / maxDist, 1);
        var indent = maxIndent * (1 - Math.cos(t * Math.PI / 2));
        panel.style.marginLeft = indent.toFixed(1) + "px";
    });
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

function updateSelectedInfoPanel(set) {
    var titleEl = document.getElementById("selectedTitleText");
    var artistEl = document.getElementById("selectedArtistText");
    var starsEl = document.getElementById("selectedStarsText");
    var durationEl = document.getElementById("selectedDurationText");

    if (titleEl) titleEl.textContent = set.title || "Unknown Title";
    if (artistEl) artistEl.textContent = "[" + (set.artist || "Unknown Artist") + "]";

    var diffIdx = SelectedDiffBySet[set.id];
    var diff = (set.difficulties || [])[diffIdx];
    var rating = diff ? Number(diff.starRating) || 0 : topStarRating(set);
    if (starsEl) starsEl.textContent = "Stars:" + rating.toFixed(2);

    if (durationEl) {
        durationEl.textContent = "Duration: --:--";
        getSetDuration(set).then(function (seconds) {
            if (HighlightedSetId !== String(set.id)) return;
            durationEl.textContent = "Duration: " + formatDuration(seconds);
        });
    }

    renderLocalLeaderboard(set);
}

async function getTopScoresForDiff(setId, diffIndex, limit) {
    var rows = await beatmapDb.table(SCORES_STORE_NAME)
        .where("[setId+diffIndex]").equals([setId, diffIndex]).toArray();
    rows.sort(function (a, b) { return b.score - a.score; });
    return limit ? rows.slice(0, limit) : rows;
}

function renderLocalLeaderboard(set) {
    var list = document.getElementById("localLeaderboardList");
    if (!list) return;
    var diffIdx = SelectedDiffBySet[set.id];
    if (diffIdx === undefined) diffIdx = 0;

    getTopScoresForDiff(set.id, diffIdx, 5).then(function (rows) {
        if (HighlightedSetId !== String(set.id)) return;
        if (SelectedDiffBySet[set.id] !== diffIdx) return;

        list.innerHTML = "";
        if (!rows.length) {
            var empty = document.createElement("div");
            empty.className = "leaderboardPlaceholder";
            empty.textContent = "No local scores yet for this difficulty. Play it to set the first record!";
            list.appendChild(empty);
            return;
        }

        rows.forEach(function (r, i) {
            var row = document.createElement("div");
            row.className = "leaderboardRow";

            var rank = document.createElement("div");
            rank.className = "leaderboardRank";
            rank.textContent = "#" + (i + 1);

            var grade = document.createElement("div");
            grade.className = "leaderboardGrade";
            grade.style.color = GRADE_COLORS[r.grade] || "#fff";
            grade.textContent = r.grade;

            var info = document.createElement("div");
            info.className = "leaderboardInfo";

            var scoreEl = document.createElement("div");
            scoreEl.className = "leaderboardScore";
            scoreEl.textContent = Math.round(r.score).toLocaleString();

            var subEl = document.createElement("div");
            subEl.className = "leaderboardSub";
            subEl.textContent =
                (r.accuracy * 100).toFixed(2) + "%  \u00b7  " + r.maxCombo + "x" + (r.isFullCombo ? " FC" : "") +
                "  \u00b7  " + new Date(r.playedAt).toLocaleDateString();

            info.appendChild(scoreEl);
            info.appendChild(subEl);
            row.appendChild(rank);
            row.appendChild(grade);
            row.appendChild(info);
            list.appendChild(row);
        });
    }).catch(function (err) {
        console.error("Failed to load local leaderboard:", err);
    });
}

function clearLocalLeaderboard() {
    var list = document.getElementById("localLeaderboardList");
    if (!list) return;
    list.innerHTML = '<div class="leaderboardPlaceholder">Select a song to view its local leaderboard.</div>';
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

function formatDuration(seconds) {
    if (seconds == null || isNaN(seconds)) return "--:--";
    seconds = Math.round(seconds);
    var m = Math.floor(seconds / 60);
    var s = seconds % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
}

async function selectDifficulty(setId, diffIndex) {
    var set = LibrarySets.find(function (s) { return s.id === setId; });
    if (!set) return;
    var diff = set.difficulties[diffIndex];
    if (!diff) return;

    try {
        setBeatmapFromText(diff.osuText);
    } catch (err) {
        alert("Error parsing beatmap: " + err.message);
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
        alert("Error: no audio found for this difficulty.");
        return;
    }

    try {
        await audio1.load(audioBlob);
    } catch (err) {
        alert("Error decoding audio: " + err.message);
        console.error(err);
        return;
    }

    try {
        await pixiReady;
    } catch (err) {
        alert("Error: the WebGL renderer could not be started: " + err.message);
        return;
    }

    document.getElementById("libraryDiv").style.display = "none";
    hideModalBackdrop();
    document.getElementById("settingsDiv").style.display = "none";
    launchGameplay();
}
