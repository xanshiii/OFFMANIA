"use strict";
// Modals, pause menu and navigation between screens.
//
// Visibility goes through UI.screens / UI.modals (js/ui/screens.js). Never read or write
// style.display on these elements directly: the manager is the source of truth for what is open.

// Screens are mutually exclusive; showing one hides the others.
UI.screens.register("songSelect", [{ el: "libraryDiv", display: "flex" }], { active: true });
UI.screens.register("gameplay", [
    { el: "canvasdiv", display: "grid" },
    { el: function () { return screenHUD; }, display: "block" }   // created in js/hud.js
]);
UI.screens.register("results", [{ el: "resultsDiv", display: "flex" }]);

// onDismiss runs for backdrop clicks and Esc, and decides what "dismiss" means.
// All modals are native <dialog>s with their own ::backdrop.
UI.modals.useBackdrop("modalBackdrop");
UI.modals.register("import", "importDialog", { onDismiss: function () { cancelImport(); } });
UI.modals.register("settings", "settingsDiv", { onDismiss: function () { backToLibrary(); } });
UI.modals.register("offsetWizard", "offsetWizardDiv", {
    // A stray click outside the tap pad shouldn't throw away a calibration run in progress.
    onDismiss: function () { if (!isOffsetWizardRunning()) closeOffsetWizard(); }
});
UI.modals.register("pause", "pauseMenuDiv", { onDismiss: function () { resumeGameplay(); } });

// Kept as a global for any remaining callers; the backdrop itself is wired by UI.modals.useBackdrop.
function closeActiveModal() {
    UI.modals.dismissTop();
}

var pauseMenuOpen = false; // read every frame by the game loop, kept in sync with the "pause" modal

function togglePauseMenu() {
    if (pauseMenuOpen) resumeGameplay(); else openPauseMenu();
}

function openPauseMenu() {
    if (pauseMenuOpen) return;
    pauseMenuOpen = true;
    if (audio1 && !audio1.paused) audio1.pause();
    lastPlaytimeFrame = 0;
    savePlaytime();
    var meta = CurrentBeatmapMeta || {};
    UI.$("pauseSongText").textContent = (meta.artist ? meta.artist + " \u2013 " : "") + (meta.title || "") +
        (meta.version ? "  [" + meta.version + "]" : "");
    UI.$("pauseKeyHint").textContent = keyCodeToLabel(pauseKey);
    UI.modals.open("pause");
    // Focus the dialog, not a button: a lane key such as Space must not press "Retry".
    UI.$("pauseMenuDiv").focus();
}

// Up/Down move between the pause buttons (wrapping); Enter/Space then press the focused one.
function onPauseMenuKeydown(e) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    var buttons = UI.$$(".pause__btn", UI.$("pauseMenuDiv"));
    var i = buttons.indexOf(document.activeElement);
    var next = i === -1 ? (e.key === "ArrowDown" ? 0 : buttons.length - 1)
        : (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
}
UI.$("pauseMenuDiv").addEventListener("keydown", onPauseMenuKeydown);

function hidePauseMenu() {
    pauseMenuOpen = false;
    UI.modals.close("pause");
}

function resumeGameplay() {
    if (!pauseMenuOpen) return;
    hidePauseMenu();
    lastPlaytimeFrame = 0;
    if (!audio1 || audio1.ended) return;
    leadInLastFrame = 0;
    // During the lead-in the song hasn't started yet; startTime() will play it when preTime reaches 0.
    if (preTime <= 0) audio1.play();
    startTime();
}

function restartMap() {
    if (!Beatmap) return;
    hidePauseMenu();
    removeKeyListener();
    if (audio1) {
        audio1.pause();
        audio1.currentTime = 0;
    }
    launchGameplay();
}

function quitToSongSelect() {
    hidePauseMenu();
    removeKeyListener();
    if (audio1) {
        audio1.pause();
        audio1.currentTime = 0;
    }
    lastPlaytimeFrame = 0;
    savePlaytime();
    backToLibrary();
}

function showSettingsTab(tab) {
    var tabs = {
        gameplay: ["settingsTabGameplay", "settingsTabBtnGameplay"],
        skin: ["settingsTabSkin", "settingsTabBtnSkin"],
        keybinds: ["settingsTabKeybinds", "settingsTabBtnKeybinds"],
        data: ["settingsTabData", "settingsTabBtnData"]
    };
    if (!tabs[tab]) tab = "gameplay";
    for (var key in tabs) {
        var active = key === tab;
        var panel = UI.$(tabs[key][0]);
        var btn = UI.$(tabs[key][1]);
        if (panel) panel.hidden = !active;
        if (btn) btn.setAttribute("aria-pressed", active ? "true" : "false");
    }
}

function showSettings() {
    populateSkinUI();
    populateSkinList();
    UI.modals.open("settings");
}

// The import dialog has two tabs: "osz" (#importDiv) and "manual" (#manualImportDiv).
function showImportTab(tab) {
    var manual = tab === "manual";
    UI.$("importDiv").hidden = manual;
    UI.$("manualImportDiv").hidden = !manual;
    UI.$("importTabOsz").setAttribute("aria-pressed", manual ? "false" : "true");
    UI.$("importTabManual").setAttribute("aria-pressed", manual ? "true" : "false");
    updateImportValidity();
}

function resetImportInputs() {
    ["uploadOszMulti", "uploadOsuMulti", "uploadAudioImport"].forEach(function (id) {
        var input = UI.$(id);
        if (input) input.value = "";
    });
    updateFileSummary("uploadOszMulti", "oszFileSummary");
    updateFileSummary("uploadOsuMulti", "osuFileSummary");
    updateFileSummary("uploadAudioImport", "audioFileSummary");
}

function openImportDialog(tab) {
    if (!UI.modals.isOpen("import") && !importInProgress) resetImportInputs();
    showImportTab(tab);
    UI.modals.open("import");
}

function showImport() { openImportDialog("osz"); }
function showManualImport() { openImportDialog("manual"); }

function cancelImport() {
    UI.modals.close("import");
}

// Kept for existing callers; both tabs live in the same dialog now.
function cancelManualImport() {
    cancelImport();
}

function backToLibrary() {
    // Save while Settings is still open: saveAllSettings() pulls pending skin edits from its inputs.
    if (UI.modals.isOpen("settings")) {
        saveAllSettings();
    }
    UI.modals.close("settings");
    UI.screens.show("songSelect");
    refreshLibrary();
    updatePlaytimeDisplay();
}

UI.actions.register({
    pauseContinue: function () { resumeGameplay(); },
    pauseRetry: function () { restartMap(); },
    pauseQuit: function () { quitToSongSelect(); },
    importTab: function (el) { showImportTab(el.dataset.arg); },
    importClose: function () { cancelImport(); },
    settingsTab: function (el) { showSettingsTab(el.dataset.arg); },
    settingsClose: function () { backToLibrary(); }
});
