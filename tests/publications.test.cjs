const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const root=path.resolve(__dirname,'..');
const id='a'.repeat(32);
function fixture() {
    return {schema_version:1,source_checked_at:'2026-09-05T01:00:00Z',sync_state:'ok',
        news:[{id,title:'รับสมัคร Builder',issuer:'สำนักงาน',summary:'',date:'2026-05-23',date_kind:'issued',
            issued_on:'2026-05-23',posted_at:'2026-05-24T00:00:00Z',published_at:'2026-09-05T00:00:00Z',
            revised_at:'2026-09-05T00:00:00Z',revision:1,source_state:'ok',
            blocks:[{id:'10',kind:'main',heading:'',parent:'',content:'> ประกาศสำนักงาน\n** เรื่อง รับสมัคร Builder**\n\n<script>window.UNSAFE=true</script>\n@everyone',
                media_ids:['100'],source_url:'https://discord.com/channels/1/2/10'},
                {id:'11',kind:'main',heading:'',parent:'',content:'ข้อ ๒',media_ids:[],source_url:'https://discord.com/channels/1/2/11'},
                {id:'12',kind:'supplement',heading:'คำชี้แจงข้อ ๒',parent:'11',content:'รายละเอียดเพิ่มเติม',media_ids:[],source_url:'https://discord.com/channels/1/2/12'}],
            media:[{id:'100',filename:'ประกาศ.pdf',size:100,mime:'application/pdf',url:'/api/public/media/'+id+'/100'}]}],
        changelog:[{id:'source1',type:'source.merged',title:'Source change',summary:'Awaiting deployment',status:'source_only',evidence:'github',
            components:['Website'],occurred_at:'2026-09-05T00:00:00Z',repository:'owner/repo',commit:'b'.repeat(40)},
            {id:'deploy1',type:'deployment.verified',title:'Deploy checked',summary:'',status:'verified',evidence:'deployment_checks',
            components:['Website'],occurred_at:'2026-09-05T00:01:00Z',repository:'',commit:'b'.repeat(40)}]};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function page(file,query='') {
    const dom=new JSDOM(fs.readFileSync(path.join(root,file),'utf8'),{url:'https://dusit.example/'+file+query,runScripts:'outside-only'});
    let catalog=fixture(), fail=false, calls=[], intervals=[];
    dom.window.fetch=async url=>{ calls.push(url); if(fail) throw Error('offline'); return {ok:true,json:async()=>structuredClone(catalog)}; };
    dom.window.AbortSignal.timeout=()=>undefined;
    dom.window.setInterval=fn=>{intervals.push(fn);return 1;};
    dom.window.eval(fs.readFileSync(path.join(root,'js/publications.js'),'utf8'));
    await tick(); await tick();
    return {dom,document:dom.window.document,calls,update:async next=>{catalog=next;await intervals[0]();},
        offline:async()=>{fail=true;await intervals[0]();}, close:()=>dom.window.close()};
}
test('article preserves trigger line, escapes HTML and attaches supplement to correct part',async()=>{
    const p=await page('news.html','?id='+id);
    try {
        assert.equal(p.document.querySelector('.publication-detail h1').textContent,'รับสมัคร Builder');
        assert.match(p.document.querySelector('#part-10').textContent, /เรื่อง รับสมัคร Builder/);
        assert.equal(p.document.querySelectorAll('.publication-body script').length,0);
        assert.match(p.document.querySelector('#part-10').textContent, /<script>/);
        assert.ok(p.document.querySelector('#part-11 #part-12'));
        assert.equal(p.document.querySelector('#part-10 #part-12'),null);
        assert.equal(p.document.querySelector('.media-download').getAttribute('href'),'https://dusit.example/api/public/media/'+id+'/100');
        assert.match(p.document.querySelector('.publication-meta').textContent,/เผยแพร่บนเว็บ/);
    } finally {p.close();}
});
test('homepage reads approved feed and empty catalog has honest empty state',async()=>{
    const p=await page('index.html');
    try {
        assert.equal(p.document.querySelectorAll('#news-container article').length,1);
        const next=fixture(); next.news=[]; await p.update(next);
        assert.match(p.document.querySelector('#news-container').textContent,/ยังไม่มีประกาศ/);
        assert.equal(p.calls.includes('data/news.json'),false);
    } finally {p.close();}
});
test('changelog filters source and runtime evidence separately',async()=>{
    const p=await page('changelog.html');
    try {
        assert.equal(p.document.querySelectorAll('.event-row').length,2);
        const select=p.document.querySelector('#event-filter');
        select.value='source.'; select.dispatchEvent(new p.dom.window.Event('change'));
        assert.equal(p.document.querySelectorAll('.event-row').length,1);
        assert.match(p.document.querySelector('.event-row').textContent,/ยังไม่ยืนยัน deployment/);
        const search=p.document.querySelector('#event-search');
        search.value='missing';search.dispatchEvent(new p.dom.window.Event('input'));
        assert.match(p.document.querySelector('#changelog-content').textContent,/ไม่พบรายการ/);
    } finally {p.close();}
});
test('changed source notice does not replace approved body; withdrawal clears text and media',async()=>{
    const p=await page('news.html','?id='+id);
    try {
        const next=fixture(); next.news[0].source_state='changed';await p.update(next);
        assert.match(p.document.querySelector('.publication-notice').textContent,/ฉบับที่ผู้ดูแลอนุมัติ/);
        next.news=[];await p.update(next);
        assert.equal(p.document.querySelector('.media-download'),null);
        assert.match(p.document.querySelector('#publication-content').textContent,/ไม่พร้อมแสดง/);
    } finally {p.close();}
});
test('both sources unavailable clears previously displayed article',async()=>{
    const p=await page('news.html','?id='+id);
    try {
        await p.offline();
        assert.equal(p.document.querySelector('.publication-body'),null);
        assert.match(p.document.querySelector('#publication-content').textContent,/โหลดข้อมูลที่เผยแพร่ไม่ได้/);
        assert.ok(p.calls.includes('/data/publications.json'));
    } finally {p.close();}
});

test('declaration is linked from every public page and states the fiction boundary',()=>{
    const pages=['index.html','news.html','changelog.html','privacy.html','terms.html','declaration.html'];
    for (const file of pages) {
        const dom=new JSDOM(fs.readFileSync(path.join(root,file),'utf8'));
        const link=dom.window.document.querySelector('nav a[href="declaration.html"]');
        assert.ok(link,`${file} must link to the declaration in its primary navigation`);
        dom.window.close();
    }

    const html=fs.readFileSync(path.join(root,'declaration.html'),'utf8');
    const dom=new JSDOM(html);
    const document=dom.window.document;
    assert.equal(document.documentElement.lang,'th');
    assert.equal(document.querySelector('nav a[aria-current="page"]').getAttribute('href'),'declaration.html');
    assert.match(document.querySelector('main').textContent,/ดุสิตจินตนาเป็นโลกสมมติ/);
    assert.match(document.querySelector('main').textContent,/Fictional institutions confer no real-world public authority\./);
    assert.equal(document.querySelectorAll('[style]').length,0);
    dom.window.close();
});
