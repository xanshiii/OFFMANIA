"use strict";
// Gameplay settings: applying, saving/loading, and danger-zone data clearing.

function confirmClearAllScores() {
    UI.confirm({
        title: "Clear all scores?",
        message: "This permanently deletes every local score, grade and play history entry. It can't be undone.",
        confirmText: "Clear scores",
        danger: true,
        requirePhrase: "deletescoresplsmommy"
    }).then(function (ok) {
        if (!ok) return;
        clearAllScores().then(function () {
            BestScoreCache = {};
            refreshLibrary(); // redraws best grades and the leaderboard
            UI.toast("All local scores and play history have been cleared.", { type: "success" });
        }).catch(function (err) {
            console.error("Failed to clear scores:", err);
            UI.toast("Couldn't clear score data. See console for details.", { type: "error" });
        });
    });
}

function confirmClearAllBeatmaps() {
    UI.confirm({
        title: "Clear the beatmap library?",
        message: "This permanently deletes every imported beatmap and its audio. Scores are kept. It can't be undone.",
        confirmText: "Clear library",
        danger: true,
        requirePhrase: "deletemapsplsmommy"
    }).then(function (ok) {
        if (!ok) return;
        clearAllBeatmapSets().then(function () {
            refreshLibrary();
            UI.toast("All beatmap data has been cleared.", { type: "success" });
        }).catch(function (err) {
            console.error("Failed to clear beatmap library:", err);
            UI.toast("Couldn't clear beatmap data. See console for details.", { type: "error" });
        });
    });
}

function applyGameSettings() {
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

    // Shows the canvas + screen HUD and hides song select / results.
    UI.screens.show("gameplay");
    var canvasdiv = document.getElementById("canvasdiv");
    canvasdiv.style.width = String(canvasWidth * Scale / 100) + "px";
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
    return UI.modals.isOpen("settings");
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
