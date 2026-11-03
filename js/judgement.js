"use strict";
// Hit/miss events, judgement lookup and hit error / unstable rate statistics.
//
// Judging follows osu!lazer's mania ruleset:
//  - Tap notes and hold note heads/tails each give one accuracy judgement (0..6, see state.js).
//  - A hold note's body gives no accuracy judgement, but releasing it early (outside the tail's
//    release window) breaks combo. After that the tail can give at most a MEH.
//  - Tail offsets are divided by TAIL_RELEASE_LENIENCE before the hit-window lookup.
//  - Notes become a miss once they are more than the MEH window late (timing[4]).
//
// Per-object state kept on Objs[i]:
//   Done        every judgement of the object has been given
//   HeadJudged  hold note head (or tap note) judged
//   HeadHit     ...with a non-miss result
//   BodyJudged  hold note body judged (BodyBroken: judged as a combo break)
//   TailHit     hold note tail judged with a non-miss result
//   Available   drawn at full colour (false once a hold note is missed or dropped)

function applyJudgement(number) {
    if (number < 5) Combo++; else Combo = 0;
    if (Combo > MaxCombo) MaxCombo = Combo;
    Result[number]++;
    TotalJudged++;
    WeightedSum += JudgeValues[number];
    ComboPortion += ComboBaseValues[number] * comboScoreFactor(Combo);
    computeLazerAccuracyAndScore();
}

function MissEvent(Key, early) {
    FSType=early;
    JudgeType=6;
    applyJudgement(6);
    JudgeNew=time+JudgeTime;
    if(early)FastCount++;else SlowCount++;
    spawnHitburst(Key, cssToHex(ActiveSkin.colors.hitlight || JudgeTextStyles[6].color));
}

function HitEvent(Key, number, early, delta) {
    FSType=early;
    JudgeType=number;
    if(number!==0)
        if(early)FastCount++;else SlowCount++;
    applyJudgement(number);
    JudgeNew=time+JudgeTime;
    if (number < 5) recordHitError(delta !== undefined ? delta : 0);
    spawnHitburst(Key, cssToHex(ActiveSkin.colors.hitlight || JudgeTextStyles[number].color));
}

// Hold note body released too early: breaks combo, no accuracy/score change.
function judgeHoldBody(obj, held) {
    if (obj.BodyJudged) return;
    obj.BodyJudged = true;
    if (held) return;
    obj.BodyBroken = true;
    obj["Available"] = false;
    Combo = 0;
}

// Judges a tap note or hold note head that was pressed `delta` ms off (negative = early).
function judgeHead(Key, obj, delta) {
    var number = judgeIndexForDelta(delta);
    obj.HeadJudged = true;
    obj.HeadHit = number < 5;
    if (obj["EndTime"] === 0) obj.Done = true;
    else if (!obj.HeadHit) obj["Available"] = false;
    HitEvent(Key, number, delta < 0, delta);
}

// Tap note or hold note head that was never pressed in time.
function missHead(Key, obj) {
    obj.HeadJudged = true;
    obj.HeadHit = false;
    if (obj["EndTime"] === 0) obj.Done = true;
    else obj["Available"] = false;
    MissEvent(Key, false);
}

// Judges a hold note tail. `number` is the raw window result; it is capped at MEH when the
// head was missed or the body was broken.
function judgeTail(Key, obj, number, delta) {
    if (number < 4 && (!obj.HeadHit || obj.BodyBroken)) number = 4;
    obj.Done = true;
    obj.TailHit = number < 5;
    if (number >= 5) {
        obj["Available"] = false;
        if (number === 6) MissEvent(Key, false);
        else HitEvent(Key, 5, delta < 0, delta);
    } else {
        HitEvent(Key, number, delta < 0, delta);
    }
    // osu!lazer gives the body its judgement once the tail is judged.
    judgeHoldBody(obj, number < 5);
}

// Window result for a tail released `delta` ms off its end time, or -1 if out of range.
function tailIndexForDelta(delta) {
    return judgeIndexForDelta(delta / TAIL_RELEASE_LENIENCE);
}

// Judgements that happen without input at song time t (osu!lazer CheckForResult with
// userTriggered = false): heads miss once more than MEH late, tails once more than
// MEH * TAIL_RELEASE_LENIENCE past the end, even while still being held.
function updateObjectAutoJudgement(Key, objIndex, t) {
    var obj = Objs[objIndex];
    if (obj.Done) return;
    if (!obj.HeadJudged && t - obj["StartTime"] > timing[4]) missHead(Key, obj);
    if (obj["EndTime"] !== 0 && !obj.Done &&
        (t - obj["EndTime"]) / TAIL_RELEASE_LENIENCE > timing[4]) {
        if (LineHold[Key] === objIndex) LineHold[Key] = -1;
        judgeTail(Key, obj, 6, 0);
    }
}

// Everything an object still owes gets its minimum result (used by note lock and map end).
function missRemainingOf(Key, objIndex) {
    var obj = Objs[objIndex];
    if (obj.Done) return;
    if (!obj.HeadJudged) missHead(Key, obj);
    if (obj["EndTime"] !== 0 && !obj.Done) {
        judgeHoldBody(obj, false);
        judgeTail(Key, obj, 6, 0);
    }
    if (LineHold[Key] === objIndex) LineHold[Key] = -1;
}

// osu!lazer OrderedHitPolicy.HandleHit: hitting a note misses every earlier object in the
// lane that ends before the hit note starts.
function missObjectsBefore(Key, queueIdx, targetTime) {
    for (var i = LineQueueHead[Key]; i < queueIdx; i++) {
        var objIndex = LineQueue[Key][i];
        var obj = Objs[objIndex];
        if (Math.max(obj["StartTime"], obj["EndTime"]) >= targetTime) break;
        missRemainingOf(Key, objIndex);
    }
}

// Called when the map ends: any judgement that was never given counts as a miss.
function judgeRemainingNotesAsMisses() {
    for (var Col = 0; Col < LineQueue.length; Col++) {
        for (var i = LineQueueHead[Col]; i < LineQueueTail[Col]; i++) {
            missRemainingOf(Col, LineQueue[Col][i]);
        }
        LineHold[Col] = -1;
        LineQueueHead[Col] = LineQueueTail[Col];
    }
}

var HitErrorHistory = [];      
var HitErrorMaxTicks = 100;    
var HitErrorSum = 0;
var HitErrorSumSq = 0;
var HitErrorCount = 0;
var HitErrorAllDeltas = [];    

function recordHitError(delta) {
    delta = Number(delta) || 0;
    HitErrorHistory.push({ delta: delta, time: time });
    if (HitErrorHistory.length > HitErrorMaxTicks) HitErrorHistory.shift();
    HitErrorAllDeltas.push(delta);
    HitErrorSum += delta;
    HitErrorSumSq += delta * delta;
    HitErrorCount++;
}

function computeUnstableRate() {
    if (HitErrorCount === 0) return 0;
    var mean = HitErrorSum / HitErrorCount;
    var variance = HitErrorSumSq / HitErrorCount - mean * mean;
    if (variance < 0) variance = 0;
    return Math.sqrt(variance) * 10;
}

function resetHitErrorStats() {
    HitErrorHistory = [];
    HitErrorAllDeltas = [];
    HitErrorSum = 0;
    HitErrorSumSq = 0;
    HitErrorCount = 0;
}

// osu!lazer HitWindows.ResultFor: 0..4 = hit, 5 = miss (inside the miss window), -1 = no result.
function judgeIndexForDelta(delta) {
    var absDelta = Math.abs(delta);
    for (var idx = 0; idx <= 5; idx++) {
        if (absDelta <= timing[idx]) return idx;
    }
    return -1;
}
