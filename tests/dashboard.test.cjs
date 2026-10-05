const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const root = path.resolve(__dirname, '..');
const tick = () => new Promise(resolve => setImmediate(resolve));
const item = { type: 'whitelist', id: 29, status: 'PENDING', minecraft_name: '<script>Player</script>',
    discord_user_id: '234567890123456789', discord_name: 'Applicant', reason: 'Build', created_at: '2026-10-05T00:00:00Z' };
const reply = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });

async function page(fetch) {
    const dom = new JSDOM(fs.readFileSync(path.join(root, 'admin.html'), 'utf8'), {
        url: 'https://control.example/admin.html', runScripts: 'outside-only'
    });
    dom.window.fetch = fetch;
    dom.window.confirm = () => true;
    dom.window.AbortSignal.timeout = () => undefined;
    await tick();
    dom.window.eval(fs.readFileSync(path.join(root, 'js/dashboard.js'), 'utf8'));
    dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await tick(); await tick();
    return dom;
}

test('API outage never becomes an empty pending list', async () => {
    const dom = await page(async url => url.endsWith('/session') ?
        reply({ csrf: 'csrf' }) : reply({ error: 'Bot unavailable' }, 503));
    const doc = dom.window.document;
    assert.match(doc.querySelector('#notice').textContent, /Bot unavailable/);
    assert.equal(doc.querySelector('#pending-list').textContent, '');
    assert.equal(doc.querySelector('#refresh').disabled, false);
    dom.window.close();
});

test('login targets approval flow; unauthenticated workspace is hidden', async () => {
    const dom = await page(async () => reply({ error: 'Sign in' }, 401));
    const doc = dom.window.document;
    assert.equal(doc.querySelector('#workspace').hidden, true);
    assert.equal(doc.querySelector('#login').hidden, false);
    assert.match(doc.querySelector('#login').href, /next=admin/);
    dom.window.close();
});

test('decision binds CSRF and waits for confirmed success; errors never claim approval', async () => {
    let request;
    const dom = await page(async (url, options) => {
        if (url.endsWith('/session')) return reply({ csrf: 'session-csrf' });
        if (options.method === 'POST') {
            request = { url, options };
            return reply({ success: false, code: 'RECONCILIATION_REQUIRED', detail: 'Minecraft outcome uncertain' }, 409);
        }
        return reply({ items: url.endsWith('/whitelist') ? [item] : [] });
    });
    const doc = dom.window.document;
    assert.equal(doc.querySelectorAll('#pending-list script').length, 0);
    assert.match(doc.querySelector('#pending-list h3').textContent, /<script>Player/);
    doc.querySelector('#pending-list button').click();
    await tick(); await tick();
    assert.equal(request.url, '/api/control/whitelist/29/approve');
    assert.equal(request.options.headers['X-CSRF-Token'], 'session-csrf');
    assert.deepEqual(JSON.parse(request.options.body), { note: '' });
    assert.match(doc.querySelector('#notice').textContent, /Minecraft outcome uncertain/);
    assert.doesNotMatch(doc.querySelector('#notice').textContent, /อนุมัติแล้ว/);
    dom.window.close();
});

test('role reconciliation warning survives refresh; no hidden dynamic cards', async () => {
    let decided = false;
    const dom = await page(async (url, options) => {
        if (url.endsWith('/session')) return reply({ csrf: 'csrf' });
        if (options.method === 'POST') {
            decided = true;
            return reply({ success: true, role_sync_ok: false, reconciliation_required: true,
                role_detail: 'Missing Discord permissions' });
        }
        return reply({ items: !decided && url.endsWith('/whitelist') ? [item] : [] });
    });
    const doc = dom.window.document;
    assert.equal(doc.querySelector('#pending-list article').classList.contains('reveal'), false);
    doc.querySelector('#pending-list button').click();
    await tick(); await tick();
    assert.match(doc.querySelector('#notice').textContent, /Missing Discord permissions/);
    assert.equal(doc.querySelectorAll('#pending-list article').length, 0);
    dom.window.close();
});

test('a refresh outage clears stale actionable cards', async () => {
    let offline = false;
    const dom = await page(async url => {
        if (url.endsWith('/session')) return reply({ csrf: 'csrf' });
        if (offline) throw new Error('Network failed');
        return reply({ items: url.endsWith('/whitelist') ? [item] : [] });
    });
    const doc = dom.window.document;
    offline = true;
    doc.querySelector('#refresh').click();
    await tick(); await tick();
    assert.equal(doc.querySelectorAll('#pending-list button').length, 0);
    doc.querySelector('#type-filter').value = 'whitelist';
    doc.querySelector('#type-filter').dispatchEvent(new dom.window.Event('change'));
    assert.equal(doc.querySelector('#pending-list').textContent, '');
    assert.match(doc.querySelector('#notice').textContent, /Network failed/);
    dom.window.close();
});
