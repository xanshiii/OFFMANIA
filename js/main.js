"use strict";
// Startup. Loaded last so every function/global from the other files exists before anything runs.

(function initImportDropZones() {
    wireDropZone("oszDropZone", "uploadOszMulti", "oszFileSummary");
    wireDropZone("osuDropZone", "uploadOsuMulti", "osuFileSummary");
    wireDropZone("audioDropZone", "uploadAudioImport", "audioFileSummary");
})();

window.addEventListener("beforeunload", savePlaytime);

loadLibraryPrefs();
initSongSelect();
refreshLibrary();
loadPlaytime();
updatePlaytimeDisplay();

loadBindKeys();
updateBindLabels();
loadGameplaySettings();
wireSettingsAutosave();

loadActiveSkin();
applyActiveSkin();

// Registered last so a startup failure can never overwrite saved settings with defaults.
window.addEventListener("beforeunload", saveAllSettings);
