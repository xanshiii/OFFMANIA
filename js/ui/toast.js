"use strict";
// UI core: toasts and confirm dialogs, replacing alert() / confirm() / prompt().
//
//   UI.toast("Imported 3 beatmaps", { type: "success" });
//   UI.toast("Import failed: ...", { type: "error", duration: 0 });   // 0 = stays until closed
//
//   UI.confirm({ title: "Delete skin?", message: "...", confirmText: "Delete", danger: true })
//     .then(function (ok) { if (ok) ... });
//
//   // Typed confirmation (replaces the danger-zone prompt()):
//   UI.confirm({ title: "...", message: "...", danger: true, requirePhrase: "deletemapsplsmommy" })

window.UI = window.UI || {};

(function (UI) {
    var DEFAULT_DURATION = { info: 4000, success: 3500, warning: 6000, error: 8000 };
    var stackEl = null;

    // The stack is a manual popover so it lives in the top layer: modal <dialog>s are in the top
    // layer too, and a plain fixed element would render underneath them (and be inert).
    var hasPopover = typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;

    function getStack() {
        if (stackEl && stackEl.isConnected) return stackEl;
        stackEl = UI.el("div", {
            class: "ui-toast-stack ui-root",
            role: "region",
            "aria-label": "Notifications",
            popover: hasPopover ? "manual" : null
        });
        document.body.appendChild(stackEl);
        return stackEl;
    }

    function isShown(el) {
        try { return el.matches(":popover-open"); } catch (e) { return true; }
    }

    // Top-layer order is "last shown on top". Re-show the stack when a modal dialog may have been
    // opened after it, so new toasts never end up behind a dialog.
    function raiseStack(stack) {
        if (!hasPopover) return;
        var shown = isShown(stack);
        if (shown && !document.querySelector("dialog:modal")) return;
        try {
            if (shown) stack.hidePopover();
            stack.showPopover();
        } catch (e) { /* not connected / unsupported: stays a fixed element */ }
    }

    function dismissToast(node) {
        if (!node || node.classList.contains("is-leaving")) return;
        node.classList.add("is-leaving");
        var done = function () {
            var stack = node.parentNode;
            if (!stack) return;
            stack.removeChild(node);
            // Hide the empty stack, so the next toast shows it fresh on top of the top layer.
            if (hasPopover && !stack.children.length && isShown(stack)) {
                try { stack.hidePopover(); } catch (e) { }
            }
        };
        node.addEventListener("animationend", done, { once: true });
        setTimeout(done, 400); // fallback if animations are disabled
    }

    UI.toast = function (message, options) {
        options = options || {};
        var type = options.type || "info";
        var duration = options.duration != null ? options.duration : (DEFAULT_DURATION[type] || 4000);

        var node = UI.el("div", {
            class: "ui-toast" + (type !== "info" ? " ui-toast--" + type : ""),
            role: type === "error" ? "alert" : "status"
        }, [
            UI.el("div", { class: "ui-toast__msg", text: String(message) }),
            UI.el("button", {
                type: "button",
                class: "ui-toast__close",
                "aria-label": "Dismiss",
                text: "\u00d7",
                on: { click: function () { dismissToast(node); } }
            })
        ]);
        var stack = getStack();
        stack.appendChild(node);
        raiseStack(stack);

        if (duration > 0) {
            var timer = setTimeout(function () { dismissToast(node); }, duration);
            // Pause the countdown while hovered so long messages can be read.
            node.addEventListener("mouseenter", function () { clearTimeout(timer); });
            node.addEventListener("mouseleave", function () {
                timer = setTimeout(function () { dismissToast(node); }, 1500);
            });
        }
        return { dismiss: function () { dismissToast(node); } };
    };

    UI.confirm = function (options) {
        options = options || {};
        return new Promise(function (resolve) {
            var phrase = options.requirePhrase || null;
            var settled = false;

            var confirmBtn = UI.el("button", {
                type: "button",
                class: "ui-btn " + (options.danger ? "ui-btn--danger" : "ui-btn--primary"),
                text: options.confirmText || "Confirm",
                disabled: !!phrase
            });
            var cancelBtn = UI.el("button", {
                type: "button",
                class: "ui-btn ui-btn--ghost",
                text: options.cancelText || "Cancel"
            });

            var body = [];
            if (options.message) {
                body.push(UI.el("p", { text: options.message, style: { whiteSpace: "pre-line" } }));
            }
            var phraseInput = null;
            if (phrase) {
                phraseInput = UI.el("input", {
                    type: "text",
                    class: "ui-input",
                    autocomplete: "off",
                    spellcheck: "false",
                    "aria-label": "Confirmation phrase"
                });
                body.push(UI.el("p", null, ["Type ", UI.el("span", { class: "ui-confirm-phrase", text: phrase }), " to confirm:"]));
                body.push(phraseInput);
            }

            var dialog = UI.el("dialog", { class: "ui-dialog ui-root", "aria-label": options.title || "Confirm" }, [
                UI.el("div", { class: "ui-dialog__header" }, [
                    UI.el("div", { class: "ui-dialog__title", text: options.title || "Are you sure?" })
                ]),
                UI.el("div", { class: "ui-dialog__body" }, body),
                UI.el("div", { class: "ui-dialog__footer" }, [cancelBtn, confirmBtn])
            ]);

            function finish(result) {
                if (settled) return;
                settled = true;
                if (dialog.open) dialog.close();
                if (dialog.parentNode) dialog.parentNode.removeChild(dialog);
                resolve(result);
            }

            confirmBtn.addEventListener("click", function () { finish(true); });
            cancelBtn.addEventListener("click", function () { finish(false); });
            // Esc cancels. Handled on keydown so the browser's close request (whose "cancel" event
            // isn't always cancelable) never runs; "cancel"/"close" stay as fallbacks.
            dialog.addEventListener("keydown", function (e) {
                if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); finish(false); }
            });
            dialog.addEventListener("cancel", function (e) { e.preventDefault(); finish(false); });
            dialog.addEventListener("close", function () { finish(false); });
            // Backdrop click cancels.
            dialog.addEventListener("click", function (e) {
                if (e.target !== dialog) return;
                var r = dialog.getBoundingClientRect();
                if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) finish(false);
            });
            // The game's key handlers are window capture-phase listeners, so they see keys before
            // this dialog does; they bail out when UI.isInDialog(e.target) is true.

            if (phraseInput) {
                phraseInput.addEventListener("input", function () {
                    confirmBtn.disabled = phraseInput.value !== phrase;
                });
                phraseInput.addEventListener("keydown", function (e) {
                    if (e.key === "Enter" && !confirmBtn.disabled) { e.preventDefault(); finish(true); }
                });
            }

            document.body.appendChild(dialog);
            dialog.showModal();
            (phraseInput || (options.danger ? cancelBtn : confirmBtn)).focus();
        });
    };
})(window.UI);
