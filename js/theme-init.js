/* Apply the saved colour scheme before the page paints to avoid a flash. */
(function () {
    var root = document.documentElement;
    var fallback = root.getAttribute('data-theme-default') || 'light';
    var theme = fallback;
    try {
        var stored = window.localStorage.getItem('dusit-theme');
        if (stored === 'light' || stored === 'dark') theme = stored;
    } catch (error) {
        /* Private browsing or disabled storage: keep the page default. */
    }
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
})();
