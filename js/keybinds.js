"use strict";
// Lane and pause keybinds: persistence, labels and rebinding.

function keyCodeToLabel(code) {
    var special = {
        8: "Backspace", 9: "Tab", 13: "Enter", 16: "Shift", 17: "Ctrl",
        18: "Alt", 20: "CapsLock", 27: "Esc", 32: "Space",
        37: "Left", 38: "Up", 39: "Right", 40: "Down",
        186: ";", 187: "=", 188: ",", 189: "-", 190: ".", 191: "/",
        192: "`", 219: "[", 220: "\\", 221: "]", 222: "'"
    };
    if (special[code] !== undefined) return special[code];
    if (code >= 48 && code <= 90) return String.fromCharCode(code);
    if (code >= 112 && code <= 123) return "F" + (code - 111);
    return "Key" + code;
}

function loadBindKeys() {
    try {
        var saved = JSON.parse(localStorage.getItem("bindKey"));
        if (Array.isArray(saved) && saved.length === bindKey.length &&
            saved.every(function (v) { return typeof v === "number"; })) {
            bindKey = saved;
        }
    } catch (e) {  }
    try {
        var savedPause = JSON.parse(localStorage.getItem("pauseKey"));
        if (typeof savedPause === "number") pauseKey = savedPause;
    } catch (e) {  }
}

function saveBindKeys() {
    localStorage.setItem("bindKey", JSON.stringify(bindKey));
}

function savePauseKey() {
    localStorage.setItem("pauseKey", JSON.stringify(pauseKey));
}

function updateBindLabels() {
    for (var i = 0; i < bindKey.length; i++) {
        var btn = document.getElementById("bindBtn" + i);
        if (btn) { btn.textContent = keyCodeToLabel(bindKey[i]); btn.classList.remove("listening"); }
    }
    var pauseBtn = document.getElementById("bindBtnPause");
    if (pauseBtn) { pauseBtn.textContent = keyCodeToLabel(pauseKey); pauseBtn.classList.remove("listening"); }
}

var rebindIndex = -1; 

function startRebind(i) {
    if (rebindIndex !== -1) return; 
    rebindIndex = i;
    var btn = document.getElementById("bindBtn" + i);
    if (btn) { btn.textContent = "..."; btn.classList.add("listening"); }
    window.addEventListener("keydown", captureRebind, true);
}

function startRebindPause() {
    if (rebindIndex !== -1) return; 
    rebindIndex = "pause";
    var btn = document.getElementById("bindBtnPause");
    if (btn) { btn.textContent = "..."; btn.classList.add("listening"); }
    window.addEventListener("keydown", captureRebind, true);
}

function captureRebind(e) {
    // A confirm prompt opened while listening (e.g. Delete skin) keeps its own keys.
    if (UI.isInDialog(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (rebindIndex === -1) return;

    if (rebindIndex === "pause") {
        pauseKey = e.keyCode;
        rebindIndex = -1;
        window.removeEventListener("keydown", captureRebind, true);
        savePauseKey();
        updateBindLabels();
        return;
    }

    bindKey[rebindIndex] = e.keyCode;
    var finishedIndex = rebindIndex;
    rebindIndex = -1;
    window.removeEventListener("keydown", captureRebind, true);
    saveBindKeys();
    updateBindLabels();

    var nextIndex = finishedIndex + 1;
    if (nextIndex < bindKey.length) {
        startRebind(nextIndex);
    }
}
