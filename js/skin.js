"use strict";
// Active skin: defaults, persistence, applying to HUD/playfield and the settings UI bindings.

var SkinDefaults = {
    font: "Arial",
    judgementBarOffset: 16, 
    noteWidth: 150,  
    noteShape: "circle",      // one of NOTE_SHAPES (noteskins.js)
    receptorShape: "circle",
    colors: {
        combo: "#eb4034",
        score: "#ffffff",
        accuracy: "#ffffff",
        progressBar: "#66fcf1",
        laser: "#7a029e",
        noteLanes: [null, null, null, null], 
        hitlight: null  
    },
    judgements: {
        0: { text: ":3",   color: "#f5e695", strokeColor: "#baaf72" },
        1: { text: ">_<",  color: "#ffbe8c", strokeColor: "#b0825f" },
        2: { text: "mwah", color: "#9999ff", strokeColor: "#7272ba" },
        3: { text: ":p",   color: "#0000ff", strokeColor: "#00007f" },
        4: { text: ":<",   color: "#ff0000", strokeColor: "#7f0000" },
        5: { text: "*~*",  color: "#ff0000", strokeColor: "#7f0000" },
        6: { text: "*~*",  color: "#ff0000", strokeColor: "#7f0000" }
    },
    strokes: {
        combo:     { color: "#fa1302", width: 4, enabled: true },
        score:     { color: "#7f7f7f", width: 1, enabled: true },
        accuracy:  { color: "#7f7f7f", width: 1, enabled: true },
        judgement: { width: 4, enabled: true } 
    },
    fastSlow: {
        fastText: ">", fastColor: "#0000ff", fastStroke: "#00007f",
        slowText: "<", slowColor: "#ff0000", slowStroke: "#7f0000"
    },
    toggles: {
        combo: true,
        score: true,
        accuracy: true,
        progressBar: true,
        judgementText: true,
        judgementBar: true,
        hitlight: true,
        laser: true,
        fastSlow: true
    }
};

var ActiveSkin = JSON.parse(JSON.stringify(SkinDefaults));

function darkenColor(hex, factor) {
    var n = parseInt(hex.replace("#", ""), 16);
    var r = Math.max(0, Math.min(255, Math.floor(((n >> 16) & 255) * factor)));
    var g = Math.max(0, Math.min(255, Math.floor(((n >> 8) & 255) * factor)));
    var b = Math.max(0, Math.min(255, Math.floor((n & 255) * factor)));
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

function saveActiveSkin() {
    localStorage.setItem("skinData", JSON.stringify(ActiveSkin));
}

function normalizeSkinData(data) {
    var merged = JSON.parse(JSON.stringify(SkinDefaults));
    if (data && typeof data === "object") {
        if (data.font) merged.font = data.font;
        if (typeof data.judgementBarOffset === "number") merged.judgementBarOffset = data.judgementBarOffset;
        if (typeof data.noteWidth === "number") merged.noteWidth = data.noteWidth;
        if (NOTE_SHAPES.indexOf(data.noteShape) >= 0) merged.noteShape = data.noteShape;
        if (NOTE_SHAPES.indexOf(data.receptorShape) >= 0) merged.receptorShape = data.receptorShape;
        if (data.colors) {
            Object.assign(merged.colors, data.colors);
            if (Array.isArray(data.colors.noteLanes)) {
                for (var lane = 0; lane < merged.colors.noteLanes.length; lane++) {
                    merged.colors.noteLanes[lane] = data.colors.noteLanes[lane] || null;
                }
            } else if (data.colors.note) {
                for (var lane2 = 0; lane2 < merged.colors.noteLanes.length; lane2++) {
                    merged.colors.noteLanes[lane2] = data.colors.note;
                }
            }
        }
        if (data.toggles) Object.assign(merged.toggles, data.toggles);
        if (data.judgements) {
            for (var k in merged.judgements) {
                if (data.judgements[k]) Object.assign(merged.judgements[k], data.judgements[k]);
            }
        }
        if (data.strokes) {
            for (var sk in merged.strokes) {
                if (data.strokes[sk]) Object.assign(merged.strokes[sk], data.strokes[sk]);
            }
        }
        if (data.fastSlow) Object.assign(merged.fastSlow, data.fastSlow);
    }
    return merged;
}

function loadActiveSkin() {
    try {
        var saved = JSON.parse(localStorage.getItem("skinData"));
        ActiveSkin = normalizeSkinData(saved);
    } catch (e) {
        ActiveSkin = JSON.parse(JSON.stringify(SkinDefaults)); 
    }
}

function applyActiveSkin() {
    var font = ActiveSkin.font;

    var laneWidthEl = document.getElementById("laneWidthInput");
    if (laneWidthEl) laneWidthEl.value = ActiveSkin.noteWidth;
    laneWidth = ActiveSkin.noteWidth;
    updateNoteSkin(ActiveSkin.noteShape, ActiveSkin.receptorShape);

    HUDConfigure("combo", {
        style: {
            font: "bold 60px " + font, color: ActiveSkin.colors.combo,
            strokeColor: ActiveSkin.strokes.combo.color, lineWidth: ActiveSkin.strokes.combo.width,
            strokeEnabled: ActiveSkin.strokes.combo.enabled
        },
        enabled: ActiveSkin.toggles.combo
    });
    HUDConfigure("judgement", {
        style: {
            font: "bold 60px " + font,
            lineWidth: ActiveSkin.strokes.judgement.width, strokeEnabled: ActiveSkin.strokes.judgement.enabled
        },
        enabled: ActiveSkin.toggles.judgementText
    });
    HUDConfigure("fastSlow", {
        enabled: ActiveSkin.toggles.fastSlow,
        style: {
            fast: { text: ActiveSkin.fastSlow.fastText, color: ActiveSkin.fastSlow.fastColor, strokeColor: ActiveSkin.fastSlow.fastStroke },
            slow: { text: ActiveSkin.fastSlow.slowText, color: ActiveSkin.fastSlow.slowColor, strokeColor: ActiveSkin.fastSlow.slowStroke }
        }
    });
    HUDConfigure("hitErrorMeter", { style: { font: "16px " + font } });

    for (var k in ActiveSkin.judgements) {
        var j = ActiveSkin.judgements[k];
        if (!JudgeTextStyles[k]) continue;
        JudgeTextStyles[k].text = j.text;
        JudgeTextStyles[k].color = j.color;
        JudgeTextStyles[k].strokeColor = j.strokeColor || darkenColor(j.color, 0.6);
    }
    HUDStyleRevision++; // judgement BitmapFonts are built from JudgeTextStyles

    if (typeof screenHUD !== "undefined") {
        screenHUD.style.fontFamily = font + ", Arial, sans-serif";
        screenScoreText.style.display = ActiveSkin.toggles.score ? "" : "none";
        screenScoreText.style.color = ActiveSkin.colors.score;
        screenScoreText.style.webkitTextStroke = ActiveSkin.strokes.score.enabled
            ? (ActiveSkin.strokes.score.width + "px " + ActiveSkin.strokes.score.color) : "0px transparent";
        screenAccText.style.display = ActiveSkin.toggles.accuracy ? "" : "none";
        screenAccText.style.color = ActiveSkin.colors.accuracy;
        screenAccText.style.webkitTextStroke = ActiveSkin.strokes.accuracy.enabled
            ? (ActiveSkin.strokes.accuracy.width + "px " + ActiveSkin.strokes.accuracy.color) : "0px transparent";
        screenProgressBg.style.display = ActiveSkin.toggles.progressBar ? "" : "none";
        screenProgressFill.style.background = ActiveSkin.colors.progressBar;
        screenErrorWrap.style.display = ActiveSkin.toggles.judgementBar ? "" : "none";
        screenErrorWrap.style.bottom = ActiveSkin.judgementBarOffset + "px";
    }

    for (var i = 0; i < NOTE_LANE_TINT.length; i++) {
        var laneNoteColor = ActiveSkin.colors.noteLanes[i];
        NOTE_LANE_TINT[i] = laneNoteColor ? cssToHex(laneNoteColor) : NOTE_DEFAULT_TINT[i];
    }

    var laserTint = cssToHex(ActiveSkin.colors.laser || SkinDefaults.colors.laser);
    for (var l = 0; l < laserSprites.length; l++) laserSprites[l].tint = laserTint;
    laserLayer.visible = ActiveSkin.toggles.laser;

    hitburstLayer.visible = ActiveSkin.toggles.hitlight;
}

function onSkinChange() {
    ActiveSkin.font = document.getElementById("hudFontSelect").value;
    ActiveSkin.judgementBarOffset = Number(document.getElementById("judgementBarOffsetInput").value) || 0;

    var laneWidthEl = document.getElementById("laneWidthInput");
    if (laneWidthEl && laneWidthEl.value !== "") ActiveSkin.noteWidth = Number(laneWidthEl.value) || SkinDefaults.noteWidth;
    var noteShapeEl = document.getElementById("noteShapeSelect");
    var receptorShapeEl = document.getElementById("receptorShapeSelect");
    if (noteShapeEl && NOTE_SHAPES.indexOf(noteShapeEl.value) >= 0) ActiveSkin.noteShape = noteShapeEl.value;
    if (receptorShapeEl && NOTE_SHAPES.indexOf(receptorShapeEl.value) >= 0) ActiveSkin.receptorShape = receptorShapeEl.value;

    ActiveSkin.colors.combo = document.getElementById("colorCombo").value;
    ActiveSkin.colors.score = document.getElementById("colorScore").value;
    ActiveSkin.colors.accuracy = document.getElementById("colorAccuracy").value;
    ActiveSkin.colors.progressBar = document.getElementById("colorProgressBar").value;
    ActiveSkin.colors.laser = document.getElementById("colorLaser").value;

    for (var lane = 0; lane < ActiveSkin.colors.noteLanes.length; lane++) {
        var overrideLaneEl = document.getElementById("overrideNoteColor" + lane);
        var colorLaneEl = document.getElementById("colorNote" + lane);
        if (!overrideLaneEl || !colorLaneEl) continue;
        colorLaneEl.disabled = !overrideLaneEl.checked;
        ActiveSkin.colors.noteLanes[lane] = overrideLaneEl.checked ? colorLaneEl.value : null;
    }

    var overrideHitlight = document.getElementById("overrideHitlightColor").checked;
    document.getElementById("colorHitlight").disabled = !overrideHitlight;
    ActiveSkin.colors.hitlight = overrideHitlight ? document.getElementById("colorHitlight").value : null;

    for (var i = 0; i <= 6; i++) {
        var textEl = document.getElementById("judgeText" + i);
        ActiveSkin.judgements[i].text = textEl.value || SkinDefaults.judgements[i].text;
        ActiveSkin.judgements[i].color = document.getElementById("judgeColor" + i).value;
        var judgeStrokeEl = document.getElementById("judgeStroke" + i);
        if (judgeStrokeEl) ActiveSkin.judgements[i].strokeColor = judgeStrokeEl.value;
    }

    var strokeIds = ["combo", "score", "accuracy"];
    for (var si = 0; si < strokeIds.length; si++) {
        var sid = strokeIds[si];
        var colorEl = document.getElementById("stroke" + capitalize(sid) + "Color");
        var widthEl = document.getElementById("stroke" + capitalize(sid) + "Width");
        var enabledEl = document.getElementById("stroke" + capitalize(sid) + "Enabled");
        if (colorEl) ActiveSkin.strokes[sid].color = colorEl.value;
        if (widthEl) ActiveSkin.strokes[sid].width = Number(widthEl.value) || SkinDefaults.strokes[sid].width;
        if (enabledEl) ActiveSkin.strokes[sid].enabled = enabledEl.checked;
    }
    var judgeStrokeWidthEl = document.getElementById("strokeJudgementWidth");
    var judgeStrokeEnabledEl = document.getElementById("strokeJudgementEnabled");
    if (judgeStrokeWidthEl) ActiveSkin.strokes.judgement.width = Number(judgeStrokeWidthEl.value) || SkinDefaults.strokes.judgement.width;
    if (judgeStrokeEnabledEl) ActiveSkin.strokes.judgement.enabled = judgeStrokeEnabledEl.checked;

    var fastTextEl = document.getElementById("fastText");
    var slowTextEl = document.getElementById("slowText");
    if (fastTextEl) ActiveSkin.fastSlow.fastText = fastTextEl.value || SkinDefaults.fastSlow.fastText;
    if (slowTextEl) ActiveSkin.fastSlow.slowText = slowTextEl.value || SkinDefaults.fastSlow.slowText;
    var fastColorEl = document.getElementById("fastColor");
    var slowColorEl = document.getElementById("slowColor");
    if (fastColorEl) ActiveSkin.fastSlow.fastColor = fastColorEl.value;
    if (slowColorEl) ActiveSkin.fastSlow.slowColor = slowColorEl.value;
    var fastStrokeEl = document.getElementById("fastStroke");
    var slowStrokeEl = document.getElementById("slowStroke");
    if (fastStrokeEl) ActiveSkin.fastSlow.fastStroke = fastStrokeEl.value;
    if (slowStrokeEl) ActiveSkin.fastSlow.slowStroke = slowStrokeEl.value;

    ActiveSkin.toggles.combo = document.getElementById("toggleCombo").checked;
    ActiveSkin.toggles.score = document.getElementById("toggleScore").checked;
    ActiveSkin.toggles.accuracy = document.getElementById("toggleAccuracy").checked;
    ActiveSkin.toggles.progressBar = document.getElementById("toggleProgressBar").checked;
    ActiveSkin.toggles.judgementText = document.getElementById("toggleJudgementText").checked;
    ActiveSkin.toggles.judgementBar = document.getElementById("toggleJudgementBar").checked;
    ActiveSkin.toggles.hitlight = document.getElementById("toggleHitlight").checked;
    ActiveSkin.toggles.laser = document.getElementById("toggleLaser").checked;
    var toggleFastSlowEl = document.getElementById("toggleFastSlow");
    if (toggleFastSlowEl) ActiveSkin.toggles.fastSlow = toggleFastSlowEl.checked;

    saveActiveSkin();
    applyActiveSkin();
}

function capitalize(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
}

function populateSkinUI() {
    document.getElementById("hudFontSelect").value = ActiveSkin.font;
    document.getElementById("judgementBarOffsetInput").value = ActiveSkin.judgementBarOffset;
    document.getElementById("laneWidthInput").value = ActiveSkin.noteWidth;
    var noteShapeEl = document.getElementById("noteShapeSelect");
    var receptorShapeEl = document.getElementById("receptorShapeSelect");
    if (noteShapeEl) noteShapeEl.value = ActiveSkin.noteShape;
    if (receptorShapeEl) receptorShapeEl.value = ActiveSkin.receptorShape;

    document.getElementById("colorCombo").value = ActiveSkin.colors.combo;
    document.getElementById("colorScore").value = ActiveSkin.colors.score;
    document.getElementById("colorAccuracy").value = ActiveSkin.colors.accuracy;
    document.getElementById("colorProgressBar").value = ActiveSkin.colors.progressBar;
    document.getElementById("colorLaser").value = ActiveSkin.colors.laser;

    for (var lane = 0; lane < ActiveSkin.colors.noteLanes.length; lane++) {
        var overrideLaneEl = document.getElementById("overrideNoteColor" + lane);
        var colorLaneEl = document.getElementById("colorNote" + lane);
        if (!overrideLaneEl || !colorLaneEl) continue;
        var laneColor = ActiveSkin.colors.noteLanes[lane];
        overrideLaneEl.checked = !!laneColor;
        colorLaneEl.value = laneColor || hexToCss(NOTE_DEFAULT_TINT[lane]);
        colorLaneEl.disabled = !laneColor;
    }

    document.getElementById("overrideHitlightColor").checked = !!ActiveSkin.colors.hitlight;
    document.getElementById("colorHitlight").value = ActiveSkin.colors.hitlight || "#ff0000";
    document.getElementById("colorHitlight").disabled = !ActiveSkin.colors.hitlight;

    for (var i = 0; i <= 6; i++) {
        document.getElementById("judgeText" + i).value = ActiveSkin.judgements[i].text;
        document.getElementById("judgeColor" + i).value = ActiveSkin.judgements[i].color;
        var judgeStrokeEl = document.getElementById("judgeStroke" + i);
        if (judgeStrokeEl) judgeStrokeEl.value = ActiveSkin.judgements[i].strokeColor;
    }

    var strokeIds = ["combo", "score", "accuracy"];
    for (var si = 0; si < strokeIds.length; si++) {
        var sid = strokeIds[si];
        var colorEl = document.getElementById("stroke" + capitalize(sid) + "Color");
        var widthEl = document.getElementById("stroke" + capitalize(sid) + "Width");
        var enabledEl = document.getElementById("stroke" + capitalize(sid) + "Enabled");
        if (colorEl) colorEl.value = ActiveSkin.strokes[sid].color;
        if (widthEl) widthEl.value = ActiveSkin.strokes[sid].width;
        if (enabledEl) enabledEl.checked = ActiveSkin.strokes[sid].enabled;
    }
    var judgeStrokeWidthEl = document.getElementById("strokeJudgementWidth");
    var judgeStrokeEnabledEl = document.getElementById("strokeJudgementEnabled");
    if (judgeStrokeWidthEl) judgeStrokeWidthEl.value = ActiveSkin.strokes.judgement.width;
    if (judgeStrokeEnabledEl) judgeStrokeEnabledEl.checked = ActiveSkin.strokes.judgement.enabled;

    var fastTextEl = document.getElementById("fastText");
    var slowTextEl = document.getElementById("slowText");
    if (fastTextEl) fastTextEl.value = ActiveSkin.fastSlow.fastText;
    if (slowTextEl) slowTextEl.value = ActiveSkin.fastSlow.slowText;
    var fastColorEl = document.getElementById("fastColor");
    var slowColorEl = document.getElementById("slowColor");
    if (fastColorEl) fastColorEl.value = ActiveSkin.fastSlow.fastColor;
    if (slowColorEl) slowColorEl.value = ActiveSkin.fastSlow.slowColor;
    var fastStrokeEl = document.getElementById("fastStroke");
    var slowStrokeEl = document.getElementById("slowStroke");
    if (fastStrokeEl) fastStrokeEl.value = ActiveSkin.fastSlow.fastStroke;
    if (slowStrokeEl) slowStrokeEl.value = ActiveSkin.fastSlow.slowStroke;

    document.getElementById("toggleCombo").checked = ActiveSkin.toggles.combo;
    document.getElementById("toggleScore").checked = ActiveSkin.toggles.score;
    document.getElementById("toggleAccuracy").checked = ActiveSkin.toggles.accuracy;
    document.getElementById("toggleProgressBar").checked = ActiveSkin.toggles.progressBar;
    document.getElementById("toggleJudgementText").checked = ActiveSkin.toggles.judgementText;
    document.getElementById("toggleJudgementBar").checked = ActiveSkin.toggles.judgementBar;
    document.getElementById("toggleHitlight").checked = ActiveSkin.toggles.hitlight;
    document.getElementById("toggleLaser").checked = ActiveSkin.toggles.laser;
    var toggleFastSlowEl = document.getElementById("toggleFastSlow");
    if (toggleFastSlowEl) toggleFastSlowEl.checked = ActiveSkin.toggles.fastSlow;
}

function resetSkin() {
    ActiveSkin = JSON.parse(JSON.stringify(SkinDefaults));
    populateSkinUI();
    saveActiveSkin();
    applyActiveSkin();
}
