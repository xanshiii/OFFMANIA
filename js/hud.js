"use strict";
// HUD element registry, built-in HUD elements and the screen-space HUD overlay.
//
// There are two kinds of element:
//  - Playfield elements provide restyle(el) and update(el). They are drawn by PIXI in hudLayer,
//    each inside its own container (el.root). restyle runs before the first update and again
//    after any style change; update runs every frame while the element is enabled.
//  - Canvas2D elements provide draw(ctx, el). Whoever owns the canvas calls draw (the screen
//    HUD draws hitErrorMeter this way).

var HUDElements = {};   
var HUDOrder = [];      
var HUDStyleRevision = 0; // bumped whenever any element's layout/style changes

function HUDRegister(def) {
    if (!def || !def.id) throw new Error("HUDRegister: element requires an id");
    var playfield = typeof def.update === "function";
    if (!playfield && typeof def.draw !== "function") {
        throw new Error("HUDRegister: element '" + def.id + "' requires update(el) or draw(ctx, el)");
    }
    var existing = HUDElements[def.id] || {};
    if (existing.root) existing.root.destroy({ children: true });
    var el = HUDElements[def.id] = {
        id: def.id,
        enabled: def.enabled !== undefined ? def.enabled : (existing.enabled !== undefined ? existing.enabled : true),
        zIndex: def.zIndex !== undefined ? def.zIndex : (existing.zIndex !== undefined ? existing.zIndex : 0),
        x: def.x !== undefined ? def.x : (existing.x !== undefined ? existing.x : 0),
        y: def.y !== undefined ? def.y : (existing.y !== undefined ? existing.y : 0),
        style: Object.assign({}, def.style || existing.style || {}),
        draw: def.draw || null,
        restyle: def.restyle || null,
        update: def.update || null,
        root: null,
        styledRev: -1
    };
    if (playfield) {
        el.root = new PIXI.Container();
        el.root.zIndex = el.zIndex;
        el.root.visible = false;
        hudLayer.addChild(el.root);
    }
    HUDOrder = Object.keys(HUDElements).sort(function (a, b) {
        return HUDElements[a].zIndex - HUDElements[b].zIndex;
    });
    HUDStyleRevision++;
}

function HUDGet(id) { return HUDElements[id]; }

function HUDSetEnabled(id, enabled) {
    if (HUDElements[id]) HUDElements[id].enabled = !!enabled;
}

function HUDConfigure(id, patch) {
    HUDApplyPatch(id, patch);
    HUDSaveLayout();
}

function HUDApplyPatch(id, patch) {
    var el = HUDElements[id];
    if (!el || !patch) return;
    if (patch.x !== undefined) el.x = patch.x;
    if (patch.y !== undefined) el.y = patch.y;
    if (patch.enabled !== undefined) el.enabled = !!patch.enabled;
    if (patch.style) Object.assign(el.style, patch.style);
    HUDStyleRevision++;
}

function HUDSaveLayout() {
    var layout = {};
    for (var id in HUDElements) {
        var el = HUDElements[id];
        layout[id] = { x: el.x, y: el.y, enabled: el.enabled, style: el.style };
    }
    localStorage.setItem("hudLayout", JSON.stringify(layout));
}

function HUDLoadLayout() {
    var saved;
    try { saved = JSON.parse(localStorage.getItem("hudLayout")); } catch (e) { return; }
    if (!saved) return;
    for (var id in saved) {
        HUDApplyPatch(id, saved[id]);
    }
}

// Lays out the playfield HUD for the current frame. Call before rendering the PIXI stage.
function updateHUD() {
    for (var i = 0; i < HUDOrder.length; i++) {
        var el = HUDElements[HUDOrder[i]];
        if (!el.root) continue;
        if (!el.enabled) {
            el.root.visible = false;
            continue;
        }
        if (el.styledRev !== HUDStyleRevision) {
            if (el.restyle) el.restyle(el);
            el.styledRev = HUDStyleRevision;
        }
        el.root.visible = true;
        el.update(el);
    }
}

// Splits a CSS font shorthand such as "bold 60px Arial" into PIXI.TextStyle fields.
function parseCssFont(font) {
    var out = { fontStyle: "normal", fontVariant: "normal", fontWeight: "normal", fontSize: 16, fontFamily: "Arial" };
    var m = /^\s*(.*?)\s*(\d+(?:\.\d+)?)px(?:\s*\/\s*\S+)?\s+(.+?)\s*$/.exec(String(font || ""));
    if (!m) return out;
    out.fontSize = Number(m[2]);
    out.fontFamily = m[3];
    var mods = m[1] ? m[1].split(/\s+/) : [];
    for (var i = 0; i < mods.length; i++) {
        var t = mods[i].toLowerCase();
        if (t === "italic" || t === "oblique") out.fontStyle = t;
        else if (t === "small-caps") out.fontVariant = t;
        else if (t === "bold" || t === "bolder" || t === "lighter" || /^\d{3}$/.test(t)) out.fontWeight = t;
    }
    return out;
}

function uniqueGlyphs(text) {
    var chars = Array.from(String(text == null ? "" : text));
    var seen = {}, out = "";
    for (var i = 0; i < chars.length; i++) {
        var ch = chars[i];
        if (seen[ch] || ch === "\n" || ch === "\r") continue;
        seen[ch] = true;
        out += ch;
    }
    return out || " ";
}

// Generated BitmapFonts by name: { key, family, fontSize, left, top, bottom }.
//   family   - the name the font is installed under (the BitmapText fontFamily).
//   fontSize - the size it was generated at; BitmapTexts must use it to draw 1:1.
//   left     - x offset of the glyph origin from the left of a BitmapText line.
//   top/bottom - y offsets of the em box from the top of a BitmapText line.
// These are used to match Canvas2D textAlign/textBaseline placement.
var HUDFonts = {};
var HUDFontSerial = 0;

// Builds BitmapFont `name` with only the glyphs in opts.glyphs, filled with opts.fill and
// stroked like Canvas2D strokeText (opts.stroke colour, opts.strokeWidth line width; no
// stroke when opts.stroke is null). The font is only regenerated when an input changes.
// opts.font is a CSS font shorthand.
function HUDBitmapFont(name, opts) {
    var glyphs = uniqueGlyphs(opts.glyphs);
    var strokeWidth = Number(opts.strokeWidth) || 0;
    var stroke = opts.stroke && strokeWidth > 0 ? opts.stroke : null;
    var key = [opts.font, opts.fill, stroke, stroke ? strokeWidth : 0, glyphs].join("\u0000");
    var cached = HUDFonts[name];
    if (cached && cached.key === key) return cached;

    var f = parseCssFont(opts.font);
    var style = {
        fontFamily: f.fontFamily,
        fontSize: f.fontSize,
        fontStyle: f.fontStyle,
        fontVariant: f.fontVariant,
        fontWeight: f.fontWeight,
        fill: opts.fill
    };
    if (stroke) style.stroke = { color: stroke, width: strokeWidth };

    // Every regeneration is installed under a fresh family name. PIXI caches BitmapText
    // layouts by text + style, so reusing the name would keep the old glyph metrics.
    // HUDText.setStyle swaps its BitmapText over to the new family.
    var family = name + "#" + (++HUDFontSerial);
    // BitmapFontManager.install (unlike BitmapFont.install) returns the generated font.
    var font = PIXI.BitmapFontManager.install({
        name: family,
        style: style,
        chars: glyphs,
        resolution: pixiApp.renderer.resolution,
        // Always bake the fill into the glyphs. Otherwise a plain white, unstroked font is
        // made tintable and BitmapText would tint it with its own (default) fill.
        dynamicFill: false
    });

    // An installed DynamicBitmapFont lays glyphs out in units of baseMeasurementFontSize, and
    // BitmapText scales them by fontSize / baseMeasurementFontSize (k). Relative to the top-left
    // of a line, each glyph's origin is at x = strokeWidth * k / 2 and its baseline at
    // y = ascent + strokeWidth * k / 2 (see DynamicBitmapFont._drawGlyph).
    var k = f.fontSize / font.baseMeasurementFontSize;
    var half = (stroke ? strokeWidth : 0) * k / 2;
    var em = font.fontMetrics.fontSize * k;
    return (HUDFonts[name] = {
        key: key, family: family, fontSize: f.fontSize,
        left: half, top: half, bottom: em + half
    });
}

// A single line of BitmapText with its own generated font.
function HUDText(name) {
    this.name = name;
    this.font = null;
    this.view = null;
}

HUDText.prototype.setStyle = function (parent, opts) {
    var oldFamily = this.font ? this.font.family : null;
    this.font = HUDBitmapFont(this.name, opts);
    var family = this.font.family;
    if (!this.view || this.view.destroyed || this.view.parent !== parent || this.view.style.fontFamily !== family) {
        if (this.view && !this.view.destroyed) this.view.destroy();
        this.view = new PIXI.BitmapText({
            text: "",
            style: { fontFamily: family, fontSize: this.font.fontSize }
        });
        this.view.visible = false;
        parent.addChild(this.view);
    }
    // Nothing else draws with the previous font once this text has moved off it.
    if (oldFamily && oldFamily !== family) PIXI.BitmapFontManager.uninstall(oldFamily);
};

// Places `text` like Canvas2D fillText(text, x, y) with textAlign `align` ("left", "center"
// or "end") and textBaseline `baseline` ("bottom" or "middle"; default "bottom").
// The text mesh is only rebuilt when the string changes.
HUDText.prototype.show = function (text, x, y, align, baseline) {
    var v = this.view, f = this.font;
    v.text = String(text);
    var w = v.width; // layout (advance) width of the line
    var anchorY = baseline === "middle" ? (f.top + f.bottom) / 2 : f.bottom;
    var originX = align === "center" ? x - w / 2 : align === "end" ? x - w : x;
    v.x = Math.round(originX - f.left);
    v.y = Math.round(y - anchorY);
    v.visible = true;
};

HUDText.prototype.hide = function () {
    if (this.view) this.view.visible = false;
};


var comboText = new HUDText("hud-combo");

HUDRegister({
    id: "combo",
    zIndex: 0,
    x: 300, y: 100,
    style: { font: "bold 60px Arial", color: "#eb4034", strokeColor: "#fa1302", lineWidth: 4, strokeEnabled: true },
    restyle: function (el) {
        var s = el.style;
        comboText.setStyle(el.root, {
            font: s.font, fill: s.color,
            stroke: s.strokeEnabled ? s.strokeColor : null, strokeWidth: s.lineWidth,
            glyphs: "0123456789"
        });
    },
    update: function (el) {
        if (Combo === 0) { comboText.hide(); return; }
        comboText.show(Combo, el.x, el.y, "center");
    }
});

var JudgeTextStyles = {
    0: { text: ":3",   color: "#f5e695", strokeColor: "#baaf72" },
    1: { text: ">_<",  color: "#ffbe8c", strokeColor: "#b0825f" },
    2: { text: "mwah", color: "#99f",    strokeColor: "#7272ba" },
    3: { text: ":p",   color: "#0000FF", strokeColor: "#00007F" },
    4: { text: ":<",   color: "#FF0000", strokeColor: "#7F0000" },
    5: { text: "*~*",  color: "#FF0000", strokeColor: "#7F0000" },
    6: { text: "*~*",  color: "#FF0000", strokeColor: "#7F0000" }
};

// One BitmapText per judgement, each with its own font (colours are baked into the glyphs).
// Changing JudgeTextStyles must be followed by HUDStyleRevision++ to rebuild them.
var judgeTexts = {};

HUDRegister({
    id: "judgement",
    zIndex: 3,
    x: 300, y: 280,
    style: { font: "bold 60px Arial", lineWidth: 4, strokeEnabled: true },
    restyle: function (el) {
        var s = el.style;
        for (var k in JudgeTextStyles) {
            var def = JudgeTextStyles[k];
            var t = judgeTexts[k] || (judgeTexts[k] = new HUDText("hud-judgement-" + k));
            t.setStyle(el.root, {
                font: s.font, fill: def.color,
                stroke: s.strokeEnabled ? def.strokeColor : null, strokeWidth: s.lineWidth,
                glyphs: def.text
            });
        }
    },
    update: function (el) {
        var shown = null;
        if (JudgeNew != 0) {
            if (JudgeNew - time < 0) JudgeNew = 0;
            else shown = JudgeType;
        }
        for (var k in judgeTexts) {
            if (k == shown && JudgeTextStyles[k]) judgeTexts[k].show(JudgeTextStyles[k].text, el.x, el.y, "center");
            else judgeTexts[k].hide();
        }
    }
});

var fastText = new HUDText("hud-fast");
var slowText = new HUDText("hud-slow");

HUDRegister({
    id: "fastSlow",
    zIndex: 4,
    x: 300, y: 192,
    style: {
        font: "bold 20px Arial", lineWidth: 2,
        fast: { text: ">", color: "#0000FF", strokeColor: "#00007F" },
        slow: { text: "<", color: "#FF0000", strokeColor: "#7F0000" }
    },
    restyle: function (el) {
        var s = el.style;
        fastText.setStyle(el.root, {
            font: s.font, fill: s.fast.color, stroke: s.fast.strokeColor, strokeWidth: s.lineWidth, glyphs: s.fast.text
        });
        slowText.setStyle(el.root, {
            font: s.font, fill: s.slow.color, stroke: s.slow.strokeColor, strokeWidth: s.lineWidth, glyphs: s.slow.text
        });
    },
    update: function (el) {
        var active = false;
        if (JudgeNew != 0) {
            if (JudgeNew - time < 0) JudgeNew = 0;
            else active = JudgeType != 0;
        }
        if (!active) {
            fastText.hide();
            slowText.hide();
            return;
        }
        var on = FSType ? fastText : slowText;
        (FSType ? slowText : fastText).hide();
        on.show(FSType ? el.style.fast.text : el.style.slow.text, el.x, el.y, "center");
    }
});

// Drawn with Canvas2D by the screen HUD (updateScreenHUD), not on the playfield.
HUDRegister({
    id: "hitErrorMeter",
    zIndex: 5,
    x: 170, y: 380,
    style: {
        width: 260, height: 20,
        tickLifetime: 3000,
        tickWidth: 2,
        bgColor: "rgba(0,0,0,0.45)",
        centerColor: "#FFFFFF",
        arrowColor: "#FFFFFF",
        tickColor: "#FFFFFF",
        zoneColors: ["#4FC0FF", "#4290FB", "#7CFF4F", "#F6F05C", "#FF8068"],
        font: "16px Arial",
        textColor: "#FFFFFF",
        showUR: true
    },
    draw: function (ctx, el) {
        var s = el.style;
        var w = s.width, h = s.height;
        var cx = el.x + w / 2;
        var maxWindow = (timing && timing[5]) ? timing[5] : 188;
        var pxPerMs = (w / 2) / maxWindow;

        ctx.fillStyle = s.bgColor;
        ctx.fillRect(el.x, el.y, w, h);

        for (var zi = 4; zi >= 0; zi--) {
            var half = Math.min(timing[zi] * pxPerMs, w / 2);
            ctx.fillStyle = s.zoneColors[zi];
            ctx.fillRect(cx - half, el.y, half * 2, h);
        }

        ctx.strokeStyle = s.centerColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, el.y - 4);
        ctx.lineTo(cx, el.y + h + 4);
        ctx.stroke();

        for (var i = 0; i < HitErrorHistory.length; i++) {
            var entry = HitErrorHistory[i];
            var age = time - entry.time;
            if (age < 0 || age > s.tickLifetime) continue;
            var clamped = Math.max(-maxWindow, Math.min(maxWindow, entry.delta));
            var tx = cx + clamped * pxPerMs;
            ctx.globalAlpha = 1 - age / s.tickLifetime;
            ctx.fillStyle = s.tickColor;
            ctx.fillRect(tx - s.tickWidth / 2, el.y - 3, s.tickWidth, h + 6);
        }
        ctx.globalAlpha = 1;

        if (HitErrorCount > 0) {
            var mean = HitErrorSum / HitErrorCount;
            var clampedMean = Math.max(-maxWindow, Math.min(maxWindow, mean));
            var ax = cx + clampedMean * pxPerMs;
            ctx.fillStyle = s.arrowColor;
            ctx.beginPath();
            ctx.moveTo(ax, el.y - 10);
            ctx.lineTo(ax - 6, el.y - 2);
            ctx.lineTo(ax + 6, el.y - 2);
            ctx.closePath();
            ctx.fill();
        }

        if (s.showUR) {
            ctx.font = s.font;
            ctx.textAlign = "center";
            ctx.textBaseline = "top";
            ctx.fillStyle = s.textColor;
            ctx.fillText(getUnstableRateText(), cx, el.y + h + 6);
        }
    }
});

// UR text cached on the stats it is derived from, so it is only recomputed after a hit or reset.
var urTextCache = { count: -1, sum: NaN, sumSq: NaN, text: "" };
function getUnstableRateText() {
    var c = urTextCache;
    if (c.count !== HitErrorCount || c.sum !== HitErrorSum || c.sumSq !== HitErrorSumSq) {
        c.count = HitErrorCount;
        c.sum = HitErrorSum;
        c.sumSq = HitErrorSumSq;
        c.text = "UR: " + computeUnstableRate().toFixed(2);
    }
    return c.text;
}

HUDLoadLayout();

// Score, accuracy, song progress and the hit-error bar are drawn by the screen HUD below.

var screenHUD = document.createElement("div");
screenHUD.id = "screenHUD";
Object.assign(screenHUD.style, {
    position: "fixed", top: "0", left: "0", width: "100%", height: "100%",
    pointerEvents: "none", zIndex: "9999", display: "none",
    fontFamily: "Arial, sans-serif"
});
document.body.appendChild(screenHUD);

var screenScoreAcc = document.createElement("div");
Object.assign(screenScoreAcc.style, {
    position: "fixed", top: "12px", right: "16px", textAlign: "right",
    color: "#FFFFFF", fontWeight: "bold",
    lineHeight: "1.3"
});
var screenScoreText = document.createElement("div");
screenScoreText.style.fontSize = "26px";
var screenAccText = document.createElement("div");
screenAccText.style.fontSize = "20px";
screenScoreAcc.appendChild(screenScoreText);
screenScoreAcc.appendChild(screenAccText);
screenHUD.appendChild(screenScoreAcc);

var screenProgressBg = document.createElement("div");
Object.assign(screenProgressBg.style, {
    position: "fixed", top: "0", left: "0", width: "100%", height: "45px",
    background: "rgba(255,255,255,0.15)"
});
var screenProgressFill = document.createElement("div");
Object.assign(screenProgressFill.style, {
    width: "0%", height: "100%", background: "#66fcf1"
});
screenProgressBg.appendChild(screenProgressFill);
screenHUD.appendChild(screenProgressBg);

var screenErrorWrap = document.createElement("div");
Object.assign(screenErrorWrap.style, {
    position: "fixed", bottom: "16px", left: "50%", transform: "translateX(-50%)"
});
var screenErrorCanvas = document.createElement("canvas");
screenErrorCanvas.width = 260;
screenErrorCanvas.height = 60;
screenErrorWrap.appendChild(screenErrorCanvas);
screenHUD.appendChild(screenErrorWrap);
var screenErrorCtx = screenErrorCanvas.getContext("2d");
var screenErrorBarEl = Object.assign({}, HUDElements["hitErrorMeter"], { x: 0, y: 16 });

// Last values written to the screen HUD; each part is only touched when its value changes.
var screenHUDCache = {
    score: null,
    accuracy: null,
    progressWidth: null,
    err: {
        drawn: false,
        count: -1,
        history: null,
        styleRev: -1,
        timing: null,
        timingVals: [],
        fading: false,
        time: 0
    }
};

function screenErrorTimingChanged(c) {
    if (c.timing !== timing) return true;
    if (!timing) return false;
    if (c.timingVals.length !== timing.length) return true;
    for (var i = 0; i < timing.length; i++) {
        if (c.timingVals[i] !== timing[i]) return true;
    }
    return false;
}

function updateScreenHUD() {
    var cache = screenHUDCache;

    if (cache.score !== Score) {
        cache.score = Score;
        screenScoreText.textContent = Score;
    }

    var accuracy = (Accuracy * 100).toFixed(2) + "%";
    if (cache.accuracy !== accuracy) {
        cache.accuracy = accuracy;
        screenAccText.textContent = accuracy;
    }

    if (audio1 && isFinite(audio1.duration) && audio1.duration > 0) {
        var ratio = Math.max(0, Math.min(1, audio1.currentTime / audio1.duration));
        // 0.01% of the viewport width is sub-pixel, so finer changes are not visible.
        var width = (ratio * 100).toFixed(2) + "%";
        if (cache.progressWidth !== width) {
            cache.progressWidth = width;
            screenProgressFill.style.width = width;
        }
    }

    // The hit-error bar must be redrawn when a hit lands, stats reset, the hit windows or
    // style change, or while any tick is still fading out (its alpha depends on time).
    var e = cache.err;
    if (!e.drawn ||
        e.fading ||
        e.count !== HitErrorCount ||
        e.history !== HitErrorHistory ||
        e.styleRev !== HUDStyleRevision ||
        time < e.time ||
        screenErrorTimingChanged(e)) {
        screenErrorCtx.clearRect(0, 0, screenErrorCanvas.width, screenErrorCanvas.height);
        HUDElements["hitErrorMeter"].draw(screenErrorCtx, screenErrorBarEl);

        e.drawn = true;
        e.count = HitErrorCount;
        e.history = HitErrorHistory;
        e.styleRev = HUDStyleRevision;
        e.timing = timing;
        e.timingVals = timing ? timing.slice() : [];
        // Ticks are pushed in time order, so the newest one is the last to finish fading.
        // Keep redrawing while it is visible; the frame after it expires clears it out.
        var newest = HitErrorHistory[HitErrorHistory.length - 1];
        e.fading = !!newest && (time - newest.time) <= screenErrorBarEl.style.tickLifetime;
    }
    e.time = time;
}
