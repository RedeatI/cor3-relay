export {};

type Scope = { accountId: string; documentId: string };
type Info = { source: string; sourceId: string };
type Attachment = {
    id: string | number;
    source: string | undefined;
    sourceId: string | undefined;
    claimedAt?: unknown;
    width?: number;
    height?: number;
};
type Message = { id: string; status: string; attachments: Attachment[] | undefined };
type Mail = { messages: Message[]; pendingCount?: number };
type Stock = {
    id?: string;
    location?: string;
};
type Stash = {
    items: Stock[];
    gridWidth?: number;
    usableRows?: number;
    maxCapacity?: number;
    currentUsage?: number;
    sortingTable?: { items?: Stock[] };
};
type StashView = { data: Stash; at: number; key: string; revision: number | undefined };
type Placement = { attachmentId: string | number; x: number; y: number; rotated: boolean };
type GameError = string | { code?: string; message?: string };
type MailEvent = { action?: string | null; data: unknown; requestId?: string; error?: GameError | null; transport?: string };
type ReceiptData = {
    messageId?: string | number;
    attachmentId?: string | number;
    status?: string;
    results?: { attachmentId: string | number; status?: string; message?: string; code?: string; reason?: string; error?: GameError }[];
};
type Status = 'unknown' | 'not-sent' | 'claimed' | 'capacity' | 'rejected' | 'partial' | 'deferred' | 'sale-unknown' | 'sale-no-candidate';
type Outcome = { status: Status; whole?: boolean; automaticReceipt?: boolean };
type Wait = {
    action: string;
    requestId: string;
    automatic: boolean;
    sent: boolean;
    unmatchedReplyLogged?: boolean;
    messageId: string;
    attachmentId: string | undefined;
    attachments: Set<string>;
    finish: (result: Outcome) => void;
};
type Work = { scope: Scope; epoch: number; message: Message; info: Info; wait: Wait | null };
type Settings = {
    autoSendMerc?: { autoClaim?: boolean };
    autoDrone?: { autoClaim?: boolean; paused?: boolean };
    autoClaimOtherMailEnabled?: boolean;
    autoSellForExpeditionRewards?: boolean;
    expeditionRewardKeepRules?: unknown;
    expeditionRewardSaleTiers?: unknown;
    expeditionRewardSalePriceLimits?: unknown;
    stashSorting?: boolean;
    gameplayData?: { gameplayBlockReason?: string };
    [key: string]: unknown;
};
type SettingsObservation = { data: Settings; revision: number };
type SaleIntent = { messageId: string; token: string } & (
    { action: 'reserve'; itemId: string; quantity: number } | { action: 'release' }
);
type Space = {
    isCapacityError: (error: unknown) => boolean;
    planPlacements: (stash: unknown, attachments: unknown) => Placement[] | null;
    placementBlocked?: (stash: unknown, attachments: unknown) => boolean;
    capacityFingerprint: (stash: unknown) => string;
    selectSale: (
        stash: unknown,
        attachments: unknown,
        keepRules?: unknown,
        tiers?: unknown,
        priceLimits?: unknown,
    ) => { itemId: string; quantity: number; totalCredits: number } | null;
};
type Options = {
    scope: () => Scope | null;
    allowed: () => boolean;
    store: {
        get: (keys: string[]) => Promise<Settings>;
        set: (values: Record<string, unknown>) => Promise<unknown>;
        rewardSaleIntent: (value: SaleIntent) => Promise<{ reserved?: boolean }>;
    };
    send: (type: string, data?: Record<string, unknown>) => void;
    owner?: () => string | null;
    busy?: () => boolean;
    localSorting?: () => boolean;
    now?: () => number;
    delay?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
    cancel?: (timer: ReturnType<typeof setTimeout>) => void;
    space?: Space;
    log?: (code: string) => void;
};

const sourceTypes = new Set(['EXPEDITION', 'DRONE_MISSION']);
const nativeMailReceiptId = /^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const sortProofLifetime = 30_000;
const sortProofReadCooldown = 15_000;
const confirmedSourceLimit = 128;
const settingsKeys = [
    'autoSendMerc',
    'autoDrone',
    'autoClaimOtherMailEnabled',
    'autoSellForExpeditionRewards',
    'expeditionRewardKeepRules',
    'expeditionRewardSaleTiers',
    'expeditionRewardSalePriceLimits',
    'stashSorting',
    'gameplayData',
];
const id = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9_-]{1,100}$/i.test(value);
const wireId = (value: unknown): value is string | number =>
    id(value) || (typeof value === 'number' && Number.isSafeInteger(value) && value > 0);
const normalizedId = (value: unknown) => wireId(value) ? String(value) : null;
const same = (a: Scope | null, b: Scope | null) =>
    !!a && !!b && a.accountId === b.accountId && a.documentId === b.documentId;
const atts = (message: Message) => (Array.isArray(message?.attachments) ? message.attachments : []);
const pendingItems = (message: Message) => atts(message).filter((item) => item && !item.claimedAt);
const attachmentKeys = (items: Attachment[]) => JSON.stringify(items.map((item) => String(item.id)));
const attachmentKey = (message: Message) => attachmentKeys(pendingItems(message));
const bonusSources=new Set(['QUEST','QUEST_REWARD','DAILY_REWARD','EVENT_REWARD','ACHIEVEMENT','ACHIEVEMENT_REWARD','SYSTEM_REWARD','GIFT','REWARD']);
function freeReward(value:Message|Attachment) {
    const data=value as Record<string,unknown>;
    return ['price','cost','fee','payment','payOnDelivery','cod','claimCost','amountDue','requiresPayment','requiresChoice','choices']
        .every(k=>data[k]==null || data[k]===false || data[k]===0 || data[k]==='0');
}
function sourceOf(message: Message): Info | null {
    const items = atts(message),
        first = items[0];
    if (first?.source && bonusSources.has(first.source) && freeReward(message) &&
        items.every(a=>a?.source===first.source && a.sourceId===first.sourceId && freeReward(a)) &&
        new Set(items.map(a=>String(a.id))).size===items.length) {
        return { source:'OTHER_REWARD',sourceId:message.id };
    }
    if (
        !first?.source ||
        !sourceTypes.has(first.source) ||
        !id(first.sourceId) ||
        !items.every((item) => item?.source === first.source && item.sourceId === first.sourceId)
    )
        return null;
    return { source: first.source, sourceId: first.sourceId };
}
function fields(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown> : null;
}

function rows(value: unknown): unknown[] | null {
    if (Array.isArray(value)) return value;
    const record = fields(value);
    return record ? Object.values(record) : null;
}

function readAttachment(value: unknown): Attachment | null {
    const record = fields(value);
    const attachmentId = record?.id ?? record?.attachmentId;
    if (!record || !wireId(attachmentId)) return null;
    return {
        ...record,
        id: attachmentId,
        source: typeof record.source === 'string' ? record.source : undefined,
        sourceId: normalizedId(record.sourceId) ?? undefined,
    };
}

function readMessage(value: unknown): Message | null {
    const record = fields(value);
    const messageId = normalizedId(record?.id ?? record?.messageId ?? record?.mailId);
    if (!record || !messageId) return null;
    const attachments = rows(record.attachments)?.map(readAttachment);
    return {
        ...record,
        id: messageId,
        status: typeof record.status === 'string' ? record.status.toUpperCase() : '',
        // A malformed attachment leaves the provenance of the entire mail unverified.
        attachments: attachments?.every((item) => item !== null) ? attachments : undefined,
    };
}

function mailState(value: unknown): Mail | null {
    const pending = [value];
    const seen = new Set<object>();
    while (pending.length) {
        const candidate = pending.pop();
        const record = fields(candidate);
        if (record) {
            if (seen.has(record)) continue;
            seen.add(record);
            pending.push(record.data, record.mail);
        }
        const raw = Array.isArray(candidate) ? candidate : rows(record?.messages);
        if (!raw) continue;
        const messages = raw.map(readMessage).filter((message) => message !== null);
        if (raw.length && !messages.length) continue;
        const count = record?.pendingCount;
        const pendingCount = typeof count === 'number' || (typeof count === 'string' && count.trim())
            ? Number(count) : NaN;
        return {
            ...record,
            messages,
            pendingCount: Number.isSafeInteger(pendingCount) && pendingCount >= 0
                ? pendingCount : messages.filter((message) => message.status === 'PENDING').length,
        };
    }
    return null;
}
const busyStash = (settings: Settings, stash: Stash | undefined) =>
    settings.stashSorting === true ||
    settings.gameplayData?.gameplayBlockReason === 'stash-sorting' ||
    !!stash?.sortingTable?.items?.length;
const stagedStock = (stash: Stash) =>
    !!stash.sortingTable?.items?.length || stash.items.some((item) => item?.location === 'sorting_table');
const canClaim = (info: Info, settings: Settings) =>
    info.source === 'OTHER_REWARD' ? settings.autoClaimOtherMailEnabled === true :
    info.source === 'EXPEDITION'
        ? settings.autoSendMerc?.autoClaim !== false
        : settings.autoDrone?.autoClaim !== false && settings.autoDrone?.paused !== true;
function create({
    scope,
    allowed,
    store,
    send,
    owner = () => null,
    busy = () => false,
    localSorting = () => false,
    now = Date.now,
    delay = setTimeout,
    cancel = clearTimeout,
    space = (globalThis as typeof globalThis & { Cor3StashSpace?: Space }).Cor3StashSpace,
    log = () => {},
}: Options) {
    let scopeForData: Scope | null = null,
        mail: Mail | null = null,
        stash: StashView | null = null,
        active: Work | null = null;
    let read: { work: Work; version: number; finish: (value: StashView | null) => void } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null,
        lastMailRead: number | null = null,
        noted: string | null | undefined;
    let stashVersion = 0,
        generation = 0,
        checking: object | null = null;
    let mailRevision = 0;
    let rewardSettingsRevision = 0, settingsRetryAt = 0, settingsRetryDelay = 0;
    let sortingStash: { staged: boolean; at: number } | null = null;
    let gameplaySortingAt: number | null = null, sortProofReadAt: number | null = null;
    let sortingUnconfirmedAfterReconnect = false;
    let saleTransport: { requestId: string; work: Work; notSent: boolean } | null = null;
    const blocked = new Map<
        string,
        { reason: Status; stash: string | undefined; remaining: string; mailRevision: number }
    >();
    const claimRetries = new Set<string>();
    const freshSaleProofRetries = new Set<string>();
    const claimed = new Set<string>();
    const confirmedSources = new Map<string, Info>();
    const preferredSource = new Map<string, string>();
    const watches = new Map<string, { source: string; manual: boolean; complete: boolean; messages: Set<string> }>();
    function valid(bound: Scope | null, epoch = generation) {
        return epoch === generation && allowed() && same(bound, scope());
    }
    function clearWarehouseProof() {
        stash = null;
        sortingStash = null;
        gameplaySortingAt = null;
        sortProofReadAt = null;
        sortingUnconfirmedAfterReconnect = false;
    }
    function reset() {
        generation++;
        if (timer !== null) cancel(timer);
        timer = null;
        if (read) read.finish(null);
        if (active?.wait) active.wait.finish({ status: 'unknown' });
        active = null;
        checking = null;
        read = null;
        mail = null;
        clearWarehouseProof();
        saleTransport = null;
        settingsRetryAt = 0;
        settingsRetryDelay = 0;
        lastMailRead = null;
        scopeForData = null;
        noted = undefined;
        blocked.clear();
        claimRetries.clear();
        freshSaleProofRetries.clear();
        claimed.clear();
        confirmedSources.clear();
        preferredSource.clear();
        watches.clear();
    }
    function current() {
        const next = scope();
        if (!next || !valid(next)) return null;
        if (!same(next, scopeForData)) {
            reset();
            scopeForData = { ...next };
        }
        return scopeForData;
    }
    let waitingForIdle = false;
    function wake(ms = 0, idle = false) {
        if (!current()) return;
        if (timer !== null) {
            if (!waitingForIdle || ms !== 0) return;
            cancel(timer);
        }
        waitingForIdle = idle;
        timer = delay(() => {
            timer = null;
            waitingForIdle = false;
            void pump();
        }, ms);
    }
    async function readSettings(bound: Scope, epoch: number): Promise<SettingsObservation | null> {
        const revision = rewardSettingsRevision;
        try {
            const settings = await store.get(settingsKeys);
            if (!valid(bound, epoch)) return null;
            return { data: settings, revision };
        } catch {
            if (valid(bound, epoch)) {
                settingsRetryDelay = Math.min(60000, settingsRetryDelay ? 2 * settingsRetryDelay : 5000);
                settingsRetryAt = now() + settingsRetryDelay;
                wake(settingsRetryDelay);
            }
            return null;
        }
    }
    function currentSettings(observation: SettingsObservation | null): Settings | null {
        if (!observation) return null;
        if (observation.revision === rewardSettingsRevision) return observation.data;
        wake();
        return null;
    }
    function permits(info: Info) {
        const endpoint = owner();
        if(info.source==='OTHER_REWARD')return !busy() && !endpoint;
        return !busy() && (!endpoint || endpoint === (info.source === 'EXPEDITION' ? 'auto-send' : 'auto-drone'));
    }
    function recentSortObservation(at: number, lifetime = sortProofLifetime) {
        const age = now() - at;
        return age >= 0 && age < lifetime;
    }
    function liveSortingHold() {
        return localSorting() || gameplaySortingAt !== null || sortingStash?.staged === true ||
            sortingUnconfirmedAfterReconnect;
    }
    function strictSortingHold(settings: Settings, warehouse = stash?.data) {
        return liveSortingHold() || busyStash(settings, warehouse);
    }
    function claimSortingHold(settings: Settings) {
        if (liveSortingHold()) return true;
        const hasRelease = sortingStash?.staged === false && recentSortObservation(sortingStash.at);
        return !hasRelease && busyStash(settings, stash?.data);
    }
    function requestSortProof() {
        if (localSorting() ||
            (gameplaySortingAt !== null && recentSortObservation(gameplaySortingAt)) ||
            (sortingStash?.staged === true && recentSortObservation(sortingStash.at)) ||
            (sortProofReadAt !== null && recentSortObservation(sortProofReadAt, sortProofReadCooldown))) return;
        sortProofReadAt = now();
        send('COR3_REQUEST_EXPEDITION_STASH_PROOF');
    }
    function manualClaim(info: Info): boolean {
        const watch = watches.get(info.sourceId);
        return watch?.source === info.source && watch.manual;
    }
    function notice(bound: Scope, code: string | null) {
        if (!valid(bound) || noted === code) return;
        noted = code;
        void store.set({ expeditionMailNotice: code }).catch(() => {});
        if (code) log(code);
    }
    function requestMail(force = false, afterCurrent = false) {
        const at = now();
        if (!current() || (!force && lastMailRead !== null && at >= lastMailRead && at - lastMailRead < 15000)) return;
        lastMailRead = at;
        send('COR3_REQUEST_EXPEDITION_MAIL', afterCurrent ? { afterCurrent: true } : undefined);
    }
    function completeSources(proven?: Message) {
        if (!mail) return;
        for (const [sourceId, watch] of watches) {
            if (watch.complete) continue;
            for (const message of proven ? [...mail.messages, proven] : mail.messages) {
                if (message.status === 'CLAIMED' && watch.messages.has(message.id)) claimed.add(message.id);
                const info = sourceOf(message);
                if (info?.sourceId !== sourceId || info.source !== watch.source) continue;
                watch.messages.add(message.id);
                if (message.status === 'CLAIMED') claimed.add(message.id);
            }
            if (!watch.messages.size || [...watch.messages].some((messageId) => !claimed.has(messageId))) continue;
            watch.complete = true;
            send('COR3_MAIL_CLAIMED', { source: watch.source, sourceId, assumed: false });
        }
    }
    function watch(source: string, sourceId: string, manual = false) {
        if (!current() || !sourceTypes.has(source) || !id(sourceId)) return;
        const existing = watches.get(sourceId);
        const prior = existing?.source === source ? existing : undefined;
        const messages = prior?.messages ?? new Set<string>();
        if (!prior) {
            for (const [messageId, info] of confirmedSources) {
                if (info.source === source && info.sourceId === sourceId) messages.add(messageId);
            }
        }
        preferredSource.set(source, sourceId);
        watches.set(sourceId, {
            source,
            manual: manual || prior?.manual === true,
            complete: prior?.complete === true,
            messages,
        });
        completeSources();
        const pending = mail?.messages.filter((message) => {
            if (message.status !== 'PENDING') return false;
            const info = sourceOf(message);
            return info?.source === source && info.sourceId === sourceId;
        });
        const available = pending?.some(message => !blocked.has(message.id) && !claimed.has(message.id));
        // A blocked PENDING snapshot must not suppress the read that verifies a later native claim.
        if (!watches.get(sourceId)?.complete && !available) {
            const newSourceWithoutMail = !prior && !pending?.length;
            requestMail(newSourceWithoutMail, newSourceWithoutMail);
        }
        wake();
    }
    function nextStash(work: Work, request: () => void, timeout = 12000) {
        return new Promise<StashView | null>((resolve) => {
            if (!valid(work.scope, work.epoch)) {
                resolve(null);
                return;
            }
            const version = stashVersion;
            const finish = (value: StashView | null) => {
                cancel(deadline);
                if (read?.finish === finish) read = null;
                resolve(value);
            };
            const deadline = delay(() => finish(null), timeout);
            read = { work, version, finish };
            request?.();
        });
    }
    function receiveStash(data: { stash: Stash; action: string; stashRevision?: number }) {
        if (
            !current() ||
            !Array.isArray(data.stash?.items) ||
            !['update.state', 'get.state', 'sell.item', 'move.item'].includes(data.action)
        )
            return;
        const warehouse = data.stash;
        const revision = Number.isSafeInteger(data.stashRevision) && (data.stashRevision ?? 0) > 0
            ? data.stashRevision : undefined;
        if (stagedStock(warehouse)) {
            sortingStash = { staged: true, at: now() };
        } else if (revision !== undefined && ['get.state', 'update.state'].includes(data.action) &&
            Array.isArray(warehouse.sortingTable?.items)) {
            sortingStash = { staged: false, at: now() };
            gameplaySortingAt = null;
            sortingUnconfirmedAfterReconnect = false;
        }
        let layoutKey: string | undefined;
        stash = {
            data: warehouse,
            at: now(),
            revision,
            get key() {
                return (layoutKey ??= `${revision === undefined ? 'unknown' : 'verified'}:${space?.capacityFingerprint?.(warehouse) ?? ''}`);
            },
        };
        stashVersion++;
        if (read && stashVersion > read.version && valid(read.work.scope, read.work.epoch)) read.finish(stash);
        wake();
    }
    function onGameplay(sorting: boolean) {
        if (!current()) return;
        if (sorting) {
            gameplaySortingAt = now();
            if (sortingStash?.staged === false) sortingStash = null;
        } else {
            if (gameplaySortingAt === null) return;
            gameplaySortingAt = null;
        }
        wake();
    }
    function onTransport() {
        if (!current()) return;
        const needsProof = sortingUnconfirmedAfterReconnect || gameplaySortingAt !== null || sortingStash?.staged === true;
        clearWarehouseProof();
        sortingUnconfirmedAfterReconnect = needsProof;
        wake();
    }
    function isCapacityFailure(error: GameError | undefined) {
        if (typeof error === 'string') return space?.isCapacityError(error) === true;
        return !!error && (space?.isCapacityError(error.code) === true || space?.isCapacityError(error.message) === true);
    }
    function outcome(wait: Wait, event: MailEvent): Outcome | null {
        if (event.action !== wait.action) return null;
        const data = event.data as ReceiptData | null;
        const requestMatches = event.requestId === wait.requestId;
        if (event.transport) {
            if (requestMatches && event.transport === 'sent') wait.sent = true;
            return requestMatches && event.transport === 'not-sent' ? { status: 'not-sent' } : null;
        }
        // Native replies assign their own UUIDv7 even when the command omits an ID.
        // For such replies require a sent command and exact message or attachment evidence.
        if (event.requestId && !requestMatches &&
            (!wait.sent || typeof event.requestId !== 'string' || !nativeMailReceiptId.test(event.requestId))) return null;
        const messageId = normalizedId(data?.messageId);
        const attachmentId = normalizedId(data?.attachmentId);
        if (data?.messageId != null && messageId !== wait.messageId) return null;
        if (data?.attachmentId != null && (attachmentId === null || !wait.attachments.has(attachmentId))) return null;
        const matches =
            requestMatches ||
            (wait.attachmentId === undefined
                ? messageId === wait.messageId
                : attachmentId === wait.attachmentId);
        const rows = data?.results;
        const relevant =
            Array.isArray(rows) && rows.length > 0 && rows.every((row) => {
                const key = normalizedId(row?.attachmentId);
                return key !== null && wait.attachments.has(key);
            });
        if ((!matches && !relevant) || (Array.isArray(rows) && rows.length > 0 && !relevant)) return null;
        if (event.error)
            return { status: isCapacityFailure(event.error) ? 'capacity' : 'rejected' };
        const confirmed: Outcome = { status: 'claimed', automaticReceipt: wait.automatic && (requestMatches || wait.sent) };
        if (relevant) {
            const successful = rows.filter((row) => String(row.status).toLowerCase() === 'claimed');
            if (new Set(successful.map((row) => normalizedId(row.attachmentId))).size === wait.attachments.size)
                return confirmed;
            if (successful.length) return { status: 'partial' };
            return {
                status: rows.some(row => isCapacityFailure(row.error) ||
                    [row.code, row.status, row.message, row.reason].some(isCapacityFailure)) ? 'capacity' : 'rejected',
            };
        }
        if (String(data?.status).toLowerCase() === 'claimed') return confirmed;
        return null;
    }
    function claim(work: Work, placement: Placement | null = null) {
        return new Promise<Outcome>((resolve) => {
            if (!valid(work.scope, work.epoch) || !permits(work.info)) {
                resolve({ status: 'deferred' });
                return;
            }
            const items = remaining(work);
            const attachmentId = placement?.attachmentId;
            if (!items.length || (placement && !items.some(item => String(item.id) === String(attachmentId)))) {
                resolve({ status: 'deferred' });
                return;
            }
            const ids = attachmentId !== undefined ? [attachmentId] : items.map((a) => a.id);
            const attachments = new Set(ids.map(String));
            if (
                !ids.length ||
                attachments.size !== ids.length ||
                !ids.every(wireId)
            ) {
                resolve({ status: 'unknown' });
                return;
            }
            const requestId = 'relay-mail-' + globalThis.crypto.randomUUID();
            const finish = (value: Outcome) => {
                cancel(deadline);
                if (work.wait?.finish === finish) work.wait = null;
                resolve(value);
            };
            const deadline = delay(() => finish({ status: 'unknown' }), 15000);
            const automatic = !manualClaim(work.info);
            work.wait = {
                requestId,
                automatic,
                sent: false,
                attachments,
                messageId: work.message.id,
                attachmentId: attachmentId === undefined ? undefined : String(attachmentId),
                action: placement ? 'claim.item' : 'claim.all',
                finish,
            };
            send(
                placement ? 'COR3_MAIL_CLAIM_ITEM' : 'COR3_MAIL_CLAIM_ALL',
                { ...(placement ?? { messageId: work.message.id }), requestId,
                    ...(automatic ? { automaticSource: work.info.source } : {}) },
            );
        });
    }
    function onMail(event: MailEvent) {
        const bound = current();
        if (!bound) return;
        const stateAction = event.action == null || event.action === 'update.state' || event.action === 'get.state';
        if (stateAction && event.error == null && event.transport == null) {
            const next = mailState(event.data);
            if (!next) return;
            mail = next;
            mailRevision++;
            void store.set({ mailData: mail, mailDataUpdatedAt: now() }).catch(() => {});
            const work = active;
            if (work?.wait && mail.messages.some((m) => m.id === work.message.id && m.status === 'CLAIMED'))
                work.wait.finish({ status: 'claimed', whole: true });
            for (const message of mail.messages) {
                const stopped = blocked.get(message.id);
                if (stopped?.reason === 'partial' && attachmentKey(message) !== stopped.remaining)
                    blocked.delete(message.id);
            }
            completeSources();
            wake();
            return true;
        }
        const work = active,
            wait = work?.wait;
        if (!work || !wait || !valid(work.scope, work.epoch)) return;
        const result = outcome(wait, event);
        if (result) {
            wait.finish(result);
            if (result.automaticReceipt) log('expedition-mail.claim-confirmed');
        } else if (!event.transport && event.action === wait.action) {
            if (!wait.unmatchedReplyLogged) {
                wait.unmatchedReplyLogged = true;
                log('expedition-mail.claim-reply-unmatched');
            }
            requestMail();
        }
    }
    function onSaleTransport(requestId: string, outcome: string) {
        if (outcome !== 'not-sent' || saleTransport?.requestId !== requestId) return;
        saleTransport.notSent = true;
        if (read?.work === saleTransport.work) read.finish(null);
    }
    function remaining(work: Work) {
        const latest = mail?.messages.find((m) => m.id === work.message.id && m.status === 'PENDING');
        if (!latest) return [];
        const info = sourceOf(latest);
        return info?.source === work.info.source && info.sourceId === work.info.sourceId ? pendingItems(latest) : [];
    }
    function retryWithFreshSaleProof(work: Work): Status {
        if (freshSaleProofRetries.has(work.message.id)) return 'capacity';
        freshSaleProofRetries.add(work.message.id);
        return 'deferred';
    }
    function freshStash(view: StashView | null): view is StashView {
        const at = now();
        return view !== null && at >= view.at && at - view.at < 5000;
    }
    function unsentSale(work: Work, observed: StashView, settingsRevision: number): Status {
        if (stash?.key !== observed.key || rewardSettingsRevision !== settingsRevision) return 'deferred';
        return stash?.revision !== observed.revision || !freshStash(observed) ? retryWithFreshSaleProof(work) : 'capacity';
    }
    async function makeSpace(work: Work, settings: Settings): Promise<Status> {
        const latest =
            freshStash(stash)
                ? stash
                : await nextStash(work, () => send('COR3_REQUEST_STASH'));
        if (!valid(work.scope, work.epoch)) return 'unknown';
        const items = remaining(work);
        if (!items.length) return 'unknown';
        const placements =
            latest && !strictSortingHold(settings, latest.data) ? space?.planPlacements?.(latest.data, items) : null;
        if (placements?.length) {
            let claimedPlacement = false;
            for (const placement of placements) {
                const latestRules = currentSettings(await readSettings(work.scope, work.epoch));
                if (
                    !latestRules ||
                    !valid(work.scope, work.epoch) ||
                    strictSortingHold(latestRules) ||
                    (!canClaim(work.info, latestRules) && !manualClaim(work.info))
                )
                    return claimedPlacement ? 'partial' : 'deferred';
                const result = await claim(work, placement);
                if (result.whole) return 'claimed';
                if (result.status !== 'claimed') return result.status === 'deferred' ? 'unknown' : result.status;
                claimedPlacement = true;
            }
            return 'claimed';
        }
        if (
            work.info.source==='OTHER_REWARD' ||
            settings.autoSellForExpeditionRewards !== true ||
            !canClaim(work.info, settings) ||
            !latest ||
            strictSortingHold(settings, latest.data) ||
            !permits(work.info)
        )
            return 'capacity';
        const attachmentSnapshot = JSON.stringify(items);
        const sale = space?.selectSale(
            latest.data, items, settings.expeditionRewardKeepRules, settings.expeditionRewardSaleTiers,
            settings.expeditionRewardSalePriceLimits,
        );
        if (!sale) return space?.placementBlocked?.(latest.data, items) ? 'sale-no-candidate' : 'capacity';
        const token = 'relay-sale-' + globalThis.crypto.randomUUID();
        const identity = { messageId: work.message.id, token };
        // Reserve before send. Legacy reservations still block a repeat after an unknown result.
        const transport = { requestId: token, work, notSent: false };
        let emitted = false;
        let mightOwn = true;
        try {
            const reservation = await store.rewardSaleIntent({
                action: 'reserve',
                ...identity,
                itemId: sale.itemId,
                quantity: sale.quantity,
            });
            mightOwn = reservation.reserved === true;
            if (!mightOwn) return 'capacity';
            const beforeConfirm = rewardSettingsRevision;
            const confirmed = currentSettings(await readSettings(work.scope, work.epoch));
            if (!confirmed || beforeConfirm !== rewardSettingsRevision) return 'deferred';
            const currentStash = stash;
            if (
                !valid(work.scope, work.epoch) ||
                confirmed.autoSellForExpeditionRewards !== true ||
                !canClaim(work.info, confirmed) ||
                strictSortingHold(confirmed) ||
                !permits(work.info) ||
                !currentStash ||
                currentStash.revision === undefined
            )
                return 'capacity';
            if (!freshStash(currentStash)) return retryWithFreshSaleProof(work);
            const currentItems = remaining(work);
            if (JSON.stringify(currentItems) !== attachmentSnapshot) return 'deferred';
            const freshCandidate = space?.selectSale(
                currentStash.data, currentItems, confirmed.expeditionRewardKeepRules, confirmed.expeditionRewardSaleTiers,
                confirmed.expeditionRewardSalePriceLimits,
            );
            if (freshCandidate?.itemId !== sale.itemId || freshCandidate.quantity !== sale.quantity) return 'deferred';
            const expectedStashRevision = currentStash.revision;
            saleTransport = transport;
            let after = await nextStash(work, () => {
                emitted = true;
                send('COR3_SELL_ITEM', {
                    itemId: sale.itemId,
                    quantity: sale.quantity,
                    requestId: token,
                    expectedStashRevision,
                });
            });
            if (!valid(work.scope, work.epoch)) return 'unknown';
            if (transport.notSent) return unsentSale(work, currentStash, beforeConfirm);
            // An intervening unchanged push is not confirmation. Wait for one fresh read at most.
            if (after?.data.items.some((item) => item?.id === sale.itemId))
                after = await nextStash(work, () => send('COR3_REQUEST_STASH'));
            if (!valid(work.scope, work.epoch)) return 'unknown';
            if (transport.notSent) return unsentSale(work, currentStash, beforeConfirm);
            if (
                !after ||
                after.data.items.some((item) => item?.id === sale.itemId) ||
                !space?.planPlacements?.(after.data, remaining(work))?.length
            )
                return 'sale-unknown';
            notice(work.scope, 'expedition-mail.space-cleared');
            const latestRules = currentSettings(await readSettings(work.scope, work.epoch));
            if (
                !latestRules ||
                !valid(work.scope, work.epoch) ||
                !canClaim(work.info, latestRules) ||
                strictSortingHold(latestRules)
            )
                return 'deferred';
            return (await claim(work)).status;
        } finally {
            if (saleTransport === transport) saleTransport = null;
            if (mightOwn && (!emitted || transport.notSent) && same(work.scope, scope()))
                await store.rewardSaleIntent({ action: 'release', ...identity }).catch(() => {});
        }
    }
    async function pump() {
        const bound = current();
        if (active || !bound || !mail) return;
        const waitForSettings = settingsRetryAt - now();
        if (waitForSettings > 0) { wake(Math.min(settingsRetryDelay, waitForSettings)); return; }
        const entries = mail.messages
            .filter((m) => id(m?.id) && m.status === 'PENDING' && !claimed.has(m.id))
            .map((message) => ({ message, info: sourceOf(message) }))
            .filter((x): x is { message: Message; info: Info } => !!x.info);
        if (!entries.length) return;
        const available = entries.filter(({ message, info }) => {
            const previous = blocked.get(message.id);
            return (
                permits(info) &&
                (!previous ||
                    (['capacity', 'sale-unknown', 'sale-no-candidate'].includes(previous.reason) && previous.stash !== stash?.key) ||
                    (previous.reason === 'not-sent' &&
                        previous.mailRevision < mailRevision &&
                        !claimRetries.has(message.id)))
            );
        });
        if (!available.length) {
            if (entries.some((x) => !permits(x.info))) wake(5000,true);
            return;
        }
        if (checking) return;
        const epoch = generation;
        const ticket = {};
        checking = ticket;
        let observation: SettingsObservation | null;
        try {
            observation = await readSettings(bound, epoch);
        } finally {
            if (checking === ticket) checking = null;
        }
        const settings = currentSettings(observation);
        if (!settings || active || !valid(bound, epoch)) return;
        const ready = ({ message, info }: (typeof available)[number]) =>
            (canClaim(info, settings) || manualClaim(info)) &&
            mail?.messages.some((m) => m.id === message.id && m.status === 'PENDING');
        const chosen = available.find(entry =>
            preferredSource.get(entry.info.source) === entry.info.sourceId && ready(entry)) ??
            available.find(entry=>entry.info.source!=='OTHER_REWARD'&&ready(entry)) ??
            available.find(ready);
        if (!chosen?.info || !permits(chosen.info)) return;
        if (claimSortingHold(settings)) {
            notice(bound, 'expedition-mail.sorting');
            requestSortProof();
            return;
        }
        if (noted === 'expedition-mail.sorting') notice(bound, null);
        const work: Work = { scope: bound, epoch, message: chosen.message, info: chosen.info, wait: null };
        if (blocked.get(work.message.id)?.reason === 'not-sent') claimRetries.add(work.message.id);
        active = work;
        try {
            const needsWarehouse = work.info.source!=='OTHER_REWARD' && settings.autoSellForExpeditionRewards === true && !freshStash(stash) &&
                !strictSortingHold(settings);
            if (needsWarehouse) await nextStash(work, () => send('COR3_REQUEST_STASH'));
            if (!valid(bound, epoch) || !permits(work.info)) return;
            const rules = needsWarehouse ? currentSettings(await readSettings(bound, epoch)) : settings;
            if (
                !rules ||
                !valid(bound, epoch) ||
                claimSortingHold(rules) ||
                !permits(work.info) ||
                (!canClaim(work.info, rules) && !manualClaim(work.info))
            )
                return;
            const warehouse = freshStash(stash) ? stash.data : undefined;
            const items = remaining(work);
            if (!items.length) return;
            const cells = items.reduce((sum, a) => sum + (Number(a.width) || 1) * (Number(a.height) || 1), 0);
            const lacksSpace =
                typeof warehouse?.maxCapacity === 'number' &&
                typeof warehouse.currentUsage === 'number' &&
                warehouse.maxCapacity - warehouse.currentUsage < cells;
            const blockedByLayout = stash?.revision !== undefined && warehouse &&
                space?.placementBlocked?.(warehouse,items);
            let result = lacksSpace || blockedByLayout ? 'capacity' : (await claim(work)).status;
            if (result === 'capacity' && valid(bound, work.epoch) && !strictSortingHold(rules))
                result = await makeSpace(work, rules);
            if (!valid(bound, work.epoch) || result === 'deferred') return;
            settingsRetryAt = 0;
            settingsRetryDelay = 0;
            if (result === 'claimed') {
                claimed.add(work.message.id);
                confirmedSources.set(work.message.id, work.info);
                if (confirmedSources.size > confirmedSourceLimit) {
                    const oldest = confirmedSources.keys().next().value;
                    if (oldest !== undefined) confirmedSources.delete(oldest);
                }
                blocked.delete(work.message.id);
                claimRetries.delete(work.message.id);
                freshSaleProofRetries.delete(work.message.id);
                completeSources(work.message);
                notice(bound, null);
            } else {
                blocked.set(work.message.id, {
                    reason: result,
                    stash: stash?.key,
                    remaining: attachmentKey(work.message),
                    mailRevision,
                });
                notice(
                    bound,
                    result === 'capacity'
                        ? 'expedition-mail.capacity'
                        : ['sale-unknown', 'sale-no-candidate'].includes(result)
                          ? 'expedition-mail.' + result
                          : result === 'rejected'
                            ? 'expedition-mail.claim-rejected'
                            : 'expedition-mail.claim-unconfirmed',
                );
                if (
                    result === 'partial' &&
                    attachmentKey(work.message) !== attachmentKeys(remaining(work))
                )
                    blocked.delete(work.message.id);
                if (result === 'not-sent' && !claimRetries.has(work.message.id)) requestMail(true);
                else if (!['capacity', 'sale-unknown', 'sale-no-candidate'].includes(result)) requestMail();
            }
        } catch {
            if (valid(bound, work.epoch) && work.message) {
                blocked.set(work.message.id, {
                    reason: 'unknown',
                    stash: stash?.key,
                    remaining: attachmentKey(work.message),
                    mailRevision,
                });
                notice(bound, 'expedition-mail.claim-unconfirmed');
            }
        } finally {
            if (active === work) {
                active = null;
                wake(650);
            }
        }
    }
    function settingsChanged(changes: Partial<{ [Key in keyof Settings]: { oldValue?: Settings[Key]; newValue?: Settings[Key] } }>) {
        const changedRules = ['expeditionRewardKeepRules', 'expeditionRewardSaleTiers', 'expeditionRewardSalePriceLimits']
            .some(key => Object.hasOwn(changes, key));
        const merc = changes.autoSendMerc, drone = changes.autoDrone, gameplay = changes.gameplayData;
        const mercClaimChanged = merc?.oldValue?.autoClaim !== merc?.newValue?.autoClaim;
        const droneClaimChanged = drone?.oldValue?.autoClaim !== drone?.newValue?.autoClaim ||
            drone?.oldValue?.paused !== drone?.newValue?.paused;
        const sortingChanged = gameplay?.oldValue?.gameplayBlockReason !== gameplay?.newValue?.gameplayBlockReason &&
            (gameplay?.oldValue?.gameplayBlockReason === 'stash-sorting' || gameplay?.newValue?.gameplayBlockReason === 'stash-sorting');
        if (changes.stashSorting?.newValue === true && changes.stashSorting.oldValue !== true && sortingStash?.staged === false)
            sortingStash = null;
        if (changedRules || changes.autoClaimOtherMailEnabled || changes.autoSellForExpeditionRewards || changes.stashSorting || mercClaimChanged || droneClaimChanged || sortingChanged)
            rewardSettingsRevision++;
        if (changes.autoSellForExpeditionRewards?.newValue === true || changedRules ||
            (mercClaimChanged && merc?.newValue?.autoClaim !== false) ||
            (droneClaimChanged && drone?.newValue?.autoClaim !== false && drone?.newValue?.paused !== true) ||
            (changes.stashSorting && changes.stashSorting.newValue !== true) ||
            (sortingChanged && gameplay?.newValue?.gameplayBlockReason !== 'stash-sorting')) {
            for (const [key, value] of blocked) if (value.reason === 'capacity' || value.reason === 'sale-no-candidate') blocked.delete(key);
        }
        if (settingsKeys.some((key) => Object.hasOwn(changes, key))) wake();
    }
    return Object.freeze({
        onMail,
        onGameplay,
        onTransport,
        receiveStash,
        onSaleTransport,
        watch,
        requestMail,
        settingsChanged,
        wake,
        reset,
        debug: () => ({
            pending: mail?.pendingCount ?? null,
            active: active?.message?.id ?? null,
            queue:
                mail?.messages.filter((m) => m?.status === 'PENDING' && !!sourceOf(m) && !claimed.has(m.id)).length ??
                0,
        }),
    });
}
Object.assign(globalThis, { Cor3ExpeditionMailbox: Object.freeze({ create }) });
