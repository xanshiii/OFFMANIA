"use strict";
// .osu parsing, beatmap loading and star rating calculation.

function parseTimingPointLine(line) {
    var parts = line.split(",");
    if (parts.length < 2) {
        throw new Error("timing point requires at least time and beatLength");
    }
    var beatLength = Number(parts[1]);
    if (isNaN(beatLength)) throw new Error("invalid beatLength: " + parts[1]);
    return {
        time: Number(parts[0]),
        beatLength: beatLength,
        meter: parts.length > 2 ? Number(parts[2]) : 4,
        sampleSet: parts.length > 3 ? Number(parts[3]) : 0,
        sampleIndex: parts.length > 4 ? Number(parts[4]) : 0,
        volume: parts.length > 5 ? Number(parts[5]) : 100,
        uninherited: beatLength > 0,
        effects: parts.length > 7 ? Number(parts[7]) : 0
    };
}

function parseHitObjectLine(line) {
    var parts = line.split(",");
    if (parts.length < 5) {
        throw new Error("hit object requires x,y,time,type,hitSound");
    }
    var type = Number(parts[3]);
    if (isNaN(type)) throw new Error("invalid object type: " + parts[3]);

    var isHold = (type & 128) !== 0;    
    var isSpinner = (type & 8) !== 0;   
    var endTime = 0;

    if (isHold) {
        var holdTail = parts.slice(5).join(",");
        var colonIndex = holdTail.indexOf(":");
        var endTimeToken = colonIndex === -1 ? holdTail : holdTail.slice(0, colonIndex);
        endTime = Number(endTimeToken);
    } else if (isSpinner && parts.length > 5) {
        endTime = Number(parts[5]);
    }
    if (isNaN(endTime)) endTime = 0;

    return {
        x: Number(parts[0]),
        y: Number(parts[1]),
        time: Number(parts[2]),
        type: type,
        hitSound: Number(parts[4]),
        endTime: endTime,
        key: 0
    };
}

function parseOsuString(data) {
    if (typeof data !== "string") {
        throw new Error("parseOsuString: expected file contents as a string.");
    }

    var beatmapData = {
        general: {},
        metadata: {},
        difficulty: {},
        editor: {},
        timingPoints: [],
        hitObjects: []
    };

    var sectionTargets = {
        "General": beatmapData.general,
        "Metadata": beatmapData.metadata,
        "Difficulty": beatmapData.difficulty,
        "Editor": beatmapData.editor
    };

    var lines = data.split(/\r\n|\r|\n/);
    var section = null;

    for (var lineNo = 0; lineNo < lines.length; lineNo++) {
        var line = lines[lineNo].trim();

        if (line.length === 0) continue;          
        if (line.indexOf("//") === 0) continue;    

        var sectionMatch = line.match(/^\[([^\]]+)\]$/);
        if (sectionMatch) {
            section = sectionMatch[1];
            continue;
        }

        if (!section) continue; 

        try {
            if (sectionTargets[section]) {
                var sepIndex = line.indexOf(":");
                if (sepIndex === -1) continue;
                var key = line.slice(0, sepIndex).trim();
                var value = line.slice(sepIndex + 1).trim();
                sectionTargets[section][key] = value;
            } else if (section === "TimingPoints") {
                beatmapData.timingPoints.push(parseTimingPointLine(line));
            } else if (section === "HitObjects") {
                beatmapData.hitObjects.push(parseHitObjectLine(line));
            }
        } catch (err) {
            throw new Error(
                "Malformed line " + (lineNo + 1) + " in [" + section + "]: '" +
                line + "' (" + err.message + ")"
            );
        }
    }

    return beatmapData;
}

function loadBeatmap(parsedData) {
    if (!parsedData || !Array.isArray(parsedData.timingPoints) || !Array.isArray(parsedData.hitObjects)) {
        throw new Error("loadBeatmap: expected output of parseOsuString().");
    }

    var keyCount = Number(parsedData.difficulty.CircleSize);
    if (!keyCount || isNaN(keyCount) || keyCount <= 0) keyCount = 4;

    var od = Number(parsedData.difficulty.OverallDifficulty);
    if (isNaN(od)) od = 5;

    var bpmPoints = [];
    var timingPoints = parsedData.timingPoints.map(function (tp) {
        var bpmIndex;
        if (tp.uninherited) {
            bpmIndex = bpmPoints.length;
            bpmPoints.push({ time: tp.time, beatLength: tp.beatLength, meter: tp.meter });
        } else {
            bpmIndex = bpmPoints.length - 1;
            if (bpmIndex < 0) {
                bpmIndex = 0;
                bpmPoints.push({ time: tp.time, beatLength: 500, meter: tp.meter });
            }
        }
        return {
            time: tp.time,
            beatLength: tp.beatLength,
            meter: tp.meter,
            sampleSet: tp.sampleSet,
            sampleIndex: tp.sampleIndex,
            volume: tp.volume,
            uninherited: tp.uninherited,
            effects: tp.effects,
            bpmIndex: bpmIndex
        };
    });

    if (timingPoints.length === 0) {
        throw new Error("Beatmap has no [TimingPoints]; cannot compute scroll speed.");
    }

    var longNoteCount = 0;
    var hitObjects = parsedData.hitObjects.map(function (ho) {
        var key = Math.floor(ho.x * keyCount / 512);
        if (key < 0) key = 0;
        if (key >= keyCount) key = keyCount - 1;
        if (ho.endTime > 0) longNoteCount++;
        return {
            x: ho.x,
            y: ho.y,
            time: ho.time,
            type: ho.type,
            hitSound: ho.hitSound,
            endTime: ho.endTime,
            key: key
        };
    });

    return {
        general: parsedData.general,
        metadata: parsedData.metadata,
        difficulty: parsedData.difficulty,
        keyCount: keyCount,
        od: od,
        timingPoints: timingPoints,
        bpmPoints: bpmPoints,
        scrollTable: buildScrollTable(timingPoints, hitObjects),
        hitObjects: hitObjects,
        longNoteCount: longNoteCount
    };
}

// osu!mania scroll speed multiplier range (same as lazer's EffectControlPoint.ScrollSpeed).
var SV_MIN = 0.01;
var SV_MAX = 10;

// Red-line beatLength range (same as lazer's TimingControlPoint.BeatLength), and its default.
// Keeps extreme BPM gimmick values (e.g. 1e-10 or 1e10 ms/beat) finite in the scroll table.
var BEAT_LENGTH_MIN = 6;
var BEAT_LENGTH_MAX = 60000;
var DEFAULT_BEAT_LENGTH = 1000;

// Scroll speed multiplier a timing point sets.
// Red (uninherited) lines reset SV to 1x.
// Green (inherited) lines store SV as a negative beatLength: -100 = 1x, -50 = 2x, -200 = 0.5x.
// A beatLength of exactly 0 is treated as 1x, like osu! does.
function timingPointSV(tp) {
    if (tp.uninherited || !(tp.beatLength < 0)) return 1;
    var sv = 100 / -tp.beatLength;
    if (!(sv >= SV_MIN)) return SV_MIN; // also catches NaN, and -Infinity beatLength (sv 0)
    return sv > SV_MAX ? SV_MAX : sv;
}

// Red line beatLength (ms per beat), clamped like osu!lazer does.
function clampedBeatLength(tp) {
    var bl = tp.beatLength;
    if (!(bl >= BEAT_LENGTH_MIN)) return BEAT_LENGTH_MIN;
    return bl > BEAT_LENGTH_MAX ? BEAT_LENGTH_MAX : bl;
}

// The beatLength that covers the most of the map, used as the 1x scroll speed reference.
// Port of osu!lazer's BeatmapExtensions.GetMostCommonBeatLength():
//   - each red line lasts until the next red line, the last one until lastTime
//     (end of the last hit object, or the last red line if there are no objects)
//   - the first red line is treated as starting at 0, as osu!stable did
//   - red lines after lastTime count for nothing
//   - durations are summed per beatLength rounded to 0.001 ms; the largest total wins,
//     ties going to the beatLength that appears first
// redLines must be sorted by time and non-empty.
function mostCommonBeatLength(redLines, hitObjects) {
    var lastTime;
    if (hitObjects.length > 0) {
        // Last object by start time (stable, so the later one in the file on ties).
        var last = hitObjects[0];
        for (var h = 1; h < hitObjects.length; h++) {
            if (hitObjects[h].time >= last.time) last = hitObjects[h];
        }
        lastTime = last.endTime > last.time ? last.endTime : last.time;
    } else {
        lastTime = redLines[redLines.length - 1].time;
    }

    var keys = [], totals = {};
    for (var i = 0; i < redLines.length; i++) {
        var bl = clampedBeatLength(redLines[i]);
        var duration = 0;
        if (redLines[i].time <= lastTime) {
            var start = i === 0 ? 0 : redLines[i].time;
            var end = i === redLines.length - 1 ? lastTime : redLines[i + 1].time;
            duration = end - start;
        }
        var key = Math.round(bl * 1000) / 1000;
        if (!(key in totals)) { totals[key] = 0; keys.push(key); }
        totals[key] += duration;
    }

    var best = keys[0];
    for (var k = 1; k < keys.length; k++) {
        if (totals[keys[k]] > totals[best]) best = keys[k];
    }
    return best >= 1e-3 ? best : DEFAULT_BEAT_LENGTH;
}

// Precomputed D(t), the scroll distance in "SV-milliseconds": the integral of
//     SV(t) * baseBeatLength / beatLength(t) dt
// as in osu!mania (lazer's sequential scrolling with relative beat lengths):
//   - SV(t) is the multiplier of the last timing point at or before t (red lines reset to 1x)
//   - beatLength(t) is the beatLength of the last red line at or before t
//   - baseBeatLength is mostCommonBeatLength(), so the map's main BPM scrolls at 1x on every
//     map, while sections at a different BPM scroll proportionally faster or slower
// Before the first timing point (and for green lines before the first red line) the first
// red line's beatLength is used, with SV 1x.
//
// A note at targetTime is drawn at
//     y = hitY - (D(targetTime) - D(currentTime)) * scaleFactor
// where scaleFactor = hitY / scrollDuration px per SV-ms (see beginScrollFrame in
// playfield.js). scaleFactor depends on settings/skin, so it's kept out of the table.
//
// Stored as running totals so D(t) is a binary search plus one multiply-add
// (see svScrollPosAt in playfield.js):
//   times[i]       - time of the i-th timing point, sorted
//   rates[i]       - SV-ms per ms from times[i] until times[i+1] (forever for the last one)
//   totals[i]      - D(times[i]), with D(times[0]) = 0
//   preRate        - SV-ms per ms before times[0]
//   baseBeatLength - the 1x reference beatLength
//
// Timing points are sorted by time here (Beatmap.timingPoints keeps file order because
// other code indexes into it). At equal times red lines sort before green lines and file
// order is kept otherwise, so a green line on the same ms as a red line (or the last of
// several stacked green lines) wins, as in osu!.
function buildScrollTable(timingPoints, hitObjects) {
    var points = [];
    for (var k = 0; k < timingPoints.length; k++) {
        if (isFinite(timingPoints[k].time)) points.push({ tp: timingPoints[k], index: k });
    }
    points.sort(function (a, b) {
        if (a.tp.time !== b.tp.time) return a.tp.time - b.tp.time;
        if (a.tp.uninherited !== b.tp.uninherited) return a.tp.uninherited ? -1 : 1;
        return a.index - b.index;
    });

    // No usable timing points: plain 1x scroll from t=0.
    if (points.length === 0) {
        return {
            times: new Float64Array([0]), rates: new Float64Array([1]), totals: new Float64Array([0]),
            preRate: 1, baseBeatLength: DEFAULT_BEAT_LENGTH
        };
    }

    var redLines = [];
    for (var r = 0; r < points.length; r++) {
        if (points[r].tp.uninherited) redLines.push(points[r].tp);
    }
    // Without red lines there is no BPM to scale by, so only SV applies.
    var baseBeatLength = redLines.length > 0 ? mostCommonBeatLength(redLines, hitObjects || []) : DEFAULT_BEAT_LENGTH;
    var currentBeatLength = redLines.length > 0 ? clampedBeatLength(redLines[0]) : baseBeatLength;

    var n = points.length;
    var times = new Float64Array(n);
    var rates = new Float64Array(n);
    var totals = new Float64Array(n);
    var preRate = baseBeatLength / currentBeatLength;
    for (var i = 0; i < n; i++) {
        var tp = points[i].tp;
        if (tp.uninherited) currentBeatLength = clampedBeatLength(tp);
        times[i] = tp.time;
        rates[i] = timingPointSV(tp) * baseBeatLength / currentBeatLength;
        if (i > 0) totals[i] = totals[i - 1] + (times[i] - times[i - 1]) * rates[i - 1];
    }
    return { times: times, rates: rates, totals: totals, preRate: preRate, baseBeatLength: baseBeatLength };
}

function calculateStarRating(beatmap) {
    if (!beatmap || !Array.isArray(beatmap.hitObjects) || beatmap.hitObjects.length === 0) return 0;

    var keyCount = beatmap.keyCount || 4;
    var notes = beatmap.hitObjects.slice().sort(function (a, b) { return a.time - b.time; });

    var individualDecayBase = 0.125; 
    var overallDecayBase = 0.30;     
    var strainStep = 400;            
    var starScale = 0.22;            

    var lastColumnTime = new Array(keyCount).fill(null);
    var columnStrain = new Array(keyCount).fill(0);
    var overallStrain = 1;

    var strainBuckets = [];
    var currentBucketStart = notes[0].time;
    var currentBucketPeak = 0;

    for (var i = 0; i < notes.length; i++) {
        var note = notes[i];
        var col = note.key;
        var isLN = note.endTime > note.time;
        var holdLength = isLN ? (note.endTime - note.time) : 0;

        var gap = lastColumnTime[col] === null ? 1000 : Math.max(1, note.time - lastColumnTime[col]);
        columnStrain[col] = columnStrain[col] * Math.pow(individualDecayBase, gap / 1000) + 2.0;
        lastColumnTime[col] = note.time;

        var lnBonus = isLN ? Math.min(2.0, holdLength / 500) : 0;

        var overallGap = i === 0 ? 1000 : Math.max(1, note.time - notes[i - 1].time);
        overallStrain = overallStrain * Math.pow(overallDecayBase, overallGap / 1000) + 1.0 + lnBonus;

        var combinedStrain = columnStrain[col] + overallStrain;

        if (note.time - currentBucketStart > strainStep) {
            strainBuckets.push(currentBucketPeak);
            currentBucketStart = note.time;
            currentBucketPeak = 0;
        }
        if (combinedStrain > currentBucketPeak) currentBucketPeak = combinedStrain;
    }
    strainBuckets.push(currentBucketPeak);

    strainBuckets.sort(function (a, b) { return b - a; });
    var difficulty = 0;
    var weight = 1;
    for (var j = 0; j < strainBuckets.length; j++) {
        difficulty += strainBuckets[j] * weight;
        weight *= 0.9;
    }

    var rating = Math.sqrt(difficulty) * starScale;
    return Math.round(rating * 100) / 100;
}
