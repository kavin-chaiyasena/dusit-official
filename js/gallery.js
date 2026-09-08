document.addEventListener('DOMContentLoaded', () => {
    const gallery = document.getElementById('gallery');
    if (!gallery) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'gallery-dialog';
    dialog.setAttribute('aria-label', 'ภาพขยาย');
    const image = document.createElement('img');
    const caption = document.createElement('p');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'btn btn-secondary';
    close.textContent = 'ปิดภาพ';
    dialog.append(image, caption, close);
    document.body.append(dialog);
    let currentLink = null;
    function open(link) {
        currentLink = link;
        image.hidden = false;
        image.src = link.href;
        image.alt = link.querySelector('img')?.alt || '';
        caption.textContent = link.dataset.caption || image.alt;
        if (!dialog.open) dialog.showModal();
    }
    image.addEventListener('error', () => {
        image.hidden = true;
        caption.textContent = 'ภาพนี้ไม่พร้อมแสดงหรือถูกถอนเผยแพร่แล้ว';
    });
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        image.removeAttribute('src');
        currentLink?.focus();
    });
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        const links = [...gallery.querySelectorAll('.gallery-link')];
        const index = links.indexOf(currentLink);
        if (index >= 0) open(links[(index + (event.key === 'ArrowRight' ? 1 : -1) + links.length) % links.length]);
    });
    gallery.addEventListener('click', event => {
        const link = event.target.closest('.gallery-link');
        if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        open(link);
    });

    const message = document.getElementById('gallery-message');
    const more = document.getElementById('gallery-more');
    let offset = 0;
    const seen = new Set();
    async function load() {
        more.disabled = true;
        try {
            const reply = await fetch('/api/gallery/public?offset=' + offset, {
                cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(10000)
            });
            if (!reply.ok) throw new Error('unavailable');
            const data = await reply.json();
            if (!Array.isArray(data.items)) throw new Error('invalid');
            data.items.forEach(item => {
                if (!/^[a-f0-9]{32}$/.test(item.id) || seen.has(item.id)) return;
                seen.add(item.id);
                const figure = document.createElement('figure');
                figure.className = 'gallery-item';
                const link = document.createElement('a');
                link.className = 'gallery-link';
                // Never accept arbitrary URLs from API metadata.
                link.href = '/api/gallery/media/' + item.id + '/image';
                link.dataset.caption = item.caption + (item.credit ? ' — ' + item.credit : '');
                const img = document.createElement('img');
                img.src = '/api/gallery/media/' + item.id + '/thumb';
                img.alt = item.caption || 'ภาพจากดุสิตจินตนา';
                img.loading = 'lazy';
                img.decoding = 'async';
                const label = document.createElement('figcaption');
                label.textContent = link.dataset.caption;
                link.append(img);
                figure.append(link, label);
                gallery.append(figure);
            });
            offset = data.next_offset;
            more.hidden = offset === null;
            more.textContent = 'ดูภาพเพิ่มเติม';
            message.textContent = '';
        } catch {
            message.textContent = 'โหลดภาพใหม่ไม่ได้ชั่วคราว ภาพเดิมยังเปิดดูได้';
            more.hidden = false;
            more.textContent = 'ลองโหลดอีกครั้ง';
        } finally {
            more.disabled = false;
        }
    }
    more.addEventListener('click', load);
    load();
});
