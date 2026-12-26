import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = file => readFileSync(new URL('../extension/' + file, import.meta.url), 'utf8');
function section(file, start, end) {
    const raw = read(file);
    const first = raw.indexOf(start), last = raw.indexOf(end, first + start.length);
    assert.ok(first >= 0 && last > first, start);
    return raw.slice(first, last);
}
function context(values = {}) {
    const box = vm.createContext(values);
    vm.runInContext(read('run-log.js'), box);
    return box;
}
const panel = 'devtools-panel.js', viewer = 'devtools-log-viewer.js';

test('historical diagnostics retain JSON and mask structured session fields and header pairs', () => {
    const log = context().Cor3RunLog;
    const framed = '42' + JSON.stringify(['diagnostic', {sid:'fixture-session-value', headers:[['Authorization','Basic fixture-license-value']], message:'kept'}]);
    const safe = log.diagnosticMessage(framed);
    assert.ok(safe.startsWith('42['));
    const [, record] = JSON.parse(safe.slice(2));
    assert.equal(record.sid,'[REDACTED]');
    assert.equal(record.headers[0][1],'[REDACTED]');
    assert.equal(record.message,'kept');
    assert.doesNotMatch(log.diagnosticMessage('sid=fixture-plain-value'),/fixture-/);
    assert.match(log.diagnosticMessage('x'.repeat(65537)),/size limit/);
});

test('standalone viewer salvages malformed JSON rows and handles escaped and empty markdown cells', () => {
    const box = context({sample: [
        null,{direction:'sent',raw:'42["fixture",{"token":"fixture-hidden"}]',timestamp:'00:10:03'},
        {category:'ext-console',message:{note:'structured note'}},{category:{toString:null},message:'kept'}
    ]});
    vm.runInContext(section(viewer,'  function stripCodeFences','  function loadImportedData'), box);
    const result = vm.runInContext('parseJsonExport(sample)', box);
    assert.equal(result.wsLogs.length,1);
    assert.doesNotMatch(result.wsLogs[0].message,/fixture-hidden/);
    assert.equal(result.extensionConsoleLogs[0].message,'{"note":"structured note"}');
    assert.equal(result.autoJobSolverLogs[0].message,'kept');
    box.md = '| Dir | Time | Event | Action | Server | Preview | Size |\n| --- | --- | --- | --- | --- | --- | --- |\n| ▲ | 00:10:03 | fixture | | | A \\| B | 5 B |';
    assert.equal(vm.runInContext('parseMdExport(md).wsLogs[0].message', box),'A | B');
});

test('standalone viewer reuses row summaries and preserves selections across equivalent filters', () => {
    let parses = 0, renders = 0, statsUpdates = 0;
    const sent = {direction:'sent', message:'42["fixture",{"action":"synthetic","serverId":"fixture-server"}]'};
    const received = {direction:'received', message:'3'};
    const otherPage = {direction:'sent', message:'42["new-page",{}]'};
    const box = context({
        importedData: {wsLogs:[sent,received,otherPage]}, currentCategory: 'ws-messages', currentPage: 0, PAGE_SIZE: 2,
        allMessages: [], filteredMessages: [], selectedIndex: -1,
        searchInput: {value:'', addEventListener(type,fn){this.input = fn;}},
        filterSent: {checked:true, addEventListener(){}}, filterReceived: {checked:true, addEventListener(){}},
        document: {createElement: () => ({})}, pageSelector: {replaceChildren(){}, appendChild(){}},
        SERVER_ID_MAP: {'fixture-server':'Fixture Label'}, MARKET_ID_MAP: {}, NO_SERVER_ACTIONS: new Set(),
        isLogCategory: () => false,
        updateStats: () => { statsUpdates++; },
    });
    box.closeDetail = () => { box.selectedIndex = -1; };
    box.renderList = () => {
        renders++;
        vm.runInContext('filteredMessages.forEach(networkRowSummary)', box);
    };
    box.trackParse = () => { parses++; };
    vm.runInContext(`
        let networkRowSummaries = new WeakMap();
        const parse = JSON.parse;
        JSON.parse = input => { trackParse(); return parse(input); };
        ${section(viewer, '  function stripSioPrefix', '  function tryPrettyPrint')}
        ${section(viewer, '  function loadImportedData', '  function renderList')}
        ${section(viewer, '  searchInput.addEventListener', '  detailClose.addEventListener')}
        loadImportedData();
    `, box);
    assert.equal(parses, 1);
    assert.equal(renders, 1);

    box.selectedIndex = 0;
    box.searchInput.value = 'FIXTURE LA';
    box.searchInput.input({type:'input'});
    assert.deepEqual(Array.from(box.filteredMessages), [sent]);
    assert.equal(box.selectedIndex, 0);
    box.searchInput.value = 'fixture label';
    box.searchInput.input({type:'input'});
    assert.equal(parses, 1);
    assert.equal(renders, 2);
    assert.equal(statsUpdates, 2);
    assert.equal(box.selectedIndex, 0);

    box.searchInput.value = '';
    box.currentPage = 1;
    vm.runInContext('loadImportedData()', box);
    assert.deepEqual(Array.from(box.filteredMessages), [otherPage]);
    assert.equal(box.selectedIndex, -1);
    assert.equal(parses, 2);
});

for (const file of [panel, viewer]) {
    test(file + ' handles an old packet with non-string metadata and avoids inherited names', () => {
        const box = context({SERVER_ID_MAP:{},MARKET_ID_MAP:{},NO_SERVER_ACTIONS:new Set(),row:{serverId:7,action:{tag:'malformed'},data:{currentEndpointId:'constructor'}}});
        vm.runInContext(section(file,'  function extractAction','  function tryPrettyPrint'),box);
        assert.equal(vm.runInContext('extractAction(row)',box),'—');
        assert.equal(vm.runInContext('resolveServer(row)',box),'construc…');
    });
}

test('panel does not render delayed history from the prior category', async () => {
    let reply;
    const pending = new Promise(resolve => { reply = resolve; });
    const box = context({
        dbGetPage: () => pending, currentPage: 0, currentCategory: 'ws-messages', closed: false,
        PAGE_SIZE: 1000, viewGeneration: 1, allMessages: [{message:'replacement'}],
        isLogCategory: () => false, applyFilters: () => assert.fail('unexpected render'),
    });
    vm.runInContext(section(panel,'  async function loadCurrentPage','  async function refreshHistory'),box);
    const result = vm.runInContext('loadCurrentPage(viewGeneration)',box);
    box.viewGeneration++;
    box.currentCategory = 'page-console';
    reply([{message:'old category'}]);
    await result;
    assert.equal(box.allMessages[0].message,'replacement');
});

for (const category of [null, 'page-console']) {
    test('panel live cursor follows committed IDs through clock rollback (' + (category || 'messages') + ')', async () => {
        const opened = [], storeRows = [{ id: 3, timestamp: '2026-01-01T01:12:00Z', category: 'page-console' }];
        let jumps = 0;
        const box = context({
            PAGE_SIZE: 2,
            runInTab: (fn, args) => fn(...args),
            indexedDB: {open(){ const request = {}; opened.push(request); return request; }},
            IDBKeyRange: {lowerBound: (value, open) => ({value, open}), only: label => ({label})},
        });
        vm.runInContext(section(panel, '  async function dbGetAfter', '  async function dbClear'), box);
        function startCursor(range, direction) {
            const rows = storeRows.filter(row =>
                (!range?.label || range.label === row.category) &&
                (!range?.open || row.id > range.value));
            const request = {};
            function visit(index) {
                const value = rows[index];
                request.result = value && {
                    value,
                    primaryKey: value.id,
                    continue(){ visit(index + 1); },
                    continuePrimaryKey(label, id) {
                        assert.equal(label, category);
                        jumps++;
                        let next = index + 1;
                        while (rows[next] && rows[next].id < id) next++;
                        visit(next);
                    },
                };
                request.onsuccess();
            }
            queueMicrotask(() => visit(direction === 'prev' ? rows.length - 1 : 0));
            return request;
        }
        const store = {
            index(name){ assert.equal(name, 'category'); return this; },
            openKeyCursor(range, direction){ assert.equal(direction, 'prev'); return startCursor(range, direction); },
            openCursor: range => startCursor(range),
        };
        const db = {
            close(){},
            transaction(name, mode) {
                assert.equal(name, category === null ? 'messages' : 'logs');
                assert.equal(mode, 'readonly');
                return {objectStore: () => store};
            },
        };
        async function readAfter(id) {
            const result = vm.runInContext(`dbGetAfter(${id}, ${JSON.stringify(category)})`, box);
            opened.shift().onsuccess({target:{result:db}});
            return result;
        }
        const baseline = await readAfter(null);
        assert.equal(baseline.id, 3);
        assert.equal(baseline.rows.length, 0);
        storeRows.push(
            { id: 4, timestamp: '2026-01-01T01:12:00Z', category: 'page-console' },
            { id: 5, timestamp: '2025-12-31T22:12:00Z', category: 'page-console' },
            { id: 6, timestamp: '2025-12-31T22:20:00Z', category: 'ext-console' },
            { id: 7, timestamp: '2025-12-31T22:20:00Z', category: 'page-console' },
        );
        const first = await readAfter(baseline.id);
        assert.deepEqual(Array.from(first.rows, row => row.id), [4, 5]);
        assert.equal(first.id, 5);
        const next = await readAfter(first.id);
        assert.deepEqual(Array.from(next.rows, row => row.id), category ? [7] : [6, 7]);
        assert.equal(next.id, 7);
        const idle = await readAfter(next.id);
        assert.equal(idle.rows.length, 0);
        assert.equal(idle.id, 7);
        assert.equal(jumps, category ? 3 : 0);
    });
}

test('console writer pauses while the database is blocked and flushes queued entries after recovery', async () => {
    const pending=[], timers=[], records=[];
    const box=context({
        window:{},
        console:{log(){},warn(){},error(){}},
        indexedDB:{open(){const request={};pending.push(request);return request;}},
        setTimeout(fn){timers.push(fn);return timers.length;},
    });
    vm.runInContext(read('console-logger.js'),box);
    vm.runInContext('console.log("before block")',box);
    timers.shift()();
    pending[0].onblocked();
    await new Promise(resolve=>setImmediate(resolve));
    vm.runInContext('console.log("during block")',box);
    assert.equal(pending.length,1);
    assert.equal(timers.length,0);
    const tx={objectStore:()=>({add:row=>records.push(row)})};
    const db={objectStoreNames:{contains:()=>true},transaction:()=>tx};
    pending[0].onsuccess({target:{result:db}});
    assert.equal(timers.length,1);
    timers.shift()();
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(records.map(row=>row.message),['[page] before block','[page] during block']);
    tx.oncomplete();
});

test('the console writer retries a rolled-back batch ahead of newer rows and never repeats a commit', async () => {
    const requests = [], timers = [], transactions = [], committed = [];
    const box = context({
        window: {},
        console: {log(){},warn(){},error(){}},
        indexedDB: {open(){ const request = {}; requests.push(request); return request; }},
        setTimeout(fn, delay){ timers.push({fn, delay}); return timers.length; },
    });
    const db = {
        objectStoreNames: {contains: () => true},
        transaction() {
            const rows = [];
            const tx = {rows, objectStore: () => ({add: row => rows.push(row.message)})};
            transactions.push(tx);
            return tx;
        },
    };
    const ready = () => new Promise(resolve => setImmediate(resolve));
    vm.runInContext(read('console-logger.js'), box);
    vm.runInContext('console.log("first")', box);
    timers.shift().fn();
    requests[0].onsuccess({target:{result:db}});
    await ready();
    vm.runInContext('console.log("second")', box);
    assert.equal(timers.length, 0);
    transactions[0].onabort();
    await ready();
    assert.equal(timers[0].delay, 600);
    timers.shift().fn();
    await ready();
    assert.deepEqual(transactions[1].rows, ['[page] first', '[page] second']);
    committed.push(...transactions[1].rows);
    transactions[1].oncomplete();
    await ready();
    assert.equal(timers.length, 0);
    vm.runInContext('console.log("third")', box);
    assert.equal(timers[0].delay, 300);
    timers.shift().fn();
    await ready();
    assert.deepEqual(transactions[2].rows, ['[page] third']);
    committed.push(...transactions[2].rows);
    transactions[2].oncomplete();
    assert.deepEqual(committed, ['[page] first', '[page] second', '[page] third']);
});

test('the console writer opens a new connection when a stale handle rejects transaction creation', async () => {
    const requests = [], timers = [], rows = [];
    let staleClosed = 0;
    const box = context({
        window: {},
        console: {log(){},warn(){},error(){}},
        indexedDB: {open(){ const request = {}; requests.push(request); return request; }},
        setTimeout(fn, delay){ timers.push({fn, delay}); return timers.length; },
    });
    const ready = () => new Promise(resolve => setImmediate(resolve));
    vm.runInContext(read('console-logger.js'), box);
    vm.runInContext('console.log("still pending")', box);
    timers.shift().fn();
    const stale = {
        objectStoreNames: {contains: () => true},
        transaction(){ throw Error('InvalidStateError'); },
        close(){ staleClosed++; },
    };
    requests[0].onsuccess({target:{result:stale}});
    await ready();
    assert.equal(staleClosed, 1);
    assert.equal(timers[0].delay, 600);
    timers.shift().fn();
    assert.equal(requests.length, 2);
    const tx = {objectStore: () => ({add: row => rows.push(row.message)})};
    requests[1].onsuccess({target:{result:{objectStoreNames:{contains: () => true}, transaction: () => tx}}});
    await ready();
    assert.deepEqual(rows, ['[page] still pending']);
    tx.oncomplete();
    await ready();
    assert.equal(timers.length, 0);
});

test('binary diagnostic packets decode only the supplied view, including embedded byte values', () => {
    const box = vm.createContext({ ArrayBuffer, DataView, Uint8Array, console: {log(){}}, self: null });
    box.self = box;
    vm.runInContext(read('notepack.min.js'), box);
    vm.runInContext(read('msgpack-codec.js'), box);
    const codec = box.__cor3MsgpackCodec;
    const sample = codec.encode({ contents: new Uint8Array([150, 17, 32]).buffer });
    const framed = new Uint8Array(sample.byteLength + 12);
    framed.fill(215);
    framed.set(new Uint8Array(sample), 8);
    for (const input of [
        sample,
        new Uint8Array(framed.buffer, 8, sample.byteLength),
        new DataView(framed.buffer, 8, sample.byteLength),
    ]) {
        assert.deepEqual(Array.from(new Uint8Array(codec.decodeBinaryPacket(input).contents)), [150, 17, 32]);
    }
    assert.throws(() => codec.decodeBinaryPacket(new DataView(framed.buffer, 8, sample.byteLength - 1)));
});

test('diagnostic entry points share keyed headings and leave data and native controls intact', () => {
    const panelHtml=read('devtools-panel.html'), viewerHtml=read('devtools-log-viewer.html');
    const retired=read('center-bind.html');
    assert.match(panelHtml, /<title data-i18n-key="devtools.panel.title"/);
    assert.match(viewerHtml, /<title data-i18n-key="devtools.viewer.title"/);
    assert.match(retired, /<p data-i18n-key="center.binding.retired"/);
    for(const html of [panelHtml,viewerHtml,retired])assert.match(html, /<script src="ui-language.js"/);
    for(const html of [panelHtml,viewerHtml]){
        assert.match(html, /<input type="checkbox" id="filterSent" checked> <span data-i18n-key="devtools.sent"/);
        assert.match(html, /<pre id="detailBody" data-language-raw dir="ltr"/);
        assert.match(html, /<option value="ws-messages" data-i18n-key="devtools.category.wire">/);
        assert.match(html, /data-i18n-placeholder-key="devtools.detail.search"/);
        assert.match(html, /data-i18n-key="devtools.column.time">Time<\/span><span class="col-resize"/);
        assert.doesNotMatch(html, /data-ui-language=/);
    }
});

for(const file of [panel,viewer]){
    test(file+' rekeys counts when the category changes and displays plain fallback without a catalog',()=>{
        const node={textContent:''}, messages=[];
        const box=context({statsLabel:node, isLogCategory:()=>box.logMode, filteredMessages:[
            {direction:'sent'},{direction:'sent'},{direction:'received'}
        ]});
        vm.runInContext(section(file,'  function setDevToolsLabel','  function stripSioPrefix')+
            section(file,'  function updateStats',file===panel?'  function setLive':'  function autoSelectCategory'),box);
        box.logMode=true;
        box.updateStats();
        assert.equal(node.textContent,'(3 entries)');
        box.Cor3UiLanguage={
            setMessage(target,key,values){
                messages.push({key,values:{...values}});
                target.textContent=key;
            },
        };
        box.updateStats();
        assert.equal(node.textContent,'devtools.entries.count');
        box.logMode=false;
        box.updateStats();
        assert.equal(node.textContent,'devtools.wire.count');
        assert.deepEqual(messages,[
            {key:'devtools.entries.count',values:{count:3}},
            {key:'devtools.wire.count',values:{sent:2,received:1}}
        ]);
        box.Cor3UiLanguage.setText=(target,value)=>{target.textContent=value;};
        box.setDevToolsLabel(node,null,'1/3');
        assert.equal(node.textContent,'1/3');
    });
}

for (const file of [panel, viewer]) {
    test(file + ' highlights literal matches without duplicating payload text or rebuilding the next match', () => {
        const original = 'İdia: aaaa [.+] 👀';
        const label = {};
        const body = {
            children: [{textContent: original}],
            get textContent() { return this.children.map(node => node.textContent).join(''); },
            replaceChildren(node) { this.children = node.children ?? [node]; },
            querySelector(selector) {
                return this.children.find(node => selector.split('.').slice(1).every(token =>
                    node.className === token || node.classList?.has(token)));
            },
        };
        const box = context({document: {
            createDocumentFragment: () => ({children: [], appendChild(child) { this.children.push(child); }}),
            createTextNode: textContent => ({textContent}),
            createElement: () => ({
                classList: Object.assign(new Set(), {remove(token) {this.delete(token);}}),
                scrollIntoView() {},
            }),
        }});
        vm.runInContext(section(file, '  function setDevToolsLabel', '  function stripSioPrefix') +
            section(file, '  var detailSearchMatches', '  // src/devtools-'), box);
        box.initDetailSearch(body, label, () => 'pretty');
        box.performDetailSearch('aa');
        assert.equal(label.textContent, '1/2');
        assert.equal(body.textContent, original);
        const first = body.querySelector('.search-highlight.current');
        const children = body.children;
        box.nextDetailMatch('aa');
        assert.equal(label.textContent, '2/2');
        assert.equal(body.children, children);
        assert.notEqual(body.querySelector('.search-highlight.current'), first);
        box.performDetailSearch('[.+]');
        assert.equal(body.querySelector('.search-highlight.current').textContent, '[.+]');
        box.performDetailSearch('MISSING');
        assert.equal(label.textContent, '0 matches');
        assert.equal(body.querySelector('.search-highlight'), undefined);
        box.performDetailSearch('👀');
        box.performDetailSearch('');
        assert.equal(body.querySelector('.search-highlight'), undefined);
        assert.equal(body.textContent, original);
        const long = 'A'.repeat(65536);
        body.replaceChildren({textContent: long});
        box.performDetailSearch(long.toLowerCase());
        assert.equal(label.textContent, '1/1');
        assert.equal(body.textContent, long);
    });
}

test('viewer import uses keyed feedback without changing file parsing or data admission',async()=>{
    const alerts=[], seen=[];
    const fileInput={value:'', addEventListener(_type,handler){this.change=handler;}};
    const box=context({
        btnImport:{addEventListener(){}}, importFileInput:fileInput,
        Cor3UiLanguage:{message:key=>'translated '+key}, alert:value=>alerts.push(value),
        detectAndParse:text=>{seen.push(text);return null;},
    });
    vm.runInContext(section(viewer,'  let importSerial = 0;','  categorySelect.addEventListener'),box);
    await fileInput.change({target:{files:[{size:22*1024*1024,text:()=>assert.fail('oversize file must not be read')}]}});
    await fileInput.change({target:{files:[{size:8,text:async()=> 'unparsed data'}]}});
    await fileInput.change({target:{files:[{size:8,text:async()=>{throw Error('read failure');}}]}});
    assert.deepEqual(seen,['unparsed data']);
    assert.deepEqual(alerts,[
        'translated devtools.import.tooLarge',
        'translated devtools.import.invalid',
        'translated devtools.import.unreadable',
    ]);
});

test('DevTools refreshes the actual page after a clear, including rows received during the clear',async()=>{
    let resolveClear;
    const cleared=new Promise(resolve=>{resolveClear=resolve;});
    const updates=[], expected=[{message:'received after the clear'}];
    const box=context({
        viewGeneration:4, allMessages:[{message:'old'}], filteredMessages:[],selectedIndex:0,
        setLive(){box.viewGeneration++;}, closeDetail(){}, isLogCategory:()=>false, dbClear:()=>cleared,
        refreshPageSelector:async generation=>generation===box.viewGeneration,
        loadCurrentPage:async generation=>{updates.push(generation);box.allMessages=expected;},
        applyFilters:()=>assert.fail('rendering an empty page from stale local state'),
    });
    vm.runInContext(section(panel,'  async function clearMessages','  var COL_VAR_MAP'),box);
    const pending=box.clearMessages();
    assert.deepEqual(updates,[]);
    resolveClear();await pending;
    assert.deepEqual(updates,[5]);
    assert.deepEqual(box.allMessages,expected);
});
