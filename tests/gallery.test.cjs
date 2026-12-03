const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const root = path.resolve(__dirname, '..');
const tick = () => new Promise(resolve => setImmediate(resolve));
const staticFigures = 10; // 7 scenes + 3 original screenshots

async function page(html, script, fetch) {
    const dom = new JSDOM(fs.readFileSync(path.join(root, html), 'utf8'), {
        url: 'https://gallery.example/', runScripts: 'outside-only'
    });
    dom.window.fetch = fetch;
    dom.window.AbortSignal.timeout = () => undefined;
    dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new dom.window.Event('close')); };
    await tick();
    dom.window.eval(fs.readFileSync(path.join(root, script), 'utf8'));
    dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await tick();
    return dom;
}
const item = { id: 'a'.repeat(32), caption: '<script>bad()</script>', credit: 'builder', status: 'draft', width: 100, height: 50, size: 1000, thumb_size: 100 };
const reply = data => ({ ok: true, json: async () => data });

test('public gallery preserves original images, renders text safely and uses only local media URLs', async () => {
    const dom = await page('gallery.html', 'js/gallery.js', async () => reply({ items: [{ ...item, url: 'javascript:bad()' }], next_offset: null }));
    const doc = dom.window.document;
    assert.equal(doc.querySelectorAll('#gallery figure').length, staticFigures + 1);
    assert.equal(doc.querySelectorAll('#gallery script').length, 0);
    const link = [...doc.querySelectorAll('.gallery-link')].at(-1);
    assert.match(link.href, /\/api\/gallery\/media\/a+\/image$/);
    assert.equal(doc.querySelector('#gallery-more').hidden, true);
    link.click();
    assert.equal(doc.querySelector('dialog').open, true);
    assert.match(doc.querySelector('dialog p').textContent, /<script>/);
    dom.window.close();
});

test('API failure retains legacy gallery and offers retry', async () => {
    const dom = await page('gallery.html', 'js/gallery.js', async () => { throw new Error('offline'); });
    assert.equal(dom.window.document.querySelectorAll('#gallery figure').length, staticFigures);
    assert.equal(dom.window.document.querySelector('#gallery-more').hidden, false);
    assert.match(dom.window.document.querySelector('#gallery-message').textContent, /ชั่วคราว/);
    dom.window.close();
});

test('existing standalone gallery remains compatible with shared script', async () => {
    const dom = await page('gallery.html', 'js/gallery.js', async () => reply({ items: [item], next_offset: null }));
    assert.equal(dom.window.document.querySelectorAll('#gallery figure').length, staticFigures + 1);
    assert.equal(dom.window.document.querySelector('#gallery-more').hidden, true);
    dom.window.close();
});

test('unauthorized admin shows login but hides uploader', async () => {
    const dom = await page('gallery-admin.html', 'js/gallery-admin.js', async () => ({ ok: false, status: 401, json: async () => ({ error: 'login required' }) }));
    const doc = dom.window.document;
    assert.equal(doc.querySelector('#gallery-workspace').hidden, true);
    assert.equal(doc.querySelector('#gallery-login').hidden, false);
    dom.window.close();
});

test('admin preview uses compressed server media and edits carry CSRF but not image bytes', async () => {
    const calls = [];
    const dom = await page('gallery-admin.html', 'js/gallery-admin.js', async (url, options) => {
        calls.push({ url, options });
        if (url.endsWith('/session')) return reply({ csrf: 'csrf-test' });
        if (url.includes('/mine')) return reply({ items: [item], next_offset: null });
        return reply({ ...item, caption: 'updated' });
    });
    const doc = dom.window.document;
    assert.equal(doc.querySelector('#gallery-workspace').hidden, false);
    assert.match(doc.querySelector('.gallery-editor img').src, /\/media\/a+\/thumb$/);
    assert.match(doc.querySelector('.gallery-editor a').href, /\/media\/a+\/image$/);
    doc.querySelector('textarea').value = 'updated';
    doc.querySelector('.gallery-actions button').click();
    await tick();
    const update = calls.at(-1);
    assert.equal(update.options.headers['X-CSRF-Token'], 'csrf-test');
    assert.deepEqual(JSON.parse(update.options.body), { caption: 'updated', credit: 'builder', status: 'draft' });
    dom.window.close();
});


test('homepage links to the gallery without fetching or embedding uploaded images', async () => {
    let calls = 0;
    const dom = await page('index.html', 'js/gallery.js', async () => { calls++; return reply({items: [item], next_offset: null}); });
    const doc = dom.window.document;
    assert.equal(calls, 0);
    assert.equal(doc.querySelector('#gallery'), null);
    assert.equal(doc.querySelector('script[src*="js/gallery.js"]'), null);
    assert.ok(doc.querySelector('.nav-links a[href="gallery.html"]'));
    assert.ok(doc.querySelector('#builds a[href="gallery.html"]'));
    dom.window.close();
});

test('delete failure preserves image and cooldown prevents repeated writes', async () => {
    let writes = 0;
    const dom = await page('gallery-admin.html', 'js/gallery-admin.js', async (url, options) => {
        if (url.endsWith('/session')) return reply({csrf: 'test'});
        if (url.includes('/mine')) return reply({items: [item], next_offset: null});
        writes++;
        assert.equal(options.method, 'DELETE');
        return {ok: false, status: 429, headers: {get: () => '30'}, json: async () => ({error: 'Discord จำกัดคำขอชั่วคราว'})};
    });
    dom.window.confirm = () => true;
    const doc = dom.window.document;
    const remove = [...doc.querySelectorAll('.gallery-actions button')].find(x => x.textContent === 'ลบภาพ');
    remove.click(); await tick();
    assert.equal(doc.querySelectorAll('.gallery-editor').length, 1);
    assert.match(doc.querySelector('.gallery-editor [role="status"]').textContent, /Discord/);
    remove.click(); await tick();
    assert.equal(writes, 1);
    assert.match(doc.querySelector('.gallery-editor [role="status"]').textContent, /วินาที/);
    dom.window.close();
});
