/**
 * Dusit Subtly Alive Animations
 * - GPU-safe (transform/opacity)
 * - Respects prefers-reduced-motion
 * - IntersectionObserver reveal with stagger
 */

(function () {
    const mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const reduceMotion = mqReduce.matches;

    // Reveal on scroll
    const revealEls = document.querySelectorAll('.reveal, [data-animate]');
    if (!reduceMotion && 'IntersectionObserver' in window && revealEls.length) {
        const obs = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                const el = entry.target;
                const type = el.dataset.animate || 'fade-up';
                const base = 280;
                const stagger = el.dataset.stagger === 'true';
                const delayStep = parseInt(el.dataset.staggerStep || '40', 10);

                if (stagger && el.children.length) {
                    Array.from(el.children).forEach((child, i) => {
                        child.style.opacity = '0';
                        child.style.willChange = 'transform, opacity';
                        child.style.transform = getInitial(type);
                        requestAnimationFrame(() => {
                            child.style.transition = `transform ${base}ms var(--ease-out, cubic-bezier(.16,1,.3,1)) ${i * delayStep}ms, opacity ${base}ms var(--ease-out, cubic-bezier(.16,1,.3,1)) ${i * delayStep}ms`;
                            child.style.transform = 'translate3d(0,0,0) scale(1)';
                            child.style.opacity = '1';
                        });
                    });
                } else {
                    el.style.opacity = '0';
                    el.style.willChange = 'transform, opacity';
                    el.style.transform = getInitial(type);
                    requestAnimationFrame(() => {
                        el.style.transition = `transform ${base}ms var(--ease-out, cubic-bezier(.16,1,.3,1)), opacity ${base}ms var(--ease-out, cubic-bezier(.16,1,.3,1))`;
                        el.style.transform = 'translate3d(0,0,0) scale(1)';
                        el.style.opacity = '1';
                    });
                }
                obs.unobserve(el);
            });
        }, { rootMargin: '0px 0px -48px 0px', threshold: 0.05 });

        revealEls.forEach(el => obs.observe(el));
    } else {
        // No animation
        revealEls.forEach(el => { el.style.opacity = '1'; el.style.transform = 'none'; });
    }

    function getInitial(type) {
        switch (type) {
            case 'fade-in': return 'translate3d(0,0,0)';
            case 'fade-scale': return 'translate3d(0,0,0) scale(.96)';
            case 'fade-down': return 'translate3d(0,-8px,0)';
            case 'fade-up':
            default: return 'translate3d(0,16px,0)';
        }
    }

    // Toast
    window.dusitToast = function (msg, opts = {}) {
        if (reduceMotion) {
            const el = createToastEl(msg, opts);
            document.body.appendChild(el);
            setTimeout(() => el.remove(), opts.duration || 4500);
            return;
        }
        const el = createToastEl(msg, opts);
        document.body.appendChild(el);
        requestAnimationFrame(() => {
            el.style.transform = 'translate3d(0,0,0)';
            el.style.opacity = '1';
        });
        setTimeout(() => {
            el.style.transition = 'transform 160ms var(--ease-in), opacity 160ms var(--ease-in)';
            el.style.transform = 'translate3d(0,8px,0)';
            el.style.opacity = '0';
            setTimeout(() => el.remove(), 180);
        }, opts.duration || 4500);
    };

    function createToastEl(msg, opts) {
        const el = document.createElement('div');
        el.className = 'dusit-toast';
        el.textContent = msg;
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.style.cssText = `
            position: fixed; right: 1rem; bottom: 1rem; z-index: 9999;
            background: var(--mc-layer-01,#161616); color: var(--mc-text-primary,#fff); padding: .6rem .9rem;
            border-radius: var(--radius-md,6px); box-shadow: var(--shadow-lg,0 10px 15px -3px rgba(0,0,0,.08));
            opacity: 0; transform: translate3d(0,16px,0); transition: transform 240ms var(--ease-out), opacity 240ms var(--ease-out);
            max-width: min(92vw,320px); font-size: .95rem; line-height: 1.5;
            border: 1px solid var(--mc-border-subtle,rgba(255,255,255,.08));
        `;
        if (opts.type === 'success') el.style.background = '#24a148';
        if (opts.type === 'danger') el.style.background = '#da1e28';
        if (opts.type === 'warn') {
            el.style.background = '#f1c21b';
            el.style.color = '#161616';
        }
        return el;
    }

    // Confirm modal (tiny)
    window.dusitConfirm = function (title, desc, opts = {}) {
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.className = 'dusit-confirm-overlay';
            overlay.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,.45);backdrop-filter:saturate(.96);z-index:9999;display:flex;align-items:center;justify-content:center;padding:1rem;`;
            const modal = document.createElement('div');
            modal.className = 'dusit-confirm-modal';
            modal.style.cssText = `color:var(--mc-text-primary,#161616);background:var(--mc-layer-01,#fff);border:1px solid var(--mc-border-subtle,#e0e0e0);border-radius:var(--radius-lg,8px);box-shadow:var(--shadow-lg);width:min(92vw,420px);overflow:hidden;transform:translate3d(0,16px,0);opacity:0;transition:transform 240ms var(--ease-out),opacity 240ms var(--ease-out);`;
            const header = document.createElement('div');
            header.style.padding = '1.25rem 1.25rem .5rem';
            const h3 = document.createElement('h3');
            h3.style.margin = '0';
            h3.style.fontSize = '1.125rem';
            h3.style.fontWeight = '600';
            h3.style.letterSpacing = '-.01em';
            h3.style.color = 'var(--mc-text-primary,#161616)';
            h3.textContent = String(title || '');
            header.appendChild(h3);
            if (desc) {
                const p = document.createElement('p');
                p.style.margin = '.5rem 0 0';
                p.style.color = 'var(--mc-text-secondary,#525252)';
                p.style.lineHeight = '1.6';
                p.textContent = String(desc);
                header.appendChild(p);
            }
            const footer = document.createElement('div');
            footer.style.cssText = 'padding:1rem 1.25rem 1.25rem;display:flex;justify-content:flex-end;gap:.5rem;border-top:1px solid var(--mc-border-subtle,#f4f4f4);background:var(--mc-layer-02,#fafafa)';
            const cancelBtn = document.createElement('button');
            cancelBtn.className = 'btn btn-secondary';
            cancelBtn.id = 'dc-cancel';
            cancelBtn.textContent = opts.cancel || 'ยกเลิก';
            const okBtn = document.createElement('button');
            okBtn.className = 'btn btn-primary';
            okBtn.id = 'dc-ok';
            okBtn.textContent = opts.ok || 'ยืนยัน';
            footer.appendChild(cancelBtn);
            footer.appendChild(okBtn);
            modal.appendChild(header);
            modal.appendChild(footer);
            overlay.appendChild(modal);
            document.body.appendChild(overlay);
            if (!reduceMotion) {
                requestAnimationFrame(() => { modal.style.transform = 'translate3d(0,0,0)'; modal.style.opacity = '1'; overlay.style.opacity = '1'; });
            } else { modal.style.transform='none'; modal.style.opacity='1'; }
            const close = (v) => {
                if (!reduceMotion) {
                    modal.style.transition = 'transform 160ms var(--ease-in),opacity 160ms var(--ease-in)';
                    modal.style.transform = 'translate3d(0,8px,0)'; modal.style.opacity = '0';
                    setTimeout(() => overlay.remove(), 160);
                } else overlay.remove();
                resolve(v);
            };
            modal.querySelector('#dc-cancel').onclick = () => close(false);
            modal.querySelector('#dc-ok').onclick = () => close(true);
            overlay.onclick = (e) => { if (e.target === overlay) close(false); };
        });
    };
})();
