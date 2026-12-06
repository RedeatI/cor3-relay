// Relay page recovery. The page owns its recovery clock.
type Row = Record<string, unknown>;
const record = (x: unknown): Row => x && typeof x === 'object' && !Array.isArray(x) ? x as Row : {};
const count = (x: unknown): number | null => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 ? x : null;
function visible(node: Element): boolean {
    const style = getComputedStyle(node);
    return node.getClientRects().length > 0 && style.display !== 'none' &&
        style.visibility !== 'hidden' && style.visibility !== 'collapse';
}
const windowTitle = '[data-component-name="ApplicationTitleText"]';
const windowShell = '[data-component-name="ApplicationWindow"]';
const terminalName = /^(?:terminal hack|终端入侵|终端破解)$/i;
const partitionName = /^(?:data partition|数据分区)$/i;
const timedTitle = /^(?:terminal hack|ice wall break|signal decode|data partition|sudoku|终端入侵|终端破解|ICE WALL 破解|信号解码|数据分区|数独)$/i;
const activitySelectors = ['IceWallBreakApplication', 'ConfigHackApplication', 'DecryptionApplication',
    'SimpleDecryptApplication', 'SimpleDecryptionApplication'].flatMap(name =>
    ['[data-component-name="' + name + '"]', '[data-sentry-component="' + name + '"]']
).concat('[data-component-name*="SimpleHack"]', '[data-sentry-component*="SimpleHack"]', 'iframe[src*="/games/"]', windowTitle).join(',');

function timedWindows(): Element[] {
    const games: Element[] = [], shells: Element[] = [];
    for (const el of document.querySelectorAll(activitySelectors)) {
        if (el.matches(windowTitle)) {
            if (!timedTitle.test(el.textContent?.trim() || '')) continue;
            const shell = el.closest(windowShell);
            if (shell && visible(el)) shells.push(shell);
        } else if (visible(el)) games.push(el);
    }
    // Keep each independent game. A title and its mounted game represent one window.
    return games.concat(shells.filter(shell => !games.some(game => shell.contains(game))));
}

const connectionLine = /^(?:(?:re)?connecting to (?:the )?server|(?:正在|尝试)?(?:重新)?连接(?:到)?服务器)[.。…!！\s]*$/i;
const terminalComponent = '[data-component-name="ConfigHackApplication"],[data-sentry-component="ConfigHackApplication"]';
const iceComponent = '[data-component-name="IceWallBreakApplication"],[data-sentry-component="IceWallBreakApplication"]';
const iceName = /^(?:ice wall break|ICE WALL 破解)$/i;
const iceConnection = /^(?:awaiting secure channel|等待安全通道|等待安全信道)[.。…!！\s]*$/i;
const protectedContent = [
    'iframe','canvas','svg[role="grid"]','input','select','textarea','[contenteditable=true]',
    '[role="timer"]','[role="grid"]','[role="log"]','button','[role="button"]',
    ...['Timer','Countdown','WallBoard','History','EventLog'].flatMap(part =>
        ['data-component-name','data-sentry-component','data-sentry-element'].map(attribute => '[' + attribute + '*="' + part + '"]'))
].join(',');

function recoveryVisible(node: Element): boolean {
    if (!node.getClientRects().length) return false;
    let depth = 0;
    for (let parent: Element | null = node; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (++depth > 128 || parent.hasAttribute?.('hidden') || parent.hasAttribute?.('inert') ||
            parent.getAttribute?.('aria-hidden') === 'true' || style.display === 'none' ||
            style.visibility === 'hidden' || style.visibility === 'collapse' || Number(style.opacity) === 0) return false;
    }
    return true;
}

function waitingMarker(app: Element, component: string | null, titlePattern: RegExp, messagePattern: RegExp,
    protectedSelector = protectedContent): Element | null {
    if (!recoveryVisible(app)) return null;
    const shell = app.closest(windowShell);
    const title = shell?.querySelector(windowTitle);
    const matchesTitle = !!title && titlePattern.test(title.textContent?.trim() || '');
    if (!(component && app.matches(component)) && !(app === shell && matchesTitle)) return null;
    if (title && !matchesTitle) return null;
    const root = shell || app;
    const header = title?.closest('[data-sentry-element="ApplicationHeaderStyled"]') ||
        title?.closest('[data-component-name="ApplicationTitle"]') || title;
    const hasPlayControls = Array.from(root.querySelectorAll(protectedSelector)).some(el => !header?.contains(el) && visible(el));
    if (hasPlayControls) return null;
    let body = (root as HTMLElement).innerText.trim();
    if (header) {
        const heading = (header as HTMLElement).innerText.trim();
        if (!heading || !body.startsWith(heading)) return null;
        body = body.slice(heading.length).trim();
    }
    if (!messagePattern.test(body)) return null;
    // A loading animation may replace its text node while the same window is still waiting.
    return root;
}

function terminalWait(app: Element): Element | null {
    return waitingMarker(app, terminalComponent, terminalName, connectionLine);
}

function emptyIce(app: Element): boolean {
    return !!waitingMarker(app, iceComponent, iceName, iceConnection);
}

function partitionWait(app: Element): Element | null {
    // Data Partition has no solver receipt. Require an identified window with
    // only the connection message and protect any mounted puzzle surface.
    return waitingMarker(app, null, partitionName, connectionLine, protectedContent+
        ',svg,[role="gridcell"],[data-component-name*="Board"],[data-sentry-element*="Grid"],[data-sentry-component*="Board"]');
}

interface Observation {
    account: string; documentId: string; now: number; age: number; quiet: number; hidden: boolean;
    online: boolean; permitted: boolean; busy: boolean; emptyIce: Element | null; active: string | null;
    ticket: string | null; expired: boolean; fault: string | null; queued: boolean; batchBusy: boolean;
    equipmentChecks: number; jobStopPending?: boolean; terminal?: Element | null; partition?: Element | null; batchProgress?: string | null;
}

function readRecovery(owner: string | null): string | null {
    if (owner === 'initial-fetch') return 'startup-read';
    if (owner === 'manual-market:roster-home' || owner === 'manual-market:roster-usol') return 'roster-read';
    if (owner === 'auto-update-markets' || owner === 'manual-market:COR3_REFRESH_ALL_MARKETS_SEQ') return 'market-read';
    return null;
}

function monitor() {
    let signature = '', evidenceSince = 0, last = 0, wasBlocked = true, previousNode: Element | null = null;
    function reset() { wasBlocked = true; signature = ''; previousNode = null; }
    function observe(o: Observation) {
        const read = o.ticket && o.expired && o.fault === 'lease-expired' ? readRecovery(o.active) : null;
        const equip = o.active === 'page-equip' && o.fault === 'equipment-unconfirmed' && o.equipmentChecks >= 2;
        const connection = o.emptyIce ? 'ice-empty' : o.terminal ? 'terminal-connect' : o.partition ? 'partition-connect' : null;
        const stalledJob = o.jobStopPending === true && o.active === 'auto-jobs' && o.ticket && o.expired && o.fault === 'lease-expired';
        const reason = connection ?? (equip ? 'equipment-unconfirmed' : stalledJob ? 'job-executor-stalled' : read);
        const node = o.emptyIce || o.terminal || o.partition || null;
        const progress = connection ? o.batchProgress : o.ticket;
        const key = JSON.stringify([o.account, o.documentId, reason, progress]);
        const blockedWork = o.queued || (!stalledJob && (o.batchBusy || (!!o.active && !equip && !read)));
        const independentWork = o.partition ? !!(o.active || o.queued || o.batchBusy) : !connection && blockedWork;
        const blocked = !o.account || !o.documentId || !o.online || !o.permitted || o.busy || independentWork;
        if (blocked || wasBlocked || key !== signature || node !== previousNode || o.now < last || o.now-last > 95000) {
            evidenceSince = o.now;
        }
        wasBlocked = blocked;
        signature = key;
        previousNode = node;
        last = o.now;
        if (blocked || (!connection && o.quiet < 120000)) return null;
        if (reason && o.now-evidenceSince >= (reason === 'equipment-unconfirmed' ? 600000 : 180000)) return reason;
        if (!reason && !o.active && o.hidden && o.age >= 21600000 && o.quiet >= 300000 && o.now-evidenceSince >= 120000) return 'idle';
        return null;
    }
    return Object.assign(observe, { reset });
}
function isConnectionWait(reason: unknown): boolean {
    return reason === 'terminal-connect' || reason === 'ice-empty' || reason === 'partition-connect';
}

function canReload(history: unknown, at: number, reason?: string, lastRecovery?: unknown) {
    if(!Array.isArray(history)||history.some(x=>!Number.isFinite(x)||x>at))return false;
    if(isConnectionWait(reason)){
        const previous=record(lastRecovery);
        const lastAt=count(previous.at);
        // The first stalled connection may recover after three minutes. A new
        // document by itself is not evidence that a continuing outage ended.
        return !isConnectionWait(previous.reason) || lastAt === null || (lastAt <= at && at-lastAt>=600000);
    }
    return history.filter(x=>x>at-21600000).length<2 && !history.some(x=>x>at-1800000);
}

const recoveryMessages = new Map([
    ['terminal-connect','已自动刷新：终端连接长时间无进展'],
    ['ice-empty','已自动刷新：ICE Wall 安全通道长时间无进展'],
    ['partition-connect','已自动刷新：Data Partition 长时间未连上服务器'],
    ['startup-read','已自动刷新：启动读取超时'],
    ['roster-read','已自动刷新：远征名单读取超时'],
    ['market-read','已自动刷新：市场读取超时'],
    ['job-executor-stalled','已自动刷新：市场批次停止长时间无回执'],
    ['equipment-unconfirmed','已自动刷新：配装结果长时间未确认'],
    ['idle','已自动刷新：游戏页长期后台空闲'],
]);

function takeRecovery(scope: {accountId: string; documentId: string} | null): string | null {
    if(!scope?.accountId||!scope.documentId)return null;
    try {
        const key='cor3.relay.reload.'+scope.accountId+'.last';
        const saved=record(JSON.parse(sessionStorage.getItem(key)||'null'));
        if(typeof saved.documentId!=='string'||saved.documentId===scope.documentId||
            saved.reported===true||count(saved.at)===null||Number(saved.at)>Date.now())return null;
        const message=typeof saved.reason==='string'&&recoveryMessages.get(saved.reason);
        if(!message)return null;
        sessionStorage.setItem(key,JSON.stringify({...saved,reported:true}));
        return message;
    } catch {
        return null;
    }
}
Object.assign(globalThis,{Cor3PageLifetime:Object.freeze({timedWindows,emptyIce,terminalWait,partitionWait,readRecovery,monitor,isConnectionWait,canReload,takeRecovery})});
