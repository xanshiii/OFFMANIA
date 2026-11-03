"use strict";
// Small shared helpers: color conversion, file reading, HTML escaping.

// Any CSS color (#rgb, #rrggbb, rgb()/rgba(), names, ...) as a 0xRRGGBB number for PIXI tints.
// Alpha is dropped. Unparseable input gives `fallback` (white by default, i.e. no tint).
function cssToHex(str, fallback) {
    try {
        return new PIXI.Color(str).toNumber();
    } catch (e) {
        return fallback === undefined ? 0xFFFFFF : fallback;
    }
}

function hexToCss(num) {
    return "#" + num.toString(16).padStart(6, "0");
}

function readFileAsText(file) {
    return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () { resolve(reader.result); };
        reader.onerror = function () { reject(reader.error); };
        reader.readAsText(file, "UTF-8");
    });
}

function escapeHtml(str) {
    return String(str == null ? "" : str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}
