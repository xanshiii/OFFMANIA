"use strict";
// Note skin: built-in PIXI textures drawn in code, and the pooled per-note sprites that
// draw_Notes() (playfield.js) positions every frame.
//
// Each texture is scaled to the lane width with its aspect ratio kept (the osu!mania convention):
//   heads[lane]    - tap notes, and the head of hold notes. Centred on the note's time.
//   body           - hold note body. A uniform strip that tiles from the hold's end time down to the head.
//   keys[lane]     - receptor at the bottom of each lane. Notes are hit at keyHitFrac of its height.
//   keysDown[lane] - receptor while the lane's key is held.
// head/key/keyDown are lane 0's textures (all lanes share one size, so they're used for layout).
//
// Shapes are drawn in "skin units": every texture is SKIN_UNITS wide. The canvases are
// rasterised at the lane's on-screen size in device pixels (laneWidth * playfieldResolution()),
// so they stay sharp at any note width, zoom and devicePixelRatio. updateNoteSkin() rebuilds
// them whenever the shape or that size changes.

var NOTE_SHAPES = ["circle", "bar", "arrow"];
var NOTE_SKIN_LANES = 4;
// 4K arrow directions as rotations of an up-pointing arrow: left, down, up, right.
var ARROW_LANE_ROTATION = [-Math.PI / 2, Math.PI, 0, Math.PI / 2];

var SKIN_UNITS = 64;                                 // texture width in skin units
var SKIN_KEY_UNITS_H = 96;                           // receptor texture height
var SKIN_BODY_UNITS_H = 4;                           // hold body tile height
var SKIN_HEAD_UNITS_H = { circle: 64, bar: 24, arrow: 64 };
// Texture width limits in device pixels. Multiples of 16 keep every texture height above an
// integer, so the aspect ratios used for layout are exact.
var SKIN_MIN_TEX_PX = 64;
var SKIN_MAX_TEX_PX = 1024;

var NoteSkin = {
    heads: [],
    keys: [],
    keysDown: [],
    head: null,
    body: null,
    key: null,
    keyDown: null,
    keyHitFrac: 0.5,   // hit line as a fraction of the key texture height
    noteShape: null,
    receptorShape: null,
    texWidth: 0        // device pixels the textures were rasterised at
};

// w x h skin units, rasterised at `scale` device pixels per unit.
function makeSkinCanvas(w, h, scale, paint) {
    var canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    var g = canvas.getContext("2d");
    g.scale(scale, scale);
    g.lineJoin = "round";
    paint(g, w, h);
    return canvas;
}

// skipCache: these canvases are one-off, so don't register them in PIXI's global Cache.
function canvasTexture(canvas) {
    return PIXI.Texture.from(canvas, true);
}

function roundRectPath(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y);
    g.arcTo(x + w, y, x + w, y + r, r);
    g.lineTo(x + w, y + h - r);
    g.arcTo(x + w, y + h, x + w - r, y + h, r);
    g.lineTo(x + r, y + h);
    g.arcTo(x, y + h, x, y + h - r, r);
    g.lineTo(x, y + r);
    g.arcTo(x, y, x + r, y, r);
    g.closePath();
}

// Builds the outline of `shape` centred on (SKIN_UNITS/2, cy) as the current path.
function shapePath(g, shape, cy, lane) {
    var cx = SKIN_UNITS / 2;
    if (shape === "bar") {
        roundRectPath(g, 3, cy - 9, SKIN_UNITS - 6, 18, 5);
    } else if (shape === "arrow") {
        // Block arrow pointing up, 56 units square, rotated to the lane's direction.
        g.save();
        g.translate(cx, cy);
        g.rotate(ARROW_LANE_ROTATION[lane % ARROW_LANE_ROTATION.length]);
        g.beginPath();
        g.moveTo(0, -28);
        g.lineTo(28, 0);
        g.lineTo(11, 0);
        g.lineTo(11, 28);
        g.lineTo(-11, 28);
        g.lineTo(-11, 0);
        g.lineTo(-28, 0);
        g.closePath();
        g.restore(); // the path keeps the rotation it was built with
    } else {
        g.beginPath();
        g.arc(cx, cy, 29, 0, Math.PI * 2);
    }
}

function paintNoteHead(shape, lane) {
    return function (g, w, h) {
        shapePath(g, shape, h / 2, lane);
        g.fillStyle = "#66ffae";
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = "#bde3ff";
        g.stroke();
    };
}

function paintReceptor(shape, lane, pressed) {
    return function (g, w, h) {
        shapePath(g, shape, h * NoteSkin.keyHitFrac, lane);
        if (pressed) {
            g.fillStyle = "rgba(255,255,255,0.35)";
            g.fill();
        }
        g.lineWidth = 3;
        g.strokeStyle = pressed ? "rgba(255,255,255,1)" : "rgba(255,255,255,0.45)";
        g.stroke();
    };
}

function paintHoldBody(g) {
    g.fillStyle = "#5e5e60";
    g.fillRect(9, 0, 46, SKIN_BODY_UNITS_H);
}

// Device pixel width a lane is drawn at right now, rounded up to a multiple of 16.
function noteSkinTextureWidth() {
    var px = laneWidth * playfieldResolution();
    if (!(px > 0)) px = 256;
    px = Math.min(Math.max(px, SKIN_MIN_TEX_PX), SKIN_MAX_TEX_PX);
    return Math.ceil(px / 16) * 16;
}

function allNoteSkinTextures() {
    var list = [NoteSkin.body].concat(NoteSkin.heads, NoteSkin.keys, NoteSkin.keysDown);
    return list.filter(function (tex, i) { return tex && list.indexOf(tex) === i; });
}

// Points every existing sprite at the current textures, so the old ones can be destroyed.
// Note heads get their lane's texture again in layoutNoteHead.
function rebindNoteSkinSprites() {
    function rebind(view) {
        view.head.texture = NoteSkin.head;
        view.body.texture = NoteSkin.body;
    }
    for (var key in noteViews) rebind(noteViews[key]);
    noteViewFree.forEach(rebind);
    if (typeof receptorSprites !== "undefined") {
        for (var lane = 0; lane < receptorSprites.length; lane++) {
            receptorSprites[lane].texture = NoteSkin.keys[lane];
        }
    }
}

function buildNoteSkinTextures(noteShape, receptorShape, texWidth) {
    var old = allNoteSkinTextures();
    var scale = texWidth / SKIN_UNITS;
    var headH = SKIN_HEAD_UNITS_H[noteShape];
    // Only arrows differ between lanes; other shapes share lane 0's texture.
    for (var lane = 0; lane < NOTE_SKIN_LANES; lane++) {
        if (lane === 0 || noteShape === "arrow") {
            NoteSkin.heads[lane] = canvasTexture(makeSkinCanvas(SKIN_UNITS, headH, scale, paintNoteHead(noteShape, lane)));
        } else {
            NoteSkin.heads[lane] = NoteSkin.heads[0];
        }
        if (lane === 0 || receptorShape === "arrow") {
            NoteSkin.keys[lane] = canvasTexture(makeSkinCanvas(SKIN_UNITS, SKIN_KEY_UNITS_H, scale, paintReceptor(receptorShape, lane, false)));
            NoteSkin.keysDown[lane] = canvasTexture(makeSkinCanvas(SKIN_UNITS, SKIN_KEY_UNITS_H, scale, paintReceptor(receptorShape, lane, true)));
        } else {
            NoteSkin.keys[lane] = NoteSkin.keys[0];
            NoteSkin.keysDown[lane] = NoteSkin.keysDown[0];
        }
    }
    NoteSkin.body = canvasTexture(makeSkinCanvas(SKIN_UNITS, SKIN_BODY_UNITS_H, scale, paintHoldBody));
    NoteSkin.head = NoteSkin.heads[0];
    NoteSkin.key = NoteSkin.keys[0];
    NoteSkin.keyDown = NoteSkin.keysDown[0];
    NoteSkin.noteShape = noteShape;
    NoteSkin.receptorShape = receptorShape;
    NoteSkin.texWidth = texWidth;

    rebindNoteSkinSprites();
    old.forEach(function (tex) { tex.destroy(true); });
}

// Rebuilds the textures if the shapes or the lane's on-screen pixel size changed. Cheap when
// nothing changed, so it's called every frame (updatePlayfieldMetrics) to follow zoom,
// note width and devicePixelRatio changes. Shapes default to the current ones.
function updateNoteSkin(noteShape, receptorShape) {
    if (NOTE_SHAPES.indexOf(noteShape) < 0) noteShape = NoteSkin.noteShape || "circle";
    if (NOTE_SHAPES.indexOf(receptorShape) < 0) receptorShape = NoteSkin.receptorShape || "circle";
    var texWidth = noteSkinTextureWidth();
    if (noteShape === NoteSkin.noteShape && receptorShape === NoteSkin.receptorShape &&
        texWidth === NoteSkin.texWidth) return false;
    buildNoteSkinTextures(noteShape, receptorShape, texWidth);
    return true;
}

// ---- Pooled note views: one per visible hit object (head + hold body). ----

var noteViews = {};     // objIndex -> view showing that hit object this frame
var noteViewFree = [];

updateNoteSkin("circle", "circle"); // ActiveSkin's shapes are applied by applyActiveSkin (skin.js)

function createNoteView() {
    var root = new PIXI.Container();
    var body = new PIXI.TilingSprite({ texture: NoteSkin.body, width: 1, height: 1 });
    var head = new PIXI.Sprite(NoteSkin.head);
    head.anchor.set(0.5);
    root.addChild(body, head); // the head draws over its own body
    noteLayer.addChild(root);
    return { root: root, body: body, head: head, used: false };
}

function acquireNoteView(objIndex) {
    var view = noteViews[objIndex];
    if (!view) {
        view = noteViewFree.pop() || createNoteView();
        view.root.visible = true;
        noteViews[objIndex] = view;
    }
    view.used = true;
    return view;
}

function beginNoteViewFrame() {
    for (var key in noteViews) noteViews[key].used = false;
}

function releaseUnusedNoteViews() {
    for (var key in noteViews) {
        var view = noteViews[key];
        if (view.used) continue;
        view.root.visible = false;
        noteViewFree.push(view);
        delete noteViews[key];
    }
}

function releaseAllNoteViews() {
    for (var key in noteViews) {
        noteViews[key].root.visible = false;
        noteViewFree.push(noteViews[key]);
        delete noteViews[key];
    }
}

// ---- Layout. x is the lane's left edge; every part is scaled to laneWidth. ----

function layoutNoteHead(view, lane, x, centerY, tint) {
    var tex = NoteSkin.heads[lane], head = view.head;
    head.texture = tex; // set before the size, which is computed from the texture
    head.width = laneWidth;
    head.height = laneWidth * tex.height / tex.width;
    head.x = x + laneWidth / 2;
    head.y = centerY;
    head.tint = tint;
}

function layoutTapNote(view, lane, x, centerY, tint) {
    view.body.visible = false;
    layoutNoteHead(view, lane, x, centerY, tint);
}

// headY: centre of the head (start time). tailY: tip of the hold (end time), so tailY <= headY.
function layoutHoldNote(view, lane, x, headY, tailY, tint) {
    var body = view.body, bodyTex = NoteSkin.body, bodyH = Math.max(headY - tailY, 0);
    if (bodyH > 0) {
        var s = laneWidth / bodyTex.width;
        body.visible = true;
        body.tileScale.set(s, s);
        body.x = x;
        body.y = tailY;
        body.width = laneWidth;
        body.height = bodyH;
        body.tint = tint;
    } else {
        body.visible = false;
    }

    layoutNoteHead(view, lane, x, headY, tint);
}
