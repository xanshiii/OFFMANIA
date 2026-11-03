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

function importSave() {
    try {
        var osuInput = document.getElementById("uploadOsuMulti");
        var audioInput = document.getElementById("uploadAudioImport");
        var osuFiles = osuInput && osuInput.files ? Array.prototype.slice.call(osuInput.files) : [];
        var audioFile = audioInput && audioInput.files ? audioInput.files[0] : null;

        if (osuFiles.length === 0) {
            alert("Select at least one .osu file.");
            return;
        }
        if (!audioFile) {
            alert("Select an audio file.");
            return;
        }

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
                return addBeatmapSet(setRecord);
            });
        }).then(function () {
            cancelManualImport();
            refreshLibrary();
        }).catch(function (err) {
            alert(err.message);
            console.error(err);
        });
    } catch (err) {
        alert("Import failed: " + err.message);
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

function updateFileSummary(inputId, summaryId) {
    var input = document.getElementById(inputId);
    var summary = document.getElementById(summaryId);
    if (!input || !summary) return;
    var files = input.files ? Array.prototype.slice.call(input.files) : [];
    if (files.length === 0) {
        summary.textContent = input.multiple ? "No files selected" : "No file selected";
        summary.classList.add("empty");
        return;
    }
    summary.classList.remove("empty");
    summary.textContent = files.length === 1 ? files[0].name : files.length + " files selected";
}

function wireDropZone(zoneId, inputId, summaryId) {
    var zone = document.getElementById(zoneId);
    var input = document.getElementById(inputId);
    if (!zone || !input) return;

    ["dragenter", "dragover"].forEach(function (evt) {
        zone.addEventListener(evt, function (e) {
            e.preventDefault();
            zone.classList.add("dragover");
        });
    });
    ["dragleave", "drop"].forEach(function (evt) {
        zone.addEventListener(evt, function (e) {
            e.preventDefault();
            zone.classList.remove("dragover");
        });
    });
    zone.addEventListener("drop", function (e) {
        var dropped = e.dataTransfer && e.dataTransfer.files;
        if (dropped && dropped.length > 0) {
            input.files = dropped;
            updateFileSummary(inputId, summaryId);
        }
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
    var oszInput = document.getElementById("uploadOszMulti");
    var oszFiles = oszInput && oszInput.files ? Array.prototype.slice.call(oszInput.files) : [];
    if (oszFiles.length === 0) {
        alert("Select at least one .osz file.");
        return;
    }

    var errors = [];
    for (var i = 0; i < oszFiles.length; i++) {
        try {
            var setRecord = await parseOszFile(oszFiles[i]);
            await addBeatmapSet(setRecord);
        } catch (err) {
            console.error(err);
            errors.push(oszFiles[i].name + ": " + err.message);
        }
    }

    cancelImport();
    refreshLibrary();
    if (errors.length > 0) {
        alert("Some files failed to import:\n" + errors.join("\n"));
    }
}
