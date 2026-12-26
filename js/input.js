"use strict";
// Keyboard/touch input handling for lanes during gameplay.

function initKeyListener() {
    window.addEventListener("keydown",processKeydown, true);
    window.addEventListener("keyup", processKeyup, true);
    pixiCanvas.addEventListener('touchstart', processTouchstart, true);
    pixiCanvas.addEventListener('touchend', processTouchend, true);
    pixiCanvas.addEventListener('touchcancel', processTouchend, true);
}

function removeKeyListener() {
    window.removeEventListener("keydown",processKeydown, true);
    window.removeEventListener("keyup", processKeyup, true);
    pixiCanvas.removeEventListener('touchstart', processTouchstart, true);
    pixiCanvas.removeEventListener('touchend', processTouchend, true);
    pixiCanvas.removeEventListener('touchcancel', processTouchend, true);
}

// performance.now() timestamp (ms) at the moment input event `e` happened.
function eventPerfTime(e) {
    var now = performance.now();
    var ts = e ? e.timeStamp : 0;
    // Modern browsers give event.timeStamp on the same clock as performance.now().
    // Older ones gave epoch ms or 0. In that case, use the time the handler runs.
    if (!(ts > 0 && ts <= now)) ts = now;
    return ts;
}

// Song time (ms, same basis as the global `time`) at the moment input event `e` happened.
// `time` only updates once per frame, which can be up to a frame (~16.7 ms at 60 Hz) late.
function eventSongTime(e) {
    return audio1.songTimeAt(eventPerfTime(e)) * 1000 + offset;
}

// Applies the frame-loop rules (auto-misses) up to song time t for one lane, so an input
// event is judged against the same state osu!lazer would have at that moment.
function applyLateMisses(Key, t) {
    for (var i = LineQueueHead[Key]; i < LineQueueTail[Key]; i++) {
        var objIndex = LineQueue[Key][i];
        var obj = Objs[objIndex];
        if (obj.Done) continue;
        if (obj["StartTime"] - timing[5] > t) break;
        updateObjectAutoJudgement(Key, objIndex, t);
    }
}

// osu!lazer OrderedHitPolicy.IsHittable ("note lock"): an object can only be hit before the
// next object in its lane starts.
function isHittable(Key, queueIdx, t) {
    var next = queueIdx + 1;
    return next >= LineQueueTail[Key] || t < Objs[LineQueue[Key][next]]["StartTime"];
}

function processPress(Key, e) {
    if (time < 0) return;
    if (null == audio1 || audio1.ended || audio1.paused) return;
    var t = eventSongTime(e);
    if (t < 0) return;
    applyLateMisses(Key, t);
    LineHold[Key] = -1;
    for (var i = LineQueueHead[Key]; i < LineQueueTail[Key]; i++) {
        var objIndex = LineQueue[Key][i];
        var obj = Objs[objIndex];
        if (obj.Done) continue;
        var st = obj["StartTime"], et = obj["EndTime"];
        // Nothing at or after this object can be judged yet.
        if (t < st - timing[5]) return;
        if (!isHittable(Key, i, t)) continue;
        // A hold can't be (re)started once its tail can no longer be hit.
        if (et !== 0 && t > et && t - et > timing[4]) continue;

        if (!obj.HeadJudged) {
            if (et !== 0) LineHold[Key] = objIndex;
            var delta = t - st;
            judgeHead(Key, obj, delta);
            if (obj.HeadHit) missObjectsBefore(Key, i, st);
            return;
        }

        // Hold note whose head is already judged and whose tail is pending: grab it again.
        // osu!lazer doesn't consume the press here, so it can also hit a later note.
        LineHold[Key] = objIndex;
    }
}

function processRelease(Key, e) {
    if (time < 0) return;
    if (null == audio1 || audio1.ended || audio1.paused) return;
    var t = eventSongTime(e);
    if (t < 0) return;
    applyLateMisses(Key, t);
    var objIndex = LineHold[Key];
    if (objIndex === -1) return;
    LineHold[Key] = -1;
    var obj = Objs[objIndex];
    if (obj.Done) return;
    var delta = t - obj["EndTime"];
    var number = tailIndexForDelta(delta);
    if (number >= 0) {
        judgeTail(Key, obj, number, delta);
    } else {
        // Released before the tail's release window: the body breaks and the tail stays
        // pending (it can still be grabbed again, or misses once it passes).
        judgeHoldBody(obj, false);
    }
}

// Lane under a touch's clientX. Measured from the canvas's on-screen content box, so it is
// correct at any zoom, scroll position or page layout.
function touchLane(touch) {
    var rect = pixiCanvas.getBoundingClientRect();
    var contentWidth = pixiCanvas.clientWidth; // excludes the border
    if (!(contentWidth > 0)) return 0;
    var x = (touch.clientX - rect.left - pixiCanvas.clientLeft) * PlayfieldWidth / contentWidth;
    return Math.max(0, Math.min(3, Math.floor(x / laneWidth)));
}

// changedTouches holds every touch that started in this event. Fingers that land together
// (chords) arrive in one event, so each one is handled.
function processTouchstart(e) {
    e.preventDefault();
    for (var t = 0; t < e.changedTouches.length; t++) {
        var touch = e.changedTouches[t];
        var Key = touchLane(touch);
        if (keyAsync[Key]) continue; // lane already held by a key or another finger
        keyAsync[Key] = true;
        keyLaserTime[Key] = -1;
        TouchHold[Key] = touch.identifier;
        processPress(Key, e);
    }
}

// Also handles touchcancel, so a cancelled touch doesn't leave its lane stuck down.
function processTouchend(e){
    e.preventDefault();
    for (var t = 0; t < e.changedTouches.length; t++) {
        var ID = e.changedTouches[t].identifier;
        for (var i = 0; i < 4; i++) {
            if (TouchHold[i] === ID && keyAsync[i]) {
                keyAsync[i] = false;
                keyLaserTime[i] = LaserTime+time;
                TouchHold[i] = -1;
                processRelease(i, e);
                break;
            }
        }
    }
}

function processKeydown(e) {
    // Keys aimed at a dialog (e.g. a confirm prompt) aren't gameplay input. The pause menu is the
    // exception: its own key has to reach togglePauseMenu() to resume.
    if (UI.isInDialog(e.target) && !e.target.closest("#pauseMenuDiv")) return;
    var keys = e.keyCode,Key=0,Finded=false;
    if(null != audio1&&(!audio1.ended)&&time>0) {
        if(keys===pauseKey){
            // Claim the key: otherwise the generic Esc handler (js/ui/screens.js) would dismiss the
            // pause menu this same press just opened, and Esc's default would close the <dialog>.
            e.preventDefault();
            if (e.repeat) return;
            togglePauseMenu();
        }
    }
    for(var i=0;i<4;i++) {
        if (bindKey[i] === keys && !keyAsync[i]) {
            keyAsync[i] = true;
            keyLaserTime[i] = -1;
            Finded=true;
            Key=i;
            break;
        }
    }
    if(!Finded)return;
    processPress(Key, e);
}

function processKeyup(e){
    var keys = e.keyCode,Key=0,Finded=false;
    for(var i=0;i<4;i++) {
        if (bindKey[i] === keys && keyAsync[i]) {
            keyAsync[i] = false;
            keyLaserTime[i] = LaserTime+time;
            Finded=true;
            Key=i;
            break;
        }
    }
    if(time<0)return;
    if(!Finded)return;
    TouchHold[Key]=-1;
    processRelease(Key, e);
}
