(() => {
  // src/shared/devtools-constants.js
  var SERVER_ID_MAP = {
    "019e4052-c316-73aa-81f6-567c9a8f5738": "B43271N",
    "019e4052-c316-73aa-81f6-5aa82fc72bdd": "B43272N",
    "019e4052-c316-73aa-81f6-60ec61b61f0a": "B43274N",
    "019e4052-c317-7388-9d71-8044f31bdc0d": "D4RK 2IV0/3",
    "019d29c5-4b37-7de9-b46c-022179bcb5eb": "D4RK 2IV2",
    "019d29c5-4b37-7436-aef9-89af09560af3": "D4RK RM7CE",
    "019e4052-c316-73aa-81f6-483e50247e61": "D4RK RM7EG",
    "019d29c5-4b37-79bf-b23e-304d8ea03c15": "D4RK RM7MI",
    "019e4052-c316-73aa-81f6-4da2a3e8df51": "D4RK T43272",
    "019e4052-c316-73aa-81f6-53432dbee49d": "D4RK T43274",
    "019dbe42-7a63-7a11-9f4d-8a6a61d2a201": "EM[RM7-E2L2]",
    "019dbe42-7a63-7a11-9f4d-8a6a61d2a202": "EM[undefined]",
    "019c0a5b-eeeb-7d3e-b9c9-fd5c2ba7d399": "HOME",
    "019d53aa-5101-7f08-b3dd-378b0ddcf7d0": "RM7-E1L2CT",
    "019d1b0a-13a9-77dd-b41f-33f06f2df284": "RM7-E1L3",
    "019d1b0a-13a9-77dd-b41f-374ee144bd07": "RM7-E1L5",
    "019d1b0a-13a9-77dd-b41f-3a21d490cb2d": "RM7-E1SCP",
    "019da6f1-16f7-75a6-b6d3-0b1d5f92a104": "RM7-N1L1",
    "019da6f1-16f7-75a6-b6d3-0b1d5f92a105": "RM7-N2ECP",
    "019da6f1-16f7-75a6-b6d3-0b1d5f92a101": "RM7-N2L2",
    "019da6f1-16f7-75a6-b6d3-0b1d5f92a102": "RM7-N2L3",
    "019e4052-c315-71df-80da-4e334b96c9e6": "RM7-S4L1",
    "019e4052-c316-73aa-81f6-38c323c58eb2": "RM7-S4L2",
    "019e4052-c316-73aa-81f6-3dcef4d6873e": "RM7-S4L3",
    "019d1b0a-13a9-77dd-b41f-3ffb5f671742": "RM7-S4L4",
    "019e4052-c316-73aa-81f6-448645a38c9e": "RM7-S4WCP",
    "019da6f1-16f7-75a6-b6d3-0b1d5f92a103": "RM7-W3L2",
    "019e4052-c316-73aa-81f6-4059ea0554e0": "RM7-W3L4",
    "019da6f1-16f7-75a6-b6d3-0b1d5f92a106": "RM7-W3NCP",
    "019da6f1-16f7-75a6-b6d3-0b1d5f92a10b": "SPRM7-N4L3",
    "019da6f1-16f7-75a6-b6d3-0b1d5f92a108": "SRM7-M",
    "019da6f1-16f7-75a6-b6d3-0b1d5f92a107": "SRM7-N3L1",
    "019da6f1-16f7-75a6-b6d3-0b1d5f92a109": "SRM7-N3L2",
    "019da6f1-16f7-75a6-b6d3-0b1d5f92a10a": "SRM7-N4L2",
    "019da6f1-16f7-75a6-b6d3-0b1d5f92a10c": "SRRM7",
    "019e4052-c317-7388-9d71-96d991fb4b99": "UPRM7-S3L2",
    "019e4052-c317-7388-9d71-8fed6faaaf99": "URM7-H",
    "019e4052-c317-7388-9d71-883ffb1560cd": "URM7-M",
    "019e4052-c317-7388-9d71-85b98a02d5fb": "URM7-S5L2",
    "019e4052-c317-7388-9d71-91d0758336ae": "URM7-W4L2",
    "019e4052-c317-7388-9d71-9aadc2e7c42b": "URRM7"
  };
  var MARKET_ID_MAP = {
    "019d3ea4-85bd-7389-904d-8f7c85841134": "HOME",
    "019d3ea4-85bd-7389-904d-908ba9194aa0": "D4RK",
    "019da731-2db5-7d76-9447-1ea3b9b78001": "SOYUZ",
    "019e4065-6ae8-760d-8724-58ab4f2cf7d7": "USOL"
  };
  var NO_SERVER_ACTIONS = /* @__PURE__ */ new Set(["get.map", "network-map"]);
  var PAGE_SIZE = 1e3;

  // src/shared/devtools-msg-utils.js
  const utcClock = new Intl.DateTimeFormat("en-US", { hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC" });
  function formatTime(isoStr) {
    if (/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{3})?$/.test(isoStr)) return isoStr;
    const date = new Date(isoStr);
    if (!Number.isFinite(date.getTime())) return "??:??:??";
    return utcClock.format(date) + "." + String(date.getUTCMilliseconds()).padStart(3, "0");
  }
  function formatSize(str) {
    const len = str ? str.length : 0;
    if (len < 1024) return len + " B";
    return (len / 1024).toFixed(1) + " KB";
  }
  const knownLogLevels = new Set(["log", "info", "success", "warn", "error"]);
  function setLogLevel(node, value) {
    const level = typeof value === "string" && value ? value.toLowerCase() : "info";
    node.className = "log-level " + (knownLogLevels.has(level) ? level : "info");
    node.textContent = level.slice(0, 40).toUpperCase();
  }
  const metadataKeys = Object.freeze({
    Time: "devtools.meta.time", Level: "devtools.meta.level", Category: "devtools.meta.category",
    Event: "devtools.meta.event", Action: "devtools.meta.action", Server: "devtools.meta.server", Size: "devtools.meta.size"
  });
  function metadata(label, value, strong = false) {
    const node = document.createElement("span");
    const caption = document.createElement("span");
    const field = document.createElement(strong ? "strong" : "span");
    setDevToolsLabel(caption, metadataKeys[label], label + ": ");
    field.setAttribute?.("data-language-raw", "");
    if (label === "Level") setLogLevel(field, value);
    else field.textContent = value;
    node.append(caption, field);
    return node;
  }
  function setDevToolsLabel(node, id, fallback, values) {
    const language = globalThis.Cor3UiLanguage;
    if (id && language?.setMessage) language.setMessage(node, id, values);
    else if (language?.setText) language.setText(node, fallback);
    else node.textContent = fallback;
  }
  function stripSioPrefix(msg) {
    if (!msg || typeof msg !== "string") return msg;
    const m = msg.match(/^\d+(?:\/[^,]*,)?(\[.+)$/s);
    return m ? m[1] : msg;
  }
  function parseEvent(msg) {
    if (!msg || typeof msg !== "string") return { event: "\u2014", payload: null };
    const match = msg.match(/^\d+(?:\/[^,]*,)?\["([^"]+)"/);
    if (match) {
      return { event: match[1], payload: msg };
    }
    if (msg === "2") return { event: "ping", payload: null };
    if (msg === "3") return { event: "pong", payload: null };
    if (msg.startsWith("0{")) return { event: "handshake", payload: msg };
    if (msg === "40") return { event: "connect", payload: null };
    return { event: "\u2014", payload: msg };
  }
  function parseMsgData(msg) {
    if (!msg || typeof msg !== "string") return null;
    const stripped = stripSioPrefix(msg);
    if (stripped === msg && !msg.startsWith("[")) return null;
    try {
      const arr = JSON.parse(stripped);
      if (Array.isArray(arr) && arr.length >= 2) return arr[1];
    } catch (e) {
    }
    return null;
  }
  function extractAction(data) {
    if (typeof data?.event?.action === "string") return data.event.action;
    return typeof data?.action === "string" ? data.action : "\u2014";
  }
  function resolveServer(data) {
    if (!data || typeof data !== "object" || NO_SERVER_ACTIONS.has(extractAction(data))) return "\u2014";
    const server = [data.serverId, data.data?.serverId, data.data?.currentEndpointId].find(id => typeof id === "string" && id);
    if (server) return Object.hasOwn(SERVER_ID_MAP, server) ? SERVER_ID_MAP[server] : server.slice(0, 8) + "\u2026";
    const market = [data.marketId, data.data?.marketId, data.data?.market?.id].find(id => typeof id === "string" && Object.hasOwn(MARKET_ID_MAP, id));
    return market ? MARKET_ID_MAP[market] : "\u2014";
  }
  function tryPrettyPrint(raw) {
    if (!raw) return "";
    const stripped = stripSioPrefix(raw);
    if (stripped !== raw && stripped.startsWith("[")) {
      try {
        const parsed = JSON.parse(stripped);
        const event = parsed[0];
        const data = parsed.length > 1 ? parsed.slice(1) : [];
        let result = "Event: " + event + "\n";
        if (data.length === 1) {
          result += "\n" + JSON.stringify(data[0], null, 2);
        } else if (data.length > 1) {
          result += "\n" + JSON.stringify(data, null, 2);
        }
        return result;
      } catch (e) {
      }
    }
    if (raw.startsWith("0{")) {
      try {
        return "Handshake\n\n" + JSON.stringify(JSON.parse(raw.substring(1)), null, 2);
      } catch (e) {
      }
    }
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch (e) {
    }
    return raw;
  }

  // src/shared/devtools-tree-view.js
  function objectPreview(value, maxLen) {
    if (value === null || typeof value !== "object") return "";
    try {
      const s = JSON.stringify(value);
      return s.length > maxLen ? s.substring(0, maxLen) + "\u2026" : s;
    } catch (e) {
      return "";
    }
  }
  function renderTreeNode(parent, value, key, expanded) {
    const node = document.createElement("div");
    node.className = "tree-node";
    if (value !== null && typeof value === "object") {
      const isArray = Array.isArray(value);
      const entries = isArray ? value.map((v, i) => [i, v]) : Object.entries(value);
      const openBracket = isArray ? "[" : "{";
      const closeBracket = isArray ? "]" : "}";
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "tree-toggle";
      toggle.textContent = "\u25B6";
      toggle.setAttribute("aria-expanded", String(expanded));
      toggle.setAttribute("aria-label", String(key ?? (globalThis.Cor3UiLanguage?.message("devtools.detail.tree") || "Tree View")));
      node.appendChild(toggle);
      if (key !== null) {
        const keySpan = document.createElement("span");
        keySpan.className = "tree-key";
        keySpan.textContent = JSON.stringify(String(key)) + ": ";
        node.appendChild(keySpan);
      }
      const bracket = document.createElement("span");
      bracket.className = "tree-bracket";
      bracket.textContent = entries.length ? openBracket : openBracket + closeBracket;
      node.appendChild(bracket);
      if (!entries.length) {
        toggle.remove();
        parent.appendChild(node);
        return;
      }
      const previewSpan = document.createElement("span");
      previewSpan.className = "tree-preview";
      previewSpan.textContent = expanded ? "" : " " + objectPreview(value, 120);
      node.appendChild(previewSpan);
      const children = document.createElement("div");
      children.className = "tree-children" + (expanded ? "" : " collapsed");
      for (const [k, v] of entries) {
        renderTreeNode(children, v, k, false);
      }
      const closeLine = document.createElement("div");
      closeLine.className = "tree-node";
      const closeBr = document.createElement("span");
      closeBr.className = "tree-bracket";
      closeBr.textContent = closeBracket;
      closeLine.appendChild(closeBr);
      children.appendChild(closeLine);
      parent.appendChild(node);
      parent.appendChild(children);
      toggle.addEventListener("click", () => {
        const isCollapsed = children.classList.toggle("collapsed");
        toggle.setAttribute("aria-expanded", String(!isCollapsed));
        previewSpan.textContent = isCollapsed ? " " + objectPreview(value, 120) : "";
      });
    } else {
      const indent = document.createElement("span");
      indent.style.display = "inline-block";
      indent.style.width = "14px";
      node.appendChild(indent);
      if (key !== null) {
        const keySpan = document.createElement("span");
        keySpan.className = "tree-key";
        keySpan.textContent = JSON.stringify(String(key)) + ": ";
        node.appendChild(keySpan);
      }
      const valSpan = document.createElement("span");
      if (typeof value === "string") {
        valSpan.className = "tree-string";
        valSpan.textContent = JSON.stringify(value);
      } else if (typeof value === "number") {
        valSpan.className = "tree-number";
        valSpan.textContent = String(value);
      } else if (typeof value === "boolean") {
        valSpan.className = "tree-boolean";
        valSpan.textContent = String(value);
      } else {
        valSpan.className = "tree-null";
        valSpan.textContent = "null";
      }
      node.appendChild(valSpan);
      parent.appendChild(node);
    }
  }
  function buildTreeView(raw) {
    let data;
    const stripped = stripSioPrefix(raw);
    if (stripped !== raw && stripped.startsWith("[")) {
      try {
        data = JSON.parse(stripped);
      } catch (e) {
        return null;
      }
    } else if (raw.startsWith("0{")) {
      try {
        data = JSON.parse(raw.substring(1));
      } catch (e) {
        return null;
      }
    } else {
      try {
        data = JSON.parse(raw);
      } catch (e) {
        return null;
      }
    }
    const container = document.createElement("div");
    container.className = "tree-view";
    renderTreeNode(container, data, null, true);
    return container;
  }

  // src/shared/devtools-detail-search.js
  var detailSearchMatches = [];
  var detailSearchCurrent = -1;
  var detailSearchQuery = "";
  var _detailBody = null;
  var _detailSearchCount = null;
  var _getDetailFormat = null;
  function initDetailSearch(detailBody2, detailSearchCount2, getDetailFormat) {
    _detailBody = detailBody2;
    _detailSearchCount = detailSearchCount2;
    _getDetailFormat = getDetailFormat;
  }
  function resetDetailSearch() {
    detailSearchMatches = [];
    detailSearchCurrent = -1;
    detailSearchQuery = "";
    if (_detailSearchCount) setDevToolsLabel(_detailSearchCount, null, "");
  }
  function performDetailSearch(query) {
    _detailBody.querySelector(".tree-node.current")?.classList.remove("current");
    if (_detailBody.querySelector(".search-highlight")) {
      _detailBody.replaceChildren(document.createTextNode(_detailBody.textContent));
    }
    detailSearchQuery = query;
    detailSearchMatches = [];
    detailSearchCurrent = -1;
    setDevToolsLabel(_detailSearchCount, null, "");
    if (!query) return;
    if (_getDetailFormat() === "tree" && _detailBody.querySelector(".tree-view")) {
      performTreeSearch(query);
      return;
    }
    const text = _detailBody.textContent;
    // Case folding can expand Unicode characters. Keep offsets aligned with the original.
    const fold = value => {
      const lower = value.toLowerCase();
      if (lower.length === value.length) return lower;
      return Array.from(value, char => {
        const folded = char.toLowerCase();
        return folded.length === char.length ? folded : char;
      }).join("");
    };
    const haystack = fold(text), needle = fold(query);
    let start = haystack.indexOf(needle);
    while (start >= 0) {
      const end = start + query.length;
      detailSearchMatches.push({ start, end });
      start = haystack.indexOf(needle, end);
    }
    if (detailSearchMatches.length === 0) {
      setDevToolsLabel(_detailSearchCount, "devtools.match.none", "0 matches");
      return;
    }
    detailSearchCurrent = 0;
    highlightDetailMatches();
  }
  function performTreeSearch(query) {
    const queryLower = query.toLowerCase();
    const nodes = _detailBody.querySelectorAll(".tree-node");
    detailSearchMatches = [];
    nodes.forEach((node) => {
      // A collapsed preview duplicates child values. Find the real leaf and open its ancestors.
      const text = node.lastElementChild?.classList.contains("tree-preview")
        ? node.querySelector(".tree-key")?.textContent ?? "" : node.textContent;
      if (text.toLowerCase().includes(queryLower)) {
        detailSearchMatches.push({ node });
      }
    });
    if (detailSearchMatches.length === 0) {
      setDevToolsLabel(_detailSearchCount, "devtools.match.none", "0 matches");
      return;
    }
    detailSearchCurrent = 0;
    highlightTreeMatch();
  }
  function highlightTreeMatch() {
    _detailBody.querySelector(".tree-node.current")?.classList.remove("current");
    if (detailSearchMatches.length === 0) return;
    const m = detailSearchMatches[detailSearchCurrent];
    if (!m || !m.node) return;
    let el = m.node;
    while (el && el !== _detailBody) {
      if (el.classList && el.classList.contains("tree-children") && el.classList.contains("collapsed")) {
        el.classList.remove("collapsed");
        const prev = el.previousElementSibling;
        if (prev) {
          const tog = prev.querySelector(".tree-toggle");
          if (tog) tog.setAttribute("aria-expanded", "true");
          const pv = prev.querySelector(".tree-preview");
          if (pv) pv.textContent = "";
        }
      }
      el = el.parentElement;
    }
    m.node.classList.add("current");
    m.node.scrollIntoView({ block: "center" });
    const index = detailSearchCurrent + 1, count = detailSearchMatches.length;
    setDevToolsLabel(_detailSearchCount, "devtools.match.position", `${index}/${count}`, { index, count });
  }
  function highlightDetailMatches() {
    if (detailSearchMatches.length === 0) return;
    // Keep the data and layout stable when moving through a long message.
    if (!detailSearchMatches[0].node) {
      const text = _detailBody.textContent;
      const fragment = document.createDocumentFragment();
      let lastEnd = 0;
      for (const match of detailSearchMatches) {
        if (match.start > lastEnd) fragment.appendChild(document.createTextNode(text.slice(lastEnd, match.start)));
        match.node = document.createElement("span");
        match.node.className = "search-highlight";
        match.node.textContent = text.slice(match.start, match.end);
        fragment.appendChild(match.node);
        lastEnd = match.end;
      }
      if (lastEnd < text.length) fragment.appendChild(document.createTextNode(text.slice(lastEnd)));
      _detailBody.replaceChildren(fragment);
    }
    _detailBody.querySelector(".search-highlight.current")?.classList.remove("current");
    const current = detailSearchMatches[detailSearchCurrent].node;
    current.classList.add("current");
    const index = detailSearchCurrent + 1, count = detailSearchMatches.length;
    setDevToolsLabel(_detailSearchCount, "devtools.match.position", `${index}/${count}`, { index, count });
    current.scrollIntoView({ block: "center" });
  }
  function nextDetailMatch(searchInputValue) {
    if (detailSearchMatches.length === 0 || detailSearchQuery !== searchInputValue) {
      performDetailSearch(searchInputValue);
      return;
    }
    detailSearchCurrent = (detailSearchCurrent + 1) % detailSearchMatches.length;
    if (_getDetailFormat() === "tree" && _detailBody.querySelector(".tree-view")) {
      highlightTreeMatch();
    } else {
      highlightDetailMatches();
    }
  }

  // src/devtools-log-viewer/index.js
  var importedData = {
    wsLogs: [],
    autoJobSolverLogs: [],
    autoValuableSellerLogs: [],
    extensionErrors: [],
    pageConsoleLogs: [],
    extensionConsoleLogs: []
  };
  var allMessages = [];
  var filteredMessages = [];
  let networkRowSummaries = new WeakMap();
  var selectedIndex = -1;
  var detailFormat = "pretty";
  var selectedRawMessage = "";
  var currentPage = 0;
  var totalCount = 0;
  var currentCategory = "ws-messages";
  var messageList = document.getElementById("messageList");
  var emptyState = document.getElementById("emptyState");
  var detailPanel = document.getElementById("detailPanel");
  var detailMeta = document.getElementById("detailMeta");
  var detailBody = document.getElementById("detailBody");
  var detailClose = document.getElementById("detailClose");
  var detailResizeHandle = document.getElementById("detailResizeHandle");
  var detailFormatSelect = document.getElementById("detailFormatSelect");
  var detailSearchInput = document.getElementById("detailSearchInput");
  var detailSearchBtn = document.getElementById("detailSearchBtn");
  var detailSearchCount = document.getElementById("detailSearchCount");
  var searchInput = document.getElementById("searchInput");
  var filterSent = document.getElementById("filterSent");
  var filterReceived = document.getElementById("filterReceived");
  var statsLabel = document.getElementById("statsLabel");
  var pageSelector = document.getElementById("pageSelector");
  var categorySelect = document.getElementById("categorySelect");
  var listHeader = document.getElementById("listHeader");
  var btnImport = document.getElementById("btnImport");
  var importFileInput = document.getElementById("importFileInput");
  initDetailSearch(detailBody, detailSearchCount, () => detailFormat);
  function isLogCategory() {
    return currentCategory !== "ws-messages";
  }
  function stripCodeFences(text) {
    text = text.trim();
    if (text.startsWith("```")) {
      const firstNewline = text.indexOf("\n");
      if (firstNewline !== -1) text = text.substring(firstNewline + 1);
    }
    if (text.endsWith("```")) {
      text = text.substring(0, text.lastIndexOf("```"));
    }
    return text.trim();
  }
  function detectAndParse(rawText) {
    const stripped = stripCodeFences(rawText);
    try {
      const parsed = JSON.parse(stripped);
      if (parsed && typeof parsed === "object") {
        return parseJsonExport(parsed);
      }
    } catch (e) {
    }
    if (stripped.includes("|") && stripped.includes("---")) {
      return parseMdExport(stripped);
    }
    return null;
  }
  const categoryKey = Object.freeze({
    "auto-jobs": "autoJobSolverLogs", "auto-valuable": "autoValuableSellerLogs", "error-logs": "extensionErrors",
    "page-console": "pageConsoleLogs", "ext-console": "extensionConsoleLogs"
  });
  function emptyImport() {
    return {wsLogs: [], autoJobSolverLogs: [], autoValuableSellerLogs: [], extensionErrors: [], pageConsoleLogs: [], extensionConsoleLogs: []};
  }
  function parseJsonExport(data) {
    const result = emptyImport();
    const rows = Cor3RunLog.diagnosticRows;
    if (Array.isArray(data)) {
      const grouped = {};
      for (const row of data.slice(-20000)) {
        if (!row || typeof row !== "object" || Array.isArray(row)) continue;
        const key = row.direction === "sent" || row.direction === "received" ? "wsLogs" :
          (typeof row.category === "string" && Object.hasOwn(categoryKey, row.category) ? categoryKey[row.category] : "autoJobSolverLogs");
        (grouped[key] ??= []).push(row);
      }
      for (const [key, group] of Object.entries(grouped)) result[key] = rows(group, {network: key === "wsLogs", limit: 20000});
      return result;
    }
    result.wsLogs = rows(data.wsLogs, {network: true, limit: 20000});
    for (const [category, key] of Object.entries(categoryKey)) {
      result[key] = rows(data[key], {limit: 20000}).map(row => ({
        ...row,
        category,
        message: (row.source ? "[" + row.source + "] " : "") + row.message
      }));
    }
    return result;
  }
  function tableCells(line) {
    const cells = [];
    let cell = "";
    const row = line.trim().slice(1).replace(/\|$/, "");
    for (let i = 0; i < row.length; i++) {
      if (row[i] === "\\" && (row[i + 1] === "\\" || row[i + 1] === "|")) cell += row[++i];
      else if (row[i] === "|") { cells.push(cell.trim()); cell = ""; }
      else cell += row[i];
    }
    cells.push(cell.trim());
    return cells;
  }
  function parseMdExport(text) {
    const result = emptyImport();
    const lines = text.split("\n").filter(line => line.trim().startsWith("|"));
    if (lines.length < 3) return result;
    const isWsFormat = tableCells(lines[0]).includes("Dir");
    const rows = lines.slice(Math.max(2, lines.length - 20000)).map(tableCells).filter(cells => cells.length >= 3);
    if (isWsFormat) {
      result.wsLogs = Cor3RunLog.diagnosticRows(rows.map(cells => ({
        timestamp: cells[1], direction: cells[0] === "\u25B2" ? "sent" : "received", message: cells[5]
      })), {network: true, limit: 20000});
    } else {
      result.autoJobSolverLogs = Cor3RunLog.diagnosticRows(rows.map(cells => ({
        timestamp: cells[0], level: cells[1]?.toLowerCase(), message: cells[2], category: "auto-jobs"
      })), {limit: 20000});
    }
    return result;
  }
  function loadImportedData() {
    const catMap = {
      "ws-messages": importedData.wsLogs,
      "auto-jobs": importedData.autoJobSolverLogs,
      "auto-valuable": importedData.autoValuableSellerLogs,
      "error-logs": importedData.extensionErrors,
      "page-console": importedData.pageConsoleLogs,
      "ext-console": importedData.extensionConsoleLogs
    };
    const catData = catMap[currentCategory] || [];
    totalCount = catData.length;
    const pages = Math.ceil(totalCount / PAGE_SIZE) || 1;
    pageSelector.replaceChildren();
    for (let i = 0; i < pages; i++) {
      const start2 = i * PAGE_SIZE;
      const isLast = i === pages - 1;
      const opt = document.createElement("option");
      opt.value = String(i);
      opt.textContent = isLast ? `${start2}-${totalCount}` : `${start2}-${start2 + PAGE_SIZE}`;
      pageSelector.appendChild(opt);
    }
    if (currentPage >= pages) currentPage = Math.max(0, pages - 1);
    pageSelector.value = String(currentPage);
    const start = currentPage * PAGE_SIZE;
    allMessages = catData.slice(start, start + PAGE_SIZE);
    networkRowSummaries = new WeakMap();
    applyFilters(true);
  }
  function networkRowSummary(row) {
    let summary = networkRowSummaries.get(row);
    if (summary) return summary;
    const { event } = parseEvent(row.message);
    const data = parseMsgData(row.message);
    summary = {
      event,
      action: data ? extractAction(data) : null,
      server: data ? resolveServer(data) : null,
      preview: data ? JSON.stringify(data) : (row.message || "")
    };
    if (summary.preview.length > 200) summary.preview = summary.preview.slice(0, 200) + "\u2026";
    networkRowSummaries.set(row, summary);
    return summary;
  }
  function applyFilters(forceRender = false) {
    const selection = filteredMessages[selectedIndex];
    const search = searchInput.value.toLowerCase().trim();
    const showSent = filterSent.checked;
    const showReceived = filterReceived.checked;
    const logMode = isLogCategory();
    const matches = allMessages.filter((m) => {
      if (logMode) return !search || (m.message || "").toLowerCase().includes(search);
      if (m.direction === "sent" && !showSent) return false;
      if (m.direction === "received" && !showReceived) return false;
      if (!search) return true;
      const summary = networkRowSummary(m);
      const searchText = summary.searchText ??
        `${summary.event} ${summary.action ?? ""} ${summary.server ?? ""} ${m.message || ""}`.toLowerCase();
      // Keep large imported payloads searchable without retaining a second full copy.
      if (searchText.length <= 2048) summary.searchText = searchText;
      return searchText.includes(search);
    });
    if (!forceRender && matches.length === filteredMessages.length && matches.every((m, i) => m === filteredMessages[i])) return;
    filteredMessages = matches;
    if (selection) {
      selectedIndex = filteredMessages.indexOf(selection);
      if (selectedIndex < 0) closeDetail();
    }
    renderList();
    updateStats();
  }
  function renderList() {
    if (filteredMessages.length === 0) {
      messageList.replaceChildren();
      messageList.appendChild(emptyState);
      const key = allMessages.length ? "devtools.match.none" : isLogCategory() ? "devtools.entries.count" : "devtools.viewer.empty";
      globalThis.Cor3UiLanguage?.setMessage(emptyState, key, { count: 0 });
      emptyState.style.display = "";
      return;
    }
    emptyState.style.display = "none";
    const fragment = document.createDocumentFragment();
    if (isLogCategory()) {
      for (let i = 0; i < filteredMessages.length; i++) {
        const m = filteredMessages[i];
        const row = document.createElement("div");
        row.className = "log-row" + (i === selectedIndex ? " selected" : "");
        row.dataset.index = i;
        row.id = "entry-" + i;
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", String(i === selectedIndex));
        row.setAttribute("data-language-raw", "");
        const time = document.createElement("span");
        time.className = "msg-time";
        time.textContent = formatTime(m.timestamp);
        time.setAttribute("data-language-raw", "");
        row.appendChild(time);
        const lvl = document.createElement("span");
        setLogLevel(lvl, m.level);
        row.appendChild(lvl);
        const msg = document.createElement("span");
        msg.className = "log-message";
        msg.textContent = m.message || "";
        msg.title = m.message || "";
        row.appendChild(msg);
        fragment.appendChild(row);
      }
    } else {
      for (let i = 0; i < filteredMessages.length; i++) {
        const m = filteredMessages[i];
        const summary = networkRowSummary(m);
        const action = summary.action ?? "\u2014";
        const server = summary.server ?? "\u2014";
        const row = document.createElement("div");
        row.className = "msg-row" + (i === selectedIndex ? " selected" : "");
        row.dataset.index = i;
        row.id = "entry-" + i;
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", String(i === selectedIndex));
        const dir = document.createElement("span");
        dir.className = "msg-dir " + m.direction;
        dir.textContent = m.direction === "sent" ? "\u25B2" : "\u25BC";
        dir.title = m.direction;
        dir.setAttribute("data-i18n-title-key", m.direction === "sent" ? "devtools.sent" : "devtools.received");
        row.appendChild(dir);
        const time = document.createElement("span");
        time.className = "msg-time";
        time.textContent = formatTime(m.timestamp);
        time.setAttribute("data-language-raw", "");
        row.appendChild(time);
        const evt = document.createElement("span");
        evt.className = "msg-event";
        evt.textContent = summary.event;
        evt.title = summary.event;
        evt.setAttribute("data-language-raw", "");
        row.appendChild(evt);
        const act = document.createElement("span");
        act.className = "msg-action";
        act.textContent = action;
        act.title = action;
        act.setAttribute("data-language-raw", "");
        row.appendChild(act);
        const srv = document.createElement("span");
        srv.className = "msg-server";
        srv.textContent = server;
        srv.title = server;
        srv.setAttribute("data-language-raw", "");
        row.appendChild(srv);
        const preview = document.createElement("span");
        preview.className = "msg-preview";
        preview.textContent = summary.preview;
        preview.title = summary.preview;
        preview.setAttribute("data-language-raw", "");
        row.appendChild(preview);
        const size = document.createElement("span");
        size.className = "msg-size";
        size.textContent = formatSize(m.message);
        size.setAttribute("data-language-raw", "");
        row.appendChild(size);
        fragment.appendChild(row);
      }
    }
    messageList.replaceChildren(fragment);
    if (selectedIndex >= 0) messageList.setAttribute("aria-activedescendant", "entry-" + selectedIndex);
  }
  messageList.addEventListener("click", event => {
    const row = event.target.closest("[data-index]");
    if (row?.parentElement === messageList) selectMessage(Number(row.dataset.index));
  });
  function clearListSelection() {
    const previous = messageList.children[selectedIndex];
    if (previous) {
      previous.classList.remove("selected");
      previous.setAttribute("aria-selected", "false");
    }
    messageList.removeAttribute("aria-activedescendant");
  }
  function selectMessage(index) {
    const m = filteredMessages[index];
    const row = messageList.children[index];
    if (!m || !row) return;
    clearListSelection();
    selectedIndex = index;
    row.classList.add("selected");
    row.setAttribute("aria-selected", "true");
    messageList.setAttribute("aria-activedescendant", row.id);
    detailPanel.inert = false;
    detailPanel.classList.add("open");
    if (window.matchMedia("(max-width: 715px)").matches && !detailPanel.contains(document.activeElement)) {
      detailClose.focus({preventScroll: true});
    }
    if (isLogCategory()) {
      detailMeta.replaceChildren(metadata("Time", formatTime(m.timestamp)), metadata("Level", m.level, true),
        metadata("Category", m.category || currentCategory, true));
      selectedRawMessage = m.message || "";
    } else {
      const summary = networkRowSummary(m);
      const dirClass = m.direction === "sent" ? "dir-sent" : "dir-received";
      const sent = m.direction === "sent";
      const direction = document.createElement("span");
      direction.className = dirClass;
      setDevToolsLabel(direction, sent ? "devtools.detail.sent" : "devtools.detail.received", sent ? "\u25B2 SENT" : "\u25BC RECEIVED");
      detailMeta.replaceChildren(direction, metadata("Time", formatTime(m.timestamp)),
        metadata("Event", summary.event, true), metadata("Action", summary.action ?? "\u2014", true),
        metadata("Server", summary.server ?? "\u2014", true), metadata("Size", formatSize(m.message)));
      selectedRawMessage = m.message;
    }
    renderDetailBody();
    detailSearchInput.value = "";
    resetDetailSearch();
  }
  function renderDetailBody() {
    detailBody.replaceChildren();
    if (detailFormat === "tree") {
      const tree = buildTreeView(selectedRawMessage);
      if (tree) detailBody.appendChild(tree);
      else detailBody.textContent = selectedRawMessage;
    } else if (detailFormat === "pretty") {
      detailBody.textContent = tryPrettyPrint(selectedRawMessage);
    } else {
      detailBody.textContent = selectedRawMessage;
    }
  }
  function closeDetail() {
    const restoreListFocus = detailPanel.contains(document.activeElement);
    detailPanel.classList.remove("open");
    detailPanel.inert = true;
    clearListSelection();
    selectedIndex = -1;
    resetDetailSearch();
    if (restoreListFocus) messageList.focus({preventScroll: true});
  }
  function updateStats() {
    if (isLogCategory()) {
      const count = filteredMessages.length;
      setDevToolsLabel(statsLabel, "devtools.entries.count", `(${count} entries)`, { count });
    } else {
      const sent = filteredMessages.filter((m) => m.direction === "sent").length;
      const recv = filteredMessages.filter((m) => m.direction === "received").length;
      setDevToolsLabel(statsLabel, "devtools.wire.count", `(\u25B2${sent} \u25BC${recv})`, { sent, received: recv });
    }
  }
  function autoSelectCategory() {
    const priority = ["ws-messages", "auto-jobs", "auto-valuable", "error-logs", "page-console", "ext-console"];
    const catMap = {
      "ws-messages": importedData.wsLogs,
      "auto-jobs": importedData.autoJobSolverLogs,
      "auto-valuable": importedData.autoValuableSellerLogs,
      "error-logs": importedData.extensionErrors,
      "page-console": importedData.pageConsoleLogs,
      "ext-console": importedData.extensionConsoleLogs
    };
    for (const cat of priority) {
      if (catMap[cat] && catMap[cat].length > 0) {
        currentCategory = cat;
        categorySelect.value = cat;
        break;
      }
    }
  }
  let importSerial = 0;
  btnImport.addEventListener("click", () => importFileInput.click());
  importFileInput.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const serial = ++importSerial;
    importFileInput.value = "";
    if (file.size > 20 * 1024 * 1024) {
      alert(globalThis.Cor3UiLanguage?.message?.("devtools.import.tooLarge") ?? "This log file exceeds 20 MB.");
      return;
    }
    try {
      const text = await file.text();
      if (serial !== importSerial) return;
      const parsed = detectAndParse(text);
      if (!parsed) {
        alert(globalThis.Cor3UiLanguage?.message?.("devtools.import.invalid") ?? "Could not parse the imported file. Supported formats: JSON (Export or Copy-All-Logs), MD table, Discord clipboard format.");
        return;
      }
      importedData = parsed;
      currentPage = 0;
      autoSelectCategory();
      const logMode = isLogCategory();
      document.body.classList.toggle("log-mode", logMode);
      filterSent.parentElement.style.display = logMode ? "none" : "";
      filterReceived.parentElement.style.display = logMode ? "none" : "";
      loadImportedData();
    } catch {
      if (serial === importSerial) alert(globalThis.Cor3UiLanguage?.message?.("devtools.import.unreadable") ?? "The log file could not be read.");
    }
  });
  categorySelect.addEventListener("change", () => {
    currentCategory = categorySelect.value;
    const logMode = isLogCategory();
    document.body.classList.toggle("log-mode", logMode);
    filterSent.parentElement.style.display = logMode ? "none" : "";
    filterReceived.parentElement.style.display = logMode ? "none" : "";
    currentPage = 0;
    selectedIndex = -1;
    closeDetail();
    loadImportedData();
  });
  pageSelector.addEventListener("change", () => {
    currentPage = parseInt(pageSelector.value) || 0;
    loadImportedData();
  });
  searchInput.addEventListener("input", () => applyFilters());
  filterSent.addEventListener("change", () => applyFilters());
  filterReceived.addEventListener("change", () => applyFilters());
  detailClose.addEventListener("click", closeDetail);
  detailFormatSelect.addEventListener("change", () => {
    detailFormat = detailFormatSelect.value;
    if (selectedRawMessage) {
      renderDetailBody();
      if (detailSearchInput.value.trim()) performDetailSearch(detailSearchInput.value.trim());
    }
  });
  detailSearchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      nextDetailMatch(detailSearchInput.value.trim());
    }
  });
  detailSearchInput.addEventListener("input", () => performDetailSearch(detailSearchInput.value.trim()));
  detailSearchBtn.addEventListener("click", () => nextDetailMatch(detailSearchInput.value.trim()));
  var COL_VAR_MAP = { time: "--col-time", event: "--col-event", action: "--col-action", server: "--col-server" };
  var resizeState = null;
  function onResizeStart(e) {
    const col = e.target.dataset.col;
    if (!col || !COL_VAR_MAP[col]) return;
    e.preventDefault();
    e.stopPropagation();
    const cssVar = COL_VAR_MAP[col];
    const startX = e.clientX;
    const startWidth = e.target.parentElement.offsetWidth;
    e.target.classList.add("active");
    resizeState = { cssVar, startX, startWidth, handle: e.target };
  }
  document.addEventListener("mousemove", (e) => {
    if (!resizeState) return;
    const diff = e.clientX - resizeState.startX;
    const newWidth = Math.max(40, resizeState.startWidth + diff);
    document.body.style.setProperty(resizeState.cssVar, newWidth + "px");
  });
  document.addEventListener("mouseup", () => {
    if (!resizeState) return;
    if (resizeState.handle) resizeState.handle.classList.remove("active");
    resizeState = null;
  });
  listHeader.querySelectorAll(".col-resize").forEach((handle) => {
    handle.addEventListener("mousedown", onResizeStart);
  });
  (function initDetailResize() {
    let startX, startW;
    function onMouseDown(e) {
      e.preventDefault();
      startX = e.clientX;
      startW = detailPanel.offsetWidth;
      detailPanel.classList.add("resizing");
      detailResizeHandle.classList.add("active");
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    }
    function onMouseMove(e) {
      const dx = startX - e.clientX;
      const newW = Math.max(200, Math.min(startW + dx, window.innerWidth * 0.85));
      detailPanel.style.setProperty("--detail-width", newW + "px");
    }
    function onMouseUp() {
      detailPanel.classList.remove("resizing");
      detailResizeHandle.classList.remove("active");
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
    }
    detailResizeHandle.addEventListener("mousedown", onMouseDown);
  })();
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Escape" && e.target.tagName !== "SELECT" && detailPanel.classList.contains("open")) {
      closeDetail();
      return;
    }
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT") return;
    if (filteredMessages.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = Math.min(selectedIndex + 1, filteredMessages.length - 1);
      selectMessage(next);
      const rows = messageList.children;
      if (rows[next]) rows[next].scrollIntoView({ block: "nearest" });
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = Math.max(selectedIndex - 1, 0);
      selectMessage(prev);
      const rows = messageList.children;
      if (rows[prev]) rows[prev].scrollIntoView({ block: "nearest" });
    }
  });
  var _initOpt = document.createElement("option");
  _initOpt.value = "0";
  _initOpt.textContent = "0-0";
  pageSelector.replaceChildren(_initOpt);
})();


