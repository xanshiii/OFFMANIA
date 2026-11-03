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

// Modals share #modalBackdrop. onDismiss runs for backdrop clicks and decides what "dismiss" means.
UI.modals.useBackdrop("modalBackdrop");
UI.modals.register("import", "importDiv", { onDismiss: function () { cancelImport(); } });
UI.modals.register("manualImport", "manualImportDiv", { onDismiss: function () { cancelManualImport(); } });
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
    UI.modals.open("pause");
}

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

function showSettings() {
    populateSkinUI();
    populateSkinList();
    UI.modals.open("settings");
}

function showImport() {
    var uploadOszMulti = document.getElementById("uploadOszMulti");
    if (uploadOszMulti) uploadOszMulti.value = "";
    updateFileSummary("uploadOszMulti", "oszFileSummary");
    UI.modals.close("manualImport");
    UI.modals.open("import");
}

function cancelImport() {
    UI.modals.close("import");
}

function showManualImport() {
    var uploadOsuMulti = document.getElementById("uploadOsuMulti");
    var uploadAudioImport = document.getElementById("uploadAudioImport");
    if (uploadOsuMulti) uploadOsuMulti.value = "";
    if (uploadAudioImport) uploadAudioImport.value = "";
    updateFileSummary("uploadOsuMulti", "osuFileSummary");
    updateFileSummary("uploadAudioImport", "audioFileSummary");
    UI.modals.close("import");
    UI.modals.open("manualImport");
}

function cancelManualImport() {
    UI.modals.close("manualImport");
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
