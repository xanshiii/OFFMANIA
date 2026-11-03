"use strict";
// UI core: screen + modal manager.
//
// One source of truth for "what is showing". Callers ask UI.screens.is("results") or
// UI.modals.isOpen("settings") instead of reading element.style.display, so the markup and
// CSS can change without silently breaking state checks.
//
// Screens are mutually exclusive full-page views (song select, gameplay, results).
// Modals stack on top of the current screen and share one backdrop.
//
// Both emit document events so other code can react without being called directly:
//   "ui:screenchange"  detail: { name, prev }
//   "ui:modalchange"   detail: { name, open, stack }

window.UI = window.UI || {};

(function (UI) {
    function resolve(ref) {
        if (typeof ref === "function") return ref();
        if (typeof ref === "string") return UI.$(ref);
        return ref || null;
    }

    function emit(type, detail) {
        document.dispatchEvent(new CustomEvent(type, { detail: detail }));
    }

    // ---------------------------------------------------------------- screens

    var screenDefs = {};
    var currentScreen = null;

    function setPartsVisible(def, visible) {
        for (var i = 0; i < def.parts.length; i++) {
            var part = def.parts[i];
            var el = resolve(part.el);
            if (!el) continue;
            el.style.display = visible ? (part.display || "block") : "none";
        }
    }

    UI.screens = {
        // parts: [{ el: "elementId" | Element | () => Element, display: "flex" }]
        // options.active: mark as the screen that is already showing (DOM is left untouched).
        // options.onShow / options.onHide: hooks run after the DOM change.
        register: function (name, parts, options) {
            options = options || {};
            screenDefs[name] = {
                name: name,
                parts: parts,
                onShow: options.onShow || null,
                onHide: options.onHide || null
            };
            if (options.active) currentScreen = name;
        },

        show: function (name) {
            var def = screenDefs[name];
            if (!def) throw new Error("UI.screens.show: unknown screen \"" + name + "\"");
            var prev = currentScreen;
            for (var key in screenDefs) {
                if (key === name) continue;
                setPartsVisible(screenDefs[key], false);
                if (key === prev && screenDefs[key].onHide) screenDefs[key].onHide();
            }
            setPartsVisible(def, true);
            currentScreen = name;
            if (def.onShow) def.onShow(prev);
            emit("ui:screenchange", { name: name, prev: prev });
        },

        // Hides every screen (e.g. during a transition). current() becomes null.
        hideAll: function () {
            var prev = currentScreen;
            for (var key in screenDefs) setPartsVisible(screenDefs[key], false);
            currentScreen = null;
            if (prev && screenDefs[prev].onHide) screenDefs[prev].onHide();
            emit("ui:screenchange", { name: null, prev: prev });
        },

        is: function (name) { return currentScreen === name; },
        current: function () { return currentScreen; }
    };

    // ----------------------------------------------------------------- modals

    var modalDefs = {};
    var stack = [];          // open modal names, last = topmost
    var backdropRef = null;  // shared backdrop for non-<dialog> modals

    function isDialog(el) {
        return typeof HTMLDialogElement !== "undefined" && el instanceof HTMLDialogElement;
    }

    function syncBackdrop() {
        var backdrop = resolve(backdropRef);
        if (!backdrop) return;
        // Native <dialog>s draw their own ::backdrop, so only count the others.
        var needsShared = stack.some(function (n) { return !modalDefs[n].native; });
        backdrop.style.display = needsShared ? "block" : "none";
    }

    function removeFromStack(name) {
        var i = stack.indexOf(name);
        if (i !== -1) stack.splice(i, 1);
    }

    // A native <dialog> can be closed directly (el.close(), form[method=dialog]); its "close"
    // event fires asynchronously, so queries reconcile against el.open to never report stale state.
    function prune() {
        var changed = [];
        for (var i = stack.length - 1; i >= 0; i--) {
            var def = modalDefs[stack[i]];
            if (!def.native) continue;
            var el = resolve(def.ref);
            if (!el || !el.open) { changed.push(stack[i]); stack.splice(i, 1); }
        }
        if (changed.length) {
            syncBackdrop();
            for (var j = 0; j < changed.length; j++) {
                emit("ui:modalchange", { name: changed[j], open: false, stack: stack.slice() });
            }
        }
    }

    function wireDialog(def, el) {
        if (def.wired) return;
        def.wired = true;
        // Esc on a native dialog: route through onDismiss instead of closing directly,
        // so modal-specific rules (e.g. "don't cancel a wizard run") still apply.
        el.addEventListener("cancel", function (e) {
            e.preventDefault();
            UI.modals.dismiss(def.name);
        });
        // Click on the ::backdrop arrives as a click whose target is the dialog itself
        // and whose position is outside the dialog's box.
        el.addEventListener("click", function (e) {
            if (e.target !== el) return;
            var r = el.getBoundingClientRect();
            var inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
            if (!inside) UI.modals.dismiss(def.name);
        });
        // Keep state right if something calls el.close() directly or a form[method=dialog] submits.
        el.addEventListener("close", function () {
            if (stack.indexOf(def.name) === -1) return;
            removeFromStack(def.name);
            syncBackdrop();
            emit("ui:modalchange", { name: def.name, open: false, stack: stack.slice() });
        });
    }

    UI.modals = {
        // Element used as the dimming layer for non-<dialog> modals. Clicking it dismisses the top modal.
        useBackdrop: function (ref) {
            backdropRef = ref;
            var el = resolve(ref);
            if (el && !el.dataset.uiBackdropWired) {
                el.dataset.uiBackdropWired = "1";
                el.addEventListener("click", function () { UI.modals.dismissTop(); });
            }
        },

        // options.display: display value when open for non-<dialog> elements (default "flex").
        // options.onDismiss: called for backdrop clicks / Esc. Defaults to closing the modal.
        //   Use it for side effects ("save settings", "resume game") or to refuse dismissal.
        // options.modal: for <dialog>, false uses show() instead of showModal(). Default true.
        register: function (name, ref, options) {
            options = options || {};
            modalDefs[name] = {
                name: name,
                ref: ref,
                display: options.display || "flex",
                onDismiss: options.onDismiss || null,
                modal: options.modal !== false,
                native: false,
                wired: false
            };
        },

        open: function (name) {
            var def = modalDefs[name];
            if (!def) throw new Error("UI.modals.open: unknown modal \"" + name + "\"");
            prune();
            var el = resolve(def.ref);
            if (!el) return;
            def.native = isDialog(el);
            if (def.native) {
                wireDialog(def, el);
                if (!el.open) {
                    if (def.modal) el.showModal(); else el.show();
                }
            } else {
                el.style.display = def.display;
            }
            removeFromStack(name);
            stack.push(name);
            syncBackdrop();
            emit("ui:modalchange", { name: name, open: true, stack: stack.slice() });
        },

        close: function (name) {
            var def = modalDefs[name];
            if (!def) return;
            var el = resolve(def.ref);
            var wasOpen = stack.indexOf(name) !== -1;
            removeFromStack(name);
            if (el) {
                if (isDialog(el)) { if (el.open) el.close(); }
                else el.style.display = "none";
            }
            syncBackdrop();
            if (wasOpen) emit("ui:modalchange", { name: name, open: false, stack: stack.slice() });
        },

        // Closes `name` and opens `next` in one step (e.g. Import <-> Advanced Import).
        swap: function (name, next) {
            UI.modals.close(name);
            UI.modals.open(next);
        },

        // User asked to dismiss (backdrop / Esc). Runs onDismiss if set, otherwise closes.
        dismiss: function (name) {
            prune();
            var def = modalDefs[name];
            if (!def || stack.indexOf(name) === -1) return;
            if (def.onDismiss) def.onDismiss(); else UI.modals.close(name);
        },

        dismissTop: function () {
            prune();
            if (stack.length) UI.modals.dismiss(stack[stack.length - 1]);
        },

        isOpen: function (name) { prune(); return stack.indexOf(name) !== -1; },
        anyOpen: function () { prune(); return stack.length > 0; },
        top: function () { prune(); return stack.length ? stack[stack.length - 1] : null; }
    };
})(window.UI);
