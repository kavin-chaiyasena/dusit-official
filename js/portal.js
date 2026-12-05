/* Small progressive-enhancement script for the community portal. */
document.addEventListener('DOMContentLoaded', () => {
    const toggle = document.getElementById('menu-toggle');
    const nav = document.getElementById('navigation');
    if (toggle && nav) {
        toggle.addEventListener('click', () => {
            const open = nav.classList.toggle('open');
            toggle.setAttribute('aria-expanded', String(open));
        });
        const close = () => {
            nav.classList.remove('open');
            toggle.setAttribute('aria-expanded', 'false');
        };
        nav.addEventListener('click', event => {
            if (event.target.closest('a')) close();
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && nav.classList.contains('open')) {
                close();
                toggle.focus();
            }
        });
    }

    for (const button of document.querySelectorAll('[data-copy]')) {
        button.addEventListener('click', async () => {
            const text = button.dataset.copy;
            const previous = button.textContent;
            try {
                await navigator.clipboard.writeText(text);
                button.textContent = 'คัดลอกแล้ว';
            } catch {
                button.textContent = text;
            }
            setTimeout(() => { button.textContent = previous; }, 1600);
        });
    }

    // Keep the compact connection line in sync with the live status widget.
    const statusContainer = document.getElementById('status-container');
    const statusLabel = document.getElementById('status-label');
    const statusDot = document.getElementById('status-dot');
    if (statusContainer && statusLabel) {
        const sync = () => {
            const summary = statusContainer.querySelector('.status-summary p');
            if (summary && summary.textContent.trim()) {
                statusLabel.textContent = summary.textContent.trim().slice(0, 90);
            } else if (statusContainer.querySelector('.status-message')) {
                statusLabel.textContent = 'สถานะสดไม่พร้อมใช้งาน';
            }
            const open = statusContainer.querySelector('.service-card--open');
            const failed = statusContainer.querySelector('.service-card--offline, .service-card--stale');
            if (statusDot) {
                statusDot.classList.toggle('online', Boolean(open));
                statusDot.classList.toggle('offline', Boolean(failed) && !open);
            }
        };
        new MutationObserver(sync).observe(statusContainer, { childList: true, subtree: true, characterData: true });
        sync();
    }
});
