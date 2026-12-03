/* Minecraft-style parallax background — lightweight, reduced-motion aware. */
(() => {
    const reduce = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || document.querySelector('.mc-scene')) return;

    const scene = document.createElement('div');
    scene.className = 'mc-scene';
    scene.setAttribute('aria-hidden', 'true');

    const img = document.createElement('img');
    img.src = new URL('assets/mc-bg.jpg', document.baseURI).href;
    img.alt = '';
    img.decoding = 'async';
    img.loading = 'eager';
    scene.appendChild(img);
    document.body.prepend(scene);

    const root = document.documentElement;
    let queued = false;

    const update = () => {
        queued = false;
        const max = window.innerHeight * 0.18;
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
