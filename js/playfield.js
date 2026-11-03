"use strict";
// Playfield rendering: bar lines, receptors, lasers, hitbursts, note positioning and the per-frame draw().

// Layout derived from the note skin and lane width. The receptors (NoteSkin.key) sit on the
// bottom of the playfield. hitY, the y a note's centre is at on its exact hit time, is
// keyHitFrac of the way down the receptor.
var PlayfieldMetrics={ hitY:800, keyTop:800, keyH:0, headH:0 };

function updatePlayfieldMetrics(){
    // Re-rasterise the skin if the lane's pixel size changed (note width, zoom, devicePixelRatio).
    updateNoteSkin();
    var keyTex=NoteSkin.key, headTex=NoteSkin.head;
    var keyH=laneWidth*keyTex.height/keyTex.width;
    PlayfieldMetrics.keyH=keyH;
    PlayfieldMetrics.keyTop=PlayfieldHeight-keyH;
    PlayfieldMetrics.hitY=PlayfieldMetrics.keyTop+keyH*NoteSkin.keyHitFrac;
    PlayfieldMetrics.headH=laneWidth*headTex.height/headTex.width;
}

// Halves each channel. Used for hold notes that can no longer be hit.
function dimTint(hex){ return (hex>>1)&0x7F7F7F; }

var receptorSprites=[];
(function buildReceptorSprites(){
    for(var Col=0;Col<4;Col++){
        var sprite=new PIXI.Sprite(NoteSkin.keys[Col]);
        receptorLayer.addChild(sprite);
        receptorSprites.push(sprite);
    }
})();

function draw_Receptors(){
    var m=PlayfieldMetrics;
    for(var Col=0;Col<receptorSprites.length;Col++){
        var sprite=receptorSprites[Col];
        sprite.texture=keyAsync[Col]?NoteSkin.keysDown[Col]:NoteSkin.keys[Col];
        sprite.x=Col*laneWidth;
        sprite.y=m.keyTop;
        sprite.width=laneWidth;
        sprite.height=m.keyH;
    }
}

var barLinePool=[];
function acquireBarLineSprite(idx){
    var sprite=barLinePool[idx];
    if(!sprite){
        sprite=new PIXI.Sprite(PIXI.Texture.WHITE);
        sprite.tint=0x000000;
        barLineLayer.addChild(sprite);
        barLinePool[idx]=sprite;
    }
    sprite.visible=true;
    return sprite;
}

var laserSprites=[];
(function buildLaserSprites(){
    var gradCanvas=document.createElement("canvas");
    gradCanvas.width=1;
    gradCanvas.height=300;
    var gradCtx=gradCanvas.getContext("2d");
    var grad=gradCtx.createLinearGradient(0,350,0,0); 
    grad.addColorStop(0,"#ffffff");
    grad.addColorStop(1,"rgba(0,0,0,0)");
    gradCtx.fillStyle=grad;
    gradCtx.fillRect(0,0,1,300);
    var laserTexture=canvasTexture(gradCanvas);

    for(var Col=0;Col<4;Col++){
        var sprite=new PIXI.Sprite(laserTexture);
        sprite.y=500;
        sprite.height=300;
        sprite.tint=cssToHex("#7a029e"); 
        sprite.visible=false;
        laserLayer.addChild(sprite);
        laserSprites.push(sprite);
    }
})();

var HITBURST_DURATION=220; 

var hitburstTexture=(function buildHitburstTexture(){
    var size=128;
    var canvas=document.createElement("canvas");
    canvas.width=size; canvas.height=size;
    var gctx=canvas.getContext("2d");
    var grad=gctx.createRadialGradient(size/2,size/2,0,size/2,size/2,size/2);
    grad.addColorStop(0,"rgba(255,255,255,1)");
    grad.addColorStop(0.6,"rgba(255,255,255,0.5)");
    grad.addColorStop(1,"rgba(255,255,255,0)");
    gctx.fillStyle=grad;
    gctx.fillRect(0,0,size,size);
    return canvasTexture(canvas);
})();

var hitburstPool=[]; 

function acquireHitburstSlot(){
    for(var i=0;i<hitburstPool.length;i++){
        if(!hitburstPool[i].active) return hitburstPool[i];
    }
    var sprite=new PIXI.Sprite(hitburstTexture);
    sprite.anchor.set(0.5);
    sprite.visible=false;
    hitburstLayer.addChild(sprite);
    var slot={sprite:sprite, active:false, startTime:0, lane:0};
    hitburstPool.push(slot);
    return slot;
}

function spawnHitburst(lane, color){
    var slot=acquireHitburstSlot();
    slot.active=true;
    slot.startTime=time;
    slot.lane=lane;
    slot.sprite.tint=color;
    slot.sprite.alpha=1;
    slot.sprite.visible=true;
    slot.sprite.x=lane*laneWidth+laneWidth/2;
    slot.sprite.y=PlayfieldMetrics.hitY;
    var size=laneWidth*0.9*0.6;
    slot.sprite.width=size;
    slot.sprite.height=size;
}

function resetHitbursts(){
    for(var i=0;i<hitburstPool.length;i++){
        hitburstPool[i].active=false;
        hitburstPool[i].sprite.visible=false;
    }
}

function draw_Hitbursts(){
    for(var i=0;i<hitburstPool.length;i++){
        var slot=hitburstPool[i];
        if(!slot.active) continue;
        var elapsed=time-slot.startTime;
        if(elapsed<0||elapsed>=HITBURST_DURATION){
            slot.active=false;
            slot.sprite.visible=false;
            continue;
        }
        var t=elapsed/HITBURST_DURATION;
        var size=laneWidth*0.9*(0.6+t*0.6);
        slot.sprite.width=size;
        slot.sprite.height=size;
        slot.sprite.alpha=1-t;
    }
}

// Scroll modes (scrollMode in state.js):
//   "sv"   - Constant Speed (default). osu!mania scrolling: the map's most common BPM
//            scrolls at 1x on every map, other BPM sections scale relative to it, and
//            green-line SV (speed-ups, slowdowns, stops, stutters) applies on top.
//   "cmod" - Constant / No-SV practice mod. Distance is plain chart time, so neither BPM
//            nor SV has any effect and every note moves at exactly the same speed.
// Both return D(t), the scroll distance in SV-milliseconds, for chart time t.

// "sv": D(t) from Beatmap.scrollTable (built by buildScrollTable in beatmap.js).
// Uses the last timing point at or before t.
function svScrollPosAt(t) {
    var tbl=Beatmap.scrollTable, times=tbl.times;
    if(t<times[0]) return (t-times[0])*tbl.preRate;
    var lo=0, hi=times.length-1;
    while(lo<hi){
        var mid=(lo+hi+1)>>1;
        if(times[mid]<=t)lo=mid;else hi=mid-1;
    }
    return tbl.totals[lo]+(t-times[lo])*tbl.rates[lo];
}

// "cmod": D(t) = t, i.e. SV is always 1x.
function cmodScrollPosAt(t) { return t; }

// Values that are the same for every calcPOS call in a frame. Set by beginScrollFrame().
var frameScrollPosAt=svScrollPosAt; // D(t) for the current scroll mode
var frameScrollPos=0;               // D(time), the current chart time
var framePxPerMs=0;                 // scaleFactor: px per SV-ms

// scrollDuration is how many ms a note's centre takes to move from the top of the playfield
// (y=0) to the hit line (hitY) at SV 1x and the map's most common BPM, so the scale factor
// is hitY/scrollDuration px per SV-ms, the same on every map. In "sv" mode, SV and BPM
// relative to the most common BPM change how many SV-ms pass per real ms, which is what
// speeds the scroll up or slows it down.
function beginScrollFrame(){
    framePxPerMs=PlayfieldMetrics.hitY/scrollDuration;
    frameScrollPosAt=scrollMode==="cmod"?cmodScrollPosAt:svScrollPosAt;
    frameScrollPos=frameScrollPosAt(time);
}

// Pixels above the hit line that something at chart time tt is drawn at this frame:
//     (D(tt) - D(time)) * scaleFactor
// so its y is hitY - calcPOS(tt). Used for notes, hold tails and bar lines.
// SV and beatLength are clamped, so the rate is always above 0 and this never decreases as
// tt increases; the draw loops rely on
// that to stop at the first object above the playfield.
function calcPOS(tt) {
    return (frameScrollPosAt(tt)-frameScrollPos)*framePxPerMs;
}

function draw_Bar_Line() {
    var idx=0;
    var hitY=PlayfieldMetrics.hitY;
    var bpmCount=Beatmap.bpmPoints.length;
    for(var i=Beatmap.timingPoints[p].bpmIndex;i<bpmCount;i++){
        BpB=Beatmap.bpmPoints[i].meter;
        MpB=Beatmap.bpmPoints[i].beatLength;
        measure=BpB*MpB;
        var a=false;
        for(var tt=Beatmap.bpmPoints[i].time; i===bpmCount-1||(i<bpmCount-1&&tt<Beatmap.bpmPoints[i+1].time); tt=tt+measure){
            a=true;
            if(tt<time)continue;
            var pos=calcPOS(tt);
            if(pos>hitY)break;
            var sprite=acquireBarLineSprite(idx++);
            sprite.x=0;
            sprite.y=hitY-pos-1;
            sprite.width=laneWidth*4;
            sprite.height=2;
            a=false;
        }
        if(a)break;
    }
    for(var j=idx;j<barLinePool.length;j++){
        if(barLinePool[j].visible)barLinePool[j].visible=false;
    }
}

function draw_Notes() {
    beginNoteViewFrame();
    var hitY = PlayfieldMetrics.hitY;
    var halfHead = PlayfieldMetrics.headH / 2;
    var bottom = PlayfieldHeight;

    for (var Col = 0; Col < 4; Col++) {
        for (var i = LineQueueHead[Col]; i < LineQueueTail[Col]; i++) {
            var objIndex = LineQueue[Col][i];
            var obj = Objs[objIndex];
            var isHold = obj["EndTime"] !== 0;
            updateObjectAutoJudgement(Col, objIndex, time);
            // Judged tap notes and successfully released holds are no longer drawn.
            if (obj.Done && (!isHold || obj.TailHit)) {
                if (i === LineQueueHead[Col]) LineQueueHead[Col] = i + 1;
                continue;
            }

            var x = Col * laneWidth;
            var tint = obj["Available"] ? NOTE_LANE_TINT[Col] : dimTint(NOTE_LANE_TINT[Col]);

            var pos = calcPOS(obj["StartTime"]);
            // Head is above the top of the playfield. Later notes in this lane are too.
            if (pos > hitY + halfHead) break;

            if (isHold) {
                var pos2 = calcPOS(obj["EndTime"]);
                // While held, the head stays on the receptor and the body shortens into it.
                if (LineHold[Col] === objIndex && obj.HeadHit && !obj.BodyBroken && pos < 0) pos = 0;
                var headY = hitY - pos;
                var tailY = hitY - pos2;
                if (tailY > bottom && headY - halfHead > bottom) {
                    // Missed/dropped hold that has scrolled off the playfield.
                    if (obj.Done && i === LineQueueHead[Col]) LineQueueHead[Col] = i + 1;
                    continue;
                }
                layoutHoldNote(acquireNoteView(objIndex), Col, x, headY, tailY, tint);
            } else {
                var centerY = hitY - pos;
                if (centerY - halfHead > bottom) continue;
                layoutTapNote(acquireNoteView(objIndex), Col, x, centerY, tint);
            }
        }
    }

    releaseUnusedNoteViews();
}

function draw_Lasers() {
    for(var Col=0;Col<4;Col++){
        var sprite=laserSprites[Col];
        if(keyLaserTime[Col]===0){
            sprite.visible=false;
            continue;
        }
        var Width=0;
        if(keyLaserTime[Col]===-1)Width=laneWidth;else
            Width=(keyLaserTime[Col]-time)*laneWidth/LaserTime;
        if(Width<0){
            keyLaserTime[Col]=0;
            sprite.visible=false;
            continue;
        }
        var L=Col*laneWidth;
        sprite.visible=true;
        sprite.width=Width;
        sprite.alpha=Width/laneWidth;
        sprite.x=L+(laneWidth-Width)/2;
        sprite.y=PlayfieldMetrics.hitY-sprite.height; // glow rises from the hit line
    }
}

function draw() {
    updatePlayfieldMetrics();
    beginScrollFrame();
    draw_Bar_Line();       
    draw_Receptors();
    draw_Notes();          
    draw_Lasers();         
    draw_Hitbursts();      
    updateHUD();           
    pixiApp.renderer.render(pixiApp.stage);
    updateScreenHUD();
}
