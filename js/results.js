"use strict";
// Results screen: grades, histogram, export image and score recording.

function endScreenKeyListener(e) {
    if (e.keyCode === 32) {
        songSelectFromResults();
    }
}


var GRADE_TABLE = [
    { grade: "SS", min: 100,   requirement: "All PERFECT / GREAT" },
    { grade: "S",  min: 95,    requirement: "95.00% or higher" },
    { grade: "A",  min: 90,    requirement: "90.00% \u2013 94.99%" },
    { grade: "B",  min: 80,    requirement: "80.00% \u2013 89.99%" },
    { grade: "C",  min: 70,    requirement: "70.00% \u2013 79.99%" },
    { grade: "D",  min: -Infinity, requirement: "Below 70.00%" }
];
var GRADE_COLORS = {
    SS: "#fff6c8", S: "#f5c518", A: "#4ade80", B: "#60a5fa", C: "#c084fc", D: "#ff5c5c", F: "#ff2d2d"
};

// osu!lazer ManiaScoreProcessor.RankFromScore: the usual accuracy cutoffs, except that an S
// becomes SS when every judgement is a PERFECT or GREAT. `judgements` defaults to the
// current play's Result counts.
function gradeInfoForAccuracyPercent(accPct, judgements) {
    var r = judgements || Result;
    var info = GRADE_TABLE[GRADE_TABLE.length - 1];
    for (var i = 0; i < GRADE_TABLE.length; i++) {
        if (accPct >= GRADE_TABLE[i].min) { info = GRADE_TABLE[i]; break; }
    }
    if (info.grade === "S") {
        var anyImperfect = r[2] > 0 || r[3] > 0 || r[4] > 0 || r[5] > 0 || r[6] > 0;
        if (!anyImperfect) info = GRADE_TABLE[0];
    }
    return info;
}

function retryFromResults() {
    window.removeEventListener("keydown", endScreenKeyListener, true);
    var resultsDiv = document.getElementById("resultsDiv");
    if (resultsDiv) resultsDiv.style.display = "none";
    restartMap();
}

function songSelectFromResults() {
    window.removeEventListener("keydown", endScreenKeyListener, true);
    var resultsDiv = document.getElementById("resultsDiv");
    if (resultsDiv) resultsDiv.style.display = "none";
    if (audio1) { audio1.pause(); audio1.currentTime = 0; }
    backToLibrary();
}

function watchReplayFromResults() {
    alert("Replay recording isn't implemented yet, so there's nothing to watch for this play.");
}

function renderModsDisplay() {
    var el = document.getElementById("resultsModsRow");
    if (!el) return;
    el.innerHTML = "";
    if (!ActiveMods || ActiveMods.length === 0) {
        var chip = document.createElement("span");
        chip.className = "modChip modChipNone";
        chip.textContent = "NM \u00b7 No Mods";
        el.appendChild(chip);
        return;
    }
    for (var i = 0; i < ActiveMods.length; i++) {
        var c2 = document.createElement("span");
        c2.className = "modChip";
        c2.textContent = ActiveMods[i];
        el.appendChild(c2);
    }
}

function drawResultsHistogram(canvas) {
    if (!canvas) return;
    var w = canvas.width, h = canvas.height;
    var hctx = canvas.getContext("2d");
    hctx.clearRect(0, 0, w, h);

    var range = timing[5] || 150;
    var binMs = 4;
    var binCount = Math.max(1, Math.ceil((range * 2) / binMs));
    var bins = new Array(binCount).fill(0);
    var maxBin = 1;
    for (var i = 0; i < HitErrorAllDeltas.length; i++) {
        var d = Math.max(-range, Math.min(range, HitErrorAllDeltas[i]));
        var idx = Math.min(binCount - 1, Math.max(0, Math.floor((d + range) / binMs)));
        bins[idx]++;
        if (bins[idx] > maxBin) maxBin = bins[idx];
    }

    var midX = w / 2;
    function xForMs(ms) { return midX + (ms / range) * (w / 2); }

    var zones = [
        { ms: timing[4], color: "rgba(255,92,92,0.14)" },
        { ms: timing[3], color: "rgba(96,165,250,0.14)" },
        { ms: timing[2], color: "rgba(74,222,128,0.16)" },
        { ms: timing[1], color: "rgba(255,190,140,0.18)" },
        { ms: timing[0], color: "rgba(102,252,241,0.28)" }
    ];
    for (var z = 0; z < zones.length; z++) {
        var x0 = xForMs(-zones[z].ms), x1 = xForMs(zones[z].ms);
        hctx.fillStyle = zones[z].color;
        hctx.fillRect(x0, 0, x1 - x0, h);
    }

    hctx.strokeStyle = "rgba(255,255,255,0.35)";
    hctx.beginPath();
    hctx.moveTo(midX, 0);
    hctx.lineTo(midX, h);
    hctx.stroke();

    var barW = w / binCount;
    for (var i2 = 0; i2 < binCount; i2++) {
        if (!bins[i2]) continue;
        var barH = (bins[i2] / maxBin) * (h - 16);
        var binCenterMs = -range + (i2 + 0.5) * binMs;
        hctx.fillStyle = binCenterMs < 0 ? "#66b3ff" : "#ff6b6b";
        hctx.fillRect(i2 * barW, h - barH, Math.max(1, barW - 0.5), barH);
    }

    hctx.fillStyle = "#8ea3ad";
    hctx.font = "10px 'Segoe UI', sans-serif";
    hctx.textAlign = "left";
    hctx.fillText("EARLY", 4, 12);
    hctx.textAlign = "right";
    hctx.fillText("LATE", w - 4, 12);
}

function renderResultsScreen() {
    var accPct = Accuracy * 100;
    var info = gradeInfoForAccuracyPercent(accPct);
    var maxPossibleCombo = Beatmap.hitObjects.length + LN;
    var isFullCombo = maxPossibleCombo > 0 && MaxCombo >= maxPossibleCombo;

    var gradeEl = document.getElementById("resultsGrade");
    if (gradeEl) {
        // "MAX" (all PERFECT) is cosmetic; osu!lazer shows it as SS.
        gradeEl.textContent = (info.grade === "SS" && Accuracy >= 1 && isFullCombo) ? "MAX" : info.grade;
        gradeEl.style.color = GRADE_COLORS[info.grade] || "#fff";
        gradeEl.style.textShadow = "0 0 28px " + (GRADE_COLORS[info.grade] || "#fff") + "aa";
    }
    var gradeSubEl = document.getElementById("resultsGradeSub");
    if (gradeSubEl) gradeSubEl.textContent = info.grade + " RANK \u00b7 " + info.requirement;

    var scoreEl = document.getElementById("resultsScoreValue");
    if (scoreEl) scoreEl.textContent = Math.round(Score).toLocaleString();
    var scoreMaxEl = document.getElementById("resultsScoreMax");
    if (scoreMaxEl) scoreMaxEl.textContent = "/ " + EndScore.toLocaleString();
    var multEl = document.getElementById("resultsModMultiplier");
    if (multEl) multEl.textContent = "Mod Multiplier: \u00d7" + Number(ScoreMultiplier || 1).toFixed(2);

    var accEl = document.getElementById("resultsAccuracyValue");
    if (accEl) accEl.textContent = accPct.toFixed(2) + "%";

    var comboEl = document.getElementById("resultsComboValue");
    if (comboEl) comboEl.textContent = MaxCombo + "x";
    var comboMaxEl = document.getElementById("resultsComboMax");
    if (comboMaxEl) comboMaxEl.textContent = "/ " + maxPossibleCombo + "x" + (isFullCombo ? "  (Full Combo)" : "");

    var rows = [
        ["resultsJudgeMax", Result[0]],
        ["resultsJudge300", Result[1]],
        ["resultsJudge200", Result[2]],
        ["resultsJudge100", Result[3]],
        ["resultsJudge50", Result[4]],
        ["resultsJudgeMiss", Result[5] + Result[6]]
    ];
    for (var i = 0; i < rows.length; i++) {
        var el = document.getElementById(rows[i][0]);
        if (el) el.textContent = rows[i][1];
    }

    var urEl = document.getElementById("resultsUR");
    if (urEl) urEl.textContent = computeUnstableRate().toFixed(2);

    drawResultsHistogram(document.getElementById("resultsHistogramCanvas"));
    renderModsDisplay();

    var meta = CurrentBeatmapMeta || {};
    var titleEl = document.getElementById("resultsSongTitle");
    if (titleEl) titleEl.textContent = meta.title || "Unknown Title";
    var artistEl = document.getElementById("resultsSongArtist");
    if (artistEl) artistEl.textContent = meta.artist || "Unknown Artist";
    var metaEl = document.getElementById("resultsSongMeta");
    if (metaEl) {
        metaEl.textContent =
            (meta.version ? "[" + meta.version + "]" : "") +
            "  mapped by " + (meta.creator || "Unknown") +
            "  \u00b7  \u2605 " + (Number(meta.starRating) || 0).toFixed(2) +
            "  \u00b7  " + KeyCount + "K";
    }
}

function exportResultsImage() {
    var w = 720, h = 460;
    var out = document.createElement("canvas");
    out.width = w; out.height = h;
    var octx = out.getContext("2d");

    var bg = octx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#12161c");
    bg.addColorStop(1, "#05070a");
    octx.fillStyle = bg;
    octx.fillRect(0, 0, w, h);
    octx.strokeStyle = "#45a29e";
    octx.lineWidth = 2;
    octx.strokeRect(1, 1, w - 2, h - 2);

    var meta = CurrentBeatmapMeta || {};
    var accPct = Accuracy * 100;
    var info = gradeInfoForAccuracyPercent(accPct);
    var maxPossibleCombo = Beatmap.hitObjects.length + LN;

    octx.textAlign = "left";
    octx.fillStyle = "#eafffd";
    octx.font = "bold 24px 'Segoe UI', sans-serif";
    octx.fillText(meta.title || "Unknown Title", 24, 42);
    octx.fillStyle = "#8ea3ad";
    octx.font = "14px 'Segoe UI', sans-serif";
    octx.fillText(
        (meta.artist || "Unknown Artist") + "  \u00b7  [" + (meta.version || "") + "]  \u00b7  \u2605 " +
        (Number(meta.starRating) || 0).toFixed(2),
        24, 62
    );

    octx.textAlign = "right";
    octx.fillStyle = GRADE_COLORS[info.grade] || "#fff";
    octx.font = "bold 120px 'Segoe UI', sans-serif";
    octx.fillText(info.grade, w - 24, 170);

    octx.textAlign = "left";
    octx.fillStyle = "#eafffd";
    octx.font = "bold 42px 'Segoe UI', sans-serif";
    octx.fillText(Math.round(Score).toLocaleString(), 24, 130);
    octx.fillStyle = "#8ea3ad";
    octx.font = "13px 'Segoe UI', sans-serif";
    octx.fillText("SCORE / " + EndScore.toLocaleString(), 24, 150);

    octx.fillStyle = "#66fcf1";
    octx.font = "bold 26px 'Segoe UI', sans-serif";
    octx.fillText(accPct.toFixed(2) + "% ACC", 24, 190);
    octx.fillText(MaxCombo + "x / " + maxPossibleCombo + "x COMBO", 24, 222);

    var rows = [
        ["MAX", Result[0], "#66fcf1"],
        ["300", Result[1], "#4ade80"],
        ["200", Result[2], "#60a5fa"],
        ["100", Result[3], "#fbbf24"],
        ["50", Result[4], "#f97316"],
        ["MISS", Result[5] + Result[6], "#ff5c5c"]
    ];
    var ry = 270;
    octx.font = "bold 16px 'Segoe UI', sans-serif";
    for (var i = 0; i < rows.length; i++) {
        octx.fillStyle = rows[i][2];
        octx.fillText(rows[i][0] + ":", 24, ry);
        octx.fillStyle = "#eafffd";
        octx.fillText(String(rows[i][1]), 90, ry);
        ry += 26;
    }

    octx.fillStyle = "#8ea3ad";
    octx.font = "13px 'Segoe UI', sans-serif";
    octx.fillText("Unstable Rate: " + computeUnstableRate().toFixed(2), 24, ry + 10);
    octx.fillText("Mods: " + (ActiveMods && ActiveMods.length ? ActiveMods.join(", ") : "None"), 24, ry + 30);

    var link = document.createElement("a");
    var safeName = String(meta.title || "results").replace(/[^a-z0-9]+/gi, "_").toLowerCase();
    link.download = safeName + "_results.png";
    link.href = out.toDataURL("image/png");
    link.click();
}

function recordCompletedPlay() {
    if (CurrentSetId == null || CurrentDiffIndex == null) return Promise.resolve(null);

    var accPct = Accuracy * 100;
    var info = gradeInfoForAccuracyPercent(accPct);
    var maxPossibleCombo = (Beatmap ? Beatmap.hitObjects.length : 0) + LN;
    var isFullCombo = maxPossibleCombo > 0 && MaxCombo >= maxPossibleCombo;
    var meta = CurrentBeatmapMeta || {};

    var record = {
        setId: CurrentSetId,
        diffIndex: CurrentDiffIndex,
        title: meta.title || "Unknown Title",
        artist: meta.artist || "Unknown Artist",
        version: meta.version || "",
        creator: meta.creator || "Unknown",
        starRating: Number(meta.starRating) || 0,
        score: Math.round(Score),
        accuracy: Accuracy,
        grade: info.grade,
        maxCombo: MaxCombo,
        maxPossibleCombo: maxPossibleCombo,
        isFullCombo: isFullCombo,
        judgements: Result.slice(),
        unstableRate: computeUnstableRate(),
        mods: (ActiveMods || []).slice(),
        playedAt: Date.now()
    };

    return getBestScoreForDiff(CurrentSetId, CurrentDiffIndex).then(function (prevBest) {
        return addScoreRecord(record).then(function () {
            var key = CurrentSetId + ":" + CurrentDiffIndex;
            var cached = BestScoreCache[key];
            if (!cached || record.score > cached.score) BestScoreCache[key] = record;
            return { record: record, isNewBest: !prevBest || record.score > prevBest.score };
        });
    }).catch(function (err) {
        console.error("Failed to save score record:", err);
        return null;
    });
}

function EndingScene() {
    pixiApp.renderer.clear(); 
    document.getElementById("canvasdiv").style.display = "none";
    screenHUD.style.display = "none";
    renderResultsScreen();
    document.getElementById("resultsDiv").style.display = "flex";

    recordCompletedPlay().then(function (result) {
        var newBestEl = document.getElementById("resultsNewBest");
        if (newBestEl) newBestEl.style.display = (result && result.isNewBest) ? "block" : "none";
    });
}
