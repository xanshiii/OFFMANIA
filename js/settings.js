"use strict";
// Gameplay settings: applying, saving/loading, and danger-zone data clearing.

function confirmClearAllScores() {
    var CONFIRM_PHRASE = "deletescoresplsmommy";
    var typed = prompt(
        "This will permanently delete ALL local scores, grades and play history.\n" +
        "Type \"" + CONFIRM_PHRASE + "\" to confirm:"
    );
    if (typed === null) return; 
    if (typed !== CONFIRM_PHRASE) {
        alert("Confirmation text didn't match. Nothing was deleted.");
        return;
    }
    clearAllScores().then(function () {
        BestScoreCache = {};
        refreshLibrary();
        if (HighlightedSetId != null) {
            var set = LibrarySets.find(function (s) { return String(s.id) === HighlightedSetId; });
            if (set) renderLocalLeaderboard(set);
        }
        alert("All local scores and play history have been cleared.");
    }).catch(function (err) {
        console.error("Failed to clear scores:", err);
        alert("Failed to clear score data. See console for details.");
    });
}

function confirmClearAllBeatmaps() {
    var CONFIRM_PHRASE = "deletemapsplsmommy";
    var typed = prompt(
        "This will permanently delete ALL imported beatmaps.\n" +
        "Type \"" + CONFIRM_PHRASE + "\" to confirm:"
    );
    if (typed === null) return; 
    if (typed !== CONFIRM_PHRASE) {
        alert("Confirmation text didn't match. Nothing was deleted.");
        return;
    }
    clearAllBeatmapSets().then(function () {
        refreshLibrary();
        alert("All beatmap data has been cleared.");
    }).catch(function (err) {
        console.error("Failed to clear beatmap library:", err);
        alert("Failed to clear beatmap data. See console for details.");
    });
}

function applyGameSettings() {
    var resultsDiv = document.getElementById("resultsDiv");
    if (resultsDiv) resultsDiv.style.display = "none";
    Scale = Number(document.getElementById("inputScale").value);
    if (!(Scale > 0)) Scale = 100; // blank/invalid zoom would collapse the canvas

    var laneWidthEl = document.getElementById("laneWidthInput");
    if (laneWidthEl && laneWidthEl.value !== "") laneWidth = Number(laneWidthEl.value);
    var canvasWidth = laneWidth * 4;
    // Renders at devicePixelRatio * zoom and sets the canvas CSS size (renderer.js).
    resizePlayfield(canvasWidth, Scale / 100);
    // Lay out and show the receptors now so they're visible during the lead-in.
    updatePlayfieldMetrics();
    draw_Receptors();
    pixiApp.renderer.render(pixiApp.stage);

    var canvasdiv = document.getElementById("canvasdiv");
    canvasdiv.style.display = "grid";
    canvasdiv.style.width = String(canvasWidth * Scale / 100) + "px";
    screenHUD.style.display = "block";
    pixiCanvas.style.border = "4px solid #000";
    scrollDuration = Number(document.getElementById("scrollDurationInput").value);
    if (!(scrollDuration > 0)) scrollDuration = 500; // blank/invalid input would divide by zero or flip the scroll
    scrollMode = document.getElementById("scrollModeInput").value === "cmod" ? "cmod" : "sv";
    offset = Number(document.getElementById("inputOffset").value);
}

var gameplaySettingsInputIds = [
    "inputScale", "scrollDurationInput", "scrollModeInput", "inputOffset"
];

// Explains what "Note Visible Time" means in the selected scroll mode.
function updateScrollModeFields() {
    var modeEl = document.getElementById("scrollModeInput");
    if (!modeEl) return;
    var hint = document.getElementById("scrollModeHint");
    if (hint) {
        hint.textContent = modeEl.value === "cmod"
            ? "Practice mod: every note takes exactly this long to travel from the top of the playfield to the hit line. SV is ignored."
            : "Notes take this long to reach the hit line at 1x SV and the map's main BPM, on every map. Sections at a different BPM, and the map's SV (speed-ups, slowdowns, stops), change the speed as in osu!mania.";
    }
}

// Saved settings from before the SV rework used "constant" for the no-SV mode, which is now
// "cmod". The old "bpm" mode has no equivalent and falls back to the default option ("sv").
function migrateGameplaySettings() {
    try {
        var saved = JSON.parse(localStorage.getItem("gameplaySettings"));
        if (saved && saved.scrollModeInput === "constant") {
            saved.scrollModeInput = "cmod";
            localStorage.setItem("gameplaySettings", JSON.stringify(saved));
        }
    } catch (e) {  }
}

var libraryPrefsInputIds = ["librarySort", "libraryGroup"];

function saveInputValues(storageKey, ids) {
    var values = {};
    ids.forEach(function (id) {
        var el = document.getElementById(id);
        if (el) values[id] = el.value;
    });
    try {
        localStorage.setItem(storageKey, JSON.stringify(values));
    } catch (e) {
        console.error("Failed to save " + storageKey + ":", e);
    }
}

function loadInputValues(storageKey, ids) {
    try {
        var saved = JSON.parse(localStorage.getItem(storageKey));
        if (!saved || typeof saved !== "object") return;
        ids.forEach(function (id) {
            var el = document.getElementById(id);
            if (!el || typeof saved[id] !== "string") return;
            // Don't blank out a <select> with a value that no longer exists as an option.
            if (el.tagName === "SELECT" &&
                !Array.prototype.some.call(el.options, function (o) { return o.value === saved[id]; })) return;
            el.value = saved[id];
        });
    } catch (e) {  }
}

function saveGameplaySettings() {
    saveInputValues("gameplaySettings", gameplaySettingsInputIds);
}

function loadGameplaySettings() {
    migrateGameplaySettings();
    loadInputValues("gameplaySettings", gameplaySettingsInputIds);
    updateScrollModeFields();
}

function saveLibraryPrefs() {
    saveInputValues("libraryPrefs", libraryPrefsInputIds);
}

function loadLibraryPrefs() {
    loadInputValues("libraryPrefs", libraryPrefsInputIds);
}

// Save immediately whenever any of these inputs changes, so nothing is lost if the
// page is closed/reloaded before the settings modal is dismissed.
function wireSettingsAutosave() {
    gameplaySettingsInputIds.forEach(function (id) {
        var el = document.getElementById(id);
        if (!el) return;
        el.addEventListener("input", saveGameplaySettings);
        el.addEventListener("change", saveGameplaySettings);
    });
    libraryPrefsInputIds.forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.addEventListener("change", saveLibraryPrefs);
    });
}

function isSettingsOpen() {
    var div = document.getElementById("settingsDiv");
    return !!div && div.style.display === "flex";
}

function saveAllSettings() {
    // Note width/height only commit to ActiveSkin on "change" (blur); pull in any
    // pending edits while the settings modal is open so they're not dropped.
    if (isSettingsOpen()) onSkinChange();
    saveGameplaySettings();
    saveLibraryPrefs();
    saveActiveSkin();
    saveBindKeys();
    savePauseKey();
}
