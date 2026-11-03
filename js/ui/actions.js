"use strict";
// UI core: delegated event actions, replacing inline onclick/oninput/onchange attributes.
//
// Markup:
//   <button data-action="showImport">                 click
//   <button data-action="startRebind" data-arg="2">   click, handler reads el.dataset.arg
//   <input  data-action-input="onSkinChange">         input event
//   <select data-action-change="renderLibrary">       change event
//
// Handlers are registered explicitly (no lookup of arbitrary globals by name):
//   UI.actions.register({ showImport: function (el, event) { showImport(); } });
//
// Only the innermost element with a matching attribute handles an event.

window.UI = window.UI || {};

(function (UI) {
    var handlers = {};

    var EVENT_ATTRS = {
        click: "action",          // data-action
        input: "actionInput",     // data-action-input
        change: "actionChange"    // data-action-change
    };
    var SELECTORS = {
        click: "[data-action]",
        input: "[data-action-input]",
        change: "[data-action-change]"
    };

    function run(name, el, event) {
        var fn = handlers[name];
        if (!fn) {
            console.warn("UI.actions: no handler registered for \"" + name + "\"", el);
            return;
        }
        fn(el, event);
    }

    function onEvent(event) {
        var type = event.type;
        var target = event.target;
        if (!target || !target.closest) return;
        var el = target.closest(SELECTORS[type]);
        if (!el) return;
        if (el.getAttribute("aria-disabled") === "true") return;
        run(el.dataset[EVENT_ATTRS[type]], el, event);
    }

    document.addEventListener("click", onEvent);
    document.addEventListener("input", onEvent);
    document.addEventListener("change", onEvent);

    UI.actions = {
        register: function (map) {
            for (var name in map) {
                if (!Object.prototype.hasOwnProperty.call(map, name)) continue;
                if (handlers[name]) console.warn("UI.actions: replacing handler \"" + name + "\"");
                handlers[name] = map[name];
            }
        },
        has: function (name) { return !!handlers[name]; },
        // Programmatic trigger, e.g. from keyboard shortcuts.
        run: function (name, el, event) { run(name, el || null, event || null); }
    };
})(window.UI);
