// ws-messages.js — WebSocket message logging via IndexedDB (content script context)
// Runs on cor3.gg origin. Writes immediately on each message. Purges entries >24h old.

const COR3_WS_DB_NAME = 'cor3_ws_db';
const COR3_WS_DB_VERSION = 2;
const COR3_WS_STORE = 'messages';
const COR3_WS_LOGS_STORE = 'logs';
const COR3_WS_MAX_AGE = 24 * 60 * 60 * 1000;
const COR3_WS_MAX_ENTRIES = 30000;
const COR3_WS_LOGS_MAX_ENTRIES = 30000;
const COR3_WS_MAX_PENDING = 128;
const COR3_WS_MAX_MESSAGE = 8192;
const COR3_WS_LOG_CATEGORIES = new Set(['ext-console', 'page-console', 'auto-jobs', 'auto-valuable', 'error-logs']);
const COR3_WS_LOG_LEVELS = new Set(['log', 'debug', 'info', 'warn', 'error', 'success']);

let _wsDbInstance = null;
let _wsOpening = null;
let _wsLastPurge = 0;
let _wsLastWarning = -Infinity;
const _wsPendingWrites = new Map();

function _wsWriteWarning() {
    const now = Date.now();
    if (now >= _wsLastWarning && now - _wsLastWarning < 60000) return;
    _wsLastWarning = now;
    console.log('[COR3 WS-Log] Local diagnostic storage is unavailable.');
}

function _wsInvalidateDb(db = _wsDbInstance) {
    if (_wsDbInstance === db) _wsDbInstance = null;
}

function _wsOpenDb() {
    if (_wsDbInstance) {
        // Verify the cached connection is still usable
        try {
            if (!_wsDbInstance.objectStoreNames.contains(COR3_WS_STORE)) {
                _wsInvalidateDb();
            }
        } catch (e) {
            // Connection is dead (InvalidStateError) — reopen
            _wsInvalidateDb();
        }
    }
    if (_wsDbInstance) return Promise.resolve(_wsDbInstance);
    if (_wsOpening) return _wsOpening;
    let req;
    try {
        req = indexedDB.open(COR3_WS_DB_NAME, COR3_WS_DB_VERSION);
    } catch (error) {
        return Promise.reject(error);
    }
    const opening = new Promise((resolve, reject) => {
        // A blocked upgrade can complete later. Fail pending writes promptly while
        // tracking the same request until the browser settles it.
        req.onblocked = () => reject(new Error('Diagnostic database upgrade blocked'));
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(COR3_WS_STORE)) {
                const store = db.createObjectStore(COR3_WS_STORE, { keyPath: 'id', autoIncrement: true });
                store.createIndex('timestamp', 'timestamp', { unique: false });
            }
            if (!db.objectStoreNames.contains(COR3_WS_LOGS_STORE)) {
                const logStore = db.createObjectStore(COR3_WS_LOGS_STORE, { keyPath: 'id', autoIncrement: true });
                logStore.createIndex('timestamp', 'timestamp', { unique: false });
                logStore.createIndex('category', 'category', { unique: false });
                logStore.createIndex('cat_ts', ['category', 'timestamp'], { unique: false });
            }
        };
        req.onsuccess = (e) => {
            const db = e.target.result;
            _wsDbInstance = db;
            const disconnected = () => { if (_wsDbInstance === db) _wsInvalidateDb(); };
            db.onclose = disconnected;
            db.onversionchange = () => { db.close(); disconnected(); };
            _wsOpening = null;
            resolve(db);
        };
        req.onerror = (e) => {
            _wsOpening = null;
            reject(e.target.error);
        };
    });
    _wsOpening = opening;
    return opening;
}

function _wsTransactionDone(tx) {
    return new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = tx.onerror = () => reject(tx.error || new Error('Log transaction aborted'));
    });
}

async function _wsPruneStore(db, name, limit, cutoff) {
    // Index.getAllKeys returns primary keys without cloning archived message bodies.
    const tx = db.transaction(name, 'readwrite');
    const store = tx.objectStore(name);
    const expired = store.index('timestamp').getAllKeys(IDBKeyRange.upperBound(cutoff, true), 512);
    expired.onsuccess = () => {
        for (const key of expired.result) store.delete(key);
        const count = store.count();
        count.onsuccess = () => {
            const excess = count.result - limit;
            if (excess <= 0) return;
            // IDs are auto-incremented. Find the last excess key and delete the prefix
            // under the same transaction, including after a concurrent clear or a gap.
            const cursor = store.openKeyCursor();
            let advance = excess - 1;
            cursor.onsuccess = () => {
                const row = cursor.result;
                if (!row) return;
                if (advance) {
                    const skip = advance;
                    advance = 0;
                    row.advance(skip);
                } else {
                    store.delete(IDBKeyRange.upperBound(row.primaryKey));
                }
            };
        };
    };
    await _wsTransactionDone(tx);
}

let _wsPurgeRunning = false;
async function _wsPurgeOld() {
    const now = Date.now();
    const elapsed = now - _wsLastPurge;
    if (_wsPurgeRunning || (elapsed >= 0 && elapsed < 60000)) return;
    _wsPurgeRunning = true;
    _wsLastPurge = now;
    try {
        const db = await _wsOpenDb();
        const cutoff = new Date(now - COR3_WS_MAX_AGE).toISOString();
        await _wsPruneStore(db, COR3_WS_STORE, COR3_WS_MAX_ENTRIES, cutoff);
        await _wsPruneStore(db, COR3_WS_LOGS_STORE, COR3_WS_LOGS_MAX_ENTRIES, cutoff);
    } catch (e) {
        _wsWriteWarning();
    } finally {
        _wsPurgeRunning = false;
    }
}

function _sanitizeWsMessage(value) {
    const message = globalThis.Cor3RunLog?.diagnosticMessage?.(value) ?? '[Log redaction unavailable]';
    return message.slice(0, COR3_WS_MAX_MESSAGE);
}

async function _wsSaveLog(store, metadata, message) {
    const pending = _wsPendingWrites.get(store) ?? 0;
    if (pending >= COR3_WS_MAX_PENDING) return;
    _wsPendingWrites.set(store, pending + 1);
    try {
        const entry = {
            timestamp: new Date().toISOString(),
            ...metadata,
            message: _sanitizeWsMessage(message)
        };
        for (let attempt = 0; attempt < 2; attempt++) {
            const db = await _wsOpenDb();
            try {
                const tx = db.transaction(store, 'readwrite');
                tx.objectStore(store).add(entry);
                await _wsTransactionDone(tx);
                void _wsPurgeOld();
                return;
            } catch (error) {
                if (attempt || (error?.name !== 'NotFoundError' && error?.name !== 'InvalidStateError')) {
                    throw error;
                }
                _wsInvalidateDb(db);
                db.close();
            }
        }
    } catch {
        _wsWriteWarning();
    } finally {
        _wsPendingWrites.set(store, (_wsPendingWrites.get(store) ?? 1) - 1);
    }
}

function cor3LogWsMessage(direction, message) {
    if (direction !== 'received' && direction !== 'sent') return Promise.resolve();
    return _wsSaveLog(COR3_WS_STORE, { direction }, message);
}

async function cor3ClearWsMessages() {
    try {
        const db = await _wsOpenDb();
        const tx = db.transaction(COR3_WS_STORE, 'readwrite');
        tx.objectStore(COR3_WS_STORE).clear();
        await _wsTransactionDone(tx);
        console.log('[COR3 WS-Log] All messages cleared');
    } catch (e) {
        _wsWriteWarning();
    }
}

function cor3LogEntry(category, message, level) {
    if (!COR3_WS_LOG_CATEGORIES.has(category)) return Promise.resolve();
    return _wsSaveLog(COR3_WS_LOGS_STORE, {
        category,
        level: COR3_WS_LOG_LEVELS.has(level) ? level : 'info'
    }, message);
}

async function cor3ClearLogsByCategory(category) {
    try {
        const db = await _wsOpenDb();
        const tx = db.transaction(COR3_WS_LOGS_STORE, 'readwrite');
        const idx = tx.objectStore(COR3_WS_LOGS_STORE).index('category');
        const range = IDBKeyRange.only(category);
        const req = idx.openCursor(range);
        req.onsuccess = (e) => {
            const cursor = e.target.result;
            if (cursor) { cursor.delete(); cursor.continue(); }
        };
        await _wsTransactionDone(tx);
        console.log('[COR3 WS-Log] Cleared logs for category:', category);
    } catch (e) {
        _wsWriteWarning();
    }
}


