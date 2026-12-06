"use strict";
(() => {
  // relay/src/page-lifetime.ts
  var record = (x) => x && typeof x === "object" && !Array.isArray(x) ? x : {};
  var count = (x) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null;
  function visible(node) {
    const style = getComputedStyle(node);
    return node.getClientRects().length > 0 && style.display !== "none" && style.visibility !== "hidden" && style.visibility !== "collapse";
  }
  var windowTitle = '[data-component-name="ApplicationTitleText"]';
  var windowShell = '[data-component-name="ApplicationWindow"]';
  var terminalName = /^(?:terminal hack|终端入侵|终端破解)$/i;
  var partitionName = /^(?:data partition|数据分区)$/i;
  var timedTitle = /^(?:terminal hack|ice wall break|signal decode|data partition|sudoku|终端入侵|终端破解|ICE WALL 破解|信号解码|数据分区|数独)$/i;
  var activitySelectors = [
    "IceWallBreakApplication",
    "ConfigHackApplication",
    "DecryptionApplication",
    "SimpleDecryptApplication",
    "SimpleDecryptionApplication"
  ].flatMap(
    (name) => ['[data-component-name="' + name + '"]', '[data-sentry-component="' + name + '"]']
  ).concat('[data-component-name*="SimpleHack"]', '[data-sentry-component*="SimpleHack"]', 'iframe[src*="/games/"]', windowTitle).join(",");
  function timedWindows() {
    const games = [], shells = [];
    for (const el of document.querySelectorAll(activitySelectors)) {
      if (el.matches(windowTitle)) {
        if (!timedTitle.test(el.textContent?.trim() || "")) continue;
        const shell = el.closest(windowShell);
        if (shell && visible(el)) shells.push(shell);
      } else if (visible(el)) games.push(el);
    }
    return games.concat(shells.filter((shell) => !games.some((game) => shell.contains(game))));
  }
  var connectionLine = /^(?:(?:re)?connecting to (?:the )?server|(?:正在|尝试)?(?:重新)?连接(?:到)?服务器)[.。…!！\s]*$/i;
  var terminalComponent = '[data-component-name="ConfigHackApplication"],[data-sentry-component="ConfigHackApplication"]';
  var iceComponent = '[data-component-name="IceWallBreakApplication"],[data-sentry-component="IceWallBreakApplication"]';
  var iceName = /^(?:ice wall break|ICE WALL 破解)$/i;
  var iceConnection = /^(?:awaiting secure channel|等待安全通道|等待安全信道)[.。…!！\s]*$/i;
  var protectedContent = [
    "iframe",
    "canvas",
    'svg[role="grid"]',
    "input",
    "select",
    "textarea",
    "[contenteditable=true]",
    '[role="timer"]',
    '[role="grid"]',
    '[role="log"]',
    "button",
    '[role="button"]',
    ...["Timer", "Countdown", "WallBoard", "History", "EventLog"].flatMap((part) => ["data-component-name", "data-sentry-component", "data-sentry-element"].map((attribute) => "[" + attribute + '*="' + part + '"]'))
  ].join(",");
  function recoveryVisible(node) {
    if (!node.getClientRects().length) return false;
    let depth = 0;
    for (let parent = node; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (++depth > 128 || parent.hasAttribute?.("hidden") || parent.hasAttribute?.("inert") || parent.getAttribute?.("aria-hidden") === "true" || style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" || Number(style.opacity) === 0) return false;
    }
    return true;
  }
  function waitingMarker(app, component, titlePattern, messagePattern, protectedSelector = protectedContent) {
    if (!recoveryVisible(app)) return null;
    const shell = app.closest(windowShell);
    const title = shell?.querySelector(windowTitle);
    const matchesTitle = !!title && titlePattern.test(title.textContent?.trim() || "");
    if (!(component && app.matches(component)) && !(app === shell && matchesTitle)) return null;
    if (title && !matchesTitle) return null;
    const root = shell || app;
    const header = title?.closest('[data-sentry-element="ApplicationHeaderStyled"]') || title?.closest('[data-component-name="ApplicationTitle"]') || title;
    const hasPlayControls = Array.from(root.querySelectorAll(protectedSelector)).some((el) => !header?.contains(el) && visible(el));
    if (hasPlayControls) return null;
    let body = root.innerText.trim();
    if (header) {
      const heading = header.innerText.trim();
      if (!heading || !body.startsWith(heading)) return null;
      body = body.slice(heading.length).trim();
    }
    if (!messagePattern.test(body)) return null;
    return root;
  }
  function terminalWait(app) {
    return waitingMarker(app, terminalComponent, terminalName, connectionLine);
  }
  function emptyIce(app) {
    return !!waitingMarker(app, iceComponent, iceName, iceConnection);
  }
  function partitionWait(app) {
    return waitingMarker(app, null, partitionName, connectionLine, protectedContent + ',svg,[role="gridcell"],[data-component-name*="Board"],[data-sentry-element*="Grid"],[data-sentry-component*="Board"]');
  }
  function readRecovery(owner) {
    if (owner === "initial-fetch") return "startup-read";
    if (owner === "manual-market:roster-home" || owner === "manual-market:roster-usol") return "roster-read";
    if (owner === "auto-update-markets" || owner === "manual-market:COR3_REFRESH_ALL_MARKETS_SEQ") return "market-read";
    return null;
  }
  function monitor() {
    let signature = "", evidenceSince = 0, last = 0, wasBlocked = true, previousNode = null;
    function reset() {
      wasBlocked = true;
      signature = "";
      previousNode = null;
    }
    function observe(o) {
      const read = o.ticket && o.expired && o.fault === "lease-expired" ? readRecovery(o.active) : null;
      const equip = o.active === "page-equip" && o.fault === "equipment-unconfirmed" && o.equipmentChecks >= 2;
      const connection = o.emptyIce ? "ice-empty" : o.terminal ? "terminal-connect" : o.partition ? "partition-connect" : null;
      const stalledJob = o.jobStopPending === true && o.active === "auto-jobs" && o.ticket && o.expired && o.fault === "lease-expired";
      const reason = connection ?? (equip ? "equipment-unconfirmed" : stalledJob ? "job-executor-stalled" : read);
      const node = o.emptyIce || o.terminal || o.partition || null;
      const progress = connection ? o.batchProgress : o.ticket;
      const key = JSON.stringify([o.account, o.documentId, reason, progress]);
      const blockedWork = o.queued || !stalledJob && (o.batchBusy || !!o.active && !equip && !read);
      const independentWork = o.partition ? !!(o.active || o.queued || o.batchBusy) : !connection && blockedWork;
      const blocked = !o.account || !o.documentId || !o.online || !o.permitted || o.busy || independentWork;
      if (blocked || wasBlocked || key !== signature || node !== previousNode || o.now < last || o.now - last > 95e3) {
        evidenceSince = o.now;
      }
      wasBlocked = blocked;
      signature = key;
      previousNode = node;
      last = o.now;
      if (blocked || !connection && o.quiet < 12e4) return null;
      if (reason && o.now - evidenceSince >= (reason === "equipment-unconfirmed" ? 6e5 : 18e4)) return reason;
      if (!reason && !o.active && o.hidden && o.age >= 216e5 && o.quiet >= 3e5 && o.now - evidenceSince >= 12e4) return "idle";
      return null;
    }
    return Object.assign(observe, { reset });
  }
  function isConnectionWait(reason) {
    return reason === "terminal-connect" || reason === "ice-empty" || reason === "partition-connect";
  }
  function canReload(history, at, reason, lastRecovery) {
    if (!Array.isArray(history) || history.some((x) => !Number.isFinite(x) || x > at)) return false;
    if (isConnectionWait(reason)) {
      const previous = record(lastRecovery);
      const lastAt = count(previous.at);
      return !isConnectionWait(previous.reason) || lastAt === null || lastAt <= at && at - lastAt >= 6e5;
    }
    return history.filter((x) => x > at - 216e5).length < 2 && !history.some((x) => x > at - 18e5);
  }
  var recoveryMessages = /* @__PURE__ */ new Map([
    ["terminal-connect", "\u5DF2\u81EA\u52A8\u5237\u65B0\uFF1A\u7EC8\u7AEF\u8FDE\u63A5\u957F\u65F6\u95F4\u65E0\u8FDB\u5C55"],
    ["ice-empty", "\u5DF2\u81EA\u52A8\u5237\u65B0\uFF1AICE Wall \u5B89\u5168\u901A\u9053\u957F\u65F6\u95F4\u65E0\u8FDB\u5C55"],
    ["partition-connect", "\u5DF2\u81EA\u52A8\u5237\u65B0\uFF1AData Partition \u957F\u65F6\u95F4\u672A\u8FDE\u4E0A\u670D\u52A1\u5668"],
    ["startup-read", "\u5DF2\u81EA\u52A8\u5237\u65B0\uFF1A\u542F\u52A8\u8BFB\u53D6\u8D85\u65F6"],
    ["roster-read", "\u5DF2\u81EA\u52A8\u5237\u65B0\uFF1A\u8FDC\u5F81\u540D\u5355\u8BFB\u53D6\u8D85\u65F6"],
    ["market-read", "\u5DF2\u81EA\u52A8\u5237\u65B0\uFF1A\u5E02\u573A\u8BFB\u53D6\u8D85\u65F6"],
    ["job-executor-stalled", "\u5DF2\u81EA\u52A8\u5237\u65B0\uFF1A\u5E02\u573A\u6279\u6B21\u505C\u6B62\u957F\u65F6\u95F4\u65E0\u56DE\u6267"],
    ["equipment-unconfirmed", "\u5DF2\u81EA\u52A8\u5237\u65B0\uFF1A\u914D\u88C5\u7ED3\u679C\u957F\u65F6\u95F4\u672A\u786E\u8BA4"],
    ["idle", "\u5DF2\u81EA\u52A8\u5237\u65B0\uFF1A\u6E38\u620F\u9875\u957F\u671F\u540E\u53F0\u7A7A\u95F2"]
  ]);
  function takeRecovery(scope) {
    if (!scope?.accountId || !scope.documentId) return null;
    try {
      const key = "cor3.relay.reload." + scope.accountId + ".last";
      const saved = record(JSON.parse(sessionStorage.getItem(key) || "null"));
      if (typeof saved.documentId !== "string" || saved.documentId === scope.documentId || saved.reported === true || count(saved.at) === null || Number(saved.at) > Date.now()) return null;
      const message = typeof saved.reason === "string" && recoveryMessages.get(saved.reason);
      if (!message) return null;
      sessionStorage.setItem(key, JSON.stringify({ ...saved, reported: true }));
      return message;
    } catch {
      return null;
    }
  }
  Object.assign(globalThis, { Cor3PageLifetime: Object.freeze({ timedWindows, emptyIce, terminalWait, partitionWait, readRecovery, monitor, isConnectionWait, canReload, takeRecovery }) });
})();
