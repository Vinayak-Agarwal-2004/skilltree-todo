// Shared in-app dialogs, exposed as window.UI (loaded before page scripts,
// mirroring quotes.js). Replaces native prompt()/confirm() so node creation can
// carry a description and so the look matches the rest of the app.
(function () {
  function overlayWith(modal) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    return overlay;
  }

  // Title + optional description form. Resolves {title, description} or null.
  function nodeDialog(opts = {}) {
    const { heading = 'New node', submitLabel = 'Create', title = '', description = '' } = opts;
    return new Promise(resolve => {
      const modal = document.createElement('div');
      modal.className = 'modal';

      const head = document.createElement('div');
      head.className = 'modal-heading';
      head.textContent = heading;

      const titleLabel = document.createElement('label');
      titleLabel.textContent = 'TITLE';
      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.value = title;

      const descLabel = document.createElement('label');
      descLabel.textContent = 'DESCRIPTION';
      const descInput = document.createElement('textarea');
      descInput.value = description;
      descInput.placeholder = 'optional';

      const actions = document.createElement('div');
      actions.className = 'modal-actions';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.textContent = 'Cancel';
      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'primary';
      okBtn.textContent = submitLabel;
      actions.append(cancelBtn, okBtn);

      modal.append(head, titleLabel, titleInput, descLabel, descInput, actions);
      const overlay = overlayWith(modal);

      let settled = false;
      function close(result) {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKey, true);
        overlay.remove();
        resolve(result);
      }
      function submit() {
        const t = titleInput.value.trim();
        if (!t) return titleInput.focus();
        close({ title: t, description: descInput.value });
      }
      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); }
      }

      cancelBtn.addEventListener('click', () => close(null));
      okBtn.addEventListener('click', submit);
      overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(null); });
      // Enter submits from the title; Shift+Enter in the textarea adds a newline.
      titleInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
      });
      descInput.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
      });
      document.addEventListener('keydown', onKey, true);

      titleInput.focus();
      titleInput.select();
    });
  }

  // Yes/no confirmation. Resolves true (confirmed) or false.
  function confirm(message, opts = {}) {
    const { confirmLabel = 'Delete', danger = true } = opts;
    return new Promise(resolve => {
      const modal = document.createElement('div');
      modal.className = 'modal';

      const msg = document.createElement('div');
      msg.className = 'modal-message';
      msg.textContent = message;

      const actions = document.createElement('div');
      actions.className = 'modal-actions';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.textContent = 'Cancel';
      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = danger ? 'danger' : 'primary';
      okBtn.textContent = confirmLabel;
      actions.append(cancelBtn, okBtn);

      modal.append(msg, actions);
      const overlay = overlayWith(modal);

      let settled = false;
      function close(result) {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKey, true);
        overlay.remove();
        resolve(result);
      }
      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); }
        else if (e.key === 'Enter') { e.preventDefault(); close(true); }
      }

      cancelBtn.addEventListener('click', () => close(false));
      okBtn.addEventListener('click', () => close(true));
      overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(false); });
      document.addEventListener('keydown', onKey, true);

      cancelBtn.focus();
    });
  }

  function isOpen() {
    return !!document.querySelector('.modal-overlay');
  }

  window.UI = { nodeDialog, confirm, isOpen };
})();

// Freeze every CSS animation while the tab is in the background. See the
// "Animation throttling" block in app.css for why this matters here.
(function () {
  function sync() {
    document.body.classList.toggle('paused', document.hidden);
  }
  document.addEventListener('visibilitychange', sync);
  sync();
})();

// A fetch that fails at the network level (offline, wifi drop, server
// restarting) rejects with a TypeError. Nothing in the page scripts catches
// that -- the .catch() calls there only guard against a malformed error body --
// so it used to fail completely silently. Surface it via whichever page's
// toast() is in scope. Deliberately not preventDefault()ed, so genuine bugs
// still reach the console.
window.addEventListener('unhandledrejection', e => {
  if (e.reason instanceof TypeError && typeof window.toast === 'function') {
    window.toast('COULD NOT REACH SERVER');
  }
});
