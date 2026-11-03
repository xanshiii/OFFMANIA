"use strict";
// Startup. Loaded last so every function/global from the other files exists before anything runs.

(function initImportDropZones() {
    wireDropZone("oszDropZone", "uploadOszMulti", "oszFileSummary");
    wireDropZone("osuDropZone", "uploadOsuMulti", "osuFileSummary");
    wireDropZone("audioDropZone", "uploadAudioImport", "audioFileSummary");
})();

window.addEventListener("beforeunload", savePlaytime);

loadLibraryPrefs();
refreshLibrary();
loadPlaytime();
updatePlaytimeDisplay();

(function () {
    var listEl = document.getElementById("beatmapList");
    if (listEl) listEl.addEventListener("scroll", requestCarouselUpdate, { passive: true });
    window.addEventListener("resize", requestCarouselUpdate);
})();

loadBindKeys();
updateBindLabels();
loadGameplaySettings();
wireSettingsAutosave();

loadActiveSkin();
applyActiveSkin();

// Registered last so a startup failure can never overwrite saved settings with defaults.
window.addEventListener("beforeunload", saveAllSettings);
