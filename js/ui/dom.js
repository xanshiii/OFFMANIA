"use strict";
// UI core: DOM helpers shared by the rewritten screens.
// Plain global script (the game is opened over file://, so no ES modules). Everything hangs off window.UI.

window.UI = window.UI || {};

(function (UI) {
    var idCache = {};

    // Cached getElementById. Re-queries if the cached node was removed from the document.
    UI.$ = function (id) {
        var el = idCache[id];
        if (el && el.isConnected) return el;
        el = document.getElementById(id);
        if (el) idCache[id] = el; else delete idCache[id];
        return el;
    };

    UI.$$ = function (selector, root) {
        return Array.prototype.slice.call((root || document).querySelectorAll(selector));
    };

    // Small element builder: UI.el("div", { class: "x", dataset: { id: 1 }, text: "hi" }, [children]).
    // Event handlers are passed as on: { click: fn }.
    UI.el = function (tag, attrs, children) {
        var node = document.createElement(tag);
        attrs = attrs || {};
        for (var key in attrs) {
            if (!Object.prototype.hasOwnProperty.call(attrs, key)) continue;
            var val = attrs[key];
            if (val == null || val === false) continue;
            if (key === "class") node.className = val;
            else if (key === "text") node.textContent = val;
            else if (key === "style" && typeof val === "object") Object.assign(node.style, val);
            else if (key === "dataset") Object.assign(node.dataset, val);
            else if (key === "on") {
                for (var evt in val) node.addEventListener(evt, val[evt]);
            }
            else if (val === true) node.setAttribute(key, "");
            else node.setAttribute(key, String(val));
        }
        appendChildren(node, children);
        return node;
    };

    function appendChildren(node, children) {
        if (children == null) return;
        if (!Array.isArray(children)) children = [children];
        for (var i = 0; i < children.length; i++) {
            var c = children[i];
            if (c == null || c === false) continue;
            node.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
        }
    }

    // Clones the first element inside <template id="...">. Elements marked data-ref="name"
    // are collected into `refs` (the root itself is included if it has data-ref).
    //   var t = UI.clone("tplBeatmapCard"); t.refs.title.textContent = "...";
    UI.clone = function (templateId) {
        var tpl = UI.$(templateId);
        if (!tpl || !tpl.content) throw new Error("UI.clone: no <template id=\"" + templateId + "\">");
        var root = tpl.content.firstElementChild.cloneNode(true);
        return { root: root, refs: UI.refs(root) };
    };

    UI.refs = function (root) {
        var refs = {};
        if (root.dataset && root.dataset.ref) refs[root.dataset.ref] = root;
        var nodes = root.querySelectorAll("[data-ref]");
        for (var i = 0; i < nodes.length; i++) refs[nodes[i].dataset.ref] = nodes[i];
        return refs;
    };

    UI.clear = function (node) {
        while (node && node.firstChild) node.removeChild(node.firstChild);
        return node;
    };

    // Reads a CSS custom property (default: from :root), trimmed. Used so JS-drawn canvases
    // and inline colors share the palette in css/tokens.css.
    UI.cssVar = function (name, el) {
        var v = getComputedStyle(el || document.documentElement).getPropertyValue(name);
        return v ? v.trim() : "";
    };

    // Sizes a canvas's backing store to its CSS box x devicePixelRatio and scales the context,
    // so drawing code can keep using CSS pixels. Returns { ctx, width, height } in CSS pixels.
    UI.fitCanvas = function (canvas, cssWidth, cssHeight) {
        var dpr = window.devicePixelRatio || 1;
        var w = cssWidth != null ? cssWidth : canvas.clientWidth;
        var h = cssHeight != null ? cssHeight : canvas.clientHeight;
        var bw = Math.max(1, Math.round(w * dpr));
        var bh = Math.max(1, Math.round(h * dpr));
        if (canvas.width !== bw) canvas.width = bw;
        if (canvas.height !== bh) canvas.height = bh;
        var ctx = canvas.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { ctx: ctx, width: w, height: h };
    };

    // True when the user is typing in a text field, so global shortcuts should stay out of the way.
    UI.isTypingTarget = function (target) {
        if (!target || !target.tagName) return false;
        var tag = target.tagName;
        if (tag === "TEXTAREA" || target.isContentEditable) return true;
        if (tag === "SELECT") return true;
        if (tag !== "INPUT") return false;
        var type = (target.type || "text").toLowerCase();
        return ["text", "search", "number", "email", "password", "url", "tel"].indexOf(type) !== -1;
    };

    // True when the event target sits inside an open <dialog> (confirm prompts, modals).
    // Window-level key handlers use this to leave dialog keystrokes alone.
    UI.isInDialog = function (target) {
        return !!(target && target.closest && target.closest("dialog[open]"));
    };

    UI.prefersReducedMotion = function () {
        return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    };
})(window.UI);
