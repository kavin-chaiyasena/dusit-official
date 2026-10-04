document.addEventListener('DOMContentLoaded', () => {
    const $ = id => document.getElementById(id);
    const notice = $('notice');
    const login = $('login');
    const logout = $('logout');
    const workspace = $('workspace');
    const pendingList = $('pending-list');
    const refreshBtn = $('refresh');
    const typeFilter = $('type-filter');
    const searchInput = $('search') || (()=>{const i=document.createElement('input');i.id='search';i.placeholder='ค้นหา (ชื่อ MC/Discord/ID/เหตุผล)';i.style.minWidth='240px';return i;})();
    const filterWrap = document.querySelector('.feed-filters'); if (filterWrap && !filterWrap.contains(searchInput)) { filterWrap.appendChild(searchInput); }

    let csrf = '';
    let pendingItems = [];

    function formatDate(s) {
        if (!s) return '';
        try {
            const d = new Date(s);
            return new Intl.DateTimeFormat('th-TH', {
                dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok'
            }).format(d);
        } catch (e) { return s; }
    }

    async function api(path, options = {}) {
        const headers = { ...(options.headers || {}) };
        if (options.method && options.method !== 'GET') {
            headers['X-CSRF-Token'] = csrf;
        }
        const res = await fetch('/api/gallery' + path, {
            ...options, headers, credentials: 'same-origin', cache: 'no-store',
            signal: AbortSignal.timeout(60000)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'API error');
        return data;
    }

    async function controlApi(path, options = {}) {
        const headers = { ...(options.headers || {}) };
        if (options.method && options.method !== 'GET') {
            headers['Content-Type'] = 'application/json';
        }
        const res = await fetch('/api/control' + path, {
            ...options, headers, credentials: 'same-origin', cache: 'no-store',
            signal: AbortSignal.timeout(60000)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Control API error');
        return data;
    }

    function statusBadge(st) {
        const span = document.createElement('span');
        span.className = 'badge';
        const map = { PENDING:'warn', APPROVED:'success', REJECTED:'danger', CANCELLED:'neutral' };
        span.dataset.type = map[st] || 'neutral';
        span.textContent = st;
        return span;
    }

    function copyText(t) {
        try { navigator.clipboard.writeText(t); window.dusitToast && window.dusitToast('คัดลอกแล้ว'); } catch(e){}
    }

    function render() {
        pendingList.replaceChildren();
        const q = (searchInput.value || '').toLowerCase().trim();
        const filtered = pendingItems.filter(it => {
            if (typeFilter.value && it.type !== typeFilter.value) return false;
            if (!q) return true;
            return [it.minecraft_name, it.discord_name, String(it.discord_user_id), it.reason||''].join(' ').toLowerCase().includes(q);
        });
        if (filtered.length === 0) {
            const p = document.createElement('p');
            p.textContent = 'ไม่พบคำขอที่ตรงเงื่อนไข';
            pendingList.append(p);
            return;
        }
        filtered.forEach(it => {
            const card = document.createElement('article');
            card.className = 'gallery-editor reveal';
            card.dataset.animate = 'fade-up';
            const h = document.createElement('h3');
            h.textContent = it.type === 'whitelist' ? `Whitelist #${it.id} — ${it.minecraft_name}` : `Builder #${it.id} — ${it.minecraft_name}`;
            card.append(h);
            const meta = document.createElement('p');
            meta.append(statusBadge(it.status), document.createTextNode(' · '), document.createTextNode(`${it.discord_name} (${it.discord_user_id}) · ${formatDate(it.created_at)}`));
            card.append(meta);
            if (it.type === 'whitelist' && it.reason) {
                const r = document.createElement('p');
                r.textContent = 'เหตุผล: ' + it.reason;
                card.append(r);
            }
            if (it.type === 'builder' && it.answers) {
                const pre = document.createElement('pre');
                pre.textContent = JSON.stringify(it.answers, null, 2);
                card.append(pre);
            }
            const actions = document.createElement('div');
            actions.className = 'gallery-actions';
            const approve = document.createElement('button');
            approve.className = 'btn btn-primary';
            approve.textContent = 'อนุมัติ';
            const reject = document.createElement('button');
            reject.className = 'btn btn-secondary';
            reject.textContent = 'ปฏิเสธ';
            const copy = document.createElement('button');
            copy.className = 'btn btn-tertiary';
            copy.textContent = 'คัดลอกข้อมูล';
            copy.type = 'button';
            copy.onclick = () => copyText(JSON.stringify(it));
            const note = document.createElement('input');
            note.type = 'text';
            note.placeholder = 'เหตุผล/บันทึก (ไม่บังคับ)';
            note.style.marginLeft = '8px';
            note.style.flex = '1';
            note.style.minWidth = '160px';
            actions.append(approve, reject, copy, note);
            const decided = it.status !== 'PENDING';
            approve.disabled = decided; reject.disabled = decided;
            approve.addEventListener('click', async () => {
                const ok = await (window.dusitConfirm ? window.dusitConfirm('อนุมัติคำขอ', `อนุมัติ ${it.minecraft_name} (${it.type}) ใช่หรือไม่?`) : Promise.resolve(confirm('อนุมัติ?')));
                if (!ok) return;
                approve.disabled = true; reject.disabled = true;
                try {
                    await controlApi(`/${it.type}/${it.id}/approve`, { method: 'POST', body: JSON.stringify({ note: note.value }) });
                    await loadPending();
                    window.dusitToast && window.dusitToast('อนุมัติเรียบร้อย', {type:'success'});
                } catch (e) {
                    notice.textContent = e.message; window.dusitToast && window.dusitToast(e.message, {type:'danger'});
                    if (!decided) { approve.disabled=false; reject.disabled=false; }
                }
            });
            reject.addEventListener('click', async () => {
                const ok = await (window.dusitConfirm ? window.dusitConfirm('ปฏิเสธคำขอ', `ปฏิเสธ ${it.minecraft_name} (${it.type}) ใช่หรือไม่?`) : Promise.resolve(confirm('ปฏิเสธ?')));
                if (!ok) return;
                approve.disabled = true; reject.disabled = true;
                try {
                    await controlApi(`/${it.type}/${it.id}/reject`, { method: 'POST', body: JSON.stringify({ note: note.value }) });
                    await loadPending();
                    window.dusitToast && window.dusitToast('ปฏิเสธเรียบร้อย', {type:'warn'});
                } catch (e) {
                    notice.textContent = e.message; window.dusitToast && window.dusitToast(e.message, {type:'danger'});
                    if (!decided) { approve.disabled=false; reject.disabled=false; }
                }
            });
            card.append(actions);
            pendingList.append(card);
        });
    }

    async function loadPending() {
        try {
            const [wl, bl] = await Promise.all([
                controlApi('/requests/whitelist'),
                controlApi('/requests/builder')
            ]);
            pendingItems = [...(wl.items || []), ...(bl.items || [])];
            render();
            notice.textContent = '';
        } catch (e) {
            notice.textContent = e.message;
            if (window.dusitToast) window.dusitToast(e.message, {type:'danger'});
        }
    }

    refreshBtn.addEventListener('click', loadPending);
    typeFilter.addEventListener('change', render); if (searchInput.addEventListener) searchInput.addEventListener('input', render);

    api('/session').then(s => {
        csrf = s.csrf;
        workspace.hidden = false;
        logout.hidden = false;
        login.hidden = true;
        loadPending();
    }).catch(() => {
        notice.textContent = 'กรุณาเข้าสู่ระบบ';
        login.hidden = false;
    });

    logout.addEventListener('click', async () => {
        try { await api('/logout', { method: 'POST' }); } catch (e) {}
        workspace.hidden = true; logout.hidden = true; login.hidden = false;
    });
});
