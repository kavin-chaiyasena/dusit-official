/* Light/dark mode toggle shared by the public portal and the admin console. */
(function () {
    var root = document.documentElement;
    var key = 'dusit-theme';

    function current() {
        return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    }

    function label(theme) {
        return theme === 'dark' ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด';
    }

    function apply(theme, persist) {
        root.setAttribute('data-theme', theme);
        root.style.colorScheme = theme;

        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', theme === 'dark' ? '#0e0e0e' : '#ffffff');

        if (persist) {
            try {
                window.localStorage.setItem(key, theme);
            } catch (error) {
                /* Storage may be unavailable; the switch still works this visit. */
            }
        }

        document.querySelectorAll('[data-theme-toggle]').forEach(function (button) {
            button.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
            button.setAttribute('aria-label', label(theme));
            button.setAttribute('title', label(theme));
        });
    }

    function init() {
        apply(current(), false);
        document.querySelectorAll('[data-theme-toggle]').forEach(function (button) {
            button.addEventListener('click', function () {
                apply(current() === 'dark' ? 'light' : 'dark', true);
            });
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
