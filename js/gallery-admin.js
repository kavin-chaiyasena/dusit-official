document.addEventListener('DOMContentLoaded', () => {
    const $ = id => document.getElementById(id);
    const notice = $('gallery-notice');
    const owned = $('gallery-owned');
    const login = $('gallery-login');
    let csrf = '';
    let retryAt = 0;
    let offset = 0;
    let pending = [];
    const cards = new Map();
    async function api(path, options = {}) {
        if (path !== '/logout' && Date.now() < retryAt) {
            throw new Error('กรุณารอ ' + Math.ceil((retryAt - Date.now()) / 1000) + ' วินาทีแล้วลองใหม่');
        }
        const headers = { ...(options.headers || {}) };
        if (options.method && options.method !== 'GET') headers['X-CSRF-Token'] = csrf;
        const reply = await fetch('/api/gallery' + path, {
            ...options, headers, credentials: 'same-origin', cache: 'no-store',
            signal: AbortSignal.timeout(60000)
        });
        const data = await reply.json().catch(() => ({}));
        if (!reply.ok) {
            if (reply.status === 429) {
                const seconds = Number(reply.headers?.get('Retry-After') || 60);
                retryAt = Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 60) * 1000;
            }
            if ([401, 403].includes(reply.status)) login.hidden = false;
            throw new Error(data.error || 'ติดต่อ Gallery ไม่สำเร็จ กรุณาลองใหม่');
        }
        return data;
    }
    function node(tag, text, className) {
        const element = document.createElement(tag);
        if (text) element.textContent = text;
        if (className) element.className = className;
        return element;
    }
    function render(item, prepend = false) {
        const card = node('article', '', 'gallery-editor');
        const link = node('a');
        link.href = '/api/gallery/media/' + item.id + '/image';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.setAttribute('aria-label', 'เปิดภาพที่บีบอัดแล้วขนาดเต็ม');
        const image = node('img');
        image.src = '/api/gallery/media/' + item.id + '/thumb';
        image.alt = item.caption || 'ภาพตัวอย่างที่บีบอัดแล้ว';
        image.loading = 'lazy';
        link.append(image);
        const states = { draft: 'ฉบับร่าง', published: 'เผยแพร่แล้ว', unpublished: 'ถอนเผยแพร่แล้ว' };
        const summary = node('p', states[item.status] + ' · ' + item.width + ' × ' + item.height + ' px · รวม ' + Math.ceil((item.size + item.thumb_size) / 1024) + ' KB');
        const captionLabel = node('label', 'คำอธิบายภาพ');
        const caption = node('textarea');
        caption.maxLength = 1000;
        caption.value = item.caption;
        caption.id = 'caption-' + item.id;
        captionLabel.htmlFor = caption.id;
        const creditLabel = node('label', 'เครดิตผู้ถ่าย / ผู้สร้าง (ไม่บังคับ)');
        const credit = node('input');
        credit.maxLength = 200;
        credit.value = item.credit;
        credit.id = 'credit-' + item.id;
        creditLabel.htmlFor = credit.id;
        const status = node('p');
        status.setAttribute('role', 'status');
        const actions = node('div', '', 'gallery-actions');
        async function change(nextStatus, remove = false) {
            if (remove && !window.confirm('ลบภาพนี้ถาวรจาก Gallery? ไม่สามารถกู้ผ่านหน้านี้ได้')) return;
            const buttons = actions.querySelectorAll('button');
            buttons.forEach(button => { button.disabled = true; });
            status.textContent = 'กำลังบันทึก…';
            try {
                const result = await api('/images/' + item.id, remove ? { method: 'DELETE' } : {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ caption: caption.value, credit: credit.value, status: nextStatus })
                });
                if (remove) { card.remove(); cards.delete(item.id); }
                else render(result);
                notice.textContent = remove ? 'ลบภาพแล้ว' : 'บันทึกเรียบร้อย';
            } catch (error) {
                status.textContent = error.message;
            } finally {
                buttons.forEach(button => { button.disabled = false; });
            }
        }
        function button(label, action) {
            const control = node('button', label, 'btn btn-secondary');
            control.type = 'button';
            control.addEventListener('click', action);
            actions.append(control);
        }
        button('บันทึกคำบรรยาย', () => change(item.status));
        button(item.status === 'published' ? 'ถอนเผยแพร่' : 'เผยแพร่ภาพ', () => change(item.status === 'published' ? 'unpublished' : 'published'));
        if (item.status !== 'published') button('ลบภาพ', () => change(item.status, true));
        card.append(link, summary, captionLabel, caption, creditLabel, credit, actions, status);
        if (cards.has(item.id)) cards.get(item.id).replaceWith(card);
        else if (prepend) owned.prepend(card);
        else owned.append(card);
        cards.set(item.id, card);
    }
    async function loadMine() {
        const more = $('gallery-owned-more');
        more.disabled = true;
        try {
            const data = await api('/mine?offset=' + offset);
            // Do not replace cards already edited in this page when pagination overlaps.
            data.items.forEach(item => { if (!cards.has(item.id)) render(item); });
            offset = data.next_offset;
            more.hidden = offset === null;
            notice.textContent = cards.size ? '' : 'ยังไม่มีภาพของคุณ เริ่มเพิ่มภาพได้เลย';
        } catch (error) { notice.textContent = error.message; }
        finally { more.disabled = false; }
    }
    $('gallery-owned-more').addEventListener('click', loadMine);
    $('gallery-files').addEventListener('change', event => {
        pending = [...event.target.files].map(file => ({ file, key: crypto.randomUUID().replaceAll('-', '') }));
    });
    $('gallery-upload').addEventListener('click', async () => {
        const progress = $('gallery-progress');
        if (!pending.length || pending.length > 10) { progress.textContent = 'กรุณาเลือก 1–10 ภาพ'; return; }
        $('gallery-upload').disabled = true;
        $('gallery-files').disabled = true;
        const failed = [];
        let complete = 0;
        // Sequential requests avoid simultaneous image decoders and excessive server load.
        for (const entry of pending) {
            progress.textContent = 'กำลังอัปโหลด ' + (complete + failed.length + 1) + '/' + pending.length;
            try {
                if (entry.file.size > 20 * 1024 * 1024) throw new Error('ไฟล์เกิน 20 MB');
                const item = await api('/images', { method: 'POST', headers: {
                    'Content-Type': 'application/octet-stream', 'X-Upload-ID': entry.key
                }, body: entry.file });
                render(item, true);
                complete += 1;
            } catch (error) { failed.push({ ...entry, error: error.message }); }
        }
        pending = failed;
        progress.textContent = 'สำเร็จ ' + complete + ' ภาพ' + (failed.length ? ' · กดอัปโหลดอีกครั้งเพื่อลองเฉพาะภาพที่ไม่สำเร็จ: ' + failed.map(entry => entry.file.name + ' (' + entry.error + ')').join(', ') : ' · ตรวจภาพและคำบรรยายก่อนกดเผยแพร่');
        if (!failed.length) $('gallery-files').value = '';
        $('gallery-upload').disabled = false;
        $('gallery-files').disabled = false;
    });
    $('gallery-logout').addEventListener('click', async () => {
        try {
            await api('/logout', { method: 'POST' });
            csrf = '';
            owned.replaceChildren();
            cards.clear();
            pending = [];
            $('gallery-files').value = '';
            $('gallery-workspace').hidden = true;
            $('gallery-logout').hidden = true;
            login.hidden = false;
            notice.textContent = 'ออกจากระบบแล้ว';
        } catch (error) { notice.textContent = error.message; }
    });
    api('/session').then(session => {
        csrf = session.csrf;
        $('gallery-workspace').hidden = false;
        $('gallery-logout').hidden = false;
        return loadMine();
    }).catch(error => {
        notice.textContent = error.message;
        login.hidden = false;
    });
});
