/* Approved publications. No HTML injection or persistent feed cache. */
document.addEventListener('DOMContentLoaded', () => {
    const home = document.getElementById('news-container');
    const newsRoot = document.getElementById('publication-content');
    const eventRoot = document.getElementById('changelog-content');
    const sync = document.getElementById('publication-sync');
    const filter = document.getElementById('event-filter');
    const search = document.getElementById('event-search');
    const publicationId = new URLSearchParams(location.search).get('id');
    let current = null, signature = '', loading = false;

    function node(tag, text, className) {
        const el = document.createElement(tag);
        if (text !== undefined) el.textContent = text;
        if (className) el.className = className;
        return el;
    }
    function link(text, href) {
        const el = node('a', text);
        try {
            const url = new URL(href, location.origin);
            if (url.protocol !== 'https:' && !(url.origin === location.origin && url.protocol === 'http:')) return node('span', text);
            if (url.username || url.password) return node('span', text);
            el.href = url.href;
            if (url.origin !== location.origin) { el.target = '_blank'; el.rel = 'noopener noreferrer'; }
        } catch { return node('span', text); }
        return el;
    }
    function date(value, time = false) {
        if (!value) return '';
        const parsed = new Date(value.length === 10 ? value + 'T12:00:00+07:00' : value);
        return Number.isNaN(parsed.valueOf()) ? '' : new Intl.DateTimeFormat('th-TH', {
            dateStyle: 'long', ...(time ? { timeStyle: 'short' } : {}), timeZone: 'Asia/Bangkok'
        }).format(parsed);
    }
    function inline(parent, text) {
        const pattern = /(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60|\[[^\]\n]+\]\(https:\/\/[^\s)]+\)|https:\/\/[^\s<>]+|<@!?\d+>|<@&\d+>|<#\d+>)/g;
        let last = 0;
        for (const match of text.matchAll(pattern)) {
            parent.append(document.createTextNode(text.slice(last, match.index)));
            const token = match[0];
            if (token.startsWith('**')) parent.append(node('strong', token.slice(2, -2)));
            else if (token.charCodeAt(0) === 96) parent.append(node('code', token.slice(1, -1)));
            else if (token.startsWith('[')) {
                const split = token.indexOf('](');
                parent.append(link(token.slice(1, split), token.slice(split + 2, -1)));
            } else if (token.startsWith('https://')) parent.append(link(token, token));
            else parent.append(document.createTextNode(token.startsWith('<#') ? '#ช่องใน Discord' : '@สมาชิกใน Discord'));
            last = match.index + token.length;
        }
        parent.append(document.createTextNode(text.slice(last)));
    }
    function markdown(content) {
        const body = node('div', undefined, 'publication-body');
        let paragraph = [], code = null, fence = '';
        const flush = () => {
            if (paragraph.length) { const p = node('p'); inline(p, paragraph.join('\n')); body.append(p); paragraph = []; }
        };
        for (const line of content.split('\n')) {
            const marker = line.trim().match(/^(\x60{3,}|~{3,})/);
            if (marker && (!code || marker[1].startsWith(fence))) {
                flush();
                if (code) { body.append(node('pre', code.join('\n'))); code = null; }
                else { code = []; fence = marker[1]; }
                continue;
            }
            if (code) { code.push(line); continue; }
            if (!line.trim()) { flush(); continue; }
            if (/^>\s?/.test(line)) {
                flush(); const quote = node('blockquote'); inline(quote, line.replace(/^>\s?/, '')); body.append(quote);
            } else paragraph.push(line);
        }
        flush(); if (code) body.append(node('pre', code.join('\n')));
        return body;
    }
    function notice(article) {
        const messages = {
            changed: 'ต้นฉบับใน Discord มีการแก้ไข ขณะนี้แสดงฉบับที่ผู้ดูแลอนุมัติล่าสุด',
            unavailable: 'ขณะนี้ตรวจต้นทาง Discord ไม่ได้ เนื้อหาด้านล่างเป็นฉบับที่อนุมัติไว้',
            retained: 'ผู้ดูแลเก็บประกาศนี้เป็นฉบับอิสระ การแก้หรือลบใน Discord จะไม่เปลี่ยนฉบับนี้'
        };
        return messages[article.source_state] ? node('p', messages[article.source_state], 'publication-notice') : null;
    }
    function card(article) {
        const el = node('article', undefined, 'publication-card'); el.lang = 'th';
        el.append(node('p', (article.date_kind === 'issued' ? 'วันที่ประกาศ · ' : 'โพสต์ใน Discord · ') + date(article.date), 'publication-meta'));
        el.append(node('h3', article.title));
        if (article.issuer) el.append(node('p', article.issuer, 'publication-meta'));
        el.append(node('p', article.summary || (article.media.length ? 'อ่านประกาศฉบับเต็มและเอกสารแนบ' : 'อ่านประกาศฉบับเต็ม')));
        const warning = notice(article); if (warning) el.append(warning);
        el.append(link('อ่านประกาศ →', 'news.html?id=' + encodeURIComponent(article.id)));
        return el;
    }
    function media(article, block) {
        const wrapper = node('div', undefined, 'publication-media');
        for (const id of block.media_ids) {
            const item = article.media.find(m => m.id === id);
            if (!item) continue;
            const expected = '/api/public/media/' + article.id + '/' + item.id;
            if (item.url !== expected) continue;
            const label = item.filename + ' · ' + (item.size / 1024 / 1024).toFixed(2) + ' MB';
            if (['image/png', 'image/jpeg'].includes(item.mime)) {
                const figure = node('figure'), img = node('img');
                img.src = expected; img.alt = item.filename; img.loading = 'lazy';
                figure.append(img, node('figcaption'));
                figure.lastChild.append(link('เปิดภาพ: ' + label, expected)); wrapper.append(figure);
            } else if (item.mime === 'application/pdf') {
                const download = link('ดาวน์โหลด PDF: ' + label, expected);
                download.className = 'media-download'; wrapper.append(download);
            }
        }
        return wrapper;
    }
    function blockNode(article, block, supplement = false) {
        const part = node('div', undefined, supplement ? 'publication-supplement' : 'publication-block');
        part.id = 'part-' + block.id;
        if (supplement || block.heading) part.append(node('h2', block.heading || 'คำชี้แจงเพิ่มเติม'));
        part.append(markdown(block.content), media(article, block), link('ดูข้อความต้นทางใน Discord ↗', block.source_url));
        return part;
    }
    function renderNews() {
        if (home) {
            home.replaceChildren(); home.className = 'publication-grid';
            current.news.slice(0, 3).forEach(a => home.append(card(a)));
            if (!current.news.length) home.append(node('p', 'ยังไม่มีประกาศที่เผยแพร่บนเว็บไซต์', 'publication-card'));
        }
        if (!newsRoot) return;
        newsRoot.replaceChildren();
        if (!publicationId) {
            newsRoot.className = 'publication-grid';
            current.news.forEach(a => newsRoot.append(card(a)));
            if (!current.news.length) newsRoot.append(node('p', 'ยังไม่มีประกาศที่เผยแพร่บนเว็บไซต์', 'publication-card'));
            return;
        }
        newsRoot.className = 'publication-detail';
        newsRoot.append(link('← ประกาศทั้งหมด', 'news.html'));
        const article = current.news.find(a => a.id === publicationId);
        if (!article) {
            newsRoot.append(node('h1', 'ประกาศนี้ไม่พร้อมแสดง'), node('p', 'อาจถูกพัก ถอน หรือยังไม่ได้เผยแพร่')); return;
        }
        document.title = article.title + ' | Dusitchintana';
        newsRoot.append(node('h1', article.title));
        if (article.issuer) newsRoot.append(node('p', article.issuer));
        const meta = node('div', undefined, 'publication-meta');
        if (article.issued_on) meta.append(node('span', 'วันที่ประกาศ: ' + date(article.issued_on)));
        meta.append(node('span', 'โพสต์: ' + date(article.posted_at, true)), node('span', 'เผยแพร่บนเว็บ: ' + date(article.published_at, true)));
        if (article.revision > 1) meta.append(node('span', 'แก้ไขบนเว็บ: ' + date(article.revised_at, true) + ' · ฉบับที่ ' + article.revision));
        newsRoot.append(meta);
        const warning = notice(article); if (warning) newsRoot.append(warning);
        for (const block of article.blocks.filter(b => b.kind === 'main')) {
            const part = blockNode(article, block);
            for (const extra of article.blocks.filter(b => b.kind === 'supplement' && b.parent === block.id)) part.append(blockNode(article, extra, true));
            newsRoot.append(part);
        }
    }
    function renderEvents() {
        if (!eventRoot || !current) return;
        eventRoot.replaceChildren();
        const query = search.value.trim().toLocaleLowerCase();
        const events = current.changelog.filter(e => e.type.startsWith(filter.value) &&
            [e.title, e.summary, ...e.components].join(' ').toLocaleLowerCase().includes(query));
        for (const event of events) {
            const row = node('article', undefined, 'event-row');
            row.append(node('p', date(event.occurred_at, true), 'publication-meta'));
            const text = node('div'), isSource = event.type.startsWith('source.');
            const style = isSource ? 'source' : event.status === 'verified' ? 'verified' : event.status === 'failed' ? 'failed' : '';
            text.append(node('span', isSource ? 'Source update' : event.type, 'event-tag ' + style), node('h2', event.title));
            if (event.summary && event.summary !== event.title) text.append(node('p', event.summary));
            event.components.forEach(c => text.append(node('span', c, 'event-tag')));
            const evidence = { github: 'GitHub · ยังไม่ยืนยัน deployment', deployment_checks: 'ผลตรวจจากขั้นตอน deploy',
                runtime_check: 'ผลตรวจของระบบ', operator_attestation: 'ผู้ดูแลรายงาน' };
            text.append(node('p', evidence[event.evidence] || 'แหล่งยืนยันยังไม่ระบุ', 'publication-meta'));
            if (event.commit) text.append(node('code', event.commit.slice(0, 12)));
            if (event.repository) text.append(node('p', event.repository, 'publication-meta'));
            row.append(text); eventRoot.append(row);
        }
        if (!events.length) eventRoot.append(node('p', current.changelog.length ? 'ไม่พบรายการตามตัวกรอง' : 'ยังไม่มีเหตุการณ์ที่เผยแพร่ในประวัตินี้'));
    }
    async function refresh() {
        if (loading) return; loading = true;
        try {
            let catalog;
            for (const url of ['/api/public/catalog', '/data/publications.json']) {
                try {
                    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
                    if (!response.ok) throw new Error('Feed unavailable');
                    const value = await response.json();
                    if (value.schema_version !== 1 || !Array.isArray(value.news) || !Array.isArray(value.changelog)) throw new Error('Invalid feed');
                    catalog = value; break;
                } catch { /* Runtime fallback is the same approved catalog. */ }
            }
            if (!catalog) throw new Error('No approved feed available');
            current = catalog;
            const next = JSON.stringify([catalog.news, catalog.changelog]);
            if (next !== signature) { renderNews(); renderEvents(); signature = next; }
            if (sync) sync.textContent = catalog.source_checked_at
                ? 'ตรวจต้นทางล่าสุด: ' + date(catalog.source_checked_at, true) + (catalog.sync_state === 'unavailable' ? ' · บางรายการยังตรวจไม่ได้' : '')
                : 'แสดงเฉพาะรายการที่เลือกเผยแพร่ ยังไม่มีเวลาตรวจต้นทาง';
        } catch {
            current = null; signature = '';
            for (const root of [home, newsRoot, eventRoot]) if (root) root.replaceChildren(node('p', 'ขณะนี้โหลดข้อมูลที่เผยแพร่ไม่ได้ กรุณาลองใหม่ภายหลัง', 'publication-notice'));
        } finally { loading = false; }
    }
    if (filter) filter.addEventListener('change', renderEvents);
    if (search) search.addEventListener('input', renderEvents);
    refresh(); setInterval(refresh, 60000);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
});
