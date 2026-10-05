document.addEventListener('DOMContentLoaded', () => {
    const $ = id => document.getElementById(id);
    const notice = $('notice'), login = $('login'), logout = $('logout');
    const workspace = $('workspace'), pendingList = $('pending-list');
    const refresh = $('refresh'), typeFilter = $('type-filter'), search = $('search');
    let csrf = '', items = [], loading = false, deciding = false, dataReady = false;

    function formatDate(value) {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('th-TH', {
            dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok'
        }).format(date);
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

    function render() {
        pendingList.replaceChildren();
        if (!dataReady) return;
        const query = search.value.toLowerCase().trim();
        const selected = items.filter(item =>
            (!typeFilter.value || item.type === typeFilter.value) &&
            (!query || [item.id, item.minecraft_name, item.discord_name, item.discord_user_id, item.reason]
                .join(' ').toLowerCase().includes(query)));
        if (!selected.length) {
            const empty = document.createElement('p');
            empty.textContent = items.length ? 'ไม่พบคำขอที่ตรงเงื่อนไข' : 'ไม่มีคำขอที่รออนุมัติ';
            pendingList.append(empty);
        }
        for (const item of selected) {
            const card = document.createElement('article');
            card.className = 'gallery-editor';
            const heading = document.createElement('h3');
            heading.textContent = `${item.type === 'whitelist' ? 'Whitelist' : 'Builder'} #${item.id} — ${item.minecraft_name}`;
            const meta = document.createElement('p');
            meta.textContent = `${item.status} · ${item.discord_name} (${item.discord_user_id}) · ${formatDate(item.created_at)}`;
            card.append(heading, meta);
            if (item.reason) {
                const reason = document.createElement('p');
                reason.textContent = 'เหตุผล: ' + item.reason;
                card.append(reason);
            }
            if (item.answers) {
                for (const [question, answer] of Object.entries(item.answers)) {
                    const line = document.createElement('p');
                    line.textContent = `${question}: ${answer}`;
                    card.append(line);
                }
            }
            const note = document.createElement('input');
            note.type = 'text';
            note.maxLength = 1000;
            note.placeholder = 'เหตุผล / บันทึก (ไม่บังคับ)';
            note.setAttribute('aria-label', `บันทึกสำหรับ ${item.type} #${item.id}`);
            const actions = document.createElement('div');
            actions.className = 'gallery-actions';
            for (const [action, label, style] of [
                ['approve', 'อนุมัติ', 'btn-primary'], ['reject', 'ปฏิเสธ', 'btn-secondary']
            ]) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'btn ' + style;
                button.textContent = label;
                button.disabled = deciding;
                button.addEventListener('click', () => decide(item, action, note.value));
                actions.append(button);
            }
            card.append(note, actions);
            pendingList.append(card);
        }
    }

    async function loadPending() {
        if (loading) return false;
        loading = true;
        dataReady = false;
        refresh.disabled = true;
        pendingList.setAttribute('aria-busy', 'true');
        notice.textContent = 'กำลังโหลดคำขอ…';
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
            notice.textContent = `รออนุมัติ ${items.length} คำขอ`;
            return true;
        } catch (error) {
            // Do not turn a failed request into an empty list or enable stale decisions.
            items = [];
            pendingList.replaceChildren();
            notice.textContent = error.message + ' · กดรีเฟรชเพื่อลองใหม่';
            if (error.status === 401) {
                workspace.hidden = true;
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
        if (deciding || loading || !confirm(`${action === 'approve' ? 'อนุมัติ' : 'ปฏิเสธ'} ${item.minecraft_name} ใช่หรือไม่?`)) return;
        deciding = true;
        refresh.disabled = true;
        pendingList.querySelectorAll('button').forEach(button => { button.disabled = true; });
        let message;
        try {
            const result = await api(`/api/control/${item.type}/${item.id}/${action}`, {
                method: 'POST', body: JSON.stringify({ note })
            });
            message = action === 'approve' ? 'อนุมัติแล้ว' : 'ปฏิเสธแล้ว';
            if (result.reconciliation_required || result.role_sync_ok === false) {
                message += ' · ต้องตรวจสอบผลต่อ: ' + (result.role_detail || 'การให้สิทธิ์ยังไม่ครบ');
            }
            if (result.warnings?.length) message += ' · ' + result.warnings.join(' · ');
        } catch (error) {
            message = error.message;
        } finally {
            deciding = false;
        }
        const refreshed = await loadPending();
        notice.textContent = message + (refreshed ? '' : ' · โหลดสถานะล่าสุดไม่สำเร็จ กรุณารีเฟรช');
    }

    refresh.addEventListener('click', loadPending);
    typeFilter.addEventListener('change', render);
    search.addEventListener('input', render);

    api('/api/control/session').then(session => {
        csrf = session.csrf;
        workspace.hidden = false;
        logout.hidden = false;
        login.hidden = true;
        return loadPending();
    }).catch(error => {
        notice.textContent = error.message;
        login.hidden = error.status !== 401;
    });

    logout.addEventListener('click', async () => {
        try {
            await api('/api/gallery/logout', { method: 'POST', body: '{}' });
            items = [];
            pendingList.replaceChildren();
            workspace.hidden = true;
            logout.hidden = true;
            login.hidden = false;
            notice.textContent = 'ออกจากระบบแล้ว';
        } catch (error) {
            notice.textContent = error.message;
        }
    });
});
