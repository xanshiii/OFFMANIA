"use strict";
// PIXI application setup, render layers and note lane tints.

var pixiCanvas=document.getElementById("pixiCanvas");
// Playfield size in playfield units (game coordinates). PlayfieldWidth becomes laneWidth*4
// once settings are applied (resizePlayfield).
var PlayfieldHeight=pixiCanvas.height;
var PlayfieldWidth=pixiCanvas.width;
// CSS px per playfield unit: the Zoom setting / 100.
var PlayfieldScale=1;
// Upper bound on either canvas dimension in device pixels. Keeps the drawing buffer within
// what low-end/mobile GPUs support at high zoom and devicePixelRatio.
var MAX_CANVAS_PIXELS=4096;

// Device pixels per playfield unit. Rendering at devicePixelRatio * zoom keeps the output
// sharp at any zoom, instead of rendering at 1x and stretching the canvas with CSS.
function playfieldResolution(){
    var res=(window.devicePixelRatio||1)*PlayfieldScale;
    return Math.min(res, MAX_CANVAS_PIXELS/Math.max(PlayfieldWidth, PlayfieldHeight));
}

// The canvas CSS size includes the zoom, so it's set here rather than by PIXI's autoDensity.
function applyPlayfieldCssSize(){
    pixiCanvas.style.width=(PlayfieldWidth*PlayfieldScale)+"px";
    pixiCanvas.style.height=(PlayfieldHeight*PlayfieldScale)+"px";
}

// PixiJS v8 creates the renderer asynchronously. pixiApp.stage exists right away, so the
// scene graph below can be built immediately, but pixiApp.renderer is only set once
// pixiReady resolves. Anything that renders must run after that (see selectDifficulty).
var pixiApp=new PIXI.Application();
var pixiReady=pixiApp.init({
    canvas: pixiCanvas,
    preference: "webgpu",
    width: PlayfieldWidth,
    height: PlayfieldHeight,
    backgroundAlpha: 0,
    antialias: false,
    resolution: playfieldResolution(),
    autoDensity: false,
    // Frames are rendered manually by draw(); the ticker never runs.
    autoStart: false
}).then(function(){
    applyPlayfieldCssSize();
});
pixiReady.catch(function(err){
    console.error("PixiJS renderer failed to initialise:", err);
});

// Sizes the playfield to `width` x PlayfieldHeight units, shown at `scale` CSS px per unit.
// Must run after pixiReady.
function resizePlayfield(width, scale){
    PlayfieldWidth=width;
    PlayfieldScale=scale>0?scale:1;
    var res=playfieldResolution();
    var resChanged=res!==pixiApp.renderer.resolution;
    pixiApp.renderer.resize(width, PlayfieldHeight, res);
    applyPlayfieldCssSize();
    // HUD BitmapFonts are generated at the renderer resolution (hud.js), so rebuild them.
    if(resChanged) HUDStyleRevision++;
}

// Browser zoom or moving the window to another monitor changes devicePixelRatio. Re-render
// at the new density so the playfield doesn't go blurry until settings are next applied.
(function watchDevicePixelRatio(){
    var mq=null;
    function onChange(){
        listen();
        if(!pixiApp.renderer) return;
        if(playfieldResolution()===pixiApp.renderer.resolution) return;
        resizePlayfield(PlayfieldWidth, PlayfieldScale);
        // Resizing clears the canvas. Redraw the current scene in case the loop isn't running
        // (paused, or between maps); during gameplay the next frame redraws it anyway.
        updateHUD();
        pixiApp.renderer.render(pixiApp.stage);
    }
    function listen(){
        if(mq) mq.removeEventListener("change", onChange);
        mq=window.matchMedia("(resolution: "+(window.devicePixelRatio||1)+"dppx)");
        mq.addEventListener("change", onChange);
    }
    listen();
})();

var barLineLayer=new PIXI.Container();
var receptorLayer=new PIXI.Container();
var noteLayer=new PIXI.Container();
var laserLayer=new PIXI.Container();
var hitburstLayer=new PIXI.Container();
// Combo/judgement text. Children are ordered by zIndex.
var hudLayer=new PIXI.Container();
hudLayer.sortableChildren=true;
pixiApp.stage.addChild(barLineLayer, receptorLayer, noteLayer, laserLayer, hitburstLayer, hudLayer);

// Per-lane tint multiplied over the note skin textures. White leaves them unchanged.
var NOTE_DEFAULT_TINT=[0xFFFFFF,0xFFFFFF,0xFFFFFF,0xFFFFFF];
var NOTE_LANE_TINT=NOTE_DEFAULT_TINT.slice();
