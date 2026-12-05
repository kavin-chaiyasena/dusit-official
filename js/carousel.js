/* Accessible hero carousel: auto-advance, pausable, keyboard and swipe ready. */
(function () {
    var root = document.querySelector('[data-carousel]');
    if (!root) return;

    var slides = Array.prototype.slice.call(root.querySelectorAll('.carousel-slide'));
    var dots = Array.prototype.slice.call(root.querySelectorAll('[data-carousel-dot]'));
    var prev = root.querySelector('[data-carousel-prev]');
    var next = root.querySelector('[data-carousel-next]');
    var toggle = root.querySelector('[data-carousel-toggle]');
    var status = root.querySelector('[data-carousel-status]');
    var indexLabel = root.querySelector('[data-carousel-index]');
    var viewport = root.querySelector('.carousel-viewport');
    if (slides.length < 2) return;

    var INTERVAL = 6000;
    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var current = 0;
    var timer = null;
    var userPaused = false;
    var hovering = false;

    function pad(value) {
        return value < 10 ? '0' + value : String(value);
    }

    function announce(message) {
        if (status) status.textContent = message;
    }

    function render() {
        slides.forEach(function (slide, i) {
            var active = i === current;
            slide.classList.toggle('is-active', active);
            slide.setAttribute('aria-hidden', active ? 'false' : 'true');
        });
        dots.forEach(function (dot, i) {
            var active = i === current;
            dot.classList.toggle('is-active', active);
            if (active) dot.setAttribute('aria-current', 'true');
            else dot.removeAttribute('aria-current');
        });
        if (indexLabel) indexLabel.textContent = pad(current + 1);
    }

    function goTo(nextIndex, fromUser) {
        current = (nextIndex + slides.length) % slides.length;
        render();
        if (fromUser) announce('ภาพที่ ' + (current + 1) + ' จาก ' + slides.length);
    }

    function stop() {
        if (timer) {
            window.clearInterval(timer);
            timer = null;
        }
    }

    function start() {
        stop();
        if (reduceMotion || userPaused || hovering || document.hidden) return;
        timer = window.setInterval(function () {
            if (!document.hidden) goTo(current + 1, false);
        }, INTERVAL);
    }

    function setUserPaused(paused) {
        userPaused = paused;
        if (toggle) {
            toggle.setAttribute('aria-pressed', paused ? 'true' : 'false');
            toggle.setAttribute('aria-label', paused ? 'เล่นการเลื่อนภาพอัตโนมัติ' : 'หยุดการเลื่อนภาพอัตโนมัติ');
            toggle.setAttribute('title', paused ? 'เล่นการเลื่อนภาพอัตโนมัติ' : 'หยุดการเลื่อนภาพอัตโนมัติ');
        }
        if (paused) {
            stop();
            announce('หยุดการเลื่อนภาพอัตโนมัติแล้ว');
        } else {
            start();
        }
    }

    if (prev) prev.addEventListener('click', function () { goTo(current - 1, true); start(); });
    if (next) next.addEventListener('click', function () { goTo(current + 1, true); start(); });

    dots.forEach(function (dot) {
        dot.addEventListener('click', function () {
            var target = parseInt(dot.getAttribute('data-carousel-dot'), 10);
            if (!Number.isNaN(target)) goTo(target, true);
            start();
        });
    });

    if (toggle) {
        if (reduceMotion) {
            toggle.hidden = true;
        } else {
            toggle.addEventListener('click', function () { setUserPaused(!userPaused); });
        }
    }

    root.addEventListener('pointerenter', function () {
        hovering = true;
        stop();
    });
    root.addEventListener('pointerleave', function () {
        hovering = false;
        start();
    });
    root.addEventListener('focusin', function () { stop(); });
    root.addEventListener('focusout', function (event) {
        if (!root.contains(event.relatedTarget)) start();
    });

    root.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowLeft') {
            event.preventDefault();
            goTo(current - 1, true);
            start();
        } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            goTo(current + 1, true);
            start();
        } else if (event.key === 'Home') {
            event.preventDefault();
            goTo(0, true);
            start();
        } else if (event.key === 'End') {
            event.preventDefault();
            goTo(slides.length - 1, true);
            start();
        }
    });

    if (viewport) {
        var startX = null;
        var startY = null;

        viewport.addEventListener('pointerdown', function (event) {
            if (event.pointerType === 'mouse') return;
            startX = event.clientX;
            startY = event.clientY;
        });

        viewport.addEventListener('pointerup', function (event) {
            if (startX === null) return;
            var dx = event.clientX - startX;
            var dy = event.clientY - startY;
            startX = null;
            startY = null;
            if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy)) {
                goTo(current + (dx < 0 ? 1 : -1), true);
                start();
            }
        });

        viewport.addEventListener('pointercancel', function () {
            startX = null;
            startY = null;
        });
    }

    document.addEventListener('visibilitychange', function () {
        if (document.hidden) stop();
        else start();
    });

    render();
    root.setAttribute('data-ready', 'true');
    start();
})();
