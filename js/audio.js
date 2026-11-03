"use strict";
// Web Audio engine: AudioContext, gain node and the buffer-based player used for song playback.

var audioCtx = new (window.AudioContext || window.webkitAudioContext)();
var audioGain = audioCtx.createGain();
audioGain.connect(audioCtx.destination);

// audioCtx.currentTime advances in whole render blocks (often several ms each), so the raw
// value is too coarse to place an input event in time. The engine keeps a mapping
// song = syncSong + (perf - syncPerf) / 1000 that runs on performance.now(). It nudges that
// mapping toward each new audio-clock reading, and snaps it if the two clocks drift far apart.
var CLOCK_SMOOTHING = 0.1;  // fraction of the error corrected per new audio-clock reading
var CLOCK_SNAP_S = 0.05;    // resync outright if the clocks disagree by more than this

function createAudioEngine() {
    var buffer = null;      
    var source = null;      
    var startedAtCtx = 0;   
    var pausedAt = 0;       
    var playing = false;
    var ended = false;

    var syncPerf = 0;       // performance.now() of the sync point (ms)
    var syncSong = 0;       // song position at syncPerf (s)
    var lastRaw = 0;        // last audio-clock reading seen
    var clockRunning = false; // false until the audio clock is seen advancing after play()

    function rawSongTime() {
        return pausedAt + (audioCtx.currentTime - startedAtCtx);
    }

    function sampleClock() {
        var nowPerf = performance.now();
        var raw = rawSongTime();
        if (!clockRunning) {
            // Stay at the start position until the context actually starts rendering
            // (for example, while resume() is still pending).
            syncPerf = nowPerf;
            syncSong = raw;
            if (raw !== lastRaw) clockRunning = true;
            lastRaw = raw;
            return;
        }
        var predicted = syncSong + (nowPerf - syncPerf) / 1000;
        var err = raw - predicted;
        syncPerf = nowPerf;
        syncSong = predicted;
        if (Math.abs(err) > CLOCK_SNAP_S) {
            syncSong = raw;
        } else if (raw !== lastRaw) {
            // Count each audio-clock step once, so the filter rate doesn't depend on
            // how often it is queried.
            syncSong += err * CLOCK_SMOOTHING;
        }
        lastRaw = raw;
    }

    // Song position (s) at the given performance.now() timestamp (ms).
    function songTimeAt(perfMs) {
        if (!buffer) return 0;
        if (!playing) return pausedAt;
        sampleClock();
        var t = syncSong + (perfMs - syncPerf) / 1000;
        return Math.max(0, Math.min(buffer.duration, t));
    }

    function stopSourceNode() {
        if (source) {
            source.onended = null;
            try { source.stop(); } catch (e) {  }
            source.disconnect();
            source = null;
        }
    }

    var engine = {
        get duration() { return buffer ? buffer.duration : NaN; },
        get paused() { return !playing; },
        get ended() { return ended; },
        get currentTime() {
            return songTimeAt(performance.now());
        },
        songTimeAt: songTimeAt,
        set currentTime(t) {
            var wasPlaying = playing;
            stopSourceNode();
            playing = false;
            ended = false;
            pausedAt = Math.max(0, Math.min(Number(t) || 0, buffer ? buffer.duration : 0));
            if (wasPlaying) engine.play();
        },

        load: function (blob) {
            stopSourceNode();
            buffer = null;
            playing = false;
            ended = false;
            pausedAt = 0;
            return blob.arrayBuffer()
                .then(function (arrayBuffer) { return audioCtx.decodeAudioData(arrayBuffer); })
                .then(function (decoded) { buffer = decoded; });
        },

        // Use an AudioBuffer that is already decoded, for example one generated in code.
        loadBuffer: function (decoded) {
            stopSourceNode();
            buffer = decoded;
            playing = false;
            ended = false;
            pausedAt = 0;
        },

        play: function () {
            if (!buffer || playing) return;
            if (audioCtx.state === "suspended") audioCtx.resume();
            stopSourceNode();
            source = audioCtx.createBufferSource();
            source.buffer = buffer;
            source.connect(audioGain);
            source.onended = function () {
                playing = false;
                ended = true;
            };
            startedAtCtx = audioCtx.currentTime;
            source.start(0, Math.min(pausedAt, buffer.duration));
            syncPerf = performance.now();
            syncSong = pausedAt;
            lastRaw = pausedAt;
            clockRunning = false;
            playing = true;
            ended = false;
        },

        pause: function () {
            if (!playing) return;
            pausedAt = engine.currentTime;
            stopSourceNode();
            playing = false;
        }
    };
    return engine;
}
