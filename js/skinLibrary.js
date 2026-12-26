"use strict";
// Saved skin library: save/apply/delete and JSON import/export.

var SKIN_LIBRARY_KEY = "skinLibrary";

function getSkinLibrary() {
    try {
        var list = JSON.parse(localStorage.getItem(SKIN_LIBRARY_KEY));
        return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
}

function saveSkinLibrary(list) {
    localStorage.setItem(SKIN_LIBRARY_KEY, JSON.stringify(list));
}

function populateSkinList() {
    var sel = document.getElementById("skinLibrarySelect");
    if (!sel) return;
    var list = getSkinLibrary();
    var prev = sel.value;
    sel.innerHTML = "";
    if (list.length === 0) {
        var opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "No saved skins";
        sel.appendChild(opt);
        sel.disabled = true;
    } else {
        sel.disabled = false;
        list.forEach(function (entry) {
            var opt = document.createElement("option");
            opt.value = entry.id;
            opt.textContent = entry.name;
            sel.appendChild(opt);
        });
        if (list.some(function (e) { return e.id === prev; })) sel.value = prev;
    }
}

function saveCurrentAsSkin() {
    var nameEl = document.getElementById("skinNameInput");
    var name = (nameEl && nameEl.value.trim()) || "Untitled Skin";
    var list = getSkinLibrary();
    var id = name.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9\-]/g, "") + "-" + Date.now();
    list.push({ id: id, name: name, data: JSON.parse(JSON.stringify(ActiveSkin)) });
    saveSkinLibrary(list);
    populateSkinList();
    var sel = document.getElementById("skinLibrarySelect");
    if (sel) sel.value = id;
    if (nameEl) nameEl.value = "";
    UI.toast("Saved skin \u201c" + name + "\u201d", { type: "success" });
}

function getSelectedSkinEntry() {
    var sel = document.getElementById("skinLibrarySelect");
    if (!sel || !sel.value) return null;
    var list = getSkinLibrary();
    for (var i = 0; i < list.length; i++) if (list[i].id === sel.value) return list[i];
    return null;
}

function applySelectedSkin() {
    var entry = getSelectedSkinEntry();
    if (!entry) return;
    ActiveSkin = normalizeSkinData(entry.data);
    populateSkinUI();
    saveActiveSkin();
    applyActiveSkin();
    UI.toast("Applied skin \u201c" + entry.name + "\u201d", { type: "success" });
}

function deleteSelectedSkin() {
    var entry = getSelectedSkinEntry();
    if (!entry) return;
    UI.confirm({
        title: "Delete skin \u201c" + entry.name + "\u201d?",
        message: "It's removed from your saved skins. The skin you're using right now doesn't change. This can't be undone.",
        confirmText: "Delete",
        danger: true
    }).then(function (ok) {
        if (!ok) return;
        var list = getSkinLibrary().filter(function (e) { return e.id !== entry.id; });
        saveSkinLibrary(list);
        populateSkinList();
        UI.toast("Deleted skin \u201c" + entry.name + "\u201d", { type: "success" });
    });
}

function exportSkinObject(name, data) {
    var payload = { format: "offmania-skin", version: 1, name: name, data: data };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = (name || "skin").replace(/[^a-z0-9_\-]+/gi, "_") + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}

function exportSelectedSkin() {
    var entry = getSelectedSkinEntry();
    exportSkinObject(entry ? entry.name : "Current Skin", entry ? entry.data : ActiveSkin);
}

function importSkinFile(event) {
    var file = event.target.files && event.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
        try {
            var parsed = JSON.parse(reader.result);
            var data = (parsed && parsed.data && typeof parsed.data === "object") ? parsed.data : parsed;
            var name = (parsed && parsed.name) || file.name.replace(/\.json$/i, "") || "Imported Skin";
            var normalized = normalizeSkinData(data);
            var list = getSkinLibrary();
            var id = name.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9\-]/g, "") + "-" + Date.now();
            list.push({ id: id, name: name, data: normalized });
            saveSkinLibrary(list);
            populateSkinList();
            var sel = document.getElementById("skinLibrarySelect");
            if (sel) sel.value = id;
            UI.toast("Imported skin \u201c" + name + "\u201d", { type: "success" });
        } catch (e) {
            UI.toast("\u201c" + file.name + "\u201d isn't a valid skin file.", { type: "error" });
        }
    };
    reader.readAsText(file);
    event.target.value = "";
}
