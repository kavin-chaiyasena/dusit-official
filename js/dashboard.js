document.addEventListener('DOMContentLoaded', () => {
    const $ = id => document.getElementById(id);
    const notice = $('notice'), login = $('login'), logout = $('logout');
    const workspace = $('workspace'), pendingList = $('pending-list');
    const refresh = $('refresh'), typeFilter = $('type-filter'), search = $('search');
    const sort = $('sort'), autoRefresh = $('auto-refresh');
    const tabs = Array.from(document.querySelectorAll('.mc-tab'));
    let csrf = '', items = [], loading = false, deciding = false, dataReady = false;
    let lastSync = null, autoTimer = null;

    const AUTO_REFRESH_MS = 30000;

    function formatDate(value) {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('th-TH', {
            dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok'
        }).format(date);
    }

    function formatAge(value) {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return '—';
        const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
        if (minutes < 60) return `${minutes} นาที`;
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return `${hours} ชม.`;
        return `${Math.floor(hours / 24)} วัน`;
    }

    function setNotice(message, type) {
        notice.textContent = message;
        notice.classList.toggle('is-error', type === 'error');
        notice.classList.toggle('is-success', type === 'success');
    }

    function setConn(state) {
        const chip = $('conn-status'), label = $('conn-label');
        if (!chip || !label) return;
        chip.classList.toggle('is-offline', state === 'offline');
        label.textContent = state === 'online' ? 'เชื่อมต่อแล้ว'
            : state === 'offline' ? 'ออฟไลน์' : 'กำลังเชื่อมต่อ…';
    }

    function updateLastSync() {
        const el = $('last-sync');
        if (!el) return;
        el.textContent = lastSync ? 'ซิงก์ ' + new Intl.DateTimeFormat('th-TH', {
            timeStyle: 'short', timeZone: 'Asia/Bangkok'
        }).format(lastSync) : 'ยังไม่ซิงก์';
    }

    function toast(message, type) {
        if (typeof window.dusitToast === 'function') {
            window.dusitToast(message, {
                type: type === 'error' ? 'danger' : type === 'success' ? 'success' : undefined,
                duration: 5000
            });
            return;
        }
        const el = document.createElement('div');
        el.className = 'mc-toast' + (type ? ' is-' + type : '');
        el.textContent = message;
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        document.body.appendChild(el);
        setTimeout(() => el.classList.add('is-visible'), 20);
        setTimeout(() => {
            el.classList.remove('is-visible');
            setTimeout(() => el.remove(), 260);
        }, 5000);
    }

    function confirmAction(message) {
        if (typeof window.dusitConfirm === 'function') {
            return window.dusitConfirm('ยืนยันการตัดสินใจ', message, { ok: 'ยืนยัน', cancel: 'ยกเลิก' });
        }
        return Promise.resolve(window.confirm(message));
    }

    async function api(path, options = {}) {
        const headers = { ...(options.headers || {}) };
        if (options.method === 'POST') {
            headers['Content-Type'] = 'application/json';
            headers['X-CSRF-Token'] = csrf;
        }
        const response = await fetch(path, {
            ...options, headers, credentials: 'same-origin', cache: 'no-store',
            signal: AbortSignal.timeout(60000)
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data || data.success === false) {
            const error = new Error(data?.error || data?.detail || data?.code ||
                `เชื่อมต่อ API ไม่สำเร็จ (HTTP ${response.status})`);
            error.status = response.status;
            throw error;
        }
        return data;
    }

    function updateCounts() {
        const set = (id, value) => { const el = $(id); if (el) el.textContent = value; };
        set('count-all', items.length);
        set('count-whitelist', items.filter(item => item.type === 'whitelist').length);
        set('count-builder', items.filter(item => item.type === 'builder').length);
        set('stat-total', items.length);
        set('stat-whitelist', items.filter(item => item.type === 'whitelist').length);
        set('stat-builder', items.filter(item => item.type === 'builder').length);
        const stat = $('stat-oldest');
        if (stat) {
            const oldest = items.reduce((max, item) => {
                const time = Date.parse(item.created_at);
                return Number.isFinite(time) ? Math.max(max, time) : max;
            }, 0);
            stat.textContent = oldest ? formatAge(new Date(oldest).toISOString()) : '—';
        }
    }

    function bumpStats() {
        document.querySelectorAll('.mc-stat').forEach(el => {
            el.classList.remove('is-bump');
            void el.offsetWidth;
            el.classList.add('is-bump');
        });
    }

    function syncTabs() {
        const active = typeFilter.value || '';
        tabs.forEach(tab => {
            const selected = (tab.dataset.type || '') === active;
            tab.classList.toggle('is-active', selected);
            tab.setAttribute('aria-selected', selected ? 'true' : 'false');
        });
    }

    function visibleItems() {
        const query = search.value.toLowerCase().trim();
        const filtered = items.filter(item =>
            (!typeFilter.value || item.type === typeFilter.value) &&
            (!query || [item.id, item.minecraft_name, item.discord_name, item.discord_user_id, item.reason]
                .join(' ').toLowerCase().includes(query)));
        const mode = sort?.value || 'newest';
        return filtered.sort((a, b) => {
            if (mode === 'name') {
                return String(a.minecraft_name).localeCompare(String(b.minecraft_name), 'th');
            }
            const aTime = Date.parse(a.created_at) || 0;
            const bTime = Date.parse(b.created_at) || 0;
            return mode === 'oldest' ? aTime - bTime : bTime - aTime;
        });
    }

    function emptyState(message) {
        const box = document.createElement('div');
        box.className = 'mc-empty';
        const icon = document.createElement('span');
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = '▦';
        const title = document.createElement('strong');
        title.textContent = message;
        const hint = document.createElement('span');
        hint.textContent = 'ลองเปลี่ยนตัวกรอง หรือกดรีเฟรชอีกครั้ง';
        box.append(icon, title, hint);
        return box;
    }

    function cardMeta(iconPath, text) {
        const span = document.createElement('span');
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '1.8');
        svg.setAttribute('aria-hidden', 'true');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', iconPath);
        svg.appendChild(path);
        span.append(svg, document.createTextNode(text));
        return span;
    }

    function createCard(item, index) {
        const card = document.createElement('article');
        card.className = 'gallery-editor mc-card';
        card.dataset.type = item.type || '';
        card.style.setProperty('--i', String(Math.min(index, 12)));

        const head = document.createElement('div');
        head.className = 'mc-card-head';
        const badge = document.createElement('span');
        badge.className = 'mc-badge';
        badge.textContent = item.type === 'whitelist' ? 'Whitelist' : 'Builder';
        const id = document.createElement('span');
        id.className = 'mc-id';
        id.textContent = '#' + item.id;
        head.append(badge, id);

        const body = document.createElement('div');
        body.className = 'mc-card-body';
        const heading = document.createElement('h3');
        heading.textContent = item.minecraft_name;
        const meta = document.createElement('div');
        meta.className = 'mc-card-meta';
        meta.append(
            cardMeta('M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18z', item.status || 'PENDING'),
            cardMeta('M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 11a4 4 0 100-8 4 4 0 000 8z',
                `${item.discord_name || 'ไม่ทราบชื่อ'} (${item.discord_user_id || '—'})`),
            cardMeta('M8 7V3m8 4V3M4 11h16M5 21h14a1 1 0 001-1V7a1 1 0 00-1-1H5a1 1 0 00-1 1v13a1 1 0 001 1z',
                formatDate(item.created_at))
        );
        body.append(heading, meta);

        if (item.reason) {
            const reason = document.createElement('p');
            reason.className = 'mc-card-note';
            const label = document.createElement('strong');
            label.textContent = 'เหตุผล';
            reason.append(label, document.createTextNode(item.reason));
            body.append(reason);
        }

        if (item.answers) {
            const answers = document.createElement('dl');
            answers.className = 'mc-answers';
            for (const [question, answer] of Object.entries(item.answers)) {
                const row = document.createElement('div');
                row.className = 'mc-answer';
                const dt = document.createElement('dt');
                dt.textContent = question;
                const dd = document.createElement('dd');
                dd.textContent = answer;
                row.append(dt, dd);
                answers.append(row);
            }
            body.append(answers);
        }

        const footer = document.createElement('div');
        footer.className = 'mc-card-footer';
        const note = document.createElement('input');
        note.type = 'text';
        note.maxLength = 1000;
        note.className = 'mc-note-input';
        note.placeholder = 'เหตุผล / บันทึก (ไม่บังคับ)';
        note.setAttribute('aria-label', `บันทึกสำหรับ ${item.type} #${item.id}`);

        const actions = document.createElement('div');
        actions.className = 'gallery-actions';
        for (const [action, label, style] of [
            ['approve', 'อนุมัติ', 'btn-primary'],
            ['reject', 'ปฏิเสธ', 'btn-secondary mc-btn-danger']
        ]) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn ' + style;
            button.textContent = label;
            button.disabled = deciding;
            button.addEventListener('click', () => decide(item, action, note.value));
            actions.append(button);
        }
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.className = 'btn btn-secondary mc-copy';
        copy.textContent = 'คัดลอก';
        copy.title = 'คัดลอกชื่อ Minecraft';
        copy.setAttribute('aria-label', `คัดลอกชื่อ ${item.minecraft_name}`);
        copy.disabled = deciding;
        copy.addEventListener('click', () => copyName(item.minecraft_name));
        actions.append(copy);

        footer.append(note, actions);
        card.append(head, body, footer);
        return card;
    }

    function render() {
        pendingList.replaceChildren();
        if (!dataReady) return;
        updateCounts();
        const selected = visibleItems();
        if (!selected.length) {
            pendingList.append(emptyState(items.length ? 'ไม่พบคำขอที่ตรงเงื่อนไข' : 'ไม่มีคำขอที่รออนุมัติ'));
            return;
        }
        selected.forEach((item, index) => pendingList.append(createCard(item, index)));
    }

    function resetStats() {
        ['stat-total', 'stat-whitelist', 'stat-builder'].forEach(id => {
            const el = $(id);
            if (el) el.textContent = '0';
        });
        const oldest = $('stat-oldest');
        if (oldest) oldest.textContent = '—';
        ['count-all', 'count-whitelist', 'count-builder'].forEach(id => {
            const el = $(id);
            if (el) el.textContent = '0';
        });
    }

    async function loadPending() {
        if (loading) return false;
        loading = true;
        dataReady = false;
        refresh.disabled = true;
        pendingList.setAttribute('aria-busy', 'true');
        setNotice('กำลังโหลดคำขอ…');
        pendingList.querySelectorAll('button').forEach(button => { button.disabled = true; });
        try {
            const [whitelist, builder] = await Promise.all([
                api('/api/control/requests/whitelist'), api('/api/control/requests/builder')
            ]);
            if (!Array.isArray(whitelist.items) || !Array.isArray(builder.items)) {
                throw new Error('ข้อมูลคำขอจาก API ไม่ถูกต้อง');
            }
            items = [...whitelist.items, ...builder.items];
            dataReady = true;
            render();
            updateCounts();
            bumpStats();
            setNotice(`รออนุมัติ ${items.length} คำขอ`);
            setConn('online');
            lastSync = new Date();
            updateLastSync();
            return true;
        } catch (error) {
            // Do not turn a failed request into an empty list or enable stale decisions.
            items = [];
            pendingList.replaceChildren();
            resetStats();
            setNotice(error.message + ' · กดรีเฟรชเพื่อลองใหม่', 'error');
            setConn('offline');
            if (error.status === 401) {
                workspace.hidden = true;
                logout.hidden = true;
                login.hidden = false;
            }
            return false;
        } finally {
            loading = false;
            refresh.disabled = deciding;
            pendingList.setAttribute('aria-busy', 'false');
        }
    }

    async function decide(item, action, note) {
        if (deciding || loading) return;
        const label = action === 'approve' ? 'อนุมัติ' : 'ปฏิเสธ';
        const confirmed = await confirmAction(`${label} ${item.minecraft_name} ใช่หรือไม่?`);
        if (!confirmed) return;
        deciding = true;
        refresh.disabled = true;
        pendingList.querySelectorAll('button').forEach(button => { button.disabled = true; });
        let message, type;
        try {
            const result = await api(`/api/control/${item.type}/${item.id}/${action}`, {
                method: 'POST', body: JSON.stringify({ note })
            });
            message = action === 'approve' ? 'อนุมัติแล้ว' : 'ปฏิเสธแล้ว';
            type = 'success';
            if (result.reconciliation_required || result.role_sync_ok === false) {
                message += ' · ต้องตรวจสอบผลต่อ: ' + (result.role_detail || 'การให้สิทธิ์ยังไม่ครบ');
                type = 'warn';
            }
            if (result.warnings?.length) message += ' · ' + result.warnings.join(' · ');
        } catch (error) {
            message = error.message;
            type = 'error';
        } finally {
            deciding = false;
        }
        const refreshed = await loadPending();
        setNotice(message + (refreshed ? '' : ' · โหลดสถานะล่าสุดไม่สำเร็จ กรุณารีเฟรช'), type);
        if (type === 'warn') toast(message, 'warn');
        else toast(message, type);
    }

    async function copyName(name) {
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(name);
            } else {
                const area = document.createElement('textarea');
                area.value = name;
                area.setAttribute('readonly', '');
                area.style.position = 'fixed';
                area.style.opacity = '0';
                document.body.append(area);
                area.select();
                document.execCommand('copy');
                area.remove();
            }
            setNotice(`คัดลอก ${name} แล้ว`, 'success');
            toast(`คัดลอก ${name} แล้ว`, 'success');
        } catch {
            setNotice('คัดลอกไม่สำเร็จ กรุณาคัดลอกด้วยตนเอง', 'error');
        }
    }

    function startAutoRefresh(enabled) {
        if (autoTimer) {
            clearInterval(autoTimer);
            autoTimer = null;
        }
        if (!enabled) return;
        autoTimer = setInterval(() => {
            if (!loading && document.visibilityState !== 'hidden') loadPending();
        }, AUTO_REFRESH_MS);
    }

    refresh.addEventListener('click', () => loadPending());
    typeFilter.addEventListener('change', () => { syncTabs(); render(); });
    search.addEventListener('input', render);
    sort?.addEventListener('change', render);
    tabs.forEach(tab => tab.addEventListener('click', () => {
        typeFilter.value = tab.dataset.type || '';
        syncTabs();
        render();
    }));
    autoRefresh?.addEventListener('change', () => {
        startAutoRefresh(autoRefresh.checked);
        toast(autoRefresh.checked ? 'เปิดรีเฟรชอัตโนมัติทุก 30 วินาที' : 'ปิดรีเฟรชอัตโนมัติ');
    });

    document.addEventListener('keydown', (event) => {
        if (event.target instanceof HTMLElement &&
            event.target.matches('input, textarea, select')) {
            if (event.key === 'Escape' && event.target === search) {
                search.value = '';
                render();
            }
            return;
        }
        if (event.key === '/') {
            event.preventDefault();
            search.focus();
        } else if (event.key.toLowerCase() === 'r') {
            event.preventDefault();
            loadPending();
        }
    });

    api('/api/control/session').then(session => {
        csrf = session.csrf;
        workspace.hidden = false;
        logout.hidden = false;
        login.hidden = true;
        setConn('online');
        return loadPending();
    }).catch(error => {
        setNotice(error.message, 'error');
        setConn('offline');
        workspace.hidden = true;
        logout.hidden = true;
        login.hidden = error.status !== 401;
    });

    logout.addEventListener('click', async () => {
        logout.disabled = true;
        try {
            await api('/api/gallery/logout', { method: 'POST', body: '{}' });
            items = [];
            dataReady = false;
            pendingList.replaceChildren();
            resetStats();
            workspace.hidden = true;
            logout.hidden = true;
            login.hidden = false;
            setConn('offline');
            setNotice('ออกจากระบบแล้ว', 'success');
        } catch (error) {
            setNotice(error.message, 'error');
        } finally {
            logout.disabled = false;
        }
    });
});
