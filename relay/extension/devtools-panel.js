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

  // src/devtools-panel/idb-access.js
  function getInspectedTabId() {
    return chrome.devtools.inspectedWindow.tabId;
  }
  async function runInTab(fn, args) {
    const tabId = getInspectedTabId();
    if (!tabId) {
      console.log("[COR3 Panel] No inspected tab ID");
      return null;
    }
    try {
      const results = await Cor3CenterUi.execute({
        target: { tabId },
        func: fn,
        args: args || []
      });
      if (results && results[0]) return results[0].result;
    } catch (e) {
      console.log("[COR3 Panel] executeScript error:", e);
    }
    return null;
  }
  async function dbCount() {
    const result = await runInTab(() => {
      return new Promise((resolve) => {
        const req = indexedDB.open("cor3_ws_db", 2);
        let blocked = false;
        req.onblocked = () => { blocked = true; req.onerror(); };
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (blocked) { e.target.transaction.abort(); return; }
          if (!db.objectStoreNames.contains("messages")) {
            const ms = db.createObjectStore("messages", { keyPath: "id", autoIncrement: true });
            ms.createIndex("timestamp", "timestamp", { unique: false });
          }
          if (!db.objectStoreNames.contains("logs")) {
            const ls = db.createObjectStore("logs", { keyPath: "id", autoIncrement: true });
            ls.createIndex("timestamp", "timestamp", { unique: false });
            ls.createIndex("category", "category", { unique: false });
            ls.createIndex("cat_ts", ["category", "timestamp"], { unique: false });
          }
        };
        req.onsuccess = (e) => {
          const db = e.target.result;
          if (blocked) { db.close(); return; }
          if (!db.objectStoreNames.contains("messages")) {
            db.close();
            resolve(0);
            return;
          }
          const tx = db.transaction("messages", "readonly");
          const store = tx.objectStore("messages");
          const countReq = store.count();
          countReq.onsuccess = () => {
            resolve(countReq.result);
            db.close();
          };
          countReq.onerror = () => {
            resolve(0);
            db.close();
          };
        };
        req.onerror = () => resolve(0);
      });
    });
    return result || 0;
  }
  async function dbGetPage(start, limit) {
    const result = await runInTab((s, l) => {
      return new Promise((resolve) => {
        const req = indexedDB.open("cor3_ws_db", 2);
        let blocked = false;
        req.onblocked = () => { blocked = true; req.onerror(); };
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (blocked) { e.target.transaction.abort(); return; }
          if (!db.objectStoreNames.contains("messages")) {
            const ms = db.createObjectStore("messages", { keyPath: "id", autoIncrement: true });
            ms.createIndex("timestamp", "timestamp", { unique: false });
          }
          if (!db.objectStoreNames.contains("logs")) {
            const ls = db.createObjectStore("logs", { keyPath: "id", autoIncrement: true });
            ls.createIndex("timestamp", "timestamp", { unique: false });
            ls.createIndex("category", "category", { unique: false });
            ls.createIndex("cat_ts", ["category", "timestamp"], { unique: false });
          }
        };
        req.onsuccess = (e) => {
          const db = e.target.result;
          if (blocked) { db.close(); return; }
          if (!db.objectStoreNames.contains("messages")) {
            db.close();
            resolve([]);
            return;
          }
          const tx = db.transaction("messages", "readonly");
          const store = tx.objectStore("messages");
          const results = [];
          let skipped = 0;
          const cur = store.openCursor();
          cur.onsuccess = (ev) => {
            const cursor = ev.target.result;
            if (!cursor || results.length >= l) {
              resolve(results);
              db.close();
              return;
            }
            if (skipped < s) {
              skipped++;
              cursor.continue();
              return;
            }
            results.push(cursor.value);
            cursor.continue();
          };
          cur.onerror = () => {
            resolve(results);
            db.close();
          };
        };
        req.onerror = () => resolve([]);
      });
    }, [start, limit]);
    return result || [];
  }
  async function dbGetAfter(minId, category = null) {
    return runInTab((after, cat, limit) => {
      return new Promise((resolve) => {
        const req = indexedDB.open("cor3_ws_db", 2);
        const storeName = cat === null ? "messages" : "logs";
        let blocked = false;
        req.onblocked = () => { blocked = true; resolve(null); };
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (blocked) { e.target.transaction.abort(); return; }
          if (!db.objectStoreNames.contains("messages")) {
            const ms = db.createObjectStore("messages", { keyPath: "id", autoIncrement: true });
            ms.createIndex("timestamp", "timestamp", { unique: false });
          }
          if (!db.objectStoreNames.contains("logs")) {
            const ls = db.createObjectStore("logs", { keyPath: "id", autoIncrement: true });
            ls.createIndex("timestamp", "timestamp", { unique: false });
            ls.createIndex("category", "category", { unique: false });
            ls.createIndex("cat_ts", ["category", "timestamp"], { unique: false });
          }
        };
        req.onsuccess = (e) => {
          const db = e.target.result;
          if (blocked) { db.close(); return; }
          const finish = result => { db.close(); resolve(result); };
          try {
            const store = db.transaction(storeName, "readonly").objectStore(storeName);
            const index = cat === null ? null : store.index("category");
            const range = index ? IDBKeyRange.only(cat) : after === null ? null : IDBKeyRange.lowerBound(after, true);
            if (after === null) {
              // Seed from the committed tail instead of trusting wall-clock timestamps.
              const tail = (index || store).openKeyCursor(range, "prev");
              tail.onsuccess = () => finish({ id: tail.result?.primaryKey ?? 0, rows: [] });
              tail.onerror = () => finish(null);
              return;
            }
            const rows = [];
            let id = after;
            const next = (index || store).openCursor(range);
            next.onsuccess = () => {
              const cursor = next.result;
              if (!cursor) { finish({ id, rows }); return; }
              const key = cursor.primaryKey;
              if (index && key <= after) {
                if (typeof cursor.continuePrimaryKey === "function") cursor.continuePrimaryKey(cat, after + 1);
                else cursor.continue();
                return;
              }
              if (Number.isSafeInteger(key) && key > id) {
                id = key;
                rows.push(cursor.value);
              }
              if (rows.length >= limit) finish({ id, rows });
              else cursor.continue();
            };
            next.onerror = () => finish(null);
          } catch {
            finish(null);
          }
        };
        req.onerror = () => resolve(null);
      });
    }, [minId, category, PAGE_SIZE]);
  }
  async function dbClear() {
    await runInTab(() => {
      return new Promise((resolve) => {
        const req = indexedDB.open("cor3_ws_db", 2);
        let blocked = false;
        req.onblocked = () => { blocked = true; req.onerror(); };
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (blocked) { e.target.transaction.abort(); return; }
          if (!db.objectStoreNames.contains("messages")) {
            const ms = db.createObjectStore("messages", { keyPath: "id", autoIncrement: true });
            ms.createIndex("timestamp", "timestamp", { unique: false });
          }
          if (!db.objectStoreNames.contains("logs")) {
            const ls = db.createObjectStore("logs", { keyPath: "id", autoIncrement: true });
            ls.createIndex("timestamp", "timestamp", { unique: false });
            ls.createIndex("category", "category", { unique: false });
            ls.createIndex("cat_ts", ["category", "timestamp"], { unique: false });
          }
        };
        req.onsuccess = (e) => {
          const db = e.target.result;
          if (blocked) { db.close(); return; }
          if (!db.objectStoreNames.contains("messages")) {
            db.close();
            resolve();
            return;
          }
          const tx = db.transaction("messages", "readwrite");
          tx.objectStore("messages").clear();
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
        };
        req.onerror = () => resolve();
      });
    });
  }
  async function logDbCount(category) {
    const result = await runInTab((cat) => {
      return new Promise((resolve) => {
        const req = indexedDB.open("cor3_ws_db", 2);
        let blocked = false;
        req.onblocked = () => { blocked = true; req.onerror(); };
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (blocked) { e.target.transaction.abort(); return; }
          if (!db.objectStoreNames.contains("messages")) {
            const ms = db.createObjectStore("messages", { keyPath: "id", autoIncrement: true });
            ms.createIndex("timestamp", "timestamp", { unique: false });
          }
          if (!db.objectStoreNames.contains("logs")) {
            const ls = db.createObjectStore("logs", { keyPath: "id", autoIncrement: true });
            ls.createIndex("timestamp", "timestamp", { unique: false });
            ls.createIndex("category", "category", { unique: false });
            ls.createIndex("cat_ts", ["category", "timestamp"], { unique: false });
          }
        };
        req.onsuccess = (e) => {
          const db = e.target.result;
          if (blocked) { db.close(); return; }
          if (!db.objectStoreNames.contains("logs")) {
            db.close();
            resolve(0);
            return;
          }
          const tx = db.transaction("logs", "readonly");
          const idx = tx.objectStore("logs").index("category");
          const countReq = idx.count(IDBKeyRange.only(cat));
          countReq.onsuccess = () => {
            resolve(countReq.result);
            db.close();
          };
          countReq.onerror = () => {
            resolve(0);
            db.close();
          };
        };
        req.onerror = () => resolve(0);
      });
    }, [category]);
    return result || 0;
  }
  async function logDbGetPage(category, start, limit) {
    const result = await runInTab((cat, s, l) => {
      return new Promise((resolve) => {
        const req = indexedDB.open("cor3_ws_db", 2);
        let blocked = false;
        req.onblocked = () => { blocked = true; req.onerror(); };
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (blocked) { e.target.transaction.abort(); return; }
          if (!db.objectStoreNames.contains("messages")) {
            const ms = db.createObjectStore("messages", { keyPath: "id", autoIncrement: true });
            ms.createIndex("timestamp", "timestamp", { unique: false });
          }
          if (!db.objectStoreNames.contains("logs")) {
            const ls = db.createObjectStore("logs", { keyPath: "id", autoIncrement: true });
            ls.createIndex("timestamp", "timestamp", { unique: false });
            ls.createIndex("category", "category", { unique: false });
            ls.createIndex("cat_ts", ["category", "timestamp"], { unique: false });
          }
        };
        req.onsuccess = (e) => {
          const db = e.target.result;
          if (blocked) { db.close(); return; }
          if (!db.objectStoreNames.contains("logs")) {
            db.close();
            resolve([]);
            return;
          }
          const tx = db.transaction("logs", "readonly");
          const idx = tx.objectStore("logs").index("cat_ts");
          const range = IDBKeyRange.bound([cat, ""], [cat, "\uFFFF"]);
          const results = [];
          let skipped = 0;
          const cur = idx.openCursor(range);
          cur.onsuccess = (ev) => {
            const cursor = ev.target.result;
            if (!cursor || results.length >= l) {
              resolve(results);
              db.close();
              return;
            }
            if (skipped < s) {
              skipped++;
              cursor.continue();
              return;
            }
            results.push(cursor.value);
            cursor.continue();
          };
          cur.onerror = () => {
            resolve(results);
            db.close();
          };
        };
        req.onerror = () => resolve([]);
      });
    }, [category, start, limit]);
    return result || [];
  }
  async function logDbClear(category) {
    await runInTab((cat) => {
      return new Promise((resolve) => {
        const req = indexedDB.open("cor3_ws_db", 2);
        let blocked = false;
        req.onblocked = () => { blocked = true; req.onerror(); };
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (blocked) { e.target.transaction.abort(); return; }
          if (!db.objectStoreNames.contains("messages")) {
            const ms = db.createObjectStore("messages", { keyPath: "id", autoIncrement: true });
            ms.createIndex("timestamp", "timestamp", { unique: false });
          }
          if (!db.objectStoreNames.contains("logs")) {
            const ls = db.createObjectStore("logs", { keyPath: "id", autoIncrement: true });
            ls.createIndex("timestamp", "timestamp", { unique: false });
            ls.createIndex("category", "category", { unique: false });
            ls.createIndex("cat_ts", ["category", "timestamp"], { unique: false });
          }
        };
        req.onsuccess = (e) => {
          const db = e.target.result;
          if (blocked) { db.close(); return; }
          if (!db.objectStoreNames.contains("logs")) {
            db.close();
            resolve();
            return;
          }
          const tx = db.transaction("logs", "readwrite");
          const idx = tx.objectStore("logs").index("category");
          const range = IDBKeyRange.only(cat);
          const cr = idx.openCursor(range);
          cr.onsuccess = (ev) => {
            const cursor = ev.target.result;
            if (cursor) {
              cursor.delete();
              cursor.continue();
            }
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
        };
        req.onerror = () => resolve();
      });
    }, [category]);
  }

  // src/devtools-panel/index.js
  var allMessages = [];
  var filteredMessages = [];
  var selectedIndex = -1;
  var liveMode = false;
  var liveTimer = null;
  let lastLiveId = null, viewGeneration = 0, pulling = false, closed = false;
  var detailFormat = "pretty";
  var selectedRawMessage = "";
  var currentPage = -1;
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
  var btnLive = document.getElementById("btnLive");
  var btnRefresh = document.getElementById("btnRefresh");
  var btnClear = document.getElementById("btnClear");
  var btnSendToggle = document.getElementById("btnSendToggle");
  var sendPanel = document.getElementById("sendPanel");
  var sendInput = document.getElementById("sendInput");
  var btnSend = document.getElementById("btnSend");
  var listHeader = document.getElementById("listHeader");
  var categorySelect = document.getElementById("categorySelect");
  var btnExport = document.getElementById("btnExport");
  var exportMenu = document.getElementById("exportMenu");
  var btnExportJson = document.getElementById("btnExportJson");
  var btnExportMd = document.getElementById("btnExportMd");
  initDetailSearch(detailBody, detailSearchCount, () => detailFormat);
  function isLogCategory() {
    return currentCategory !== "ws-messages";
  }
  async function refreshPageSelector(generation) {
    const category = currentCategory;
    const count = isLogCategory() ? await logDbCount(category) : await dbCount();
    if (closed || generation !== viewGeneration || category !== currentCategory) return false;
    totalCount = count;
    const pages = Math.ceil(totalCount / PAGE_SIZE);
    pageSelector.replaceChildren();
    if (pages === 0) {
      const opt = document.createElement("option");
      opt.value = "-1";
      setDevToolsLabel(opt, "devtools.page.current", "0–now", { start: 0 });
      pageSelector.appendChild(opt);
      pageSelector.value = "-1";
      currentPage = 0;
      return true;
    } else {
      for (let i = 0; i < pages; i++) {
        const start = i * PAGE_SIZE;
        const isLast = i === pages - 1;
        const opt = document.createElement("option");
        opt.value = String(i);
        if (isLast) setDevToolsLabel(opt, "devtools.page.current", `${start}–now`, { start });
        else opt.textContent = `${start}-${start + PAGE_SIZE}`;
        pageSelector.appendChild(opt);
      }
    }
    if (currentPage === -1 || currentPage >= pages) {
      pageSelector.value = String(Math.max(0, pages - 1));
      currentPage = Math.max(0, pages - 1);
    } else {
      pageSelector.value = String(currentPage);
    }
    return true;
  }
  async function loadCurrentPage(generation) {
    const start = currentPage * PAGE_SIZE;
    const category = currentCategory;
    const network = !isLogCategory();
    const rows = network ? await dbGetPage(start, PAGE_SIZE) : await logDbGetPage(category, start, PAGE_SIZE);
    if (closed || generation !== viewGeneration || category !== currentCategory) return;
    allMessages = Cor3RunLog.diagnosticRows(rows, {network, limit: PAGE_SIZE});
    applyFilters();
  }
  async function refreshHistory() {
    const generation = ++viewGeneration;
    if (await refreshPageSelector(generation)) await loadCurrentPage(generation);
  }
  function clearLiveTimer() {
    if (liveTimer !== null) clearTimeout(liveTimer);
    liveTimer = null;
  }
  function scheduleLive(delay = 1500) {
    if (closed || !liveMode || pulling || liveTimer !== null || document.visibilityState === "hidden") return;
    liveTimer = setTimeout(() => {
      liveTimer = null;
      void pullLiveMessages();
    }, delay);
  }
  async function pullLiveMessages() {
    if (closed || !liveMode || pulling || document.visibilityState === "hidden") return;
    const generation = viewGeneration;
    const category = currentCategory;
    const network = !isLogCategory();
    pulling = true;
    try {
      const page = await dbGetAfter(lastLiveId, network ? null : category);
      if (closed || generation !== viewGeneration || category !== currentCategory || !page ||
          !Number.isSafeInteger(page.id) || page.id < (lastLiveId ?? 0) || !Array.isArray(page.rows)) return;
      lastLiveId = page.id;
      if (!page.rows.length) return;
      const messages = Cor3RunLog.diagnosticRows(page.rows, {network, limit: PAGE_SIZE});
      allMessages = allMessages.concat(messages).slice(-PAGE_SIZE);
      applyFilters();
      await refreshPageSelector(generation);
    } catch {
      console.log("[COR3 Panel] Live log read incomplete.");
    } finally {
      pulling = false;
      scheduleLive(generation === viewGeneration ? 1500 : 0);
    }
  }
  function applyFilters() {
    const selection = filteredMessages[selectedIndex];
    const search = searchInput.value.toLowerCase().trim();
    const showSent = filterSent.checked;
    const showReceived = filterReceived.checked;
    if (isLogCategory()) {
      filteredMessages = allMessages.filter((m) => {
        if (search && !(m.message || "").toLowerCase().includes(search)) return false;
        return true;
      });
    } else {
      filteredMessages = allMessages.filter((m) => {
        if (m.direction === "sent" && !showSent) return false;
        if (m.direction === "received" && !showReceived) return false;
        if (search) {
          const parsed = parseEvent(m.message);
          const msgData = parseMsgData(m.message);
          const action = msgData ? extractAction(msgData) : "";
          const server = msgData ? resolveServer(msgData) : "";
          const haystack = (parsed.event + " " + action + " " + server + " " + (m.message || "")).toLowerCase();
          if (!haystack.includes(search)) return false;
        }
        return true;
      });
    }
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
      const key = allMessages.length ? "devtools.match.none" : isLogCategory() ? "devtools.entries.count" : "devtools.panel.empty";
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
        const parsed = parseEvent(m.message);
        const msgData = parseMsgData(m.message);
        const action = msgData ? extractAction(msgData) : "\u2014";
        const server = msgData ? resolveServer(msgData) : "\u2014";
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
        evt.textContent = parsed.event;
        evt.title = parsed.event;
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
        let previewText = "";
        if (msgData) {
          try {
            previewText = JSON.stringify(msgData);
          } catch (e) {
            previewText = m.message || "";
          }
        } else {
          previewText = m.message || "";
        }
        if (previewText.length > 200) previewText = previewText.substring(0, 200) + "\u2026";
        preview.textContent = previewText;
        preview.title = previewText;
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
    if (liveMode) {
      messageList.scrollTop = messageList.scrollHeight;
    }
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
      const parsed = parseEvent(m.message);
      const msgData = parseMsgData(m.message);
      const action = msgData ? extractAction(msgData) : "\u2014";
      const server = msgData ? resolveServer(msgData) : "\u2014";
      const dirClass = m.direction === "sent" ? "dir-sent" : "dir-received";
      const sent = m.direction === "sent";
      const direction = document.createElement("span");
      direction.className = dirClass;
      setDevToolsLabel(direction, sent ? "devtools.detail.sent" : "devtools.detail.received", sent ? "\u25B2 SENT" : "\u25BC RECEIVED");
      detailMeta.replaceChildren(direction, metadata("Time", formatTime(m.timestamp)),
        metadata("Event", parsed.event, true), metadata("Action", action, true),
        metadata("Server", server, true), metadata("Size", formatSize(m.message)));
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
      if (tree) {
        detailBody.appendChild(tree);
      } else {
        detailBody.textContent = selectedRawMessage;
      }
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
  function setLive(enabled) {
    liveMode = enabled;
    ++viewGeneration;
    clearLiveTimer();
    btnLive.classList.toggle("active", enabled);
    btnLive.removeAttribute("data-i18n-key");
    btnLive.setAttribute("aria-pressed", String(enabled));
    setDevToolsLabel(btnLive, enabled ? "devtools.live.on" : "devtools.live.off", enabled ? "\u25CF Live on" : "\u25CF Live off");
  }
  function toggleLive() {
    setLive(!liveMode);
    if (liveMode) {
      lastLiveId = null;
      allMessages = [];
      closeDetail();
      applyFilters();
      void pullLiveMessages();
    } else {
      void refreshHistory();
    }
  }
  function getPreviewText(msgData, raw) {
    let previewText = "";
    if (msgData) {
      try {
        previewText = JSON.stringify(msgData);
      } catch (e) {
        previewText = raw || "";
      }
    } else {
      previewText = raw || "";
    }
    if (previewText.length > 200) previewText = previewText.substring(0, 200) + "\u2026";
    return previewText;
  }
  function exportAsJson() {
    if (isLogCategory()) {
      const data = filteredMessages.map((m) => ({
        timestamp: m.timestamp,
        level: m.level || "info",
        category: m.category || currentCategory,
        message: m.message
      }));
      downloadFile("cor3-" + currentCategory + "-export.json", JSON.stringify(data, null, 2), "application/json");
    } else {
      const data = filteredMessages.map((m) => {
        const parsed = parseEvent(m.message);
        const msgData = parseMsgData(m.message);
        return {
          direction: m.direction,
          timestamp: m.timestamp,
          event: parsed.event,
          action: msgData ? extractAction(msgData) : "\u2014",
          server: msgData ? resolveServer(msgData) : "\u2014",
          preview: getPreviewText(msgData, m.message),
          raw: m.message,
          data: msgData
        };
      });
      downloadFile("cor3-ws-export.json", JSON.stringify(data, null, 2), "application/json");
    }
  }
  function markdownCell(value) {
    return String(value).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
  }
  function exportAsMd() {
    if (isLogCategory()) {
      let md = "| Time | Level | Message |\n|------|-------|---------|\n";
      for (const m of filteredMessages) {
        const values = [formatTime(m.timestamp), (m.level || "info").toUpperCase(), m.message || ""];
        md += "| " + values.map(markdownCell).join(" | ") + " |\n";
      }
      downloadFile("cor3-" + currentCategory + "-export.md", md, "text/markdown");
    } else {
      let md = "| Dir | Time | Event | Action | Server | Preview | Size |\n|-----|------|-------|--------|--------|---------|------|\n";
      for (const m of filteredMessages) {
        const parsed = parseEvent(m.message);
        const msgData = parseMsgData(m.message);
        const values = [m.direction === "sent" ? "\u25B2" : "\u25BC", formatTime(m.timestamp), parsed.event,
          extractAction(msgData), resolveServer(msgData), getPreviewText(msgData, m.message), formatSize(m.message)];
        md += "| " + values.map(markdownCell).join(" | ") + " |\n";
      }
      downloadFile("cor3-ws-export.md", md, "text/markdown");
    }
  }
  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
  async function sendWsMessage() {
    const msg = sendInput.value.trim();
    if (!msg) return;
    try {
      const tabId = getInspectedTabId();
      await Cor3CenterUi.send(tabId, {
        action: "devtoolsSendWs",
        message: msg
      });
      sendInput.value = "";
      console.log("[COR3 Panel] Sent WS message to tab", tabId);
    } catch (e) {
      console.log("[COR3 Panel] Failed to send WS message:", e);
      alert(globalThis.Cor3UiLanguage?.message?.("devtools.composer.failed", { error: String(e.message) }) ?? ("Failed to send: " + e.message));
    }
  }
  async function clearMessages() {
    setLive(false);
    const generation = viewGeneration;
    allMessages = [];
    filteredMessages = [];
    selectedIndex = -1;
    closeDetail();
    if (isLogCategory()) {
      await logDbClear(currentCategory);
    } else {
      await dbClear();
    }
    if (await refreshPageSelector(generation)) await loadCurrentPage(generation);
  }
  var COL_VAR_MAP = {
    time: "--col-time",
    event: "--col-event",
    action: "--col-action",
    server: "--col-server"
  };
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
  categorySelect.addEventListener("change", async () => {
    currentCategory = categorySelect.value;
    const logMode = isLogCategory();
    document.body.classList.toggle("log-mode", logMode);
    filterSent.parentElement.style.display = logMode ? "none" : "";
    filterReceived.parentElement.style.display = logMode ? "none" : "";
    btnSendToggle.style.display = logMode ? "none" : "";
    if (logMode) setComposerOpen(false);
    setLive(false);
    allMessages = [];
    filteredMessages = [];
    selectedIndex = -1;
    currentPage = -1;
    closeDetail();
    applyFilters();
    await refreshHistory();
  });
  btnLive.addEventListener("click", toggleLive);
  btnRefresh.addEventListener("click", () => {
    if (liveMode) { clearLiveTimer(); scheduleLive(0); }
    else void refreshHistory();
  });
  btnClear.addEventListener("click", clearMessages);
  detailClose.addEventListener("click", closeDetail);
  detailClose.addEventListener("mousedown", (e) => {
    e.stopPropagation();
  });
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
  detailSearchInput.addEventListener("input", () => {
    performDetailSearch(detailSearchInput.value.trim());
  });
  detailSearchBtn.addEventListener("click", () => nextDetailMatch(detailSearchInput.value.trim()));
  pageSelector.addEventListener("change", () => {
    currentPage = Math.max(0, Number.parseInt(pageSelector.value, 10) || 0);
    setLive(false);
    closeDetail();
    void loadCurrentPage(viewGeneration);
  });
  var btnPopout = document.getElementById("btnPopout");
  btnPopout.addEventListener("click", () => {
    const url = new URL(chrome.runtime.getURL("devtools-log-viewer.html"));
    const tabId = getInspectedTabId();
    if (Number.isSafeInteger(tabId) && tabId >= 0) url.searchParams.set("sourceTab", String(tabId));
    window.open(url.href, "_blank", "width=1200,height=700,menubar=no,toolbar=no,location=no,status=no");
  });
  function setExportOpen(open) {
    if (open === exportMenu.classList.contains("open")) return;
    exportMenu.inert = !open;
    exportMenu.classList.toggle("open", open);
    btnExport.setAttribute("aria-expanded", String(open));
    if (open) positionExport();
  }
  const toolbar = btnExport.closest(".toolbar");
  function positionExport() {
    if (!exportMenu.classList.contains("open")) return;
    const anchor = btnExport.getBoundingClientRect();
    if (anchor.bottom <= 0 || anchor.top >= toolbar.clientHeight) {
      setExportOpen(false);
      return;
    }
    const left = Math.min(anchor.left, window.innerWidth - exportMenu.offsetWidth - 6);
    const top = Math.min(anchor.bottom + 4, window.innerHeight - exportMenu.offsetHeight - 6);
    exportMenu.style.setProperty("--menu-left", Math.max(6, left) + "px");
    exportMenu.style.setProperty("--menu-top", Math.max(6, top) + "px");
  }
  btnExport.addEventListener("click", (e) => {
    e.stopPropagation();
    setExportOpen(!exportMenu.classList.contains("open"));
  });
  btnExportJson.addEventListener("click", () => {
    setExportOpen(false);
    exportAsJson();
  });
  btnExportMd.addEventListener("click", () => {
    setExportOpen(false);
    exportAsMd();
  });
  document.addEventListener("click", () => setExportOpen(false));
  document.addEventListener("focusin", e => {
    if (!btnExport.parentElement.contains(e.target)) setExportOpen(false);
  });
  window.addEventListener("resize", positionExport);
  toolbar.addEventListener("scroll", positionExport, { passive: true });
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
  function setComposerOpen(open) {
    sendPanel.inert = !open;
    sendPanel.classList.toggle("open", open);
    btnSendToggle.classList.toggle("active", open);
    btnSendToggle.setAttribute("aria-expanded", String(open));
    if (open) sendInput.focus();
  }
  btnSendToggle.addEventListener("click", () => setComposerOpen(!sendPanel.classList.contains("open")));
  btnSend.addEventListener("click", sendWsMessage);
  sendInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendWsMessage();
    }
  });
  searchInput.addEventListener("input", applyFilters);
  filterSent.addEventListener("change", applyFilters);
  filterReceived.addEventListener("change", applyFilters);
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (exportMenu.classList.contains("open")) {
      if (e.key === "Escape") {
        setExportOpen(false);
        btnExport.focus({preventScroll: true});
      }
      return;
    }
    if (e.key === "Escape" && sendPanel.contains(e.target)) {
      setComposerOpen(false);
      btnSendToggle.focus({preventScroll: true});
      return;
    }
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
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      if (liveMode) ++viewGeneration;
      clearLiveTimer();
    } else scheduleLive(0);
  });
  window.addEventListener("pagehide", () => { closed = true; ++viewGeneration; clearLiveTimer(); }, {once: true});
  void refreshHistory();
})();
