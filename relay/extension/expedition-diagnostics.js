/* Bounded expedition events and a read-only status view for the current game document. */
(() => {
  "use strict";
 function c3Copy(id,fallback,values){
  const localized=globalThis.Cor3UiLanguage?.message?.(id,values);
  if(typeof localized==='string'&&localized!==id)return localized;
  return values?fallback.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g,(token,key)=>Object.hasOwn(values,key)?String(values[key]):token):fallback;
 }

  if (window.top !== window) return;
  const api = globalThis.browser || globalThis.chrome;
  const entries = [];
  const messages = {
    "ready": "Helper 已载入此游戏页",
    "ice-started": "ICE Wall 自动破解已启动",
    "ice-progress": "ICE Wall 自动破解正在匹配",
    "ice-complete": "ICE Wall 自动破解已完成",
    "ice-error": "ICE Wall 自动破解报告错误",
    "game-lock": "小游戏进入冷却",
    "expeditions": "收到雇佣兵远征列表",
    "drone-options": "收到无人机状态",
    "credit-floor": "余额低于设定值，暂缓派遣",
    "credit-unknown": "暂未确认余额，暂缓派遣",
    "no-mercenary": "没有符合规则的雇佣兵或报价",
    "mercenary-fallback": "指定雇佣兵不符合规则，尝试自动选择",
    "mercenary-dispatch": "已发出雇佣兵派遣请求",
    "mercenary-launched": "游戏确认雇佣兵远征已出发",
    "mercenary-launch-error": "游戏返回雇佣兵派遣错误",
    "mercenary-launch-unconfirmed": "雇佣兵派遣结果待核对，等待游戏确认",
    "mercenary-launch-reconciled": "远征列表已确认匹配的在途远征",
    "mercenary-claim": "处理雇佣兵远征奖励",
    "mercenary-payment-unconfirmed": "奖励箱付款未确认，等待游戏状态核对",
    "mercenary-mail-unconfirmed": "邮件奖励尚未确认，保留待领取状态",
    "mercenary-read-unconfirmed": "远征状态未确认，等待下一次读取",
    "mercenary-decision": "已发出雇佣兵远征决策",
    "drone-charge": "等待无人机充满电",
    "drone-destination": "当前没有符合规则的无人机任务",
    "drone-dispatch": "已发出无人机派遣请求",
    "drone-launched": "游戏确认无人机远征已出发",
    "drone-repair": "已发出无人机维修请求",
    "drone-error": "游戏返回无人机操作错误",
    "drone-decision": "已发出无人机远征决策"
  };
  let serial = 0;
  let logDocumentId = null;
  let logAccountId = null;
  function currentEntries() {
    const identity = globalThis.Cor3CenterIdentity?.snapshot();
    const id = identity?.documentId ?? null, account = identity?.accountId ?? null;
    if (id !== logDocumentId || account !== logAccountId) {
      entries.length = 0;
      logDocumentId = id;
      logAccountId = account;
      if (id) entries.push({ at: Date.now(), code: "ready", text: messages.ready });
    }
    return entries;
  }
  const iceReasons = {
    'round-unconfirmed':'轮次未推进，已停止本次尝试',
    'target-unready':'下一轮目标图案未就绪',
    'no-match':'等待结束前未找到可靠的符文匹配',
    'glyph-rejected':'游戏判定本次符文匹配错误',
    'match-retries':'匹配点击多次未获确认，已停止本轮'
  };
  function iceReason(message) {
    if (typeof message !== 'string') return null;
    if (message === 'Round did not advance; stopping this attempt') return 'round-unconfirmed';
    if (message === 'Next round target did not become ready') return 'target-unready';
    if (message === 'No reliable glyph match before the deadline') return 'no-match';
    if (message === 'The game rejected the matching glyph') return 'glyph-rejected';
    if (message === 'Max retries reached, skipping round') return 'match-retries';
    return null;
  }
  function log(code, reason) {
    if (!Object.hasOwn(messages, code)) return;
    currentEntries();
    if (!logDocumentId) return;
    const now = Date.now();
    if (code === "game-lock") {
      if (!Number.isSafeInteger(reason) || reason <= now || reason > 8.64e15 ||
          entries.some(entry => entry.code === code && entry.unlockAt === reason)) return;
      entries.push({at:now,code,text:messages[code],unlockAt:reason});
      if (entries.length > 40) entries.shift();
      return;
    }
    const last = entries.at(-1);
    if (last?.code === code && (last.reason || null) === (reason || null) && now - last.at < 5000) return;
    entries.push({ at: now, code, text: messages[code] + (Object.hasOwn(iceReasons, reason) ? "：" + iceReasons[reason] : ""), ...(Object.hasOwn(iceReasons, reason) ? {reason} : {}) });
    if (entries.length > 40) entries.shift();
  }
  globalThis.Cor3ExpeditionDiagnostics = Object.freeze({ log });
  window.addEventListener("message", event => {
    if (event.source !== window || event.origin !== location.origin || event.data?.type !== "COR3_ICE_WALL_STATUS") return;
    const state = event.data.state;
    if (["started", "progress", "complete", "error"].includes(state)) log("ice-" + state, state === "error" ? iceReason(event.data.message) : null);
  });
  api.runtime.onMessage.addListener((message, sender) => {
    if (message?.action !== "cor3ExpeditionReadLog" || sender?.id !== api.runtime.id || sender.tab) return;
    const identity = globalThis.Cor3CenterIdentity?.snapshot();
    if (!identity || identity.documentId !== message.centerIdentityDocumentId) return Promise.resolve(null);
    return Promise.resolve({ documentId: identity.documentId, entries: currentEntries().map(entry => ({ ...entry })) });
  });

  const version = api.runtime.getManifest().version;
  const shell=globalThis.Cor3HelperUi;if(!shell)return;
  const host = document.createElement("div");
  host.id = "cor3-helper-diagnostics";
  const style = document.createElement("style");
  style.textContent = `
    :host {
      display:block;
      min-inline-size:0;
      container-type:inline-size;
      color:#dcebef;
      font:12px/1.5 var(--c3-ui-font,system-ui,sans-serif);
      overflow-wrap:anywhere;
      --status-accent:var(--relay-accent,#8bd3df);
      --status-muted:#adc2cb;
      --status-rule:#254452;
      --status-mono:var(--c3-code-font,ui-monospace,Consolas,monospace);
    }
    [hidden], p:empty { display:none; }
    #cor3-helper-diagnostics-report {
      min-height:160px;
      display:grid;
      align-content:start;
      gap:6px;
    }
    .diagnostic-overview {
      min-width:0;
      margin-bottom:3px;
      padding:11px 12px;
      border:1px solid #355660;
      border-inline-start:3px solid #7fc8d5;
      border-radius:11px;
      background:linear-gradient(125deg,#173340 0%,#102630 48%,#0f202a 100%);
    }
    .diagnostic-overview h2 {
      position:relative;
      margin:0 0 7px;
      color:#eff9fb;
      font-size:15px;
      font-weight:680;
      letter-spacing:-.015em;
    }
    .diagnostic-overview h2::after {
      content:"";
      display:block;
      width:26px;
      height:2px;
      margin-block-start:5px;
      border-radius:2px;
      background:var(--status-accent);
      opacity:.65;
    }
    .diagnostic-overview p, .diagnostic-group p {
      margin:0;
      color:#c7dbe1;
      white-space:pre-line;
    }
    .connection-report {
      font-family:var(--status-mono);
      font-size:11px;
      line-height:1.65;
    }
    .diagnostic-overview .queue-report:not(:empty) {
      margin-block-start:8px;
      padding:6px 8px;
      border-inline-start:2px solid #4a7b88;
      border-radius:0 5px 5px 0;
      background:#0b1e27;
      color:#e0eff2;
      font-variant-numeric:tabular-nums;
    }
    .diagnostic-group {
      min-width:0;
      border:1px solid transparent;
      border-block-end-color:#233d49;
      border-radius:8px;
    }
    .diagnostic-group[open] {
      border-color:#2a4754;
      background:#10232d;
    }
    .diagnostic-group summary {
      display:grid;
      grid-template-columns:24px minmax(0,1fr) 10px;
      align-items:center;
      gap:9px;
      min-height:36px;
      padding:5px 8px;
      border-radius:7px;
      color:#e0edf1;
      font-weight:650;
      list-style:none;
      cursor:pointer;
    }
    .diagnostic-group summary::-webkit-details-marker { display:none; }
    .diagnostic-group summary::before {
      content:"";
      width:24px;
      height:22px;
      box-sizing:border-box;
      border:1px solid #2c515f;
      border-radius:5px;
      background-color:#142f3b;
      background-repeat:no-repeat;
    }
    .diagnostic-flags summary::before {
      background-image:
        linear-gradient(#8bd3df,#8bd3df),linear-gradient(#8bd3df,#8bd3df),linear-gradient(#8bd3df,#8bd3df);
      background-position:5px 11px,10px 8px,15px 5px;
      background-size:2px 4px,2px 7px,2px 10px;
    }
    .diagnostic-cache summary::before {
      background-image:
        linear-gradient(#8bd3df,#8bd3df),linear-gradient(#8bd3df,#8bd3df),linear-gradient(#8bd3df,#8bd3df);
      background-position:center 6px,center 10px,center 14px;
      background-size:10px 1.5px;
    }
    .diagnostic-week summary::before {
      --ink:linear-gradient(#8bd3df,#8bd3df);
      background-image:var(--ink),var(--ink),var(--ink),var(--ink),var(--ink),
        var(--ink),var(--ink),var(--ink),var(--ink),var(--ink);
      background-position:7px 3px,13px 3px,center 5px,center 8px,center 16px,
        4px 5px,17px 5px,7px 11px,10px 11px,13px 11px;
      background-size:2px 4px,2px 4px,14px 1px,14px 1px,14px 1px,
        1px 12px,1px 12px,2px 2px,2px 2px,2px 2px;
    }
    .diagnostic-events summary::before {
      background-image:
        radial-gradient(circle,#8bd3df 1.25px,transparent 1.5px),radial-gradient(circle,#8bd3df 1.25px,transparent 1.5px),
        linear-gradient(#528995,#528995),linear-gradient(#8bd3df,#8bd3df),linear-gradient(#8bd3df,#8bd3df);
      background-position:5px 5px,5px 12px,6px 7px,11px 6px,11px 13px;
      background-size:3px 3px,3px 3px,1px 7px,6px 1px,6px 1px;
    }
    .diagnostic-group summary::after {
      content:"";
      justify-self:center;
      width:6px;
      height:6px;
      border:solid #93b7c5;
      border-width:0 1.5px 1.5px 0;
      transform:rotate(-45deg);
    }
    .diagnostic-group[open] summary {
      color:#b5eaf2;
      background:#152c37;
    }
    .diagnostic-group[open] summary::after {
      border-color:var(--status-accent);
      transform:rotate(45deg);
    }
    .diagnostic-group summary:focus-visible {
      outline:2px solid #a4e4ed;
      outline-offset:-2px;
    }
    @media (hover:hover) {
      .diagnostic-group summary:hover { background:#193540; }
    }
    @media (prefers-reduced-motion:no-preference) {
      .diagnostic-group summary { transition:background-color 140ms ease; }
      .diagnostic-group summary::after { transition:transform 140ms ease; }
      .event-filters button { transition:background-color 140ms ease, color 140ms ease; }
    }
    .diagnostic-group p { padding:8px 9px; }
    .diagnostic-week article { padding:8px 9px; border-top:1px solid #30505a; overflow-wrap:anywhere; }
    .diagnostic-week article strong { color:var(--accent, #8bd7e1); font-variant-numeric:tabular-nums; }
    .diagnostic-week article p { padding:2px 0; line-height:1.55; }
    .diagnostic-week article .attention { color:#ffd491; }
    .diagnostic-week > p { opacity:.8; }
    .diagnostic-flags p + p:not(:empty) { border-block-start:1px solid var(--status-rule); }
    .diagnostic-cache p:not(:empty), #diagnostic-event-history:not([hidden]) {
      margin:6px 8px 8px;
      padding:6px 8px;
      border-inline-start:2px solid #c39559;
      border-radius:0 5px 5px 0;
      background:#2a241b;
      color:#f1d5ac;
    }
    dl {
      margin:0;
      padding:2px 9px 6px;
      font-variant-numeric:tabular-nums;
    }
    dl:empty { display:none; }
    dl div {
      display:grid;
      grid-template-columns:minmax(0,.75fr) minmax(0,1.9fr);
      align-items:baseline;
      gap:8px;
      padding:5px 2px;
    }
    dl div + div { border-block-start:1px solid #203b48; }
    dt { color:#e1edf0; font-weight:600; }
    dd { margin:0; color:var(--status-muted); text-align:end; }
    .events { margin:0; padding:8px 9px 2px; list-style:none; }
    .events:empty { display:none; }
    .events li {
      position:relative;
      display:grid;
      grid-template-columns:auto minmax(0,1fr);
      align-items:baseline;
      gap:7px;
      padding:0 0 10px 14px;
    }
    .events li::before {
      content:"";
      position:absolute;
      inset-block-start:5px;
      inset-inline-start:0;
      width:5px;
      height:5px;
      border-radius:50%;
      background:#7ebdca;
    }
    .events li:not(:last-child)::after {
      content:"";
      position:absolute;
      inset-block:11px -3px;
      inset-inline-start:2px;
      border-inline-start:1px solid #375866;
    }
    .events time {
      color:var(--status-muted);
      font:10px/1.6 var(--status-mono);
      font-variant-numeric:tabular-nums;
    }
    .event-filters {
      display:flex;flex-wrap:wrap;gap:4px;padding:7px 8px 2px;
    }
    .event-filters button {
      appearance:none;color:inherit;font:inherit;line-height:1.35;
      border:1px solid #3a5968;border-radius:6px;background:#112630;
      padding:3px 7px;cursor:pointer;
    }
    .event-filters button[aria-pressed=true] { background:#28505e;border-color:#83c7d3; }
    .events small {display:inline-block;color:#b6e6f0;font:600 12px system-ui;margin-left:6px;background:#1f3b48;border-radius:8px;padding:1px 6px}
    .event-filters button {border-radius:16px;min-height:30px;padding:5px 9px}
    .events li {font-size:13px;line-height:1.5}
    .events time {font-size:11px}
    .event-filters button:focus-visible { outline:2px solid #9ee2ea;outline-offset:1px; }
    #diagnostic-update:not(:empty) {
      justify-self:start;
      margin:0;
      padding:4px 8px;
      border:1px solid #2c4b58;
      border-radius:6px;
      background:#142b37;
      color:#c0d9e0;
      font-size:11px;
    }
    @container (max-width:272px) {
      .diagnostic-overview { padding:9px 10px; }
      .events li { grid-template-columns:minmax(0,1fr); gap:1px; }
    }
    :host(:lang(zh)) { color:#e8f2f5; font-size:14px; line-height:1.55; --status-muted:#bfd1d8; }
    :host(:lang(zh)) .diagnostic-overview h2 { font-size:17px; letter-spacing:normal; }
    :host(:lang(zh)) .connection-report { font-family:var(--c3-ui-font,system-ui,sans-serif); font-size:13px; }
    :host(:lang(zh)) .events time { font-size:12px; }
    :host(:lang(zh)) #diagnostic-update:not(:empty) { font-size:12px; }
    .diagnostic-overview {
      border-inline-start-color:var(--status-accent);
      background:linear-gradient(125deg,color-mix(in srgb,var(--status-accent) 16%,var(--relay-base,#0b1720)),var(--relay-base,#102630));
      box-shadow:0 3px 0 -1px var(--relay-base,#0b1720),0 4px 0 -1px var(--status-rule)
    }
    .diagnostic-group[open] summary,.event-filters button[aria-pressed=true] {
      background:color-mix(in srgb,var(--status-accent) 17%,var(--relay-base,#0b1720));color:#effbff
    }
    .events li{border-radius:7px;min-width:0}
    .events li:hover {background:#99dbe607}
    .events time {font-variant-numeric:tabular-nums}
    .event-filters{gap:6px}
    .event-filters button{min-height:32px}
    .diagnostic-group summary{min-height:39px}
    .diagnostic-group summary:focus-visible{outline-offset:-2px}
  `;
  const shadow = host.attachShadow({ mode: "open" });
  const details = document.createElement("details");
  const title = document.createElement("summary");
  title.hidden = true;
  const output = document.createElement("div");
  output.id = "cor3-helper-diagnostics-report";

  function textNode(tag, value, messageId = null) {
    const node = document.createElement(tag);
    if (messageId) node.setAttribute("data-i18n-key", messageId);
    if (messageId && globalThis.Cor3UiLanguage?.setMessage) globalThis.Cor3UiLanguage.setMessage(node, messageId);
    else publish(node, value);
    return node;
  }
  function addStatusSection(label, messageId, kind, collapsible = false) {
    const section = document.createElement(collapsible ? "details" : "section");
    section.className = collapsible ? "diagnostic-group diagnostic-" + kind : "diagnostic-overview";
    if (collapsible) {
      const heading = document.createElement("summary");
      heading.append(textNode("span", label, messageId));
      section.append(heading);
    } else {
      section.append(textNode("h2", label, messageId));
    }
    output.append(section);
    return section;
  }
  const update = textNode("p", c3Copy("c3.status.reading-the-current-page","读取当前页…"));
  update.id = "diagnostic-update";
  update.setAttribute("role", "status");
  output.append(update);
  const connection = addStatusSection(c3Copy("c3.status.connection","连接与队列"), "c3.status.connection", "connection");
  const connectionSummary = textNode("p", c3Copy("c3.label.operation-status-not-read","操作状态未读取"));
  connectionSummary.className = "connection-report";
  const operationSummary = textNode("p", "");
  operationSummary.className = "queue-report";
  connection.append(connectionSummary, operationSummary);
  const flags = addStatusSection(c3Copy("c3.status.automation","自动功能"), "c3.status.automation", "flags", true);
  const solverFlags = textNode("p", "");
  const accountFlags = textNode("p", "");
  flags.append(solverFlags, accountFlags);
  const cacheCard = addStatusSection(c3Copy("c3.status.cache","数据缓存"), "c3.status.cache", "cache", true);
  const cacheSummary = textNode("p", "");
  const cacheRows = document.createElement("dl");
  cacheCard.append(cacheSummary, cacheRows);
  const weekCard = addStatusSection(c3Copy("c3.activity.title","近 7 天运行记录"), "c3.activity.title", "week", true);
  const weekRows = document.createElement("div");
  weekCard.append(weekRows, textNode("p", c3Copy("c3.activity.note","只统计已记录的事件 · 北京时间"), "c3.activity.note"));
  const eventCard = addStatusSection(c3Copy("c3.status.events","近期事件"), "c3.status.events", "events", true);
  const eventFilters = document.createElement("div");
  eventFilters.className = "event-filters";
  eventFilters.setAttribute("role", "group");
  eventFilters.setAttribute("aria-label", c3Copy("c3.status.events","近期事件"));
  eventFilters.setAttribute("data-i18n-aria-label-key", "c3.status.events");
  const filters = new Map();
  let eventFilter = "all", eventRows = [];
  for (const [value, [messageId, title]] of Object.entries({
    all:["c3.status.all-events","全部事件"],
    market:["c3.copy.markets","市场"],
    expedition:["c3.copy.expeditions","远征"],
    daily:["c3.copy.daily","日常"],
    connection:["c3.status.connection","连接与队列"],
    puzzle:["c3.status.puzzles","小游戏"]
  })) {
    const button = textNode("button", title, messageId);
    button.type = "button";
    button.setAttribute("aria-pressed", String(value === eventFilter));
    button.addEventListener("click", event => {
      if (!event.isTrusted || !details.open) return;
      const doc = globalThis.Cor3SolverPageDocument?.snapshot();
      const identity = globalThis.Cor3CenterIdentity?.snapshot();
      if (displayedDocument && !sameScope(displayedDocument, statusScope(doc, identity))) empty(c3Copy("c3.status.game-page-or-account-changed","游戏页面或账号已变化"));
      if (value === eventFilter) return;
      filters.get(eventFilter).setAttribute("aria-pressed", "false");
      eventFilter = value;
      button.setAttribute("aria-pressed", "true");
      renderEvents(eventRows);
    });
    eventFilters.append(button);
    filters.set(value, button);
  }
  const eventsList = document.createElement("ul");
  eventsList.className = "events";
  const noEvents = textNode("p", c3Copy("c3.label.no-runtime-logs-for-this-page","当前页面暂无运行日志"));
  const eventHistory = textNode("p", "");
  eventHistory.id = "diagnostic-event-history";
  eventHistory.hidden = true;
  eventCard.append(eventFilters, eventsList, noEvents, eventHistory);
  let weekKey;
  function renderWeek(history) {
    const days = Array.isArray(history) ? history.slice(0, 7) : [];
    const key = JSON.stringify([formatTag(), days]);
    if (key === weekKey) return;
    weekKey = key;
    const rows = [];
    for (const day of days) {
      if (!Number.isFinite(day?.lastAt) || !day.counts) continue;
      const line = document.createElement("article");
      line.append(textNode("strong", time(day.lastAt)));
      const detail = (id, fallback, names, alert = false) => {
        const counts = {};
        let show = false;
        for (const name of names) {
          const n = day.counts[name];
          counts[name] = Number.isSafeInteger(n) && n > 0 ? n : 0;
          if (counts[name]) show = true;
        }
        if (!show) return;
        const p = textNode("p", c3Copy(id, fallback, counts));
        if (alert) p.className = "attention";
        line.append(p);
      };
      detail("c3.activity.jobs", "委托 · 成功 {done} · 失败 {failed} · 跳过 {skipped}", ["done","failed","skipped"]);
      detail("c3.activity.reasons", "冷却或维护 {cooldown} · 能力不足 {power} · 未确认 {unconfirmed}", ["cooldown","power","unconfirmed"], true);
      detail("c3.activity.terminal", "终端 · 提交 {submitted} · 收到反馈 {feedback} · 重新定位 {repositioned}", ["submitted","feedback","repositioned"]);
      detail("c3.activity.issues", "参数切换异常 {navigation} · 无回包 {noReply} · 其他异常 {puzzleErrors}", ["navigation","noReply","puzzleErrors"], true);
      detail("c3.activity.ice", "ICE Wall · 完成 {iceComplete} · 报错 {iceErrors}", ["iceComplete","iceErrors"]);
      detail("c3.activity.interruptions", "后台检查间隔过长 {heartbeat} · 批次停滞 {watchdog}", ["heartbeat","watchdog"], true);
      rows.push(line);
    }
    if (!rows.length) rows.push(textNode("p", c3Copy("c3.activity.empty","暂无运行记录")));
    weekRows.replaceChildren(...rows);
  }
  details.append(title, output);
  shadow.append(style, details);
  if (!document.body) return;
  shell.mount('status',host);
  globalThis.Cor3UiLanguage?.observe?.(shadow);
  log("ready");

  const cacheKeys = () => [
    ["HOME", "marketDataUpdatedAt", "marketData"], ["D4RK", "darkMarketDataUpdatedAt", "darkMarketData"],
    ["SOYUZ", "soyuzMarketDataUpdatedAt", "soyuzMarketData"], ["USOL", "usolMarketDataUpdatedAt", "usolMarketData"],
    [c3Copy("c3.copy.expeditions","远征"), "expeditionsDataUpdatedAt", "expeditionsData"], [c3Copy("c3.copy.drone","无人机"), "droneDataUpdatedAt", "droneData"],
    [c3Copy("c3.copy.daily","日常"), "dailyOpsUpdatedAt"]
  ];
  const formatters = new Map();
  function formatTag() {
    const locale = globalThis.Cor3UiLanguage?.locale?.();
    return locale?.formatTag || "en-GB";
  }
  function formats() {
    const tag = formatTag();
    if (!formatters.has(tag)) formatters.set(tag, {
      time: new Intl.DateTimeFormat(tag, { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }),
      count: new Intl.NumberFormat(tag)
    });
    return formatters.get(tag);
  }
  const time = value => Number.isFinite(value) && Math.abs(value) <= 8.64e15 ? formats().time.format(value) : null;
  const countText = value => formats().count.format(value);
  const flag = value => value === true ? c3Copy("c3.copy.on","开") : value === false ? c3Copy("c3.copy.off","关") : c3Copy("c3.label.not-read","未读取");
  const label = value => typeof value === "string" ? value.slice(0, 240) : "";
  function publish(node, text) {
    if (globalThis.Cor3UiLanguage?.setText) globalThis.Cor3UiLanguage.setText(node, text);
    else if (node.textContent !== text) node.textContent = text;
  }
  let cacheKey, eventsKey, displayedDocument, confirmedCache = null, confirmedPrefs = null, operationState = null, lastPageRead, lastAccountRead;
  const statusScope = (doc, identity) => [doc?.documentId, identity?.documentId, identity?.accountId];
  const sameScope = (first, second) => first?.every((value, index) => value === second[index]);
  function renderCache(rows) {
    const key = JSON.stringify(rows);
    if (cacheKey === key) return;
    cacheKey = key;
    cacheRows.replaceChildren(...rows.map(([name, value]) => {
      const row = document.createElement("div");
      row.append(textNode("dt", name), textNode("dd", value));
      return row;
    }));
  }
  function renderEvents(rows) {
    eventRows = rows;
    const visible=[];
    for(const entry of rows){
      if(eventFilter!=='all'&&entry.category!==eventFilter)continue;
      const last=visible.at(-1);
      if(last&&entry.category===last.category&&entry.description===last.description&&
         entry.stale===last.stale&&last.at-entry.at<=300000&&last.at>=entry.at){
        last.times.push(entry.at);
      }else if(visible.length<16)visible.push({...entry,times:[entry.at]});
      else break;
    }
    const emptyMessage = rows.length ? c3Copy("c3.status.no-events-match-this-filter","当前筛选暂无事件") : c3Copy("c3.label.no-runtime-logs-for-this-page","当前页面暂无运行日志");
    const key = JSON.stringify([eventFilter, emptyMessage, formatTag(), visible]);
    if (eventsKey === key) return;
    eventsKey = key;
    noEvents.hidden = visible.length > 0;
    publish(noEvents, emptyMessage);
    eventHistory.hidden = !visible.some(row => row.stale);
    publish(eventHistory, eventHistory.hidden ? "" : c3Copy("c3.status.log-read-unconfirmed-showing-the-last-verified-events","日志读取暂未确认，显示上次记录"));
    eventsList.replaceChildren(...visible.map(({ at, description, times }) => {
      const row = document.createElement("li");
      const timestamp = textNode("time", time(at));
      timestamp.dateTime = new Date(at).toISOString();
      const body=textNode("span",description);
      if(times.length>1){
        const count=textNode('small','×'+times.length);
        count.title=times.map(stamp=>time(stamp)).join(' · ');
        body.append(count);
      }
      row.append(timestamp,body);
      return row;
    }));
  }
  function empty(message) {
    publish(update, message);
    publish(connectionSummary, c3Copy("c3.label.operation-status-not-read","操作状态未读取"));
    publish(operationSummary, "");
    publish(solverFlags, c3Copy("c3.label.not-read","未读取"));
    publish(accountFlags, "");
    publish(cacheSummary, c3Copy("c3.status.account-cache-unconfirmed","账号缓存未确认"));
    cacheSummary.hidden = false;
    renderCache([]);
    renderWeek([]);
    renderEvents([]);
    displayedDocument = null;
    confirmedCache = null;
    confirmedPrefs = null;
    operationState = null;
    lastPageRead = lastAccountRead = undefined;
  }
  function readStatus(message) {
    return new Promise(resolve => {
      const finish = value => { clearTimeout(timer); resolve(value ?? null); };
      const timer = setTimeout(() => finish(null), 8000);
      Promise.resolve().then(() => api.runtime.sendMessage(message)).then(finish, () => finish(null));
    });
  }
  function operationLine(state) {
    if (!Array.isArray(state?.queued) || !state.queued.every(key => typeof key === "string")) return c3Copy("c3.label.operation-status-not-read","操作状态未读取");
    const activity = globalThis.Cor3UiLanguage?.activity;
    const value = name => state[name] === null ? c3Copy("c3.copy.idle","空闲")
      : label(state[name]) && (activity?.('operation',state[name]) ?? label(state[name])) || c3Copy("c3.label.not-read","未读取");
    const blocked = label(state.blocked) && (activity?.('blocked',state.blocked) ??
      (state.blocked === "mercenary-launch-unconfirmed" ? c3Copy("c3.status.event.mercenary-launch-unconfirmed", messages["mercenary-launch-unconfirmed"]) : label(state.blocked)));
    return c3Copy("c3.status.running-queued-endpoint","执行 {value1} · 排队 {value2} · 端点 {value3}{value4}",{value1:value("active"),value2:countText(state.queued.length),value3:value("endpointOwner"),value4:blocked ? c3Copy('c3.status.waitReason',' · 等待 {reason}',{reason:blocked}) : ""});
  }
  function recentEvents(events, limit, format, category, stale = false) {
    if (!Array.isArray(events)) return [];
    return events.slice(-limit).flatMap(entry => {
      const date = time(entry?.at);
      const description = date && format(entry);
      return description ? [{ at: entry.at, description, category: category(entry), stale }] : [];
    });
  }
  function localizedLocalEvent(entry) {
    if (!Object.hasOwn(messages, entry.code)) return entry.text;
    if (entry.code === "game-lock") return c3Copy('c3.job.gameLockEvent','小游戏冷却至 {time}',{time:time(entry.unlockAt)});
    const event = c3Copy("c3.status.event." + entry.code, messages[entry.code]);
    if (!Object.hasOwn(iceReasons, entry.reason)) return event;
    const reason = c3Copy("c3.status.reason." + entry.reason, iceReasons[entry.reason]);
    return c3Copy("c3.status.event-with-reason", "{event}：{reason}", { event, reason });
  }
  function eventCategory(code, local = false) {
    if (local) return code === "ready" ? "connection" : code.startsWith("ice-") || code === "game-lock" ? "puzzle" : "expedition";
    if (/^(market|jobs)\./.test(code)) return "market";
    if (/^(expedition[.-]|mercenary[.-]|drone[.-])/.test(code)) return "expedition";
    if (code.startsWith("daily.")) return "daily";
    if (code.startsWith("terminal.") || code === "page.ice-wait") return "puzzle";
    return "connection";
  }
  function renderPageStatus(result) {
    lastPageRead = result;
    if (result?.ok === true) confirmedPrefs = result.values ?? null;
    else if (result !== null) confirmedPrefs = null;
    const prefs = confirmedPrefs;
    const solver=globalThis.Cor3ThreeAutomation?.status?.()?.code || "SOLVER_STARTING";
    const identity=globalThis.Cor3CenterIdentity?.status?.()?.code || "CENTER_ACCOUNT_NOT_READY";
    const activity=globalThis.Cor3UiLanguage?.activity;
    publish(connectionSummary,
      c3Copy("c3.status.page-connection-account-connection","页面连接 {value1}\n账号连接 {value2}",{
        value1:activity?.('solver',solver) ?? solver,value2:activity?.('identity',identity) ?? identity
      }));
    publish(solverFlags,
      c3Copy("c3.status.decrypt-ice-wall-simple-decrypt-master-pause-page-permission","解密 {value1} · ICE Wall {value2} · 简易解密 {value3}\n总暂停 {value4} · 页面许可 {value5}{value6}",{value1:flag(prefs?.autoDecryptEnabled),value2:flag(prefs?.autoIceWallEnabled),value3:flag(prefs?.autoSimpleDecryptEnabled),value4:flag(prefs?.helperMode),value5:flag(globalThis.Cor3ThreeAutomation?.allowed?.()),value6:result === null && prefs ? c3Copy('c3.status.automationPreferencesStale','\n读取暂未确认，显示上次设置') : ""}));
  }
  function renderCachedRows(cached) {
    renderCache(cached ? cacheKeys().map(([name, key, countKey]) => {
      const count = countKey ? cached.counts?.[countKey] : undefined;
      const stamp = time(cached.values?.[key]);
      return [name, (stamp ?? c3Copy("c3.status.no-cached-data","无缓存")) +
        (stamp && Number.isSafeInteger(count) && count >= 0 ? c3Copy("c3.status.items"," · {value1} 项",{value1:countText(count)}) : "")];
    }) : []);
  }
  function renderAccountStatus(cache) {
    lastAccountRead = cache;
    const cacheCode = typeof cache?.code === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(cache.code) ? "（" + cache.code + "）" : "";
    const cacheVerified = cache?.ok === true;
    if (cacheVerified) confirmedCache = cache;
    else if (cache !== null && cache?.code !== "CENTER_CACHE_UNAVAILABLE") confirmedCache = null;
    const cached = confirmedCache;
    operationState = cacheVerified ? cache.operationState : null;
    publish(operationSummary, operationLine(operationState));
    publish(accountFlags, cacheVerified ?
      c3Copy("c3.status.automatic-expeditions-mercenaries-drone-daily-automation-session-handoff-today","自动远征 雇佣兵 {value1} · 无人机 {value2}\nDaily 自动 {value3} · 会话交接 {value4} · 今日 {value5}",{value1:flag(cache.expeditionSettings?.mercenaryEnabled),value2:cache.expeditionSettings?.dronePaused === true ? c3Copy("c3.status.paused","暂停") : flag(cache.expeditionSettings?.droneEnabled),value3:flag(cache.dailyState?.enabled),value4:cache.dailyState?.sessionReady === true ? c3Copy("c3.status.complete","完成") : cache.dailyState?.sessionReady === false ? c3Copy("c3.copy.waiting","等待") : c3Copy("c3.label.not-read","未读取"),value5:cache.dailyState?.claimed === true ? c3Copy("c3.status.claimed","已领取") : cache.dailyState?.claimed === false ? c3Copy("c3.status.unclaimed","未领取") : c3Copy("c3.label.not-read","未读取")}) :
      c3Copy("c3.status.account-cache-unconfirmed-2","账号缓存未确认{value1}",{value1:cacheCode}));
    publish(cacheSummary, cacheVerified ? "" : cached ? c3Copy("c3.status.read-unconfirmed-showing-the-last-verified-cache","读取暂未确认，显示上次缓存") : c3Copy("c3.status.account-cache-unconfirmed-2","账号缓存未确认{value1}",{value1:cacheCode}));
    cacheSummary.hidden = cacheVerified;
    renderCachedRows(cached);
    renderWeek(cached?.activityHistory);
    const operations = Array.isArray(cached?.operationEvents) ? cached.operationEvents.slice(-24) : [];
    const dailyDescription = entry => {
      if (!label(entry.step) || operations.some(row => row?.code === "daily." + entry.step && Math.abs(row.at - entry.at) <= 1000)) return "";
      return globalThis.Cor3UiLanguage?.logText?.("daily." + entry.step, label(entry.message)) || "Daily " + label(entry.step);
    };
    renderEvents([
      ...recentEvents(operations, 24, entry => {
        const message = label(entry.message);
        const translated = globalThis.Cor3UiLanguage?.logText?.(entry.code, message, undefined, entry.mailCounts, true);
        return translated || [label(entry.code), message].filter(Boolean).join(" ");
      }, entry => eventCategory(entry.code), !cacheVerified),
      ...recentEvents(cached?.dailyEvents, 5, dailyDescription, () => "daily", !cacheVerified),
      ...recentEvents(currentEntries(), 40, localizedLocalEvent, entry => eventCategory(entry.code, true))
    ].sort((a, b) => b.at - a.at));
  }
  async function refresh(current) {
    const doc = globalThis.Cor3SolverPageDocument?.snapshot();
    if (!doc) { empty(c3Copy("c3.status.game-page-changed","游戏页面已变化")); return; }
    const identity = globalThis.Cor3CenterIdentity?.snapshot();
    const scope = statusScope(doc, identity);
    if (displayedDocument && !sameScope(displayedDocument, scope)) empty(c3Copy("c3.status.reading-the-current-page","读取当前页…"));
    function canRender() {
      if (current !== serial || !details.open || document.visibilityState === "hidden") return false;
      const latest = globalThis.Cor3CenterIdentity?.snapshot();
      if (!sameScope(scope, statusScope(globalThis.Cor3SolverPageDocument?.snapshot(), latest))) {
        empty(c3Copy("c3.status.game-page-or-account-changed","游戏页面或账号已变化"));
        return false;
      }
      displayedDocument = scope;
      return true;
    }
    const readPage = readStatus({ type: "cor3SolverStatus", documentId: doc.documentId });
    const readCache = identity ? readStatus({ type: "cor3CenterCacheSummary", documentId: identity.documentId }) : Promise.resolve(null);
    const reads = await Promise.allSettled([
      readPage.then(result => { if (canRender()) renderPageStatus(result); }),
      readCache.then(cache => { if (canRender()) renderAccountStatus(cache); })
    ]);
    if (!canRender()) return;
    if (reads.some(read => read.status === "rejected")) { empty(c3Copy("c3.status.account-cache-unconfirmed","账号缓存未确认")); return; }
    publish(update, "");
  }
  let timer, inFlight = false, disposed = false;
  async function poll() {
    if (disposed || !details.open || inFlight || document.visibilityState === "hidden") return;
    clearTimeout(timer);
    inFlight = true;
    const generation = serial;
    try {
      await refresh(generation);
    } catch {
      if (generation === serial && details.open) empty(c3Copy("c3.status.account-cache-unconfirmed","账号缓存未确认"));
    } finally {
      inFlight = false;
      if (!disposed && details.open && document.visibilityState !== "hidden") {
        // An older view can finish after a close and reopen. Start only its replacement.
        if (generation !== serial) void poll();
        else timer = setTimeout(() => void poll(), 2500);
      }
    }
  }
  function open(tab) {
    if (tab !== "status" || details.open || disposed) return;
    details.open = true;
    const doc = globalThis.Cor3SolverPageDocument?.snapshot();
    const identity = globalThis.Cor3CenterIdentity?.snapshot();
    if (!sameScope(displayedDocument, statusScope(doc, identity))) empty(c3Copy("c3.status.reading-the-current-page","读取当前页…"));
    else rerenderLocalFormats();
    void poll();
  }
  function rerenderLocalFormats() {
    if (disposed || !details.open || document.visibilityState === "hidden" || !displayedDocument) return;
    const doc = globalThis.Cor3SolverPageDocument?.snapshot();
    const identity = globalThis.Cor3CenterIdentity?.snapshot();
    if (!sameScope(displayedDocument, statusScope(doc, identity))) return;
    publish(operationSummary, operationLine(operationState));
    if(lastPageRead!==undefined)renderPageStatus(lastPageRead);
    if(lastAccountRead!==undefined)renderAccountStatus(lastAccountRead);
  }
  function close() {
    ++serial;
    details.open = false;
    clearTimeout(timer);
  }
  shell.onOpen(open);
  shell.onClose(close);
  function refreshVisibleStatus(event) {
    if (event?.isTrusted === false || disposed || !details.open) return;
    clearTimeout(timer);
    ++serial;
    if (document.visibilityState === "hidden") return;
    empty(c3Copy("c3.status.reading-the-current-page","读取当前页…"));
    void poll();
  }
  document.addEventListener("visibilitychange", refreshVisibleStatus);
  const unsubscribeLanguage = globalThis.Cor3UiLanguage?.onChanged?.(rerenderLocalFormats);
  function hide(event) {
    if (event?.isTrusted === false) return;
    close();
    if (event?.persisted === true) return;
    disposed = true;
    unsubscribeLanguage?.();
    document.removeEventListener("visibilitychange", refreshVisibleStatus);
    window.removeEventListener("pagehide", hide);
    host.remove();
  }
  window.addEventListener("pagehide", hide);
})();
