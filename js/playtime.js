"use strict";
// Total playtime tracking and display.

function savePlaytime() {
    localStorage.setItem("totalPlaytimeMs", String(totalPlaytimeMs));
}

function loadPlaytime() {
    var saved = Number(localStorage.getItem("totalPlaytimeMs"));
    totalPlaytimeMs = isNaN(saved) ? 0 : saved;
}

function formatPlaytime(ms) {
    var totalSeconds = Math.floor(ms / 1000);
    var h = Math.floor(totalSeconds / 3600);
    var m = Math.floor((totalSeconds % 3600) / 60);
    var s = totalSeconds % 60;
    if (h > 0) return h + "h " + m + "m";
    if (m > 0) return m + "m " + s + "s";
    return s + "s";
}

function updatePlaytimeDisplay() {
    var el = document.getElementById("totalPlaytimeText");
    if (el) el.textContent = "Time Played: " + formatPlaytime(totalPlaytimeMs);
}
