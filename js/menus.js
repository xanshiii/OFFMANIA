"use strict";
// Modals, pause menu and navigation between screens.

function showModalBackdrop() {
    var backdrop = document.getElementById("modalBackdrop");
    if (backdrop) backdrop.style.display = "block";
}

function hideModalBackdrop() {
    var backdrop = document.getElementById("modalBackdrop");
    if (backdrop) backdrop.style.display = "none";
}

function closeActiveModal() {
    // A stray click outside the tap pad shouldn't throw away a calibration run in progress.
    if (isOffsetWizardOpen()) { if (!isOffsetWizardRunning()) closeOffsetWizard(); return; }
    if (document.getElementById("importDiv").style.display === "flex") { cancelImport(); return; }
    if (document.getElementById("manualImportDiv").style.display === "flex") { cancelManualImport(); return; }
    if (document.getElementById("settingsDiv").style.display === "flex") { backToLibrary(); return; }
    if (document.getElementById("pauseMenuDiv").style.display === "flex") { resumeGameplay(); return; }
}

var pauseMenuOpen = false;

function togglePauseMenu() {
    if (pauseMenuOpen) resumeGameplay(); else openPauseMenu();
}

function openPauseMenu() {
    if (pauseMenuOpen) return;
    pauseMenuOpen = true;
    if (audio1 && !audio1.paused) audio1.pause();
    lastPlaytimeFrame = 0;
    savePlaytime();
    showModalBackdrop();
    document.getElementById("pauseMenuDiv").style.display = "flex";
}

function hidePauseMenu() {
    pauseMenuOpen = false;
    var menu = document.getElementById("pauseMenuDiv");
    if (menu) menu.style.display = "none";
    hideModalBackdrop();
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
    showModalBackdrop();
    populateSkinUI();
    populateSkinList();
    document.getElementById("settingsDiv").style.display = "flex";
}

function showImport() {
    var uploadOszMulti = document.getElementById("uploadOszMulti");
    if (uploadOszMulti) uploadOszMulti.value = "";
    updateFileSummary("uploadOszMulti", "oszFileSummary");
    showModalBackdrop();
    document.getElementById("manualImportDiv").style.display = "none";
    document.getElementById("importDiv").style.display = "flex";
}

function cancelImport() {
    document.getElementById("importDiv").style.display = "none";
    hideModalBackdrop();
}

function showManualImport() {
    var uploadOsuMulti = document.getElementById("uploadOsuMulti");
    var uploadAudioImport = document.getElementById("uploadAudioImport");
    if (uploadOsuMulti) uploadOsuMulti.value = "";
    if (uploadAudioImport) uploadAudioImport.value = "";
    updateFileSummary("uploadOsuMulti", "osuFileSummary");
    updateFileSummary("uploadAudioImport", "audioFileSummary");
    showModalBackdrop();
    document.getElementById("importDiv").style.display = "none";
    document.getElementById("manualImportDiv").style.display = "flex";
}

function cancelManualImport() {
    document.getElementById("manualImportDiv").style.display = "none";
    hideModalBackdrop();
}

function backToLibrary() {
    if (document.getElementById("settingsDiv").style.display === "flex") {
        saveAllSettings();
    }
    document.getElementById("settingsDiv").style.display = "none";
    hideModalBackdrop();
    document.getElementById("canvasdiv").style.display = "none";
    screenHUD.style.display = "none";
    document.getElementById("libraryDiv").style.display = "flex";
    refreshLibrary();
    updatePlaytimeDisplay();
}
