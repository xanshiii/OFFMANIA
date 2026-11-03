"use strict";
// Main game loop, runtime state reset and gameplay launch.

window.requestAnimFrame = (function (callback) {
    return window.requestAnimationFrame ||
        window.webkitRequestAnimationFrame ||
        window.mozRequestAnimationFrame ||
        window.oRequestAnimationFrame ||
        window.msRequestAnimaitonFrame ||
        function (callback) {
            window.setTimeout(callback, 1000/60);
        };
})();

document.ontouchmove = function (e) {
    e.preventDefault();
    return false;
}

function startTime() {
    if(preTime>0){
        // Lead-in: count preTime down by real elapsed time, one step per display frame.
        if(pauseMenuOpen){leadInLastFrame=0;return;} // resumeGameplay() restarts the loop
        var nowLead=performance.now();
        if(leadInLastFrame)preTime=Math.max(0,preTime-(nowLead-leadInLastFrame));
        leadInLastFrame=nowLead;
        if(preTime>0){
            time=-preTime+offset;
            draw();
            requestAnimFrame(startTime);
            return;
        }
        leadInLastFrame=0;
    }
    if(preTime===0){
        audio1.play();
        preTime=-1;
    }
    if(mapFinished)return;
    // Fallback: the audio ran out before the map did.
    if(audio1.ended){
        finishMap();
        return;
    }
    if(audio1.paused)return;
    var nowPerf=performance.now();
    if(lastPlaytimeFrame)totalPlaytimeMs+=nowPerf-lastPlaytimeFrame;
    lastPlaytimeFrame=nowPerf;
    time=audio1.currentTime * 1000+offset;
    while(p<Beatmap.timingPoints.length-1&&time>=Beatmap.timingPoints[p+1].time)p++;
    draw();
    // End once every note has been judged (or missed) and the final judgement has been shown briefly,
    // rather than waiting for the rest of the audio.
    if(MapEndTime!==null&&time>=MapEndTime+Math.max(timing[5],timing[4]*TAIL_RELEASE_LENIENCE)+MAP_END_DELAY_MS){
        finishMap();
        return;
    }
    requestAnimFrame(startTime);
}

function finishMap() {
    if(mapFinished)return;
    mapFinished=true;
    removeKeyListener();
    if(!audio1.ended)audio1.pause();
    lastPlaytimeFrame=0;
    savePlaytime();
    judgeRemainingNotesAsMisses();
    EndingScene();
    window.addEventListener("keydown", endScreenKeyListener, true);
}


function setBeatmapFromText(fileText) {
    let parsed = parseOsuString(fileText);
    Beatmap = loadBeatmap(parsed);
    KeyCount = Beatmap.keyCount;
    OD = Beatmap.od;
    timing = computeHitWindows(OD);
    initRuntimeStateFromBeatmap();
}

function initRuntimeStateFromBeatmap() {
    LineQueue = [];
    LineQueueTail = [];
    LineQueueHead = [];
    for (let k = 0; k < KeyCount; k++) {
        LineQueue.push([]);
        LineQueueTail.push(0);
        LineQueueHead.push(0);
    }

    Objs = [];
    LN = 0;
    MapEndTime = null;
    resetHitErrorStats();
    for (let i = 0; i < Beatmap.hitObjects.length; i++) {
        let ho = Beatmap.hitObjects[i];
        let lastTime = Math.max(ho.time, ho.endTime || 0);
        if (MapEndTime === null || lastTime > MapEndTime) MapEndTime = lastTime;
        Objs.push({
            "Key": ho.key,
            "StartTime": ho.time,
            "EndTime": ho.endTime || 0,
            "Available": true,
            Done: false,
            HeadJudged: false,
            HeadHit: false,
            BodyJudged: false,
            BodyBroken: false,
            TailHit: false
        });
        if (ho.endTime > 0) LN++;
        LineQueue[ho.key].push(i);
        LineQueueTail[ho.key]++;
    }
    // Every tap note, hold head and hold tail is one accuracy judgement and one combo.
    MaxJudgementCount = Beatmap.hitObjects.length + LN;
    MaxComboPortion = maxComboPortionFor(MaxJudgementCount);
}

function resetGameplayRuntimeState() {
    p = 0;
    time = 0;
    preTime = 2000;
    mapFinished = false;
    leadInLastFrame = 0;
    lastPlaytimeFrame = 0;
    Score = 0;
    Combo = 0;
    MaxCombo = 0;
    Result = [0, 0, 0, 0, 0, 0, 0];
    TotalJudged = 0;
    WeightedSum = 0;
    ComboPortion = 0;
    ScoreWithoutMods = 0;
    Accuracy = 1;
    FastCount = 0;
    SlowCount = 0;
    JudgeType = 0;
    FSType = false;
    JudgeNew = 0;
    keyAsync = [false, false, false, false];
    keyLaserTime = [0, 0, 0, 0];
    LineHold = [-1, -1, -1, -1];
    TouchHold = [-1, -1, -1, -1];
    resetHitbursts();
    initRuntimeStateFromBeatmap();
    clearGameplayVisuals();
}

function clearGameplayVisuals() {
    releaseAllNoteViews();
    for (var i = 0; i < barLinePool.length; i++) {
        barLinePool[i].visible = false;
    }
    for (var j = 0; j < laserSprites.length; j++) {
        laserSprites[j].visible = false;
    }
    updateHUD();
    pixiApp.renderer.render(pixiApp.stage);
}

function launchGameplay() {
    resetGameplayRuntimeState();
    applyGameSettings();
    updateScreenHUD();
    initKeyListener();
    lastPlaytimeFrame = 0;
    startTime();
}
