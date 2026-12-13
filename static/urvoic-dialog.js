(() => {
    let dialog, waiting;
    const get = selector => dialog.querySelector(selector);
    function settle(confirmed) {
        if (!waiting) return;
        const {resolve, field, opener, mode} = waiting;
        waiting = null;
        if (opener?.isConnected && document.activeElement === document.body) opener.focus({preventScroll:true});
        resolve(mode === 'prompt' ? (confirmed ? field.value : null) : confirmed);
    }
    function dismiss(confirmed) {
        dialog.close(confirmed ? 'confirmed' : 'cancel');
        settle(confirmed);
    }
    function initialize() {
        dialog = document.createElement('dialog');
        dialog.className = 'urv-dialog';
        dialog.setAttribute('aria-labelledby', 'urv-dialog-title');
        dialog.setAttribute('aria-describedby', 'urv-dialog-message');
        dialog.innerHTML = `<form class="urv-dialog-form" novalidate>
            <div class="urv-dialog-icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/></svg>
            </div>
            <h2 id="urv-dialog-title"></h2>
            <p id="urv-dialog-message"></p>
            <div class="urv-dialog-input" hidden>
                <label for="urv-dialog-value"></label>
                <div class="urv-dialog-field"></div>
                <p class="urv-dialog-error" role="alert" hidden></p>
            </div>
            <div class="urv-dialog-actions">
                <button type="button" class="urv-dialog-cancel">Cancel</button>
                <button type="submit" class="urv-dialog-submit"></button>
            </div>
        </form>`;
        document.body.append(dialog);
        get('.urv-dialog-cancel').addEventListener('click', () => dismiss(false));
        dialog.addEventListener('cancel', event => {
            event.preventDefault();
            dismiss(false);
        });
        get('form').addEventListener('submit', event => {
            event.preventDefault();
            if (!waiting) return;
            if (waiting.field && waiting.required && !waiting.field.value.trim()) {
                const error = get('.urv-dialog-error');
                error.textContent = 'Enter a value to continue.';
                error.hidden = false;
                waiting.field.setAttribute('aria-invalid', 'true');
                waiting.field.focus();
                return;
            }
            dismiss(true);
        });
        dialog.addEventListener('close', () => {
            if (!dialog.open) settle(dialog.returnValue === 'confirmed');
        });
    }

    function open(mode, options = {}) {
        const cancelled = mode === 'prompt' ? null : false;
        if (waiting) return Promise.resolve(cancelled);
        if (typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal) {
            window.urvoicToast?.('This action requires a browser with in-page dialog support.', 'error');
            return Promise.resolve(cancelled);
        }
        if (!dialog) initialize();
        const opener = document.activeElement;
        dialog.returnValue = '';
        dialog.classList.toggle('is-destructive', Boolean(options.destructive));
        dialog.setAttribute('role', options.destructive ? 'alertdialog' : 'dialog');
        get('#urv-dialog-title').textContent = options.title || 'Urvoic';
        const message = get('#urv-dialog-message');
        message.textContent = options.message || '';
        message.hidden = !options.message;
        const cancel = get('.urv-dialog-cancel');
        const submit = get('.urv-dialog-submit');
        cancel.hidden = mode === 'alert';
        cancel.textContent = options.cancelLabel || 'Cancel';
        submit.textContent = options.confirmLabel || (mode === 'alert' ? 'Close' : 'Continue');
        const host = get('.urv-dialog-field');
        const error = get('.urv-dialog-error');
        error.hidden = true;
        host.replaceChildren();
        get('.urv-dialog-input').hidden = mode !== 'prompt';
        let field;
        if (mode === 'prompt') {
            field = document.createElement(options.multiline ? 'textarea' : 'input');
            field.id = 'urv-dialog-value';
            field.value = options.initialValue ?? '';
            field.placeholder = options.placeholder || '';
            if (Number.isInteger(options.maxLength) && options.maxLength > 0) field.maxLength = options.maxLength;
            if (options.required) field.required = true;
            get('.urv-dialog-input label').textContent = options.inputLabel || 'Value';
            host.append(field);
        }
        return new Promise(resolve => {
            waiting = {resolve, mode, opener, field, required:options.required};
            try {
                dialog.showModal();
                (field || (mode === 'alert' ? submit : cancel)).focus();
            } catch {
                waiting = null;
                resolve(cancelled);
            }
        });
    }

    window.urvoicDialog = Object.freeze({
        confirm: options => open('confirm', options),
        alert: options => open('alert', options),
        prompt: options => open('prompt', options)
    });
})();
