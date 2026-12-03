/* Minecraft-style parallax background with a looping image reel. */
(() => {
    const IMAGES = [
        'assets/scene/scene-04.webp?v=2',
        'assets/scene/scene-05.webp?v=2',
        'assets/scene/scene-06.webp?v=2',
        'assets/scene/scene-07.webp?v=2',
        'assets/scene/scene-01.webp?v=2',
        'assets/scene/scene-02.webp?v=2',
        'assets/scene/scene-03.webp?v=2'
    ];
    const HOLD_MS = 20000;

    if (document.querySelector('.mc-scene')) return;

    const reduce = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const scene = document.createElement('div');
    scene.className = 'mc-scene';
    scene.setAttribute('aria-hidden', 'true');

    const reel = document.createElement('div');
    reel.className = 'mc-reel';

    const slides = IMAGES.map((src, index) => {
        const slide = document.createElement('div');
        slide.className = 'mc-slide' + (index === 0 ? ' is-active' : '');

        const img = document.createElement('img');
        img.src = new URL(src, document.baseURI).href;
        img.alt = '';
        img.decoding = 'async';
        img.loading = 'eager';
        img.fetchPriority = index === 0 ? 'high' : 'low';
        slide.appendChild(img);
        reel.appendChild(slide);
        return slide;
    });

    scene.appendChild(reel);
    document.body.prepend(scene);

    let current = 0;
    let timer = null;

    const show = (next) => {
        slides[current].classList.remove('is-active');
        current = (next + slides.length) % slides.length;
        slides[current].classList.add('is-active');
    };

    if (!reduce && slides.length > 1) {
        timer = window.setInterval(() => {
            if (document.hidden) return;
            show(current + 1);
        }, HOLD_MS);

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                window.clearInterval(timer);
                timer = null;
            } else if (!timer) {
                timer = window.setInterval(() => {
                    if (document.hidden) return;
                    show(current + 1);
                }, HOLD_MS);
            }
        });
    }

    if (reduce) return;

    const root = document.documentElement;
    let queued = false;

    const update = () => {
        queued = false;
        const max = window.innerHeight * 0.06;
        const offset = Math.min(window.scrollY * 0.12, max);
        root.style.setProperty('--mc-scroll', offset.toFixed(1) + 'px');
    };

    const onScroll = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(update);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    update();
})();
