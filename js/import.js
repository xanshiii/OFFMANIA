"use strict";
// Beatmap import: worker client, .osu + audio import, .osz import and drop zones.

var beatmapWorker = null;
var beatmapWorkerFailed = false;
var beatmapWorkerReqId = 0;
var beatmapWorkerPending = {};

function getBeatmapWorker() {
    if (beatmapWorker) return beatmapWorker;
    var blob = new Blob([BEATMAP_WORKER_SOURCE], { type: "application/javascript" });
    var url = URL.createObjectURL(blob);
    var worker = new Worker(url);
    worker.onmessage = function (e) {
        var msg = e.data;
        var pending = beatmapWorkerPending[msg.id];
        if (!pending) return;
        delete beatmapWorkerPending[msg.id];
        if (msg.ok) pending.resolve(msg.result);
        else pending.reject(new Error(msg.error));
    };
    worker.onerror = function (e) {
        console.error("Beatmap worker crashed, falling back to main-thread parsing:", e.message || e);
        beatmapWorkerFailed = true;
        beatmapWorker = null;
        for (var id in beatmapWorkerPending) {
            beatmapWorkerPending[id].reject(new Error("Beatmap worker crashed"));
            delete beatmapWorkerPending[id];
        }
    };
    beatmapWorker = worker;
    return worker;
}

function callBeatmapWorker(type, payload) {
    return new Promise(function (resolve, reject) {
        var worker;
        try {
            worker = getBeatmapWorker();
        } catch (err) {
            reject(err);
            return;
        }
        var id = ++beatmapWorkerReqId;
        beatmapWorkerPending[id] = { resolve: resolve, reject: reject };
        worker.postMessage({ id: id, type: type, payload: payload });
    });
}

var importInProgress = false;

function filesOf(inputId) {
    var input = document.getElementById(inputId);
    return input && input.files ? Array.prototype.slice.call(input.files) : [];
}

function isManualImportTab() {
    return !UI.$("manualImportDiv").hidden;
}

// The Import button is only enabled once the visible tab has everything it needs.
function updateImportValidity() {
    var btn = UI.$("importSaveBtn");
    if (!btn || importInProgress) return;
    btn.disabled = isManualImportTab()
        ? !(filesOf("uploadOsuMulti").length && filesOf("uploadAudioImport").length)
        : !filesOf("uploadOszMulti").length;
}

function setImportBusy(text) {
    var btn = UI.$("importSaveBtn");
    importInProgress = !!text;
    btn.classList.toggle("is-busy", importInProgress);
    btn.textContent = text || "Import";
    btn.disabled = importInProgress;
    if (!importInProgress) updateImportValidity();
}

// Select the newly imported set and show it (clearing a search that might hide it).
function revealImportedSet(id) {
    if (id == null) return;
    HighlightedSetId = String(id);
    var search = UI.$("librarySearch");
    if (search && search.value) search.value = "";
    refreshLibrary();
}

function importSave() {
    if (importInProgress) return;
    try {
        var osuFiles = filesOf("uploadOsuMulti");
        var audioFile = filesOf("uploadAudioImport")[0] || null;

        if (osuFiles.length === 0) {
            UI.toast("Choose at least one .osu file.", { type: "warning" });
            return;
        }
        if (!audioFile) {
            UI.toast("Choose an audio file.", { type: "warning" });
            return;
        }

        setImportBusy("Importing\u2026");
        var title = null;
        Promise.all(osuFiles.map(readFileAsText)).then(function (texts) {
            var items = texts.map(function (text, i) { return { name: osuFiles[i].name, text: text }; });

            var parsePromise = beatmapWorkerFailed
                ? Promise.resolve(parseOsuTextsMainThread(items))
                : callBeatmapWorker("parseOsuTexts", { items: items }).catch(function (err) {
                    console.error("Worker parse failed, falling back to main thread:", err);
                    return parseOsuTextsMainThread(items);
                });

            return parsePromise.then(function (parsedResult) {
                var setRecord = {
                    title: parsedResult.title || osuFiles[0].name,
                    artist: parsedResult.artist || "Unknown Artist",
                    audioBlob: audioFile,
                    audioName: audioFile.name,
                    difficulties: parsedResult.difficulties,
                    dateAdded: Date.now()
                };
                title = setRecord.title;
                return addBeatmapSet(setRecord);
            });
        }).then(function (newId) {
            setImportBusy(null);
            cancelImport();
            revealImportedSet(newId);
            var n = osuFiles.length;
            UI.toast("Imported \u201c" + title + "\u201d (" + n + " difficult" + (n === 1 ? "y" : "ies") + ")", { type: "success" });
        }).catch(function (err) {
            // Keep the dialog open so the files can be fixed and retried.
            setImportBusy(null);
            UI.toast("Import failed: " + err.message, { type: "error", duration: 0 });
            console.error(err);
        });
    } catch (err) {
        setImportBusy(null);
        UI.toast("Import failed: " + err.message, { type: "error", duration: 0 });
        console.error(err);
    }
}

function parseOsuTextsMainThread(items) {
    var difficulties = [];
    var title = null, artist = null;
    for (var i = 0; i < items.length; i++) {
        var parsed;
        try {
            parsed = parseOsuString(items[i].text);
        } catch (err) {
            throw new Error("Error parsing " + items[i].name + ": " + err.message);
        }
        if (!title && parsed.metadata.Title) title = parsed.metadata.Title;
        if (!artist && parsed.metadata.Artist) artist = parsed.metadata.Artist;

        var starRating = 0;
        try {
            starRating = calculateStarRating(loadBeatmap(parsed));
        } catch (srErr) {
            console.error("Star rating calculation failed for " + items[i].name + ":", srErr);
        }

        difficulties.push({
            filename: items[i].name,
            version: parsed.metadata.Version || items[i].name,
            creator: parsed.metadata.Creator || "",
            osuText: items[i].text,
            starRating: starRating
        });
    }
    return { title: title, artist: artist, difficulties: difficulties };
}

function formatFileSize(bytes) {
    if (!(bytes >= 0)) return "";
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

// Lists the chosen files under a drop zone (first few by name, then "+N more").
function updateFileSummary(inputId, summaryId) {
    var input = document.getElementById(inputId);
    var summary = document.getElementById(summaryId);
    if (!input || !summary) return;
    var files = filesOf(inputId);
    UI.clear(summary);
    summary.classList.toggle("is-empty", files.length === 0);
    if (files.length === 0) {
        summary.textContent = input.multiple ? "No files selected" : "No file selected";
    } else {
        var MAX_LISTED = 4;
        files.slice(0, MAX_LISTED).forEach(function (f) {
            summary.appendChild(UI.el("div", { class: "dlg-file" }, [
                UI.el("span", { class: "dlg-file__name ui-truncate", text: f.name, title: f.name }),
                UI.el("span", { class: "dlg-file__size ui-tabular", text: formatFileSize(f.size) })
            ]));
        });
        if (files.length > MAX_LISTED) {
            summary.appendChild(UI.el("div", { class: "dlg-file dlg-file--more", text: "+" + (files.length - MAX_LISTED) + " more" }));
        }
    }
    updateImportValidity();
}

var IMPORT_SUMMARY_FOR = {
    uploadOszMulti: "oszFileSummary",
    uploadOsuMulti: "osuFileSummary",
    uploadAudioImport: "audioFileSummary"
};

UI.actions.register({
    importFilesChanged: function (el) { updateFileSummary(el.id, IMPORT_SUMMARY_FOR[el.id]); },
    importSave: function () { if (isManualImportTab()) importSave(); else importOszSave(); }
});

// Does `file` fit the input's accept list (".osz", "audio/*", ...)? Drops aren't filtered by the browser.
function fileMatchesAccept(file, accept) {
    if (!accept) return true;
    var name = file.name.toLowerCase();
    var type = (file.type || "").toLowerCase();
    return accept.split(",").some(function (rule) {
        rule = rule.trim().toLowerCase();
        if (!rule) return false;
        if (rule.charAt(0) === ".") return name.slice(-rule.length) === rule;
        if (rule.slice(-2) === "/*") return type.indexOf(rule.slice(0, -1)) === 0 || (rule === "audio/*" && /\.(mp3|ogg|oga|wav|m4a|flac|aac|opus)$/.test(name));
        return type === rule;
    });
}

function wireDropZone(zoneId, inputId, summaryId) {
    var zone = document.getElementById(zoneId);
    var input = document.getElementById(inputId);
    if (!zone || !input) return;

    ["dragenter", "dragover"].forEach(function (evt) {
        zone.addEventListener(evt, function (e) {
            e.preventDefault();
            zone.classList.add("is-dragover");
        });
    });
    ["dragleave", "drop"].forEach(function (evt) {
        zone.addEventListener(evt, function (e) {
            e.preventDefault();
            // dragleave also fires when moving onto a child; only clear when leaving the zone itself.
            if (evt === "dragleave" && zone.contains(e.relatedTarget)) return;
            zone.classList.remove("is-dragover");
        });
    });
    zone.addEventListener("drop", function (e) {
        var dropped = e.dataTransfer && e.dataTransfer.files;
        if (!dropped || dropped.length === 0) return;
        var all = Array.prototype.slice.call(dropped);
        var ok = all.filter(function (f) { return fileMatchesAccept(f, input.accept); });
        if (!input.multiple) ok = ok.slice(0, 1);
        if (ok.length < all.length) {
            var skipped = all.length - ok.length;
            UI.toast(skipped + " file" + (skipped === 1 ? " was" : "s were") + " skipped (expected " + input.accept + ").", { type: "warning" });
        }
        if (!ok.length) return;
        try {
            var dt = new DataTransfer();
            ok.forEach(function (f) { dt.items.add(f); });
            input.files = dt.files;
        } catch (err) {
            input.files = dropped; // DataTransfer() unsupported: take the drop as is
        }
        updateFileSummary(inputId, summaryId);
    });
}

function mimeForAudioFilename(name) {
    var ext = (String(name).split(".").pop() || "").toLowerCase();
    var map = {
        mp3: "audio/mpeg", ogg: "audio/ogg", oga: "audio/ogg",
        wav: "audio/wav", m4a: "audio/mp4", flac: "audio/flac", aac: "audio/aac"
    };
    return map[ext] || "application/octet-stream";
}

function findZipEntry(zip, filename) {
    if (!filename) return null;
    var target = String(filename).trim().toLowerCase();
    var found = null;
    zip.forEach(function (relPath, entry) {
        if (found || entry.dir) return;
        var base = relPath.split("/").pop().toLowerCase();
        if (base === target) found = entry;
    });
    return found;
}

async function parseOszFile(file) {
    if (!beatmapWorkerFailed) {
        try {
            return await callBeatmapWorker("parseOsz", { file: file });
        } catch (err) {
            if (beatmapWorkerFailed) {
                console.error("Worker parse failed, falling back to main thread:", err);
            } else {
                throw err;
            }
        }
    }
    return parseOszFileMainThread(file);
}

async function parseOszFileMainThread(file) {
    if (typeof JSZip === "undefined") {
        throw new Error("JSZip library failed to load; cannot read .osz files.");
    }

    var zip = await JSZip.loadAsync(file);

    var osuEntries = [];
    zip.forEach(function (relPath, entry) {
        if (!entry.dir && /\.osu$/i.test(relPath)) osuEntries.push(entry);
    });
    if (osuEntries.length === 0) {
        throw new Error("No .osu difficulty files found inside " + file.name);
    }

    var difficulties = [];
    var title = null, artist = null;
    var audioBlobCache = {}; 

    for (var i = 0; i < osuEntries.length; i++) {
        var entry = osuEntries[i];
        var text = await entry.async("string");

        var parsed;
        try {
            parsed = parseOsuString(text);
        } catch (err) {
            throw new Error("Error parsing " + entry.name + ": " + err.message);
        }
        if (!title && parsed.metadata.Title) title = parsed.metadata.Title;
        if (!artist && parsed.metadata.Artist) artist = parsed.metadata.Artist;

        var audioFilename = parsed.general.AudioFilename || "";
        var audioBlob = null;
        if (audioFilename) {
            var cacheKey = audioFilename.trim().toLowerCase();
            if (audioBlobCache.hasOwnProperty(cacheKey)) {
                audioBlob = audioBlobCache[cacheKey];
            } else {
                var audioEntry = findZipEntry(zip, audioFilename);
                if (audioEntry) {
                    var buf = await audioEntry.async("arraybuffer");
                    audioBlob = new Blob([buf], { type: mimeForAudioFilename(audioFilename) });
                }
                audioBlobCache[cacheKey] = audioBlob;
            }
        }

        var starRating = 0;
        try {
            starRating = calculateStarRating(loadBeatmap(parsed));
        } catch (srErr) {
            console.error("Star rating calculation failed for " + entry.name + ":", srErr);
        }

        var baseName = entry.name.split("/").pop();
        difficulties.push({
            filename: baseName,
            version: parsed.metadata.Version || baseName,
            creator: parsed.metadata.Creator || "",
            osuText: text,
            audioName: audioFilename || null,
            audioBlob: audioBlob,
            starRating: starRating
        });
    }

    var primary = difficulties.find(function (d) { return d.audioBlob; });
    if (!primary) {
        throw new Error("Could not find any referenced audio file inside " + file.name);
    }

    return {
        title: title || file.name.replace(/\.osz$/i, ""),
        artist: artist || "Unknown Artist",
        audioBlob: primary.audioBlob,
        audioName: primary.audioName,
        difficulties: difficulties,
        dateAdded: Date.now()
    };
}

async function importOszSave() {
    if (importInProgress) return;
    var oszFiles = filesOf("uploadOszMulti");
    if (oszFiles.length === 0) {
        UI.toast("Choose at least one .osz file.", { type: "warning" });
        return;
    }

    var errors = [];
    var imported = [];
    var lastId = null;
    for (var i = 0; i < oszFiles.length; i++) {
        setImportBusy(oszFiles.length > 1 ? "Importing " + (i + 1) + " / " + oszFiles.length + "\u2026" : "Importing\u2026");
        try {
            var setRecord = await parseOszFile(oszFiles[i]);
            lastId = await addBeatmapSet(setRecord);
            imported.push(setRecord.title);
        } catch (err) {
            console.error(err);
            errors.push(oszFiles[i].name + ": " + err.message);
        }
    }
    setImportBusy(null);

    // If nothing worked, keep the dialog open so another file can be picked.
    if (imported.length) {
        cancelImport();
        revealImportedSet(lastId);
        UI.toast(imported.length === 1 ? "Imported \u201c" + imported[0] + "\u201d" : "Imported " + imported.length + " beatmaps", { type: "success" });
    }
    if (errors.length > 0) {
        UI.toast((imported.length ? "Some files couldn't be imported:\n" : "Import failed:\n") + errors.join("\n"), { type: "error", duration: 0 });
    }
}
