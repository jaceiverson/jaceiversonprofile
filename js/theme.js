/*
 * Site-wide light/dark theme.
 * - Follows the visitor's system setting by default.
 * - The navbar button switches it. The choice is remembered on that device; switching
 *   back to whatever the system uses clears the stored choice, so it follows the system again.
 * - Dark mode is the class "theme-dark" on <html>; css/style.css (and page CSS) style it.
 * Load it in <head> without defer, so the page never flashes the wrong theme.
 */
(function () {
  var KEY = 'theme';
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function stored() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function store(v) {
    try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (e) { /* private mode */ }
  }
  function systemDark() { return !!(mq && mq.matches); }
  function isDark() {
    var s = stored();
    return s ? s === 'dark' : systemDark();
  }

  var SUN = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/></svg>';

  function apply() {
    var dark = isDark();
    root.classList.toggle('theme-dark', dark);
    root.style.colorScheme = dark ? 'dark' : 'light';
    var btn = document.getElementById('themeToggle');
    if (btn) {
      btn.innerHTML = dark ? SUN : MOON;
      var label = dark ? 'Switch to light mode' : 'Switch to dark mode';
      btn.setAttribute('aria-label', label);
      btn.title = label;
      btn.setAttribute('aria-pressed', String(dark));
    }
  }

  function toggle() {
    var next = isDark() ? 'light' : 'dark';
    // Matching the system again means "follow the system".
    store((next === 'dark') === systemDark() ? null : next);
    apply();
  }

  apply();
  if (mq) {
    var onChange = function () { if (!stored()) apply(); };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  }
  // Another tab changed the choice.
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(); });

  function addButton() {
    if (document.getElementById('themeToggle')) return;
    var inner = document.querySelector('.navbar-inner');
    if (!inner) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'themeToggle';
    btn.className = 'theme-toggle';
    btn.addEventListener('click', toggle);
    // Sits beside the menu so it stays visible on phones, where the menu collapses.
    var hamburger = inner.querySelector('.navbar-toggle');
    if (hamburger) inner.insertBefore(btn, hamburger); else inner.appendChild(btn);
    apply();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButton); else addButton();
})();
