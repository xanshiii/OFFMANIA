"use strict";
// Global gameplay state, hit windows and lazer-style score/accuracy computation.

var measure=BpB*MpB;
var p=0;
var laneWidth=150;   
var LineQueue=[[],[],[],[]],LineQueueTail=[0,0,0,0],LineQueueHead=[0,0,0,0];
// Hit windows (ms, +/-) for [PERFECT/MAX, GREAT/300, GOOD/200, OK/100, MEH/50, MISS].
// A press inside the MISS window but outside MEH counts as a miss; a note goes unjudged
// (auto-miss) once it is more than MEH ms late.
var timing=[19.5,49.5,82.5,112.5,136.5,173.5];
var OD=5; 

// Release lenience for hold note tails: tail offsets are divided by this before being
// looked up in the hit windows (osu!lazer TailNote.RELEASE_WINDOW_LENIENCE).
var TAIL_RELEASE_LENIENCE=1.5;

// osu!lazer IBeatmapDifficultyInfo.DifficultyRange: min at OD0, mid at OD5, max at OD10.
function difficultyRange(difficulty, min, mid, max) {
    if (difficulty > 5) return mid + (max - mid) * (difficulty - 5) / 5;
    if (difficulty < 5) return mid + (mid - min) * (difficulty - 5) / 5;
    return mid;
}

// osu!lazer ManiaHitWindows (no Classic mod, no rate change).
function computeHitWindows(od) {
    od = Number(od);
    if (isNaN(od)) od = 5;
    function w(min, mid, max) { return Math.floor(difficultyRange(od, min, mid, max)) + 0.5; }
    return [
        w(22.4, 19.4, 13.9),
        w(64, 49, 34),
        w(97, 82, 67),
        w(127, 112, 97),
        w(151, 136, 121),
        w(188, 173, 158)
    ];
}

var audio1 = createAudioEngine();
var keyAsync=[false,false,false,false];
var keyLaserTime=[0,0,0,0];
var JudgeTime=500;
var JudgeNew=0;var preTime=2000;
var MapEndTime=null;       // chart time (ms) of the last note head/tail, null = map has no notes
var MAP_END_DELAY_MS=1000; // how long to keep playing after the last note's miss window closes
var mapFinished=false;     // set once the results screen has been triggered for this play
var leadInLastFrame=0;     // performance.now() of the previous lead-in frame, 0 = none yet
var time=0;
var totalPlaytimeMs=0;     
var lastPlaytimeFrame=0;   
var Beatmap=null;   
var KeyCount=4;      
var Objs=[];          
var scrollDuration=500;  // ms a note takes to go from the top of the playfield to the hit line at 1x SV and the map's main BPM
var scrollMode="sv";     // "sv": Constant Speed, osu!mania scrolling (SV x mostCommonBeatLength/beatLength). "cmod": no SV/BPM, always scrollDuration.
var MpB=0;
var percent=100;
var BpB=4;

var JudgeType=0;
var FSType=false;
var LN=0;
var Score=0,EndScore=1000000;
var Combo=0;

// Scoring follows osu!lazer's ManiaScoreProcessor (standardised scoring).
// Judgement indices: 0 PERFECT(MAX), 1 GREAT(300), 2 GOOD(200), 3 OK(100), 4 MEH(50),
// 5 miss (pressed inside the miss window), 6 miss (never hit).
var JudgeValues=[305,300,200,100,50,0,0];      // accuracy weight (GetBaseScoreForResult)
var ComboBaseValues=[300,300,200,100,50,0,0];  // combo score weight (PERFECT counts as 300)
var TotalJudged=0;           // accuracy-affecting judgements so far
var WeightedSum=0;           // sum of JudgeValues so far
var MaxJudgementCount=0;     // accuracy-affecting judgements in the whole map (notes + hold tails)
var ComboPortion=0;          // sum of combo score changes so far
var MaxComboPortion=0;       // combo portion of a perfect play
var ScoreWithoutMods=0;
var Accuracy=1;         

var COMBO_BASE=4;
var COMBO_LOG_CAP=Math.log(400)/Math.log(COMBO_BASE);

// osu!lazer ManiaScoreProcessor.GetComboScoreChange, without the base score.
function comboScoreFactor(comboAfterJudgement) {
    return Math.min(Math.max(0.5, Math.log(comboAfterJudgement) / Math.log(COMBO_BASE)), COMBO_LOG_CAP);
}

// Combo portion of an all-PERFECT play with n combo-increasing judgements.
function maxComboPortionFor(n) {
    var sum = 0;
    for (var c = 1; c <= n; c++) sum += ComboBaseValues[0] * comboScoreFactor(c);
    return sum;
}

// C#'s Math.Round(double) rounds midpoints to even.
function roundHalfEven(x) {
    var r = Math.round(x);
    if (Math.abs(x % 1) === 0.5 && r % 2 !== 0) r -= 1;
    return r;
}

function computeLazerAccuracyAndScore() {
    Accuracy = TotalJudged > 0 ? WeightedSum / (JudgeValues[0] * TotalJudged) : 1;
    var comboProgress = MaxComboPortion > 0 ? ComboPortion / MaxComboPortion : 1;
    var accuracyProgress = MaxJudgementCount > 0 ? TotalJudged / MaxJudgementCount : 1;
    var total = 150000 * comboProgress
              + 850000 * Math.pow(Accuracy, 2 + 2 * Accuracy) * accuracyProgress;
    ScoreWithoutMods = roundHalfEven(total);
    Score = roundHalfEven(ScoreWithoutMods * (ScoreMultiplier || 1));
}
var LineHold=[-1,-1,-1,-1];
var TouchHold=[-1,-1,-1,-1];
var LaserTime=0;
var offset=0;
var Scale=0;
var Result=[0,0,0,0,0,0,0];
var FastCount=0,SlowCount=0,MaxCombo=0;

var CurrentBeatmapMeta = null; 
var ActiveMods = [];           
var ScoreMultiplier = 1;       
var CurrentSetId = null;       
var CurrentDiffIndex = null;   
var bindKey=[68,70,74,75];
var pauseKey=27;
