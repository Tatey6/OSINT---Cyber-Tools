// Applies the saved light/dark theme before the page draws, so it doesn't flash.
try { const t = localStorage.getItem("cyber-tools-theme"); if (t) document.documentElement.dataset.theme = t; } catch(e) {}
