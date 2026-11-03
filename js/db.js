"use strict";
// IndexedDB (Dexie) storage for beatmap sets and score records.

const DB_NAME = "BosuBaniaLibrary";
const DB_VERSION = 2;
const STORE_NAME = "beatmapSets";
const SCORES_STORE_NAME = "scores";
var LibrarySets = [];       
var SelectedDiffBySet = {}; 
var HighlightedSetId = null; 
var DurationCache = {};     
var BestScoreCache = {};    

var beatmapDb = new Dexie(DB_NAME);
beatmapDb.version(1).stores({
    beatmapSets: "++id"
});
beatmapDb.version(DB_VERSION).stores({
    scores: "++id, setId, diffIndex, [setId+diffIndex], playedAt"
});

async function addBeatmapSet(set) {
    return beatmapDb.table(STORE_NAME).add(set);
}

async function getAllBeatmapSets() {
    return beatmapDb.table(STORE_NAME).toArray();
}

async function deleteBeatmapSet(id) {
    return beatmapDb.table(STORE_NAME).delete(id);
}

async function clearAllBeatmapSets() {
    return beatmapDb.table(STORE_NAME).clear();
}


async function addScoreRecord(record) {
    return beatmapDb.table(SCORES_STORE_NAME).add(record);
}

async function getScoreHistoryForDiff(setId, diffIndex) {
    return beatmapDb.table(SCORES_STORE_NAME)
        .where("[setId+diffIndex]").equals([setId, diffIndex])
        .reverse().sortBy("playedAt");
}

async function getBestScoreForDiff(setId, diffIndex) {
    var rows = await beatmapDb.table(SCORES_STORE_NAME)
        .where("[setId+diffIndex]").equals([setId, diffIndex]).toArray();
    if (!rows.length) return null;
    return rows.reduce(function (best, r) { return (r.score > best.score) ? r : best; });
}

async function getAllBestScores() {
    var all = await beatmapDb.table(SCORES_STORE_NAME).toArray();
    var bestByKey = {};
    for (var i = 0; i < all.length; i++) {
        var r = all[i];
        var key = r.setId + ":" + r.diffIndex;
        if (!bestByKey[key] || r.score > bestByKey[key].score) bestByKey[key] = r;
    }
    return bestByKey;
}

async function clearAllScores() {
    return beatmapDb.table(SCORES_STORE_NAME).clear();
}
