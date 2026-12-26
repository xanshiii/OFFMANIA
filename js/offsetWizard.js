"use strict";
// Offset wizard: the player taps along to a metronome and the average tap error becomes the audio offset.

// The metronome clicks are rendered into an AudioBuffer and played through a normal audio engine,
// exactly like a song. Taps are placed in time with the same songTimeAt() mapping that gameplay
// judging uses (see eventSongTime() in input.js), so the result includes whatever output and input
// latency gameplay would see, and can be used as `offset` directly.
var WIZARD_BPM = 120;
var WIZARD_LEAD_IN_S = 0.5;       // silence before the first click
var WIZARD_COUNT_IN_BEATS = 4;    // clicks to listen to before taps are counted
var WIZARD_TAP_BEATS = 40;        // clicks available for tapping after the count-in
var WIZARD_TARGET_TAPS = 32;      // the run finishes on its own after this many counted taps
var WIZARD_MIN_TAPS = 8;          // fewest counted taps that still give a usable result
var WIZARD_TRIM_FRACTION = 0.1;   // share of taps dropped from each end before averaging
var WIZARD_SPREAD_WARN_MS = 35;   // warn about an unreliable result above this standard deviation
var WIZARD_STRIP_RANGE_MS = 150;  // half-width of the result strip

var wizardAudio = null;
var wizardBuffer = null;
var wizardRunning = false;
var wizardRunId = 0;
var wizardTaps = {};              // beat index -> tap error (ms, positive = late); first tap per beat wins
var wizardTapCount = 0;
var wizardResultOffset = null;
var wizardPadWired = false;

function wizardBeatLengthS() {
    return 60 / WIZARD_BPM;
}

// Position of click `k` in the metronome buffer (s).
function wizardBeatTime(k) {
    return WIZARD_LEAD_IN_S + k * wizardBeatLengthS();
}

function buildMetronomeBuffer() {
    var rate = audioCtx.sampleRate;
    var totalBeats = WIZARD_COUNT_IN_BEATS + WIZARD_TAP_BEATS;
    var length = Math.ceil((wizardBeatTime(totalBeats) + 0.5) * rate);
    var buf = audioCtx.createBuffer(1, length, rate);
    var data = buf.getChannelData(0);
    var clickLen = Math.floor(0.06 * rate);
    var attack = Math.max(1, Math.floor(0.0005 * rate));
    var decay = 0.008 * rate;
    for (var k = 0; k < totalBeats; k++) {
        // The click starts on the exact sample of the beat, with a very short attack so its
        // onset (what the ear locks onto) lines up with the beat time.
        var start = Math.round(wizardBeatTime(k) * rate);
        var accent = k % 4 === 0;
        var freq = accent ? 1760 : 1320;
        var amp = accent ? 0.9 : 0.6;
        for (var i = 0; i < clickLen && start + i < length; i++) {
            var env = Math.min(1, i / attack) * Math.exp(-i / decay);
            data[start + i] = amp * env * Math.sin(2 * Math.PI * freq * i / rate);
        }
    }
    return buf;
}

function isOffsetWizardOpen() {
    return UI.modals.isOpen("offsetWizard");
}

function isOffsetWizardRunning() {
    return wizardRunning;
}

function wireOffsetWizardPad() {
    if (wizardPadWired) return;
    var pad = document.getElementById("wizardTapPad");
    if (!pad) return;
    pad.addEventListener("pointerdown", function (e) {
        if (!wizardRunning) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.preventDefault();
        wizardRecordTap(e);
    });
    wizardPadWired = true;
}

function openOffsetWizard() {
    wireOffsetWizardPad();
    UI.modals.swap("settings", "offsetWizard");
    resetOffsetWizardView();
}

// Back to the settings modal it was opened from.
function closeOffsetWizard() {
    stopOffsetWizardRun();
    UI.modals.swap("offsetWizard", "settings");
}

function applyOffsetWizard() {
    if (wizardResultOffset === null) return;
    var input = document.getElementById("inputOffset");
    if (input) input.value = String(wizardResultOffset);
    saveGameplaySettings();
    closeOffsetWizard();
    UI.toast("Audio offset set to " + formatSignedMs(wizardResultOffset), { type: "success" });
}

UI.actions.register({
    wizardStart: function () { startOffsetWizardRun(); },
    wizardApply: function () { applyOffsetWizard(); },
    wizardClose: function () { closeOffsetWizard(); }
});

function currentOffsetSetting() {
    var input = document.getElementById("inputOffset");
    var v = input ? Number(input.value) : 0;
    return isFinite(v) ? v : 0;
}

function resetOffsetWizardView() {
    wizardResultOffset = null;
    setWizardStatus("Press Start when you're ready");
    setWizardProgress(0);
    document.getElementById("wizardResult").style.display = "none";
    document.getElementById("wizardApplyBtn").disabled = true;
    document.getElementById("wizardStartBtn").textContent = "Start";
    document.getElementById("wizardCurrentOffset").textContent = formatSignedMs(currentOffsetSetting());
}

function setWizardStatus(text) {
    document.getElementById("wizardStatus").textContent = text;
}

function setWizardProgress(fraction) {
    var fill = document.getElementById("wizardProgressFill");
    fill.style.width = String(Math.max(0, Math.min(1, fraction)) * 100) + "%";
}

function formatSignedMs(v) {
    var r = Math.round(v);
    return (r > 0 ? "+" : "") + String(r) + " ms";
}

function startOffsetWizardRun() {
    stopOffsetWizardRun();
    resetOffsetWizardView();
    if (!wizardAudio) wizardAudio = createAudioEngine();
    if (!wizardBuffer || wizardBuffer.sampleRate !== audioCtx.sampleRate) {
        wizardBuffer = buildMetronomeBuffer();
    }
    wizardAudio.loadBuffer(wizardBuffer);
    wizardTaps = {};
    wizardTapCount = 0;
    wizardRunning = true;
    document.getElementById("wizardTapPad").classList.add("is-running");
    document.getElementById("wizardStartBtn").textContent = "Restart";
    window.addEventListener("keydown", wizardKeydown, true);
    // Called from the Start button's click, so resuming a suspended AudioContext is allowed here.
    wizardAudio.play();

    var runId = ++wizardRunId;
    function tick() {
        if (!wizardRunning || runId !== wizardRunId) return;
        if (wizardAudio.ended) {
            finishOffsetWizardRun();
            return;
        }
        updateWizardRunStatus();
        requestAnimFrame(tick);
    }
    requestAnimFrame(tick);
}

function stopOffsetWizardRun() {
    wizardRunning = false;
    wizardRunId++;
    var pad = document.getElementById("wizardTapPad");
    if (pad) pad.classList.remove("is-running");
    window.removeEventListener("keydown", wizardKeydown, true);
    if (wizardAudio) wizardAudio.pause();
}

function updateWizardRunStatus() {
    var beats = (wizardAudio.currentTime - WIZARD_LEAD_IN_S) / wizardBeatLengthS();
    // Switch to "Tap!" half a beat early, since a slightly early tap on the first counted
    // click already counts.
    if (beats < WIZARD_COUNT_IN_BEATS - 0.5) {
        setWizardStatus(beats >= 0 ? "Listen... " + (Math.floor(beats) + 1) : "Listen...");
        return;
    }
    // No per-tap timing feedback while running: seeing "late"/"early" makes players correct
    // their taps toward the current offset, which would hide the latency being measured.
    setWizardStatus("Tap! " + wizardTapCount + " / " + WIZARD_TARGET_TAPS);
}

function wizardKeydown(e) {
    // The wizard is itself a <dialog>; only keys aimed at some other dialog are left alone.
    if (UI.isInDialog(e.target) && !e.target.closest("#offsetWizardDiv")) return;
    if (e.keyCode === 27) {
        e.preventDefault();
        e.stopPropagation();
        closeOffsetWizard();
        return;
    }
    // Leave modifier keys and Tab alone.
    if (e.keyCode === 9 || e.keyCode === 16 || e.keyCode === 17 || e.keyCode === 18 ||
        e.keyCode === 91 || e.keyCode === 92 || e.keyCode === 93) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    wizardRecordTap(e);
}

function wizardRecordTap(e) {
    if (!wizardRunning) return;
    flashWizardPad();
    var t = wizardAudio.songTimeAt(eventPerfTime(e));
    var k = Math.round((t - WIZARD_LEAD_IN_S) / wizardBeatLengthS());
    if (k < WIZARD_COUNT_IN_BEATS || k >= WIZARD_COUNT_IN_BEATS + WIZARD_TAP_BEATS) return;
    if (Object.prototype.hasOwnProperty.call(wizardTaps, k)) return;
    wizardTaps[k] = (t - wizardBeatTime(k)) * 1000;
    wizardTapCount++;
    setWizardProgress(wizardTapCount / WIZARD_TARGET_TAPS);
    if (wizardTapCount >= WIZARD_TARGET_TAPS) finishOffsetWizardRun();
}

function flashWizardPad() {
    var pad = document.getElementById("wizardTapPad");
    pad.classList.remove("is-tapped");
    void pad.offsetWidth; // restart the CSS animation
    pad.classList.add("is-tapped");
}

// Mean and standard deviation of the tap errors after dropping the most extreme taps
// at both ends (stray or missed taps), so a few mistakes don't skew the result.
function computeWizardTapStats(errors) {
    var sorted = errors.slice().sort(function (a, b) { return a - b; });
    var trim = Math.floor(sorted.length * WIZARD_TRIM_FRACTION);
    var kept = sorted.slice(trim, sorted.length - trim);
    var sum = 0;
    for (var i = 0; i < kept.length; i++) sum += kept[i];
    var mean = sum / kept.length;
    var sq = 0;
    for (var j = 0; j < kept.length; j++) sq += (kept[j] - mean) * (kept[j] - mean);
    return { mean: mean, sd: Math.sqrt(sq / kept.length) };
}

function finishOffsetWizardRun() {
    stopOffsetWizardRun();
    document.getElementById("wizardStartBtn").textContent = "Try Again";
    var errors = Object.keys(wizardTaps).map(function (k) { return wizardTaps[k]; });
    if (errors.length < WIZARD_MIN_TAPS) {
        setWizardStatus("Only " + errors.length + " taps counted, need at least " + WIZARD_MIN_TAPS + ". Try again.");
        return;
    }
    setWizardStatus("Done! " + errors.length + " taps counted");
    setWizardProgress(1);

    var stats = computeWizardTapStats(errors);
    // Gameplay judges a tap at (audio time + offset) - note time. Taps that are `mean` ms late on
    // the raw audio clock land on zero with offset = -mean.
    wizardResultOffset = Math.round(-stats.mean) || 0;
    renderWizardResult(errors, stats);
    document.getElementById("wizardApplyBtn").disabled = false;
}

function stripPercent(ms) {
    var clamped = Math.max(-WIZARD_STRIP_RANGE_MS, Math.min(WIZARD_STRIP_RANGE_MS, ms));
    return 50 + clamped / WIZARD_STRIP_RANGE_MS * 50;
}

function renderWizardResult(errors, stats) {
    var ticks = document.getElementById("wizardStripTicks");
    ticks.innerHTML = "";
    errors.forEach(function (err) {
        var tick = document.createElement("span");
        tick.className = "wiz-strip__tick";
        tick.style.left = stripPercent(err) + "%";
        ticks.appendChild(tick);
    });
    document.getElementById("wizardStripMean").style.left = stripPercent(stats.mean) + "%";

    var meanRounded = Math.round(stats.mean);
    var meanText = meanRounded === 0 ? "On the beat"
        : Math.abs(meanRounded) + " ms " + (meanRounded > 0 ? "late" : "early");
    document.getElementById("wizardMeanText").textContent = meanText;
    document.getElementById("wizardSpreadText").textContent = "\u00b1" + Math.round(stats.sd) + " ms";
    document.getElementById("wizardSuggestedText").textContent = formatSignedMs(wizardResultOffset);

    var hint = stats.sd > WIZARD_SPREAD_WARN_MS
        ? "Your taps were quite spread out, so this result may not be reliable. Try again if you can."
        : "Apply to replace your current offset (" + formatSignedMs(currentOffsetSetting()) + ").";
    document.getElementById("wizardResultHint").textContent = hint;
    document.getElementById("wizardResult").style.display = "flex";
}
