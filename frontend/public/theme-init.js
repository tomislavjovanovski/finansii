// Applies the saved theme before first paint to avoid a flash. Stores only a UI preference.
// Kept as an external file so the Content-Security-Policy can forbid inline scripts.
(function () {
  try {
    var pref = localStorage.getItem('finansii-theme') || 'system';
    var dark =
      pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
  } catch (e) {
    // Storage unavailable: fall back to the default light theme.
  }
})();
