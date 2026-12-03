"use strict";
(() => {
  // relay/src/background-page-recovery.ts
  var alarmName = "cor3-background-page-recovery";
  var option = "pageAutoReloadEnabled";
  var profileKey = "cor3CenterBrowserAccount";
  var queueKey = "networkRuntimeStatus";
  var receiptKey = "backgroundPageRecoveryAttempt";
  var lockKeys = ["autoJobsRunning", "valuableSearchRunning", "valuableSellerRunning", "forceMaintenanceInProgress", "dailyHackRunLock"];
  var healthyDelay = 9e4;
  var stallDelay = 3 * 6e4;
  var parkDelay = 3 * 6e4;
  var idleProofMaxAge = 5 * 6e4;
  var cooldown = 30 * 6e4;
  var probeTimeout = 5e3;
  var record = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
  var scope = (target, key) => `center:${target.accountId}:${key}`;
  var frame = (target) => target.browserDocumentId ? { documentId: target.browserDocumentId } : { frameId: 0 };
  function installBackgroundPageRecovery(api2, binding, { now = Date.now, log = (message) => console.warn(`[COR3 Relay] ${message}`) } = {}) {
    let watch = null;
    let flight = null;
    let scheduled = Promise.resolve();
    function clearIdle(entry) {
      entry.generation++;
      entry.idleAt = entry.firstMissAt = null;
      const port = entry.port;
      delete entry.port;
      delete entry.portReady;
      try {
        port?.disconnect();
      } catch {
      }
    }
    function current(entry, generation) {
      const latest = binding.recoveryTarget();
      const target = entry.target;
      return watch === entry && entry.generation === generation && !!latest && latest.epoch === target.epoch && latest.tabId === target.tabId && latest.windowId === target.windowId && latest.url === target.url && latest.accountId === target.accountId && latest.documentId === target.documentId && latest.browserDocumentId === target.browserDocumentId;
    }
    function schedule(entry, delay) {
      const when = now() + delay;
      scheduled = scheduled.then(async () => {
        if (watch !== entry) return;
        if (!entry || entry.attempted) {
          await api2.alarms.clear(alarmName);
        } else {
          await api2.alarms.create(alarmName, { when });
        }
      }).catch(() => {
      });
    }
    function start() {
      if (watch) clearIdle(watch);
      const target = binding.recoveryTarget();
      watch = target ? { target, generation: 0, idleAt: null, firstMissAt: null, attempted: false } : null;
      schedule(watch, 3e4);
    }
    async function backgroundTab(target) {
      const [tab, window] = await Promise.all([api2.tabs.get(target.tabId), api2.windows.get(target.windowId)]);
      return tab.id === target.tabId && tab.windowId === target.windowId && tab.url === target.url && (tab.pendingUrl === void 0 || tab.pendingUrl === target.url) && tab.status === "complete" && !tab.discarded && tab.frozen !== true && window.id === target.windowId && window.type === "normal" && (tab.active === false || window.focused === false && window.state === "minimized");
    }
    async function readState(target) {
      return api2.storage.local.get([
        profileKey,
        "helperMode",
        scope(target, option),
        scope(target, queueKey),
        scope(target, receiptKey),
        ...lockKeys.map((key) => scope(target, key))
      ]);
    }
    function enabled(target, state) {
      const profile = record(state[profileKey]);
      return profile.version === 1 && profile.accountId === target.accountId && state.helperMode !== true && state[scope(target, option)] !== false;
    }
    function hasWork(target, state, idleAt) {
      if (lockKeys.some((key) => Boolean(state[scope(target, key)]))) return true;
      const value = state[scope(target, queueKey)];
      if (value === void 0) return false;
      const queue = record(value);
      if (queue.accountId !== target.accountId || queue.documentId !== target.documentId || typeof queue.updatedAt !== "number" || !Number.isFinite(queue.updatedAt)) return true;
      return queue.updatedAt >= idleAt && (queue.active !== null || queue.lease !== null || queue.blocked !== null || !Array.isArray(queue.queued) || queue.queued.length !== 0);
    }
    function available(target, state) {
      const attempt = record(state[scope(target, receiptKey)]);
      const attemptedDocument = attempt.documentId === target.documentId || target.browserDocumentId !== null && attempt.browserDocumentId === target.browserDocumentId;
      return !attemptedDocument && (attempt.at === void 0 || typeof attempt.at === "number" && Number.isFinite(attempt.at) && now() - attempt.at >= cooldown);
    }
    async function waitFor(call) {
      let timer;
      try {
        const expired = new Promise((resolve) => {
          timer = setTimeout(() => resolve({ kind: "timeout" }), probeTimeout);
        });
        const response = call().then((value) => ({ kind: "reply", value }));
        return await Promise.race([expired, response]);
      } catch {
        return { kind: "unavailable" };
      } finally {
        clearTimeout(timer);
      }
    }
    function connect(entry) {
      if (entry.portReady) return entry.portReady;
      const { target } = entry;
      const port = api2.tabs.connect(target.tabId, { name: alarmName, ...frame(target) });
      entry.port = port;
      entry.portReady = new Promise((resolve) => {
        port.onDisconnect.addListener(() => {
          void api2.runtime.lastError;
          resolve(false);
          if (entry.port === port) clearIdle(entry);
        });
        port.onMessage.addListener((message) => {
          if (entry.port !== port) return;
          const { type, accountId, documentId } = record(message);
          if (type === "ready") {
            const matches = accountId === target.accountId && documentId === target.documentId;
            resolve(matches);
            if (!matches) clearIdle(entry);
          }
          if (type === "unsafe") clearIdle(entry);
        });
      });
      return entry.portReady;
    }
    function rememberIdle(entry, response) {
      const reply = record(response);
      const { target } = entry;
      if (reply.documentId !== target.documentId || reply.accountId !== target.accountId || reply.hidden !== true || reply.idle !== true) {
        clearIdle(entry);
        return;
      }
      entry.idleAt = now();
      entry.firstMissAt = null;
    }
    async function recover(entry, generation) {
      const { target, idleAt, port } = entry;
      const valid = () => current(entry, generation) && !entry.attempted && !!port && idleAt !== null && now() >= idleAt && now() - idleAt <= idleProofMaxAge;
      if (!valid() || idleAt === null) return;
      const [before, safe] = await Promise.all([readState(target), backgroundTab(target)]);
      if (!valid() || !safe || !enabled(target, before) || hasWork(target, before, idleAt) || !available(target, before)) return;
      await api2.storage.local.set({ [scope(target, receiptKey)]: {
        at: now(),
        documentId: target.documentId,
        browserDocumentId: target.browserDocumentId
      } });
      const [after, stillSafe] = await Promise.all([readState(target), backgroundTab(target)]);
      if (!valid() || !stillSafe || !enabled(target, after) || hasWork(target, after, idleAt)) return;
      entry.attempted = true;
      try {
        await api2.tabs.reload(target.tabId);
        log("Reload requested for an unresponsive background game page.");
      } catch {
        log("Background game page reload could not be confirmed.");
      }
    }
    async function check(entry) {
      const { target, generation, idleAt } = entry;
      if (!current(entry, generation) || entry.attempted) return parkDelay;
      const [state, eligible] = await Promise.all([readState(target), backgroundTab(target)]);
      if (!current(entry, generation)) return parkDelay;
      if (!enabled(target, state) || !eligible || !available(target, state) || idleAt !== null && hasWork(target, state, idleAt)) {
        clearIdle(entry);
        return parkDelay;
      }
      const ready = await waitFor(() => connect(entry));
      if (!current(entry, generation)) return parkDelay;
      if (ready.kind !== "reply" || !ready.value) {
        clearIdle(entry);
        return parkDelay;
      }
      const result = await waitFor(() => api2.tabs.sendMessage(target.tabId, {
        type: "cor3-background-page-recovery-probe",
        documentId: target.documentId
      }, frame(target)));
      if (!current(entry, generation)) return parkDelay;
      if (result.kind === "reply") {
        rememberIdle(entry, result.value);
        return healthyDelay;
      }
      if (result.kind !== "timeout" || idleAt === null || !entry.port || now() < idleAt || now() - idleAt > idleProofMaxAge) {
        clearIdle(entry);
        return parkDelay;
      }
      if (entry.firstMissAt === null) {
        entry.firstMissAt = now();
        return stallDelay;
      }
      const remaining = stallDelay - (now() - entry.firstMissAt);
      if (remaining > 0) return Math.max(3e4, remaining);
      await recover(entry, generation);
      clearIdle(entry);
      return parkDelay;
    }
    api2.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name !== alarmName || !watch || flight === watch) return;
      const entry = watch;
      flight = entry;
      void check(entry).catch(() => {
        clearIdle(entry);
        return parkDelay;
      }).then((delay) => schedule(entry, delay)).finally(() => {
        if (flight === entry) flight = null;
      });
    });
    api2.storage.onChanged.addListener((changes, area) => {
      const entry = watch;
      if (area !== "local" || !entry) return;
      const { target, idleAt } = entry;
      const changed = (key) => Object.hasOwn(changes, key);
      if (changed("helperMode") || changed(profileKey) || changed(scope(target, option)) || lockKeys.some((key) => changed(scope(target, key)))) {
        clearIdle(entry);
      } else if (idleAt !== null && changed(scope(target, queueKey)) && hasWork(target, { [scope(target, queueKey)]: record(changes[scope(target, queueKey)]).newValue }, idleAt)) {
        clearIdle(entry);
      }
    });
    api2.tabs.onActivated?.addListener(({ windowId }) => {
      if (watch?.target.windowId === windowId) clearIdle(watch);
    });
    api2.tabs.onUpdated?.addListener((id, change) => {
      if (watch?.target.tabId === id && (change.discarded !== void 0 || change.frozen !== void 0)) clearIdle(watch);
    });
    api2.windows.onFocusChanged?.addListener((id) => {
      if (watch?.target.windowId === id) clearIdle(watch);
    });
    binding.onBound(start);
    binding.onRevoke(start);
    start();
  }
  var host = globalThis;
  var api = host.browser ?? host.chrome;
  if (typeof api?.tabs?.connect === "function" && typeof api.alarms?.create === "function" && host.Cor3CenterBinding) {
    installBackgroundPageRecovery(api, host.Cor3CenterBinding);
  }
})();
