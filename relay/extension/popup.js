(() => {
  globalThis.Cor3RelayMotion?.install(document);
  function observeCenterRead(pending){
    if(!pending||typeof pending.catch!=='function')return pending;
    pending.catch(error=>{
      if(/^CENTER_[A-Z_]+$/.test(error?.message||'')){console.warn('[COR3 Helper] Account read not ready: '+error.message);return;}
      try{cor3LogError('popup.js',error,{action:'cached-read'});}catch{console.warn('[COR3 Helper] Cached read did not complete.');}
    });
    return pending;
  }
  // src/popup/i18n.js
  const popupLanguage = globalThis.Cor3UiLanguage;
  const expeditionWarnings = {
    "merc-no-quoted-candidate": ["popup.mercNoQuotedCandidate", "No mercenary meets the current rules with a confirmed quote."],
    "merc-pinned-unavailable": ["popup.mercPinnedUnavailable", "The pinned mercenary is unavailable under the current rules. Using automatic selection."],
    "merc-roster-stale": ["popup.mercRosterStale", "The chosen mercenary is still unavailable. Refresh the roster before retrying."],
    "merc-action-deferred": ["popup.mercWaitingForAction", "Another expedition action is still running. Relay will check again after refreshing the expedition list."],
    "insufficient_credits": ["popup.mercWaitingForCredits", "The balance is too low to dispatch a mercenary. Relay will check again later."],
    "merc-launch-refused": ["popup.mercDispatchRefused", "The launch was rejected or stopped. Check the expedition list and settings before trying again."],
    "drone-outcome-unconfirmed": ["popup.droneOutcomeUnconfirmed", "The drone action is unconfirmed. Check the current mission or repair before retrying."],
    "drone-launch-confirmed": ["popup.droneLaunchConfirmedRefreshing", "Game confirmed the drone launch. Waiting for mission details."],
    "drone-repair-failed": ["popup.droneRepairFailed", "The drone repair failed. Check the drone status and available credits."],
    "drone-launch-failed": ["popup.droneLaunchFailed", "The drone did not launch. Check its condition, charge and mission."],
    "drone-action-deferred": ["popup.droneActionDeferred", "The drone is busy. Relay will refresh its status before retrying."],
    "drone-rate-limited": ["popup.droneRateLimited", "The game is limiting requests. Relay will try reading the drone status again later."],
    "drone-health-waiting": ["popup.droneHealthWaiting", "The drone is unavailable. Waiting for a durability update or repair."],
    "drone-destroyed": ["popup.droneDestroyed", "The drone is destroyed. Repair or replace it before dispatching again."],
    "loadout-game-error": ["popup.loadoutGameError", "The game reported a loadout error. Refresh the loadout to check its current state."],
  };
  function warningCode(value) {
    if (typeof value !== "string") return value?.code;
    if (Object.hasOwn(expeditionWarnings, value)) return value;
    if (value === "Auto expedition paused: no mercenary meets the current rules and has a quote.") return "merc-no-quoted-candidate";
    if (value === "Pinned mercenary unavailable under current rules; using automatic selection.") return "merc-pinned-unavailable";
    if (value.startsWith("Mercenary not available after ")) return "merc-roster-stale";
    if (value.startsWith("Expedition action still in progress")) return "merc-action-deferred";
    if (value === "Insufficient credits") return "insufficient_credits";
    if (value === "Outcome unconfirmed") return "drone-outcome-unconfirmed";
    if (value.startsWith("Rate limited")) return "drone-rate-limited";
    if (value.startsWith("Drone unavailable.")) return "drone-health-waiting";
    if (value.startsWith("Drone is destroyed")) return "drone-destroyed";
    if (/^Drone (?:launch|repair) deferred\b/.test(value)) return "drone-action-deferred";
    if (value.startsWith("Drone repair failed:")) return "drone-repair-failed";
    if (value.startsWith("Drone launch failed:")) return "drone-launch-failed";
  }
  function translateErrorText(text, fallbackCode) {
    const code = warningCode(text);
    const message = expeditionWarnings[Object.hasOwn(expeditionWarnings, code) ? code : fallbackCode];
    if (message) return popupMessage(message[0], undefined, message[1]);
    return typeof text === "string" ? text : "";
  }
  function popupMessage(key, values, english) {
    return popupLanguage?.message?.(key, values) ?? english;
  }
  function setPopupMessage(node, key, values, english) {
    if (!node) return;
    if (popupLanguage?.setMessage) popupLanguage.setMessage(node, key, values);
    else node.textContent = english;
  }
  function setPopupAttribute(node, attribute, key, values, english) {
    if (popupLanguage?.setMessageAttribute) popupLanguage.setMessageAttribute(node, attribute, key, values);
    else node.setAttribute(attribute, english);
  }
  function popupLocaleTag() {
    return popupLanguage?.locale?.()?.formatTag ?? "en-US";
  }
  function onLangChange(fn) {
    popupLanguage?.onChanged(fn);
  }
  const expeditionSaveStatus = new WeakMap();
  function beginExpeditionPreferenceSave(id) {
    const node = document.getElementById(id);
    if (!node) return () => {};
    const token = {};
    expeditionSaveStatus.set(node, token);
    node.hidden = false;
    setPopupMessage(node, "popup.expeditionPreferenceSaving", undefined, "Saving settings…");
    return (saved, error) => {
      if (expeditionSaveStatus.get(node) !== token) return;
      if (saved) setPopupMessage(node, "popup.expeditionPreferenceSaved", undefined, "Settings saved. Check the mission list for dispatch status.");
      else if (["CENTER_UI_REOPEN_REQUIRED", "CENTER_STORE_UNBOUND", "CENTER_BINDING_UNAVAILABLE"].includes(error?.message)) {
        setPopupMessage(node, "binding.reopen", undefined, "The account or page changed. Close and reopen the COR3 Relay panel.");
      }
      else setPopupMessage(node, "popup.expeditionPreferenceSaveFailed", undefined, "Save unconfirmed. Check the current settings before trying again.");
    };
  }

  // src/popup/state.js
  var state = {
    isHelper: false,
    expeditionEndTimes: {},
    dailyNextTaskTime: null,
    coreMarketName: null,
    darkMarketName: null,
    soyuzMarketName: null,
    usolMarketName: null,
    coreNextJobsResetAt: null,
    bmiNextJobsResetAt: null,
    soyuzNextJobsResetAt: null,
    usolNextJobsResetAt: null,
    isRefreshing: false,
    refreshQueue: [],
    isProcessingQueue: false,
    pinnedTimers: { daily: false, home_jobs: false, dark_jobs: false, soyuz_jobs: false, usol_jobs: false },
    autoRefresh: { home_jobs: false, dark_jobs: false, soyuz_jobs: false, usol_jobs: false },
    autoRefreshRetry: { home_jobs: null, dark_jobs: null, soyuz_jobs: null, usol_jobs: null },
    lastTimerSeconds: { home_jobs: null, dark_jobs: null, soyuz_jobs: null, usol_jobs: null },
    cachedLoadoutData: null,
    selectedMercenaryId: null,
    mercRestTimers: {},
    autoJobsRunning: false,
    autoFinishAllActive: false,
    autoJobsSelectedTypes: { home: [], dark: [], soyuz: [], usol: [] },
    autoJobsDebugLogs: [],
    autoJobsTracker: [],
    valuableSearchRunning: false,
    valuableSellerRunning: false,
    valuableDebugLogs: [],
    autoChosenDecisions: /* @__PURE__ */ new Set(),
    _specialistTimerInterval: null,
    _renderDebugJobsId: 0,
    _maintTimerInterval: null
  };
  var zoomList = {
    "Lyapun AA8": 2.1,
    "A/Bver 410": 2.1,
    "RE-nova v3.0": 2.1,
    "D-Badger v2.2": 2.1,
    "Porter-triX lr8": 2.1,
    "H0pp3R ced/p 03": 1.8,
    "Screener Pro r10": 1.8,
    "5CRYPt0L 0J": 2.3,
    "OmniFlow 12.35X": 2.575,
    "8Pro Series 1870": 2.5,
    "I-Partner C16-10": 2.6
  };

  // src/popup/theme.js
  var themeToggleBtn = document.getElementById("themeToggleBtn");
  var themeDropdown = document.getElementById("themeDropdown");
  var themeOptions = themeDropdown.querySelectorAll(".theme-option");
  let userPickedTheme = false;
  function applyTheme(themeName) {
    for (const cls of Array.from(document.body.classList)) {
      if (cls.startsWith("theme-")) document.body.classList.remove(cls);
    }
    if (themeName) {
      document.body.classList.add("theme-" + themeName);
    }
    themeOptions.forEach((opt) => {
      opt.classList.toggle("active", opt.dataset.theme === themeName);
      opt.setAttribute('aria-pressed',String(opt.dataset.theme === themeName));
    });
  }
  Cor3CenterStore.get("selectedTheme", (data) => {
    if(!userPickedTheme)applyTheme(data.selectedTheme || "default");
  });
  function showThemes(open){
    const changed=themeDropdown.classList.contains('open')!==open;
    themeDropdown.inert=!open;
    themeDropdown.classList.toggle('open',open);
    themeToggleBtn.setAttribute('aria-expanded',String(open));
    if(changed)globalThis.Cor3RelayMotion?.disclose(themeDropdown,open);
  }
  themeToggleBtn.setAttribute('aria-controls','themeDropdown');
  showThemes(false);
  themeDropdown.parentElement.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&themeDropdown.classList.contains('open')){
      event.stopPropagation();event.preventDefault();showThemes(false);themeToggleBtn.focus();
    }
  });
  themeToggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    showThemes(!themeDropdown.classList.contains('open'));
  });
  themeOptions.forEach((opt) => {
    opt.addEventListener("click", async (e) => {
      e.stopPropagation();
      const theme = opt.dataset.theme;
      const previous = !opt.classList.contains('active') && globalThis.Cor3RelayMotion
        ? getComputedStyle(document.body).getPropertyValue('--bg-primary').trim() : null;
      userPickedTheme = true;
      applyTheme(theme);
      showThemes(false);
      themeToggleBtn.focus({preventScroll:true});
      observeCenterRead(Cor3CenterStore.set({selectedTheme:theme}));
      if(previous)globalThis.Cor3RelayMotion.mirror(document.body,previous);
    });
  });
  document.addEventListener("click", () => {
    showThemes(false);
  });

  // src/popup/utils.js
  async function getCor3Tab() { return Cor3CenterUi.resolve(); }
  function formatTimeAgo(ts) {
    if (!ts) return "";
    const diff = Date.now() - ts;
    if (diff < 6e4) return popupMessage("popup.updatedJustNow", undefined, "Updated just now");
    const mins = Math.floor(diff / 6e4);
    if (mins < 60) return popupMessage("popup.updatedMinutesAgo", { minutes: mins }, `Updated ${mins}m ago`);
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return popupMessage("popup.updatedHoursMinutesAgo", { hours: hrs, minutes: remMins }, `Updated ${hrs}h ${remMins}m ago`);
  }
  function renderLastUpdated(element, timestamp) {
    if (!element) return;
    const label = timestamp ? formatTimeAgo(timestamp) : "";
    setClockText(element, label);
  }
  function setClockText(node, source) {
    if (!node) return;
    const language = globalThis.Cor3UiLanguage;
    if (language?.setText) language.setText(node, source);
    else if (node.textContent !== source) node.textContent = source;
  }
  function formatCompactCountdown(totalSec) {
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor(totalSec % 3600 / 60);
    const seconds = totalSec % 60;
    return popupMessage("popup.compactCountdown", { hours, minutes, seconds }, `${hours}h:${minutes}m:${seconds}s`);
  }
  function formatTimeRemaining(dateStr, now = Date.now()) {
    if (!dateStr) return "--";
    const diff = new Date(dateStr).getTime() - now;
    if (!Number.isFinite(diff)) return "--";
    if (diff <= 0) return popupMessage("popup.expired", {}, "Expired");
    return formatCompactCountdown(Math.floor(diff / 1e3));
  }
  function humanDelay(min = 400, max = 900) {
    return new Promise((r) => setTimeout(r, min + Math.floor(Math.random() * (max - min))));
  }
  function waitForStorageKey(key,timeoutMs=8000){
    return new Promise(resolve=>{
      let done=false;
      function finish(value){
        if(done)return;
        done=true;
        clearTimeout(timer);
        Cor3CenterStore.onChanged.removeListener(changed);
        resolve(value);
      }
      function changed(changes,area){
        if(area==='local'&&changes[key]?.newValue)finish(true);
      }
      const timer=setTimeout(()=>finish(false),timeoutMs);
      Cor3CenterStore.onChanged.addListener(changed);
      // Cover replies received between submitting the read and installing this listener.
      Cor3CenterStore.get(key).then(data=>{if(data?.[key])finish(true);},()=>finish(false));
    });
  }
  function updateSelectAllState(selectAllCb, checkboxes) {
    if (checkboxes.length === 0) {
      selectAllCb.checked = false;
      selectAllCb.indeterminate = false;
      return;
    }
    const checkedCount = checkboxes.filter((cb) => cb.checked).length;
    selectAllCb.checked = checkedCount === checkboxes.length;
    selectAllCb.indeterminate = checkedCount > 0 && checkedCount < checkboxes.length;
  }

  // src/popup/panel-controls.js
  var statusDiv = document.getElementById("status");
  var sidePanelBtn = document.getElementById("sidePanelBtn");
  (function detectMode() {
    const params = new URLSearchParams(window.location.search);
    const isPopout = params.get("mode") === "popout";
    const isSidePanel = params.get("mode") === "sidepanel";
    if (!isPopout && !isSidePanel) return;
    document.body.classList.add(isPopout ? "mode-popout" : "mode-sidepanel");
    if (sidePanelBtn) sidePanelBtn.hidden = true;
    const mainView = document.getElementById("mainView");
    if (!mainView) return;
    function makeCard(elements) {
      const card = document.createElement("div");
      card.className = "popout-card";
      for (const el of elements) card.appendChild(el);
      return card;
    }
    const grid = document.createElement("div");
    grid.id = "popoutGrid";
    const headerRow = mainView.querySelector(".header-row");
    const wrappedEls = /* @__PURE__ */ new Set();
    function addCard(elements) {
      if (!elements || elements.length === 0) return;
      const filtered = elements.filter(Boolean);
      if (filtered.length === 0) return;
      const card = makeCard(filtered);
      grid.appendChild(card);
      for (const el of filtered) wrappedEls.add(el);
    }
    const pinned = document.getElementById("pinnedTimersSection");
    addCard([pinned]);
    addCard([mainView.querySelector(".toggles-section")].filter(Boolean));
    addCard([document.getElementById("dailyOpsAutomationPanel")].filter(Boolean));
    addCard([document.getElementById("autoJobSolverSection")].filter(Boolean));
    addCard([document.getElementById("autoValuableSellerSection")].filter(Boolean));
    const allSections = mainView.querySelectorAll(":scope > .section");
    let marketsSection = null;
    for (const s of allSections) {
      if (s.style.display === "none") continue;
      if (s.querySelector("#marketContainer")) {
        marketsSection = s;
        break;
      }
    }
    if (marketsSection) {
      wrappedEls.add(marketsSection);
      addCard([marketsSection]);
    }
    let expeditionsSection = null;
    for (const s of allSections) {
      if (s.querySelector("#expeditionInfoContainer") || s.querySelector("#activeExpeditionSection")) {
        expeditionsSection = s;
        break;
      }
    }
    if (expeditionsSection) {
      wrappedEls.add(expeditionsSection);
      addCard([expeditionsSection]);
    }
    let inventorySection = null;
    for (const s of allSections) {
      if (s.id === "inventoryPanelSection") {
        inventorySection = s;
        break;
      }
    }
    if (inventorySection) {
      wrappedEls.add(inventorySection);
      addCard([inventorySection]);
    }
    let loadoutSection = null;
    for (const s of allSections) {
      if (s.querySelector("#refreshLoadoutBtn") || s.querySelector("#loadoutHwContainer")) {
        loadoutSection = s;
        break;
      }
    }
    if (loadoutSection) {
      wrappedEls.add(loadoutSection);
      addCard([loadoutSection]);
    }
    for (const s of allSections) {
      if (wrappedEls.has(s)) continue;
      if (s.querySelector(".alarm-section-title") || s.querySelector("#alarmList")) {
        addCard([s]);
      }
    }
    const versionEls = [];
    const vi = document.getElementById("versionInfoSection");
    if (vi) {
      const p = vi.closest('div[style*="border-top"]');
      if (p) versionEls.push(p);
    }
    const cb = document.getElementById("checkUpdateBtn");
    if (cb) {
      const p = cb.closest('div[style*="text-align:center"]');
      if (p) versionEls.push(p);
    }
    const st = document.getElementById("status");
    if (st) versionEls.push(st);
    addCard(versionEls);
    const remaining = Array.from(mainView.children).filter(
      (el) => !wrappedEls.has(el) && el !== headerRow && !el.classList.contains("theme-dropdown") && el.id!=='refreshFeedback' && el !== grid
    );
    for (const el of remaining) {
      if (el.nodeType !== 1) continue;
      if (el.id === "popoutGrid") continue;
      const card = document.createElement("div");
      card.className = "popout-card";
      card.appendChild(el);
      grid.appendChild(card);
    }
    if (headerRow) headerRow.after(grid);
    else mainView.prepend(grid);
  })();
  // Section shortcuts are created after side-panel cards have moved.
  function setupSectionNavigation() {
    const main=document.getElementById('mainView');
    const top=main?.querySelector('.header-row');
    if(!top||!document.createElementNS)return;
    const destinations=[
      [top,'relay.nav.home','Overview','M3 11 12 3l9 8M5 10v11h5v-7h4v7h5V10'],
      [document.getElementById('marketsPanelSection'),'relay.nav.market','Markets','M3 20h18M5 16v-4m6 4V8m6 8V4'],
      [document.getElementById('expModeTabs')?.closest('.section'),'relay.nav.missions','Expeditions','M12 2a10 10 0 1 0 .01 0M16 8l-2.5 5.5L8 16l2.5-5.5Z'],
      [document.getElementById('inventoryPanelSection'),'relay.nav.stock','Inventory','M3 7l9-4 9 4v11l-9 4-9-4ZM3 7l9 4 9-4m-9 4v11'],
      [document.getElementById('refreshLoadoutBtn')?.closest('.section'),'relay.nav.gear','Loadout','M4 5h16v12H4ZM8 21h8m-4-4v4']
    ].filter(([target])=>target);
    const nav=document.createElement('nav');
    nav.className='relay-jump';
    const links=destinations.map(([target,key,label,path])=>{
      const button=document.createElement('button'),caption=document.createElement('span');
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      const glyph=document.createElementNS(svg.namespaceURI,'path');
      svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
      glyph.setAttribute('d',path);svg.append(glyph);
      button.type='button';button.dataset.relayJump=key;button.append(svg,caption);nav.append(button);
      function translate(){
        setPopupMessage(caption,key,{},label);
        setPopupAttribute(button,'aria-label',key,{},label);
        setPopupAttribute(button,'title',key,{},label);
      }
      translate();onLangChange(translate);
      target.tabIndex=-1;
      button.addEventListener('click',()=>{
        if(target.id==='inventoryPanelSection'){
          const toggle=document.getElementById('inventorySectionToggle');
          if(toggle&&!toggle.classList.contains('open'))toggle.click();
        }
        target.focus({preventScroll:true});
        window.scrollTo({top:target===top?0:Math.max(0,window.scrollY+target.getBoundingClientRect().top-nav.offsetHeight-8)});
        chosen=target;chosenScroll=window.scrollY;
        highlight(target);
      });
      return {target,button};
    });
    top.after(nav);
    const feedback=document.getElementById('refreshFeedback');
    if(feedback)nav.after(feedback);
    let current,frame,chosen,chosenScroll;
    function highlight(target){
      if(target===current)return;
      current=target;
      for(const item of links){
        if(item.target===target)item.button.setAttribute('aria-current','location');
        else item.button.removeAttribute('aria-current');
      }
    }
    function track(){
      frame=0;
      if(chosen&&Math.abs(window.scrollY-chosenScroll)<2){highlight(chosen);return;}
      chosen=null;
      const edge=nav.offsetHeight+14;
      let active=top,best=-Infinity;
      for(const {target} of links){
        const rect=target.getBoundingClientRect();
        if(rect.height&&rect.top<=edge&&rect.top>best){active=target;best=rect.top;}
      }
      highlight(active);
    }
    function schedule(){if(!frame)frame=requestAnimationFrame(track);}
    window.addEventListener('scroll',schedule,{passive:true});
    window.addEventListener('resize',schedule);
    if(typeof ResizeObserver==='function')new ResizeObserver(schedule).observe(main);
    track();
    // Use existing click handlers, so keyboard and pointer follow the same settings path.
    for(const header of main.querySelectorAll('div.expandable-header[id]')){
      if(header.querySelector('a,button,input,select'))continue;
      header.tabIndex=0;
      header.setAttribute('role','button');
      const sync=()=>header.setAttribute('aria-expanded',String(header.classList.contains('open')));
      sync();
      new MutationObserver(sync).observe(header,{attributes:true,attributeFilter:['class']});
      header.addEventListener('keydown',event=>{
        if(event.target!==header||!['Enter',' '].includes(event.key))return;
        event.preventDefault();if(!event.repeat)header.click();
      });
    }
  }
  setupSectionNavigation();
  if (sidePanelBtn && !sidePanelBtn.hidden) {
    const panelStatus = document.getElementById("sidePanelStatus");
    Cor3CenterUi.panelReady.then(available => {
      sidePanelBtn.disabled = !available;
      sidePanelBtn.hidden = !available;
    });
    sidePanelBtn.addEventListener("click", async event => {
      if (!event.isTrusted || sidePanelBtn.disabled) return;
      sidePanelBtn.disabled = true;
      panelStatus.hidden = true;
      try {
        await Cor3CenterUi.panel(event);
        window.close();
      } catch {
        panelStatus.hidden = false;
        sidePanelBtn.disabled = false;
      }
    });
  }

  // src/popup/timestamps.js
  var dailyLastUpdated = document.getElementById("dailyLastUpdated");
  var coreMarketLastUpdated = document.getElementById("coreMarketLastUpdated");
  var darkMarketLastUpdated = document.getElementById("darkMarketLastUpdated");
  var soyuzMarketLastUpdated = document.getElementById("soyuzMarketLastUpdated");
  var usolMarketLastUpdated = document.getElementById("usolMarketLastUpdated");
  var expeditionLastUpdated = document.getElementById("expeditionLastUpdated");
  var personalDroneLastUpdated = document.getElementById("personalDroneLastUpdated");
  var inventoryLastUpdated = document.getElementById("inventoryLastUpdated");
  var archivedExpLastUpdated = document.getElementById("archivedExpLastUpdated");
  var loadoutLastUpdated = document.getElementById("loadoutLastUpdated");
  const timestamps = [
    [dailyLastUpdated, "dailyOpsUpdatedAt"],
    [coreMarketLastUpdated, "marketDataUpdatedAt"],
    [darkMarketLastUpdated, "darkMarketDataUpdatedAt"],
    [soyuzMarketLastUpdated, "soyuzMarketDataUpdatedAt"],
    [usolMarketLastUpdated, "usolMarketDataUpdatedAt"],
    [expeditionLastUpdated, "expeditionsDataUpdatedAt"],
    [personalDroneLastUpdated, "droneDataUpdatedAt"],
    [inventoryLastUpdated, "stashDataUpdatedAt"],
    [archivedExpLastUpdated, "archivedExpeditionsUpdatedAt"],
    [loadoutLastUpdated, "loadoutUpdatedAt"]
  ].filter(([element]) => element);
  const timestampKeys = timestamps.map(([, key]) => key);
  let timestampRefreshRunning = false;
  let timestampRefreshPending = false;
  async function refreshAllTimestamps() {
    timestampRefreshPending = true;
    if (timestampRefreshRunning || !timestampKeys.length) return;
    timestampRefreshRunning = true;
    try {
      await Promise.resolve();
      while (timestampRefreshPending) {
        timestampRefreshPending = false;
        const data = await Cor3CenterStore.get(timestampKeys).catch(() => ({}));
        for (const [element, key] of timestamps) renderLastUpdated(element, data[key]);
      }
    } finally {
      timestampRefreshRunning = false;
    }
  }
  onLangChange(() => refreshAllTimestamps());

  // src/popup/dom-helpers.js
  function _h(tag, attrs, ...children) {
    const e = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "className") e.className = v;
        else if (k === "textContent") e.textContent = v;
        else if (k === "title") e.title = v;
        else if (k.startsWith("on")) e.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === "style" && typeof v === "string") e.style.cssText = v;
        else if (k === "dataset" && typeof v === "object") {
          for (const [dk, dv] of Object.entries(v)) e.dataset[dk] = dv;
        } else e.setAttribute(k, v);
      }
    }
    for (const c of children) {
      if (c == null || c === false) continue;
      if (typeof c === "string" || typeof c === "number") e.appendChild(document.createTextNode(String(c)));
      else if (c instanceof Node) e.appendChild(c);
      else if (Array.isArray(c)) c.forEach((x) => {
        if (x instanceof Node) e.appendChild(x);
        else if (x != null && x !== false) e.appendChild(document.createTextNode(String(x)));
      });
    }
    return e;
  }
  function _noData(...parts) {
    const d = document.createElement("div");
    d.className = "no-decisions";
    parts.forEach(([key, fallback], i) => {
      if (i > 0) d.appendChild(document.createElement("br"));
      const line = document.createElement("span");
      setPopupMessage(line, key, undefined, fallback);
      d.appendChild(line);
    });
    return d;
  }
  function _clearEl(el) {
    el.textContent = "";
  }
  const markupEntities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  function _escapeMarkupValue(value) {
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return "";
    return String(value).replace(/[&<>"']/g, character => markupEntities[character]);
  }
  function _gameImageUrl(value) {
    return globalThis.Cor3LoadoutDetails?.imageUrl(value);
  }
  function _itemDescription(value) {
    return typeof value === "string" && value
      ? `<span data-language-raw>${_escapeMarkupValue(value)}</span>`
      : '<span data-i18n-key="popup.noDescriptionAvailable">No description available.</span>';
  }
  function _setTrustedMarkup(element, markup) {
    // Only extension templates and individual values escaped by _escapeMarkupValue go here.
    const template = document.createElement("template");
    template.innerHTML = markup;
    element.replaceChildren(template.content);
  }

  // src/popup/daily-ops.js
  var dailyTimerLine = document.getElementById("dailyTimerLine");
  var dailyStatusLine = document.getElementById("dailyStatusLine");
  var dailyClaimed = document.getElementById("dailyClaimed");
  var dailyStreak = document.getElementById("dailyStreak");
  var dailyDifficulty = document.getElementById("dailyDifficulty");
  var dailyStreakBonus = document.getElementById("dailyStreakBonus");
  var refreshDailyBtn = document.getElementById("refreshDailyBtn");
  function formatDailyCountdown(now = Date.now()) {
    if (!Number.isFinite(state.dailyNextTaskTime) || state.dailyNextTaskTime <= 0) return "--:--:--";
    const seconds = Math.max(0, Math.floor((state.dailyNextTaskTime - now) / 1e3));
    return formatCompactCountdown(seconds);
  }
  function updateDailyTimer(now) {
    const remaining = formatDailyCountdown(now);
    if (remaining === "--:--:--") {
      dailyTimerLine.hidden = true;
      return;
    }
    dailyTimerLine.hidden = false;
    setPopupMessage(dailyTimerLine, "popup.dailyNextTaskRemaining", { remaining }, `⏳ Next Task: ${remaining}`);
  }
  function calcStreakBonus(streak, rewardsData) {
    if (!Number.isSafeInteger(streak) || streak < 0 || !Array.isArray(rewardsData)) return "--";
    let best;
    for (const row of rewardsData) {
      if (!Number.isSafeInteger(row?.day) || row.day < 0 || row.day > streak || !Number.isFinite(row.amount)) continue;
      if (row.day === streak) return (row.amount / 100).toFixed(2);
      if (!best || row.day > best.day) best = row;
    }
    return best ? (best.amount / 100).toFixed(2) : "--";
  }
  let dailyRenderRevision = 0;
  let dailyCacheRead = 0;
  async function displayDailyOpsData(data, rewards) {
    if (!data) return;
    const revision = ++dailyRenderRevision;
    const streak = Number.isSafeInteger(data.currentStreak) && data.currentStreak >= 0 ? String(data.currentStreak) : "--";
    const difficulty = typeof data.difficulty === "string" ? data.difficulty.trim() : "";
    state.dailyNextTaskTime = data.nextTaskTime ? new Date(data.nextTaskTime).getTime() : null;
    const meta = dailyClaimed.closest?.(".daily-ops-meta");
    if (meta) meta.hidden = typeof data.hasClaimedToday !== "boolean" && streak === "--" && !difficulty;
    if (typeof data.hasClaimedToday === "boolean") {
      if (data.hasClaimedToday) setPopupMessage(dailyClaimed, "popup.yes", {}, "Yes");
      else setPopupMessage(dailyClaimed, "popup.no", {}, "No");
    } else setClockText(dailyClaimed, "--");
    if (dailyStreak.textContent !== streak) setClockText(dailyStreakBonus, "--");
    setClockText(dailyStreak, streak);
    const levels = {easy: "popup.difficultyEasy", normal: "popup.difficultyNormal", medium: "popup.difficultyMedium", hard: "popup.difficultyHard"};
    const level = difficulty.toLowerCase();
    if (Object.hasOwn(levels, level)) setPopupMessage(dailyDifficulty, levels[level], {}, level.charAt(0).toUpperCase() + level.slice(1));
    else setClockText(dailyDifficulty, difficulty || "--");
    updateDailyTimer();
    const rows = rewards === undefined ? (await Cor3CenterStore.get("dailyRewardsData")).dailyRewardsData : rewards;
    if (revision === dailyRenderRevision) setClockText(dailyStreakBonus, calcStreakBonus(data.currentStreak, rows));
  }
  async function fetchDailyOps() {
    dailyStatusLine.style.display = "";
    dailyStatusLine.replaceChildren(_h("span", { style: "color:var(--accent-cyan);" , "data-i18n-key": "popup.refreshingDailyOps"}, popupMessage("popup.refreshingDailyOps", undefined, "⏳ Refreshing daily ops...")));
    try {
      const tab = await getCor3Tab();
      if (!tab) {
        dailyStatusLine.style.display = "";
        dailyStatusLine.replaceChildren(_h("span", { style: "color:var(--accent-red);" , "data-i18n-key": "popup.noCor3GgTabFound"}, popupMessage("popup.noCor3GgTabFound", undefined, "⚠️ No cor3.gg tab found")));
        return false;
      }
      console.log("[COR3 Helper] Sending fetchDailyOps message to content script");
      const response = await Cor3CenterUi.send(tab.id, { action: "fetchDailyOps" });
      if (response && response.error && (response.error === "token_expired" || response.error.includes("Invalid access token"))) {
        dailyStatusLine.style.display = "";
        dailyStatusLine.replaceChildren(_h("span", { style: "color:var(--accent-red);" , "data-i18n-key": "popup.accessTokenExpiredPageRefreshRequired"}, popupMessage("popup.accessTokenExpiredPageRefreshRequired", undefined, "⚠️ Access token expired. Page refresh required.")));
        return false;
      }
      if (response && response.data) {
        console.log("[COR3 Helper] Daily ops data received:", response.data);
        await displayDailyOpsData(response.data);
        dailyStatusLine.style.display = "none";
        refreshAllTimestamps();
        return true;
      } else if (response === void 0) {
        console.log("[COR3 Helper] No response from content script, trying cached data");
        const { dailyOpsData } = await Cor3CenterStore.get("dailyOpsData");
        if (dailyOpsData) {
          await displayDailyOpsData(dailyOpsData);
          dailyStatusLine.style.display = "";
          dailyStatusLine.replaceChildren(_h("span", { style: "color:var(--accent-orange);" , "data-i18n-key": "popup.usingCachedDataContentScriptNotResponding"}, popupMessage("popup.usingCachedDataContentScriptNotResponding", undefined, "⚠️ Using cached data (content script not responding)")));
        } else {
          dailyStatusLine.style.display = "";
          dailyStatusLine.replaceChildren(_h("span", { style: "color:var(--accent-red);" , "data-i18n-key": "popup.noDataAvailableRefreshThePage"}, popupMessage("popup.noDataAvailableRefreshThePage", undefined, "⚠️ No data available. Refresh the page.")));
        }
      } else {
        const { dailyOpsData } = await Cor3CenterStore.get("dailyOpsData");
        if (dailyOpsData) await displayDailyOpsData(dailyOpsData);
      }
    } catch (e) {
      console.log("[COR3 Helper] Daily ops fetch error:", e);
      cor3LogError("popup.js", e, { action: "fetchDailyOps" });
      try {
        const { dailyOpsData } = await Cor3CenterStore.get("dailyOpsData");
        if (dailyOpsData) {
          await displayDailyOpsData(dailyOpsData);
          dailyStatusLine.style.display = "";
          dailyStatusLine.replaceChildren(_h("span", { style: "color:var(--accent-orange);" , "data-i18n-key": "popup.usingCachedDataErrorOccurred"}, popupMessage("popup.usingCachedDataErrorOccurred", undefined, "⚠️ Using cached data (error occurred)")));
        } else {
          dailyStatusLine.style.display = "";
          dailyStatusLine.replaceChildren(_h("span", { style: "color:var(--accent-red);" , "data-i18n-key": "popup.failedToLoadDailyOps"}, popupMessage("popup.failedToLoadDailyOps", undefined, "⚠️ Failed to load daily ops")));
        }
      } catch (e2) {
        dailyStatusLine.style.display = "";
        dailyStatusLine.replaceChildren(_h("span", { style: "color:var(--accent-red);" , "data-i18n-key": "popup.failedToLoadDailyOps"}, popupMessage("popup.failedToLoadDailyOps", undefined, "⚠️ Failed to load daily ops")));
      }
    }
    return false;
  }
  async function loadCachedDailyOps() {
    const request = ++dailyCacheRead;
    const revision = dailyRenderRevision;
    try {
      const { dailyOpsData, dailyOpsError, dailyRewardsData } = await Cor3CenterStore.get(["dailyOpsData", "dailyOpsError", "dailyRewardsData"]);
      if (request !== dailyCacheRead || revision !== dailyRenderRevision) return;
      if (dailyOpsError === "token_expired") {
        dailyStatusLine.style.display = "";
        dailyStatusLine.replaceChildren(_h("span", { style: "color:var(--accent-red);" , "data-i18n-key": "popup.accessTokenExpiredPageRefreshRequired"}, popupMessage("popup.accessTokenExpiredPageRefreshRequired", undefined, "⚠️ Access token expired. Page refresh required.")));
      }
      if (dailyOpsData) await displayDailyOpsData(dailyOpsData, dailyRewardsData ?? null);
    } catch (e) {
    }
  }
  function initDailyOps() {
    observeCenterRead(loadCachedDailyOps());
    refreshDailyBtn.addEventListener("click", () => fetchDailyOps());
  }
  initDailyOps();

  // src/popup/dev-tcs.js
  var devTcsSection = document.getElementById("devTcsSection");
  var reachPullBtn = document.getElementById("devTcReachPullBtn");
  var reachSelect = document.getElementById("devTcReachSelect");
  var reachToggle = document.getElementById("devTcReachToggle");
  var reachLog = document.getElementById("devTcReachLog");
  var _reachMapCache = null;
  function reachLogMsg(msg, color) {
    if (!reachLog) return;
    reachLog.style.display = "";
    const line = document.createElement("div");
    line.textContent = "[" + (/* @__PURE__ */ new Date()).toLocaleTimeString(popupLocaleTag()) + "] " + msg;
    if (color) line.style.color = color;
    reachLog.appendChild(line);
    reachLog.scrollTop = reachLog.scrollHeight;
  }
  function clearReachLog() {
    if (reachLog) {
      reachLog.innerHTML = "";
      reachLog.style.display = "none";
    }
  }
  if (reachPullBtn) {
    reachPullBtn.addEventListener("click", async () => {
      reachPullBtn.disabled = true;
      reachPullBtn.textContent = "...";
      clearReachLog();
      reachLogMsg("Sending get.map...");
      const tab = await getCor3Tab();
      if (!tab) {
        reachLogMsg("No cor3.gg tab found", "var(--accent-red)");
        reachPullBtn.disabled = false;
        reachPullBtn.textContent = "\u{1F504}";
        return;
      }
      Cor3CenterUi.send(tab.id, { action: "requestNetworkMap" });
      const waitStart = Date.now();
      const poll = setInterval(async () => {
        const data = await Cor3CenterStore.get("serverMaintenanceMap");
        if (data.serverMaintenanceMap && Object.keys(data.serverMaintenanceMap).length > 0) {
          clearInterval(poll);
          _reachMapCache = data.serverMaintenanceMap;
          populateReachSelect(data.serverMaintenanceMap);
          reachLogMsg("Map loaded: " + Object.keys(data.serverMaintenanceMap).length + " servers", "var(--accent-green)");
          reachPullBtn.disabled = false;
          reachPullBtn.textContent = "\u{1F504}";
        } else if (Date.now() - waitStart > 1e4) {
          clearInterval(poll);
          reachLogMsg("Timeout waiting for map data", "var(--accent-red)");
          reachPullBtn.disabled = false;
          reachPullBtn.textContent = "\u{1F504}";
        }
      }, 500);
    });
  }
  function populateReachSelect(servers) {
    if (!reachSelect) return;
    reachSelect.innerHTML = "";
    const defaultOpt = document.createElement("option");
    defaultOpt.value = "";
    setPopupMessage(defaultOpt, "popup.selectServer", {}, "— select server —");
    reachSelect.appendChild(defaultOpt);
    const sorted = Object.entries(servers).sort((a, b) => (a[1].serverName || "").localeCompare(b[1].serverName || ""));
    for (const [id, info] of sorted) {
      const opt = document.createElement("option");
      opt.value = id;
      let label = info.serverName || id.substring(0, 8);
      if (info.isInMaintenance) label += " \u26D4";
      opt.textContent = label;
      reachSelect.appendChild(opt);
    }
  }
  if (reachToggle) {
    reachToggle.addEventListener("change", async () => {
      if (!reachToggle.checked) return;
      reachToggle.disabled = true;
      const serverId = reachSelect ? reachSelect.value : "";
      if (!serverId) {
        reachLogMsg("No server selected", "var(--accent-red)");
        reachToggle.checked = false;
        reachToggle.disabled = false;
        return;
      }
      const serverName = _reachMapCache && _reachMapCache[serverId] ? _reachMapCache[serverId].serverName : serverId.substring(0, 8);
      clearReachLog();
      reachLogMsg("Testing reachability to " + serverName + "...");
      const tab = await getCor3Tab();
      if (!tab) {
        reachLogMsg("No cor3.gg tab found", "var(--accent-red)");
        reachToggle.checked = false;
        reachToggle.disabled = false;
        return;
      }
      reachLogMsg("Connecting to " + serverName + "...");
      Cor3CenterUi.send(tab.id, { action: "devTcTestReachability", serverId });
      const resultKey = "_devTcReachResult";
      const progressKey = "_devTcReachProgress";
      await Cor3CenterStore.remove([resultKey, progressKey]);
      let lastLogCount = 0;
      const waitStart = Date.now();
      const poll = setInterval(async () => {
        const progressData = await Cor3CenterStore.get(progressKey);
        if (progressData[progressKey] && progressData[progressKey].log) {
          const lines = progressData[progressKey].log;
          for (let i = lastLogCount; i < lines.length; i++) {
            reachLogMsg(lines[i].msg, lines[i].color || null);
          }
          lastLogCount = lines.length;
        }
        const data = await Cor3CenterStore.get(resultKey);
        if (data[resultKey]) {
          clearInterval(poll);
          const result = data[resultKey];
          for (let i = lastLogCount; i < (result.log || []).length; i++) {
            reachLogMsg(result.log[i].msg, result.log[i].color || null);
          }
          if (result.reachable) {
            reachLogMsg("Reachable: YES", "var(--accent-green)");
          } else {
            reachLogMsg("Reachable: NO \u2014 " + (result.reason || "unknown"), "var(--accent-red)");
          }
          Cor3CenterStore.remove([resultKey, progressKey]);
          reachToggle.checked = false;
          reachToggle.disabled = false;
        } else if (Date.now() - waitStart > 3e5) {
          clearInterval(poll);
          reachLogMsg("Timeout waiting for reachability result (5m)", "var(--accent-red)");
          Cor3CenterStore.remove([resultKey, progressKey]);
          reachToggle.checked = false;
          reachToggle.disabled = false;
        }
      }, 500);
    });
  }

  // src/popup/pinned-timers.js
  var pinnedTimersSection = document.getElementById("pinnedTimersSection");
  var pinnedTimersContainer = document.getElementById("pinnedTimersContainer");
  let pinnedTimerRevision = 0;
  var pinDailyBtn = document.getElementById("pinDailyBtn");
  var pinCoreMarketBtn = document.getElementById("pinCoreMarketBtn");
  var pinDarkMarketBtn = document.getElementById("pinDarkMarketBtn");
  var pinSoyuzMarketBtn = document.getElementById("pinSoyuzMarketBtn");
  var pinUsolMarketBtn = document.getElementById("pinUsolMarketBtn");
  async function loadPinnedState() {
    const data = await Cor3CenterStore.get(["pinnedTimers", "autoRefresh"]);
    if (data.pinnedTimers) state.pinnedTimers = data.pinnedTimers;
    if (data.autoRefresh) state.autoRefresh = data.autoRefresh;
    updatePinButtons();
    renderPinnedTimers();
  }
  async function savePinnedState() {
    pinnedTimerRevision++;
    await Cor3CenterStore.set({ pinnedTimers: state.pinnedTimers, autoRefresh: state.autoRefresh });
  }
  function updatePinButtons() {
    pinDailyBtn.classList.toggle("pinned", !!state.pinnedTimers.daily);
    pinCoreMarketBtn.classList.toggle("pinned", !!state.pinnedTimers.home_jobs);
    pinDarkMarketBtn.classList.toggle("pinned", !!state.pinnedTimers.dark_jobs);
    pinSoyuzMarketBtn.classList.toggle("pinned", !!state.pinnedTimers.soyuz_jobs);
    pinUsolMarketBtn.classList.toggle("pinned", !!state.pinnedTimers.usol_jobs);
  }
  function renderPinnedTimers() {
    const revision = ++pinnedTimerRevision;
    let anyPinned = state.pinnedTimers.daily || state.pinnedTimers.home_jobs || state.pinnedTimers.dark_jobs || state.pinnedTimers.soyuz_jobs || state.pinnedTimers.usol_jobs;
    if (!anyPinned) {
      for (const key of Object.keys(state.pinnedTimers)) {
        if (key.startsWith("exp_") && state.pinnedTimers[key]) {
          anyPinned = true;
          break;
        }
      }
    }
    pinnedTimersSection.style.display = anyPinned ? "" : "none";
    _clearEl(pinnedTimersContainer);
    if (state.pinnedTimers.daily) {
      const row = _h(
        "div",
        { className: "pinned-timer-row" },
        _h("div", null, _h("span", { className: "pinned-timer-symbol-daily" }, "\u{1F4C5} "), _h("span", { className: "pinned-timer-label" , "data-i18n-key": "popup.dailyOps2"}, popupMessage("popup.dailyOps2", undefined, "Daily Ops"))),
        _h("span", { className: "pinned-timer-value", id: "pinnedDailyValue" }, "--:--:--")
      );
      pinnedTimersContainer.appendChild(row);
    }
    function _buildJobRow(pinKey, symbolCls, symbol, name, valueId, autoRefreshId) {
      const label = _h("span", { className: "pinned-timer-label" });
      setPopupMessage(label, "popup.pinnedMarketJobs", { market: name }, `${name} Jobs`);
      const row = _h(
        "div",
        { className: "pinned-timer-row" },
        _h("div", { style: "width: 200%;" }, _h("span", { className: symbolCls }, symbol + " "), label),
        _h("span", { className: "pinned-timer-value", id: valueId }, "--:--:--")
      );
      if (!state.isHelper) {
        const cb = _h("input", { type: "checkbox", id: autoRefreshId });
        if (state.autoRefresh[pinKey]) cb.checked = true;
        row.appendChild(_h("label", { className: "pinned-auto-refresh", title: popupMessage("popup.autoRefreshJobsWhenTimerHits0", undefined, "Auto-refresh jobs when timer hits 0") , "data-i18n-title-key": "popup.autoRefreshJobsWhenTimerHits0"}, cb, " ", _h("span", { "data-i18n-key": "popup.auto" }, popupMessage("popup.auto", undefined, "Auto"))));
        pinnedTimersContainer.appendChild(row);
        cb.addEventListener("change", async () => {
          state.autoRefresh[pinKey] = cb.checked;
          await savePinnedState();
          sendAutoRefreshToContent();
        });
      } else {
        pinnedTimersContainer.appendChild(row);
      }
    }
    if (state.pinnedTimers.home_jobs) _buildJobRow("home_jobs", "pinned-timer-symbol-core", "\u{1F3E0}", state.coreMarketName || "Market-1", "pinnedCoreJobsValue", "autoRefreshCore");
    if (state.pinnedTimers.dark_jobs) _buildJobRow("dark_jobs", "pinned-timer-symbol-dark", "\u{1F311}", state.darkMarketName || "Market-2", "pinnedDarkJobsValue", "autoRefreshDark");
    if (state.pinnedTimers.soyuz_jobs) _buildJobRow("soyuz_jobs", "pinned-timer-symbol-soyuz", "\u262D", state.soyuzMarketName || "Market-3", "pinnedSoyuzJobsValue", "autoRefreshSoyuz");
    if (state.pinnedTimers.usol_jobs) _buildJobRow("usol_jobs", "pinned-timer-symbol-usol", "\u262E", state.usolMarketName || "Market-4", "pinnedUsolJobsValue", "autoRefreshUsol");
    const expeditionLabels = new Map();
    for (const key of Object.keys(state.pinnedTimers)) {
      if (!key.startsWith("exp_") || !state.pinnedTimers[key]) continue;
      const expId = key.substring(4);
      const endTime = state.expeditionEndTimes[expId];
      const label = _h("span", { "data-i18n-key": "popup.pinnedExpedition" }, popupMessage("popup.pinnedExpedition", undefined, "Expedition"));
      expeditionLabels.set(expId, label);
      const row = _h(
        "div",
        { className: "pinned-timer-row" },
        _h("span", { className: "pinned-timer-label" }, "\u{1F3AF} ", label),
        _h("span", { className: "pinned-timer-value pinned-exp-timer", dataset: { expId } }, endTime ? formatTimeRemaining(endTime) : "--:--:--")
      );
      pinnedTimersContainer.appendChild(row);
    }
    if (expeditionLabels.size === 0) return;
    observeCenterRead(Cor3CenterStore.get(["expeditionsData", "droneData", "droneMissionData"]).then(async result => {
      if (revision !== pinnedTimerRevision) return;
      const { expeditionsData, droneData, droneMissionData } = result;
      const activeDroneId = readActiveDroneMissionId(droneData);
      const hasExpeditionRoster = Array.isArray(expeditionsData) && expeditionsData.every(row => typeof row?.id === "string" && row.id);
      const exps = hasExpeditionRoster ? expeditionsData : [];
      if (hasExpeditionRoster && activeDroneId !== undefined) {
        const activeExpIds = new Set(exps.map(expedition => expedition.id));
        if (activeDroneId) activeExpIds.add(activeDroneId);
        let staleRemoved = false;
        for (const expId of expeditionLabels.keys()) {
          if (activeExpIds.has(expId)) continue;
          delete state.pinnedTimers["exp_" + expId];
          delete state.expeditionEndTimes[expId];
          staleRemoved = true;
        }
        if (staleRemoved) {
          await Cor3CenterStore.set({ pinnedTimers: state.pinnedTimers });
          if (revision === pinnedTimerRevision) renderPinnedTimers();
          return;
        }
      }
      for (const exp of exps) {
        if (exp.endTime) state.expeditionEndTimes[exp.id] = exp.endTime;
        const labelEl = expeditionLabels.get(exp.id);
        if (!labelEl) continue;
        if (exp.locationName) setClockText(labelEl, [exp.locationName, exp.zoneName].filter(Boolean).join(" — "));
        else if (exp.zoneName) setPopupMessage(labelEl, "popup.pinnedExpeditionZone", { zone: exp.zoneName }, `Expedition — ${exp.zoneName}`);
      }
      const droneMission = matchingDroneMission(activeDroneId, droneMissionData);
      if (droneMission) {
        if (droneMission.endTime) state.expeditionEndTimes[activeDroneId] = droneMission.endTime;
        const labelEl = expeditionLabels.get(activeDroneId);
        if (labelEl) {
          const loc = droneMission.location && droneMission.location.name || "";
          const mis = droneMission.mission && droneMission.mission.name || "";
          if (loc || mis) setClockText(labelEl, [loc, mis].filter(Boolean).join(" — "));
        }
      }
    }));
  }
  function updatePinnedTimerValues(now, remaining) {
    setClockText(document.getElementById("pinnedDailyValue"), formatDailyCountdown(now));
    for (const [id, deadline] of [
      ["pinnedCoreJobsValue", state.coreNextJobsResetAt],
      ["pinnedDarkJobsValue", state.bmiNextJobsResetAt],
      ["pinnedSoyuzJobsValue", state.soyuzNextJobsResetAt],
      ["pinnedUsolJobsValue", state.usolNextJobsResetAt]
    ]) {
      setClockText(document.getElementById(id), deadline ? remaining(deadline) : "--:--:--");
    }
    document.querySelectorAll(".pinned-exp-timer").forEach((el) => {
      const endTime = state.expeditionEndTimes[el.dataset.expId];
      setClockText(el, endTime ? remaining(endTime) : "--:--:--");
    });
  }
  async function sendAutoRefreshToContent() {
    const tab = await getCor3Tab().catch(()=>null);
    if (tab) {
      Cor3CenterUi.send(tab.id, {
        action: "updateAutoRefresh",
        autoRefresh: state.autoRefresh
      }).catch(() => {
      });
    }
  }
  function initPinnedTimers() {
    pinDailyBtn.addEventListener("click", async () => {
      state.pinnedTimers.daily = !state.pinnedTimers.daily;
      await savePinnedState();
      updatePinButtons();
      renderPinnedTimers();
    });
    pinCoreMarketBtn.addEventListener("click", async () => {
      state.pinnedTimers.home_jobs = !state.pinnedTimers.home_jobs;
      await savePinnedState();
      updatePinButtons();
      renderPinnedTimers();
    });
    pinDarkMarketBtn.addEventListener("click", async () => {
      state.pinnedTimers.dark_jobs = !state.pinnedTimers.dark_jobs;
      await savePinnedState();
      updatePinButtons();
      renderPinnedTimers();
    });
    pinSoyuzMarketBtn.addEventListener("click", async () => {
      state.pinnedTimers.soyuz_jobs = !state.pinnedTimers.soyuz_jobs;
      await savePinnedState();
      updatePinButtons();
      renderPinnedTimers();
    });
    pinUsolMarketBtn.addEventListener("click", async () => {
      state.pinnedTimers.usol_jobs = !state.pinnedTimers.usol_jobs;
      await savePinnedState();
      updatePinButtons();
      renderPinnedTimers();
    });
    observeCenterRead(loadPinnedState());
    Cor3CenterStore.get("autoRefresh", (data) => {
      if (data.autoRefresh) state.autoRefresh = data.autoRefresh;
      sendAutoRefreshToContent();
    });
  }
  initPinnedTimers();

  // src/popup/expeditions.js
  var expeditionInfoContainer = document.getElementById("expeditionInfoContainer");
  var personalDroneSectionToggle = document.getElementById("personalDroneSectionToggle");
  var personalDroneSectionBody = document.getElementById("personalDroneSectionBody");
  if (personalDroneSectionToggle && personalDroneSectionBody) {
    personalDroneSectionToggle.addEventListener("click", async () => {
      personalDroneSectionToggle.classList.toggle("open");
      personalDroneSectionBody.classList.toggle("open");
      globalThis.Cor3RelayMotion?.disclose(personalDroneSectionBody, personalDroneSectionBody.classList.contains("open"));
    });
  }
  observeCenterRead(loadExpeditions());
  const expeditionWarningContainer = _h("div");
  expeditionInfoContainer.after(expeditionWarningContainer);
  let expeditionWarning;
  let expeditionWarningRevision = 0;
  let expeditionRetryClock = null;
  function renderExpeditionWarning(error) {
    expeditionWarning = error;
    expeditionRetryClock = null;
    const noRetry = error?.noRetry === true;
    const now = Date.now();
    // The page publishes an absolute deadline. Older records can carry only a millisecond delay.
    const delay = Number.isFinite(error?.retryAfter) && error.retryAfter > 0 ? error.retryAfter : 12e4;
    const retryAt = Number.isFinite(error?.retryAt)
      ? error.retryAt
      : (Number.isFinite(error?.timestamp) ? error.timestamp + delay : 0);
    if ((!error?.code && typeof error?.error !== "string") || (!noRetry && !(retryAt > now))) {
      if (expeditionWarningContainer.firstChild) expeditionWarningContainer.replaceChildren();
      return;
    }
    const guidance = _h(
      "div",
      { style: "font-size:10px;margin-top:4px;" },
      noRetry ? popupMessage("popup.reEnableAutoExpeditionToRetry", undefined, "Re-enable Auto expedition to retry.") : ""
    );
    const banner = _h(
      "div",
      {
        className: "warning-banner",
        style: noRetry
          ? "background:rgba(255,80,80,0.15);border-color:var(--accent-red);color:var(--accent-red);"
          : "background:rgba(255,165,0,0.15);border-color:var(--accent-orange);color:var(--accent-orange);"
      },
      _h("div", { style: "font-weight:bold;margin-bottom:4px;" }, error.reason === "insufficient_credits"
        ? popupMessage("popup.autoExpedition", undefined, "Auto expedition") : noRetry
        ? popupMessage("popup.expeditionError", undefined, "❌ Expedition Error")
        : popupMessage("popup.expeditionLaunchFailed", undefined, "⚠️ Expedition Launch Failed")),
      _h("div", { style: "font-size:10px;" }, translateErrorText(error.code || error.reason || error.error, "merc-launch-refused")),
      guidance
    );
    expeditionWarningContainer.replaceChildren(banner);
    if (!noRetry) {
      let lastMinute;
      expeditionRetryClock = current => {
        const retryMinutes = Math.ceil((retryAt - current) / 6e4);
        if (retryMinutes <= 0) {
          expeditionWarningContainer.replaceChildren();
          expeditionRetryClock = null;
        } else if (retryMinutes !== lastMinute) {
          setPopupMessage(guidance, "popup.retryInMinutes", { minutes: retryMinutes },
            `Retrying in ${retryMinutes} minute${retryMinutes === 1 ? "" : "s"}...`);
          lastMinute = retryMinutes;
        }
      };
      expeditionRetryClock(now);
    }
  }
  async function loadExpeditionWarning() {
    if (document.hidden) return;
    const revision = ++expeditionWarningRevision;
    const { expeditionLaunchError } = await Cor3CenterStore.get("expeditionLaunchError").catch(() => ({}));
    if (revision === expeditionWarningRevision && !document.hidden) renderExpeditionWarning(expeditionLaunchError);
  }
  function expeditionWarningChanged(change) {
    if (document.hidden || !change) return;
    expeditionWarningRevision++;
    renderExpeditionWarning(change.newValue);
  }
  onLangChange(() => renderExpeditionWarning(expeditionWarning));
  observeCenterRead(loadExpeditionWarning());
  function buildContainerItems(containerData) {
    const frag = document.createDocumentFragment();
    frag.appendChild(_h("div", { className: "detail-row", style: "color:var(--accent-green);font-weight:bold;" , "data-i18n-key": "popup.itemsFound"}, popupMessage("popup.itemsFound", undefined, "Items Found:")));
    for (const item of containerData) {
      const tierColor = item.tier === "RARE" ? "var(--accent-blue)" : item.tier === "EPIC" ? "var(--accent-purple,#a855f7)" : item.tier === "LEGENDARY" ? "var(--accent-orange)" : "var(--text-dim)";
      const imageUrl = _gameImageUrl(item.imageUrl);
      const img = imageUrl ? _h("img", { src: imageUrl, referrerpolicy: "no-referrer", onerror: event => {
        event.currentTarget.style.display = "none";
      }, style: "width:32px;height:32px;border-radius:4px;background:rgba(255,255,255,0.05);" }) : null;
      frag.appendChild(
        _h(
          "div",
          { style: "display:flex;align-items:center;gap:8px;padding:3px 0;" },
          img,
          _h(
            "div",
            { style: "flex:1;min-width:0;" },
            _h("div", { style: "font-size:11px;font-weight:bold;color:var(--text-primary);" }, `${item.name} x${item.quantity}`),
            _h("div", { style: `font-size:9px;color:${tierColor};` }, item.tier)
          )
        )
      );
    }
    return frag;
  }
  function renderExpeditionInfo(expeditions) {
    _clearEl(expeditionInfoContainer);
    if (!expeditions || expeditions.length === 0) {
      if (!expeditionInfoContainer.hasChildNodes()) {
        expeditionInfoContainer.appendChild(_noData(["popup.noActiveExpeditions", "No active expeditions."]));
      }
      return;
    }
    for (const exp of expeditions) {
      if (exp.endTime) {
        state.expeditionEndTimes[exp.id] = exp.endTime;
      }
      const card = document.createElement("div");
      card.className = "expedition-card";
      const statusClass = exp.status === "RUNNING" ? " running" : "";
      const mercName = exp.mercenary?.callsign || popupMessage("popup.unknown", undefined, "Unknown");
      const insuranceKey = exp.hasInsurance === true ? "popup.yes" : exp.hasInsurance === false ? "popup.no" : "popup.unknown";
      const phase = {RUNNING:"popup.running", COMPLETED:"popup.marketJobCompleted", FAILED:"popup.marketJobFailed", EXPIRED:"popup.expired"};
      const phaseKey = Object.hasOwn(phase,exp.status) ? phase[exp.status] : null;
      const header = _h(
        "div",
        { className: "exp-header" },
        _h("span", { className: "exp-title" }, `\u{1F4CD} ${exp.locationName || "Unknown"} \u2014 ${exp.zoneName || "Unknown"}`),
        _h("span", { className: "exp-status" + statusClass, ...(phaseKey ? {"data-i18n-key":phaseKey} : {}) },
          phaseKey ? popupMessage(phaseKey,undefined,exp.status) : exp.status || popupMessage("popup.unknown", undefined, "Unknown"))
      );
      card.appendChild(header);
      const payAndOpenMsg = exp.messages && exp.messages.find((m) => m.actionType === "pay_and_open");
      const hasContainerData = exp.containerData && Array.isArray(exp.containerData) && exp.containerData.length > 0;
      if (hasContainerData) {
        card.appendChild(buildContainerItems(exp.containerData));
      } else if (payAndOpenMsg && exp.status === "COMPLETED" && !exp.containerOpenedAt) {
        const ad = payAndOpenMsg.actionData || {};
        const row = _h(
          "div",
          { style: "display:flex;align-items:center;gap:10px;" },
          _h(
            "div",
            { style: "flex:1;" },
            _h(
              "div",
              { className: "detail-row" },
              _h("span", { className: "label" , "data-i18n-key": "popup.openCost"}, popupMessage("popup.openCost", undefined, "Open Cost:")),
              ` \u{1F4B0} ${(ad.cost || 0).toLocaleString(popupLocaleTag())}`
            ),
            _h(
              "div",
              { className: "detail-row" },
              _h("span", { className: "label" , "data-i18n-key": "popup.itemsInside"}, popupMessage("popup.itemsInside", undefined, "Items Inside:")),
              ` \u{1F4E6} ${ad.itemCount || "?"}`
            )
          )
        );
        const imageUrl = _gameImageUrl(ad.containerImageUrl);
        if (imageUrl) {
          const cImg = _h("img", { src: imageUrl, referrerpolicy: "no-referrer", style: "width:48px;height:48px;border-radius:6px;background:rgba(255,255,255,0.05);" });
          cImg.onerror = function() {
            this.style.display = "none";
          };
          row.appendChild(cImg);
        }
        card.appendChild(row);
      } else {
        const mercRow = _h(
          "div",
          { className: "detail-row" },
          _h("span", { className: "label" , "data-i18n-key": "popup.mercenary"}, popupMessage("popup.mercenary", undefined, "Mercenary:")),
          ` \u{1F9D1} ${mercName}`
        );
        if (exp.specialization === "PROSPECTOR") {
          mercRow.appendChild(_h("span", { className: "merc-elite-badge" , "data-i18n-key": "popup.elite"}, popupMessage("popup.elite", undefined, "ELITE")));
        }
        card.appendChild(mercRow);
        card.appendChild(_h(
          "div",
          { className: "detail-row" },
          _h("span", { className: "label" , "data-i18n-key": "popup.totalCost"}, popupMessage("popup.totalCost", undefined, "Total Cost:")),
          ` \u{1F4B0} ${exp.totalCost ? exp.totalCost.toLocaleString(popupLocaleTag()) : "--"}`
        ));
        card.appendChild(_h(
          "div",
          { className: "detail-row" },
          _h("span", { className: "label" , "data-i18n-key": "popup.insurance"}, popupMessage("popup.insurance", undefined, "Insurance:")),
          " ",_h("span",{"data-i18n-key":insuranceKey},popupMessage(insuranceKey,undefined,"—"))
        ));
        card.appendChild(_h(
          "div",
          { className: "detail-row" },
          _h("span", { className: "label" , "data-i18n-key": "popup.riskScore"}, popupMessage("popup.riskScore", undefined, "Risk Score:")),
          ` ${exp.riskScore ?? "--"}`
        ));
        if (exp.endTime) {
          const timerSpan = _h("span", { className: "exp-timer", dataset: { expId: exp.id } }, formatTimeRemaining(exp.endTime));
          const pinBtn = _h("button", { className: "refresh-btn-small pin-btn pin-exp-btn", dataset: { expId: exp.id }, title: popupMessage("popup.pinExpeditionTimer", undefined, "Pin Expedition Timer") , "data-i18n-title-key": "popup.pinExpeditionTimer"}, "\u{1F4CC}");
          card.appendChild(_h(
            "div",
            { className: "exp-timer-row" },
            _h("span", { style: "font-size:11px;color:var(--accent-orange);" }, "\u23F3 ", timerSpan),
            pinBtn
          ));
        }
      }
      expeditionInfoContainer.appendChild(card);
    }
    expeditionInfoContainer.querySelectorAll(".pin-exp-btn").forEach((btn) => {
      const expId = btn.dataset.expId;
      btn.classList.toggle("pinned", !!state.pinnedTimers["exp_" + expId]);
      btn.addEventListener("click", async () => {
        const key = "exp_" + expId;
        state.pinnedTimers[key] = !state.pinnedTimers[key];
        btn.classList.toggle("pinned", !!state.pinnedTimers[key]);
        await savePinnedState();
        renderPinnedTimers();
      });
    });
  }
  async function loadExpeditions() {
    const { expeditionsData } = await Cor3CenterStore.get("expeditionsData");
    renderExpeditionInfo(expeditionsData || []);
    refreshAllTimestamps();
  }
  const cachedRefreshFlights = new Map();
  const cachedRefreshNotices = new Map();
  function showCachedRefresh(container, phase, previous, key) {
    if (!container) return;
    let notice = cachedRefreshNotices.get(container)?.notice;
    if (!notice) {
      notice = _h("p", { role: "status", className: "no-data" });
      container.before(notice);
    }
    cachedRefreshNotices.set(container, { notice, phase, previous, key });
    notice.hidden = !phase;
    if (phase === "reading") setPopupMessage(notice, "popup.refreshWaiting", undefined, "Refreshing…");
    if (phase === "unconfirmed") {
      const last = Number.isFinite(previous) && previous > 0 ? formatTimeAgo(previous) : "";
      setPopupMessage(notice, last ? "popup.refreshCacheUnconfirmed" : "popup.refreshUnconfirmed",
        last ? { last } : undefined, last ? `No new data received. Showing the last saved data (${last}).`
          : "No new data received. Any displayed data is from the last successful read.");
    }
  }
  onLangChange(() => {
    for (const [container, { phase, previous, key }] of cachedRefreshNotices) {
      if (phase === "unconfirmed") showCachedRefresh(container, phase, previous, key);
    }
  });
  function requestCachedRefresh(container, key, request, load, timeout = 8000) {
    const running = cachedRefreshFlights.get(key);
    if (running) {
      if (!running.targets.has(container)) {
        running.targets.add(container);
        showCachedRefresh(container, "reading");
      }
      return running.promise;
    }
    const targets = new Set([container]);
    showCachedRefresh(container, "reading");
    const promise = watchCachedRefresh(targets, key, request, load, timeout)
      .finally(() => cachedRefreshFlights.delete(key));
    cachedRefreshFlights.set(key, { targets, promise });
    return promise;
  }
  function confirmsCacheUpdate(update, previous) {
    const stamp = update?.newValue;
    return Number.isFinite(stamp) && stamp > 0 && stamp !== previous &&
      (!Number.isFinite(previous) || stamp > previous || update.oldValue === previous);
  }
  async function watchCachedRefresh(targets, key, request, load, timeout) {
    let timer, listener, previous;
    try {
      const tab = await getCor3Tab();
      if (!tab) return false;
      previous = (await Cor3CenterStore.get(key))[key];
      const changed = new Promise(resolve => {
        listener = (changes, area) => {
          if (area === "local" && confirmsCacheUpdate(changes[key], previous)) resolve(true);
        };
        Cor3CenterStore.onChanged.addListener(listener);
        timer = setTimeout(() => resolve(false), timeout);
      });
      const declined = Cor3CenterUi.send(tab.id, request).then(result =>
        result?.success === false || result?.ok === false ? false : changed, () => false);
      if (!await Promise.race([changed, declined])) return false;
      await load();
      observeCenterRead(refreshAllTimestamps());
      for (const container of targets) showCachedRefresh(container, null);
      return true;
    } catch {
      return false;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (listener) Cor3CenterStore.onChanged.removeListener(listener);
      for (const container of targets) {
        if (cachedRefreshNotices.get(container)?.phase === "reading") {
          showCachedRefresh(container, "unconfirmed", previous, key);
        }
      }
    }
  }
  function requestExpeditions() {
    return requestCachedRefresh(expeditionInfoContainer, "expeditionsDataUpdatedAt",
      { action: "requestExpeditions" }, loadExpeditions);
  }

  // src/popup/expedition-tabs.js
  var expTabMercenaries = document.getElementById("expTabMercenaries");
  var expTabDrone = document.getElementById("expTabDrone");
  var expPanelMercenaries = document.getElementById("expPanelMercenaries");
  var expPanelDrone = document.getElementById("expPanelDrone");
  function switchExpeditionMode(mode) {
    if (!expTabMercenaries || !expTabDrone || !expPanelMercenaries || !expPanelDrone) return;
    const merc = mode === "merc";
    expTabMercenaries.classList.toggle("active", merc);
    expTabDrone.classList.toggle("active", !merc);
    expTabMercenaries.setAttribute("aria-pressed",String(merc));
    expTabDrone.setAttribute("aria-pressed",String(!merc));
    expPanelMercenaries.classList.toggle("active", merc);
    expPanelDrone.classList.toggle("active", !merc);
  }
  if (expTabMercenaries) expTabMercenaries.addEventListener("click", () => switchExpeditionMode("merc"));
  if (expTabDrone) expTabDrone.addEventListener("click", () => switchExpeditionMode("drone"));
  [["mercExpActiveToggle", "mercExpActiveBody"]].forEach(([thId, tbId]) => {
    const h = document.getElementById(thId);
    const b = document.getElementById(tbId);
    if (h && b) h.addEventListener("click", () => {
      h.classList.toggle("open");
      b.classList.toggle("open");
      globalThis.Cor3RelayMotion?.disclose(b, b.classList.contains("open"));
    });
  });

  // src/popup/drone.js
  var refreshDroneBtn = document.getElementById("refreshDroneBtn");
  var personalDroneContainer = document.getElementById("personalDroneContainer");
  var personalDroneLastUpdated2 = document.getElementById("personalDroneLastUpdated");
  var droneWarning = document.getElementById("droneWarning");
  var autoDroneToggle = document.getElementById("autoDroneToggle");
  var autoDroneRepairToggle = document.getElementById("autoDroneRepairToggle");
  var droneActiveContainer = document.getElementById("droneActiveContainer");
  var droneActiveLastUpdated = document.getElementById("droneActiveLastUpdated");
  var droneArchivedToggle = document.getElementById("droneArchivedToggle");
  var droneArchivedSectionBody = document.getElementById("droneArchivedSectionBody");
  var droneArchivedContainer = document.getElementById("droneArchivedContainer");
  var droneArchivedLastUpdated = document.getElementById("droneArchivedLastUpdated");
  var refreshDroneActiveBtn = document.getElementById("refreshDroneActiveBtn");
  var refreshDroneArchivedBtn = document.getElementById("refreshDroneArchivedBtn");
  var droneExpActiveToggle = document.getElementById("droneExpActiveToggle");
  var droneExpActiveBody = document.getElementById("droneExpActiveBody");
  var _droneData = null;
  var _droneMissionData = null;
  let droneViewRevision = 0;
  let currentLaunchReceipt = null;
  var _droneArchivedLoaded = false;
  var _droneSettings = { enabled: false, paused: false, repairEnabled: false };
  var _localWarning = "";
  let droneWarningRevision = 0;
  function normalizeDroneSettings(raw) {
    const cfg = raw || {};
    return {
      enabled: !!cfg.enabled,
      paused: !!cfg.paused,
      repairEnabled: !!cfg.repairEnabled
    };
  }
  function setDroneWarningText(text, confirmed) {
    if (!droneWarning) return;
    if (!text) {
      droneWarning.style.display = "none";
      droneWarning.textContent = "";
      return;
    }
    droneWarning.textContent = (confirmed ? "" : "\u26A0\uFE0F ") + text;
    droneWarning.style.borderColor = confirmed ? "var(--accent-light-cyan)" : "var(--accent-orange)";
    droneWarning.style.color = confirmed ? "var(--accent-light-cyan)" : "var(--accent-orange)";
    droneWarning.style.background = confirmed ? "transparent" : "rgba(255,160,0,0.15)";
    droneWarning.style.display = "";
  }
  function renderDroneWarning(cfg) {
    const parts = [];
    const confirmed = warningCode(_localWarning) === "drone-launch-confirmed";
    if (_localWarning) parts.push(translateErrorText(_localWarning, "drone-outcome-unconfirmed"));
    if (cfg?.paused) parts.push(popupMessage("popup.dronePausedResume", undefined,
      "Automatic drone expeditions are paused. Turn Auto drone expeditions off and on to resume."));
    setDroneWarningText(parts.join(" "), confirmed && !cfg?.paused);
  }
  async function applyDroneWarning(value) {
    const revision = ++droneWarningRevision;
    if (value?.code === "drone-launch-confirmed" || value?.code === "drone-outcome-unconfirmed") {
      const current = await Cor3CenterUi.pinnedBinding().catch(() => null);
      if (!current || !value.documentId || current.documentId !== value.documentId ||
          !Number.isFinite(value.at) || value.at <= 0 || value.at > Date.now() ||
          (value.code === "drone-launch-confirmed" && (typeof value.missionId !== "string" || !value.missionId))) value = null;
    }
    if (revision !== droneWarningRevision) return;
    const hadReceipt = !!currentLaunchReceipt;
    currentLaunchReceipt = value?.code === "drone-launch-confirmed" ? value : null;
    _localWarning = value || "";
    renderDroneWarning(_droneSettings);
    if (hadReceipt || currentLaunchReceipt) {
      renderDrone();
      renderDroneActive();
    }
  }
  function updateDroneWarning(cfg) {
    _droneSettings = normalizeDroneSettings(cfg);
    renderDroneWarning(_droneSettings);
  }
  function applySettingsToUi(raw) {
    _droneSettings = normalizeDroneSettings(raw);
    if (autoDroneToggle) autoDroneToggle.checked = _droneSettings.enabled;
    if (autoDroneRepairToggle) autoDroneRepairToggle.checked = _droneSettings.repairEnabled;
    renderDroneWarning(_droneSettings);
  }
  function readActiveDroneMissionId(options) {
    const flatId = options?.activeMissionId;
    const nestedId = options?.activeMission?.id;
    if (typeof flatId === "string" && flatId) {
      return typeof nestedId === "string" && nestedId && nestedId !== flatId ? undefined : flatId;
    }
    if (typeof nestedId === "string" && nestedId) return nestedId;
    if (flatId === null || options?.activeMission === null) return null;
    return undefined;
  }
  function matchingDroneMission(activeId, mission) {
    return activeId && mission?.id === activeId && mission.status === "RUNNING" ? mission : null;
  }
  function renderDrone() {
    if (!personalDroneContainer) return;
    if (!_droneData || !_droneData.drone) {
      personalDroneContainer.replaceChildren(_noData(["popup.noDroneDataYetClickToRefresh", "No drone data yet. Click 🔄 to refresh."]));
      return;
    }
    const drone = _droneData.drone;
    const battery = _droneData.battery || {};
    const durPct = drone.maxDurability ? Math.max(0, Math.min(100, Math.round(drone.durability / drone.maxDurability * 100))) : 0;
    const battPct = battery.max ? Math.max(0, Math.min(100, Math.round(battery.current / battery.max * 100))) : 0;
    const durColor = durPct > 60 ? "var(--accent-green)" : durPct > 30 ? "var(--accent-orange)" : "var(--accent-red,#ff4444)";
    const battColor = battPct > 40 ? "var(--accent-green)" : battPct > 15 ? "var(--accent-orange)" : "var(--accent-red,#ff4444)";
    const activeId = readActiveDroneMissionId(_droneData);
    let statusText = popupMessage("popup.idle", undefined, "Idle"), statusColor = "var(--accent-green)";
    if (currentLaunchReceipt) {
      statusText = popupMessage("popup.onMission", undefined, "On mission");
      statusColor = "var(--accent-blue)";
    } else if (drone.isDestroyed) {
      statusText = popupMessage("popup.destroyed", undefined, "DESTROYED");
      statusColor = "var(--accent-red,#ff4444)";
    } else if (drone.isRepairing) {
      statusText = popupMessage("popup.repairing", undefined, "Repairing…");
      statusColor = "var(--accent-orange)";
    } else if (activeId) {
      statusText = popupMessage("popup.onMission", undefined, "On mission");
      statusColor = "var(--accent-blue)";
    } else if (activeId === undefined) {
      statusText = popupMessage("popup.unknown2", undefined, "Unknown");
      statusColor = "var(--text-muted)";
    }
    const card = _h("div", { className: "expedition-card" });
    const bar = (label, pct, color, right) => _h(
      "div",
      { style: "display:flex;align-items:center;gap:6px;font-size:10px;color:var(--text-muted);margin-top:4px;" },
      _h("span", { style: "width:52px;" }, label),
      _h(
        "div",
        { style: "flex:1;height:8px;background:rgba(255,255,255,0.08);border-radius:4px;overflow:hidden;" },
        _h("div", { style: `height:100%;width:${pct}%;background:${color};border-radius:4px;` })
      ),
      _h("span", { style: "width:52px;text-align:right;" }, right)
    );
    card.appendChild(_h(
      "div",
      { className: "exp-header" },
      _h("span", { className: "exp-title" }, `\u{1F6E9}\uFE0F ${drone.name || "Drone"}`),
      _h("span", { className: "exp-status", style: `color:${statusColor};` }, statusText)
    ));
    const body = _h("div", { style: "padding:4px 0;" });
    body.appendChild(bar(popupMessage("popup.durability", undefined, "Durability"), durPct, durColor, `${drone.durability}/${drone.maxDurability}`));
    body.appendChild(bar(popupMessage("popup.battery", undefined, "Battery"), battPct, battColor, `${battPct}%`));
    if (drone.isRepairing && drone.repairSecondsRemaining != null) {
      const minutes = Math.ceil(drone.repairSecondsRemaining / 60);
      const remaining = _h("span");
      setPopupMessage(remaining, "popup.repairMinutesRemaining", { minutes }, `${minutes}m remaining`);
      body.appendChild(_h("div", { className: "detail-row" }, _h("span", { className: "label" , "data-i18n-key": "popup.repair"}, popupMessage("popup.repair", undefined, "Repair:")), " ", remaining));
    }
    if (typeof battery.restoreSeconds === "number" && battery.restoreSeconds > 0 && battery.current < battery.max) {
      body.appendChild(_h("div", { className: "detail-row" }, _h("span", { className: "label" , "data-i18n-key": "popup.fullIn"}, popupMessage("popup.fullIn", undefined, "Full in:")), ` ${Math.floor(battery.restoreSeconds / 3600)}h ${Math.floor(battery.restoreSeconds % 3600 / 60)}m`));
    }
    card.appendChild(body);
    personalDroneContainer.replaceChildren(card);
  }
  function renderDroneActive() {
    if (!droneActiveContainer) return;
    const activeId = readActiveDroneMissionId(_droneData);
    const mission = matchingDroneMission(activeId, _droneMissionData);
    if (currentLaunchReceipt && (!mission || mission.id !== currentLaunchReceipt.missionId)) {
      droneActiveContainer.replaceChildren(_noData(["popup.droneLaunchConfirmedRefreshing",
        "Game confirmed the drone launch. Waiting for mission details."]));
      renderLastUpdated(droneActiveLastUpdated, null);
      return;
    }
    if (!mission) {
      droneActiveContainer.replaceChildren(_noData(activeId === null
        ? ["popup.noActiveDroneMission", "No active drone mission."]
        : ["popup.droneMissionUnconfirmed", "Current drone mission details are unconfirmed."]));
      return;
    }
    const loc = mission.location && mission.location.name || "";
    const mis = mission.mission && mission.mission.name || "";
    if (mission.endTime) state.expeditionEndTimes[mission.id] = mission.endTime;
    const timerSpan = _h("span", { className: "exp-timer", dataset: { expId: mission.id } }, mission.endTime ? formatTimeRemaining(mission.endTime) : "--");
    const pinBtn = _h("button", { className: "refresh-btn-small pin-btn pin-exp-btn", dataset: { expId: mission.id }, title: popupMessage("popup.pinExpeditionTimer", undefined, "Pin Expedition Timer") , "data-i18n-title-key": "popup.pinExpeditionTimer"}, "\u{1F4CC}");
    const card = _h(
      "div",
      { className: "expedition-card" },
      _h(
        "div",
        { className: "exp-header" },
        _h("span", { className: "exp-title" }, `\u{1F4CD} ${loc} \u2014 ${mis}`),
        _h("span", { className: "exp-status running", "data-i18n-key": "popup.running" }, popupMessage("popup.running", undefined, "RUNNING"))
      ),
      _h("div", { className: "detail-row" }, _h("span", { className: "label" , "data-i18n-key": "popup.risk"}, popupMessage("popup.risk", undefined, "Risk:")), ` ${mission.finalRisk ?? "--"}`),
      _h("div", { className: "detail-row" }, _h("span", { className: "label" , "data-i18n-key": "popup.batteryCost"}, popupMessage("popup.batteryCost", undefined, "Battery Cost:")), ` ${mission.batteryCost ?? "--"}`),
      mission.endTime ? _h(
        "div",
        { className: "exp-timer-row" },
        _h("span", { style: "font-size:11px;color:var(--accent-orange);" }, "\u23F3 ", timerSpan),
        pinBtn
      ) : null
    );
    droneActiveContainer.replaceChildren(card);
    card.querySelectorAll(".pin-exp-btn").forEach((btn) => {
      const expId = btn.dataset.expId;
      btn.classList.toggle("pinned", !!state.pinnedTimers["exp_" + expId]);
      btn.addEventListener("click", async () => {
        const key = "exp_" + expId;
        state.pinnedTimers[key] = !state.pinnedTimers[key];
        btn.classList.toggle("pinned", !!state.pinnedTimers[key]);
        await savePinnedState();
        renderPinnedTimers();
      });
    });
  }
  function renderDroneArchived(data) {
    if (!droneArchivedContainer) return;
    let items = data;
    if (data && !Array.isArray(data) && data.items) items = data.items;
    if (!items || !Array.isArray(items) || items.length === 0) {
      droneArchivedContainer.replaceChildren(_noData(["popup.noArchivedDroneMissionsFound", "No archived drone missions found."]));
      return;
    }
    const locale = popupLocaleTag();
    const frag = document.createDocumentFragment();
    for (const m of items) {
      const outcome = (m.outcome || m.status || "ARCHIVED").toUpperCase();
      let cls = "outcome-full";
      if (outcome.includes("SEVERELY") || outcome.includes("DESTROYED")) cls = "outcome-death";
      else if (outcome.includes("DAMAGED")) cls = "outcome-partial";
      else if (outcome.includes("PARTIAL")) cls = "outcome-partial";
      else if (outcome.includes("FAIL")) cls = "outcome-fail";
      const loc = m.location && m.location.name || "";
      const mis = m.mission && m.mission.name || "";
      const infoParts = [`\u{1F4CD} ${loc || "--"}`];
      if (m.finalRisk !== void 0) infoParts.push(`\u26A0\uFE0F ${popupMessage("popup.risk", undefined, "Risk:")} ${m.finalRisk}`);
      if (m.damageDealt !== void 0) infoParts.push(`\u{1F4A5} ${popupMessage("popup.damage", undefined, "Damage:")} ${m.damageDealt}`);
      const card = _h(
        "div",
        { className: "archived-exp-card" },
        _h(
          "div",
          { className: "archived-exp-header" },
          _h("span", { className: "archived-exp-merc" }, `\u{1F6E9}\uFE0F ${mis || "?"}`),
          _h("span", { className: `outcome-tag ${cls}` }, outcome)
        ),
        _h("div", { className: "archived-exp-info" }, infoParts.join(" \xB7 "))
      );
      const lootItems = Array.isArray(m.loot) ? m.loot : [];
      if (lootItems.length > 0) {
        const uid = "drone_archived_" + m.id;
        const lootCount = _h("span");
        setPopupMessage(lootCount, "popup.lootItemCount", { count: lootItems.length }, `Loot (${lootItems.length} items)`);
        const lootHeader = _h(
          "div",
          { className: "expandable-header", dataset: { expand: uid } },
          _h("span", { className: "expand-arrow" }, "\u25B6"),
          _h("span", { className: "expand-label" }, "\u{1F4E6} ", lootCount)
        );
        const lootBody = _h("div", { className: "expandable-body", id: uid });
        for (const li of lootItems) {
          const det = li && typeof li === "object" && li.item ? li.item : li && typeof li === "object" ? li : { name: String(li) };
          const imgSrc = _gameImageUrl(det.imageUrl) || _gameImageUrl(det.image);
          const row = _h("div", { style: "font-size:10px;margin:2px 0;" });
          if (imgSrc) {
            row.appendChild(_h("img", {
              src: imgSrc,
              referrerpolicy: "no-referrer",
              style: "width:24px;height:24px;border-radius:4px;vertical-align:middle;margin-right:4px;"
            }));
          }
          row.appendChild(document.createTextNode(det.name || det.id || "?"));
          if (det.tier) {
            row.appendChild(_h("span", { className: "tier-tag tier-tag-" + String(det.tier).toLowerCase() }, det.tier));
          }
          if (det.isCollected) {
            row.appendChild(_h("span", { style: "color:var(--accent-green);font-size:9px;" }, ` \u2713 ${popupMessage("popup.collected", undefined, "Collected")}`));
          } else if (det.isDeleted) {
            row.appendChild(_h("span", { style: "color:var(--accent-red);font-size:9px;" }, ` \u2717 ${popupMessage("popup.deleted", undefined, "Deleted")}`));
          }
          lootBody.appendChild(row);
        }
        card.appendChild(_h("div", { className: "container-items" }, lootHeader, lootBody));
      }
      const completedTs = m.completedAt || m.endTime || m.startTime;
      if (completedTs) {
        card.appendChild(_h(
          "span",
          { style: "font-size:9px;color:var(--text-dim);display:flex;flex-direction:row-reverse;" },
          `\u{1F550} ${popupMessage("popup.completed", undefined, "Completed")} ${new Date(completedTs).toLocaleString(locale)}`
        ));
      }
      frag.appendChild(card);
    }
    droneArchivedContainer.replaceChildren(frag);
    droneArchivedContainer.querySelectorAll(".expandable-header").forEach((hdr) => {
      hdr.addEventListener("click", () => {
        hdr.classList.toggle("open");
        const targetId = hdr.getAttribute("data-expand");
        const body = document.getElementById(targetId);
        if (body) body.classList.toggle("openExtended");
        if (body) globalThis.Cor3RelayMotion?.disclose(body, body.classList.contains("openExtended"));
      });
    });
  }
  async function loadDrone() {
    const revision = ++droneViewRevision;
    const { droneData, droneMissionData, droneDataUpdatedAt, droneMissionUpdatedAt } = await Cor3CenterStore.get([
      "droneData", "droneMissionData", "droneDataUpdatedAt", "droneMissionUpdatedAt"
    ]);
    if (revision !== droneViewRevision) return;
    _droneData = droneData || null;
    _droneMissionData = droneMissionData || null;
    renderDrone();
    renderDroneActive();
    renderLastUpdated(personalDroneLastUpdated2, droneDataUpdatedAt);
    const confirmedMission = matchingDroneMission(readActiveDroneMissionId(_droneData), _droneMissionData);
    renderLastUpdated(droneActiveLastUpdated, confirmedMission &&
      (!currentLaunchReceipt || confirmedMission.id === currentLaunchReceipt.missionId) ? droneMissionUpdatedAt : null);
  }
  function requestDrone(container = personalDroneContainer) {
    return requestCachedRefresh(container, "droneDataUpdatedAt", { action: "requestDroneOptions" }, loadDrone);
  }
  async function loadDroneArchived() {
    const { droneArchivedData, droneArchivedUpdatedAt } = await Cor3CenterStore.get(["droneArchivedData", "droneArchivedUpdatedAt"]);
    renderDroneArchived(droneArchivedData || null);
    renderLastUpdated(droneArchivedLastUpdated, droneArchivedUpdatedAt);
  }
  async function requestDroneArchived() {
    const received = await requestCachedRefresh(droneArchivedContainer, "droneArchivedUpdatedAt",
      { action: "requestDroneArchived", cursor: null, limit: 20 }, loadDroneArchived);
    if (received) _droneArchivedLoaded = true;
    return received;
  }
  if (refreshDroneBtn) refreshDroneBtn.addEventListener("click", () => void requestDrone());
  if (refreshDroneActiveBtn) refreshDroneActiveBtn.addEventListener("click", () => void requestDrone(droneActiveContainer));
  if (refreshDroneArchivedBtn) refreshDroneArchivedBtn.addEventListener("click", () => requestDroneArchived());
  if (droneExpActiveToggle && droneExpActiveBody) {
    droneExpActiveToggle.addEventListener("click", () => {
      droneExpActiveToggle.classList.toggle("open");
      droneExpActiveBody.classList.toggle("open");
      globalThis.Cor3RelayMotion?.disclose(droneExpActiveBody, droneExpActiveBody.classList.contains("open"));
    });
  }
  if (droneArchivedToggle && droneArchivedSectionBody) {
    droneArchivedToggle.addEventListener("click", () => {
      droneArchivedToggle.classList.toggle("open");
      droneArchivedSectionBody.classList.toggle("open");
      globalThis.Cor3RelayMotion?.disclose(droneArchivedSectionBody, droneArchivedSectionBody.classList.contains("open"));
      if (droneArchivedSectionBody.classList.contains("open") && !_droneArchivedLoaded) requestDroneArchived();
    });
  }
  autoDroneToggle?.addEventListener("change", async () => {
    const enabled = autoDroneToggle.checked;
    const finish = beginExpeditionPreferenceSave("droneSaveStatus");
    try {
      const saved = await Cor3CenterStore.update("autoDrone", { enabled, paused: false });
      finish(true);
      if (autoDroneToggle.checked !== enabled) return;
      if (!["drone-launch-confirmed", "drone-outcome-unconfirmed"].includes(warningCode(_localWarning))) {
        _localWarning = "";
        Cor3CenterStore.remove("droneWarning")?.catch(() => {});
      }
      updateDroneWarning(saved);
      if (enabled) requestDrone();
    } catch (error) {
      finish(false, error);
      applySettingsToUi(_droneSettings);
    }
  });
  autoDroneRepairToggle?.addEventListener("change", async () => {
    const finish = beginExpeditionPreferenceSave("droneSaveStatus");
    try {
      await Cor3CenterStore.update("autoDrone", { repairEnabled: autoDroneRepairToggle.checked });
      finish(true);
    } catch (error) {
      finish(false, error);
      applySettingsToUi(_droneSettings);
    }
  });
  Cor3CenterStore.get("autoDrone", (data) => {
    const cfg = data.autoDrone || {};
    applySettingsToUi(cfg);
    const revision = droneWarningRevision;
    Cor3CenterStore.get("droneWarning", (local) => {
      if (revision === droneWarningRevision) void applyDroneWarning(local.droneWarning);
    });
  });
  Cor3CenterStore.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.droneData || changes.droneMissionData) observeCenterRead(loadDrone());
    if (changes.droneArchivedData) loadDroneArchived();
    if (changes.droneWarning) void applyDroneWarning(changes.droneWarning.newValue);
  });
  Cor3CenterStore.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.autoDrone && changes.autoDrone.newValue) {
      applySettingsToUi(changes.autoDrone.newValue);
    }
  });
  onLangChange(() => {
    renderDroneWarning(_droneSettings);
    observeCenterRead(loadDrone());
    observeCenterRead(loadDroneArchived());
  });
  observeCenterRead(loadDrone());
  observeCenterRead(loadDroneArchived());

  // src/shared/server-constants.js
  var HOME_SERVER_ID = "019c0a5b-eeeb-7d3e-b9c9-fd5c2ba7d399";
  var MARKET_IDS = {
    home: "019d3ea4-85bd-7389-904d-8f7c85841134",
    dark: "019d3ea4-85bd-7389-904d-908ba9194aa0",
    soyuz: "019da731-2db5-7d76-9447-1ea3b9b78001",
    usol: "019e4065-6ae8-760d-8724-58ab4f2cf7d7"
  };
  var MARKET_SERVER_IDS = {
    dark: "019d29c5-4b37-79bf-b23e-304d8ea03c15",
    soyuz: "019da6f1-16f7-75a6-b6d3-0b1d5f92a108",
    usol: "019e4052-c317-7388-9d71-883ffb1560cd"
  };
  var MARKET_SELL_ORDER = [
    { name: "USOL", id: MARKET_IDS.usol, serverId: MARKET_SERVER_IDS.usol },
    { name: "SOYUZ", id: MARKET_IDS.soyuz, serverId: MARKET_SERVER_IDS.soyuz },
    { name: "D4RK", id: MARKET_IDS.dark, serverId: MARKET_SERVER_IDS.dark },
    { name: "HOME", id: MARKET_IDS.home, serverId: null }
  ];
  var MARKET_RESET_DURATIONS_MS = {
    home: 6 * 60 * 60 * 1e3,
    dark: 12 * 60 * 60 * 1e3,
    soyuz: 10 * 60 * 60 * 1e3,
    usol: 8 * 60 * 60 * 1e3
  };

  // src/shared/server-map.js
  function ServerMap() {
    this._servers = {};
    this._adjacency = {};
    this._homeId = null;
    this._ready = false;
    this._pathCache = {};
    this._serverPriority = null;
  }
  ServerMap.prototype.update = function(mapData) {
    if (!mapData || !mapData.servers || !mapData.connections) return;
    this._servers = {};
    this._adjacency = {};
    this._pathCache = {};
    this._serverPriority = null;
    this._homeId = null;
    var servers = Array.isArray(mapData.servers) ? mapData.servers : [];
    var connections = Array.isArray(mapData.connections) ? mapData.connections : [];
    for (var i = 0; i < servers.length; i++) {
      var s = servers[i];
      this._servers[s.id] = {
        id: s.id,
        name: s.serverName,
        ip: s.serverIp,
        typeName: s.serverTypeName || null,
        cluster: s.serverCluster || null,
        faction: s.faction || null,
        defenceRate: s.serverDefenceRate || 0,
        isInMaintenance: !!s.isInMaintenance,
        maintenanceEndsAt: s.maintenanceEndsAt || null,
        timeUntilMaintenance: s.timeUntilMaintenance || null,
        isDiscovered: s.isDiscovered !== false,
        isAccessible: !!s.isAccessible,
        isReachable: !!s.isReachable,
        accessType: s.accessType || "none",
        hasAdminAccess: !!s.hasAdminAccess,
        isEndpoint: !!s.isEndpoint,
        canSetEndpoint: s.canSetEndpoint !== false,
        marketId: s.marketId || null,
        transitType: s.transitType || null
      };
      this._adjacency[s.id] = [];
      if (s.serverTypeName === "Home" || s.serverName === "Home Server" || s.id === HOME_SERVER_ID) {
        this._homeId = s.id;
      }
    }
    for (var j = 0; j < connections.length; j++) {
      var c = connections[j];
      if (this._adjacency[c.serverA] && this._adjacency[c.serverB]) {
        this._adjacency[c.serverA].push({ targetId: c.serverB, connectionId: c.id, isHidden: !!c.isHidden });
        this._adjacency[c.serverB].push({ targetId: c.serverA, connectionId: c.id, isHidden: !!c.isHidden });
      }
    }
    this._ready = true;
  };
  ServerMap.prototype.isReady = function() {
    return this._ready;
  };
  ServerMap.prototype.getServer = function(serverId) {
    return this._servers[serverId] || null;
  };
  ServerMap.prototype.getServerByName = function(name) {
    for (var id in this._servers) {
      if (this._servers[id].name === name) return this._servers[id];
    }
    return null;
  };
  ServerMap.prototype.getServerIdByName = function(name) {
    var s = this.getServerByName(name);
    return s ? s.id : null;
  };
  ServerMap.prototype.getAllServers = function() {
    return this._servers;
  };
  ServerMap.prototype.getHomeId = function() {
    return this._homeId;
  };
  ServerMap.prototype.findAllPaths = function(targetId, opts) {
    if (!this._ready || !this._homeId) return [];
    if (targetId === this._homeId) return [[]];
    var skipMaintenance = !opts || opts.skipMaintenance !== false;
    var maintFp = skipMaintenance ? this.getMaintenanceFingerprint() : "";
    var cacheKey = targetId + "|" + (skipMaintenance ? "sm:" + maintFp : "all");
    if (this._pathCache[cacheKey]) return this._pathCache[cacheKey];
    var allPaths = [];
    var visited = {};
    var self = this;
    function dfs(currentId, path) {
      if (currentId === targetId) {
        allPaths.push(path.slice());
        return;
      }
      var neighbors = self._adjacency[currentId];
      if (!neighbors) return;
      for (var i = 0; i < neighbors.length; i++) {
        var nb = neighbors[i];
        if (!visited[nb.targetId]) {
          if (skipMaintenance && nb.targetId !== targetId) {
            var srv = self._servers[nb.targetId];
            if (srv && srv.isInMaintenance) {
              var remaining = srv.maintenanceEndsAt ? new Date(srv.maintenanceEndsAt).getTime() - Date.now() : 0;
              if (remaining > 0) continue;
            }
          }
          visited[nb.targetId] = true;
          path.push({ id: nb.targetId, name: (self._servers[nb.targetId] || {}).name || nb.targetId, isHidden: nb.isHidden });
          dfs(nb.targetId, path);
          path.pop();
          visited[nb.targetId] = false;
        }
      }
    }
    visited[this._homeId] = true;
    dfs(this._homeId, []);
    allPaths.sort(function(a, b) {
      return a.length - b.length;
    });
    this._pathCache[cacheKey] = allPaths;
    return allPaths;
  };
  ServerMap.prototype.getShortestPath = function(targetId) {
    var paths = this.findAllPaths(targetId);
    return paths.length > 0 ? paths[0] : null;
  };
  ServerMap.prototype.getShortestPathByName = function(serverName) {
    var id = this.getServerIdByName(serverName);
    if (!id) return null;
    return this.getShortestPath(id);
  };
  ServerMap.prototype.findAllPathsByName = function(serverName) {
    var id = this.getServerIdByName(serverName);
    if (!id) return [];
    return this.findAllPaths(id);
  };
  ServerMap.prototype.checkPathMaintenance = function(targetServerNameOrId) {
    if (!this._ready) return { blocked: false };
    var targetId = this._servers[targetServerNameOrId] ? targetServerNameOrId : this.getServerIdByName(targetServerNameOrId);
    if (!targetId) return { blocked: false };
    var reachablePaths = this.findAllPaths(targetId);
    if (reachablePaths.length > 0) return { blocked: false, usedPath: reachablePaths[0] };
    var allPaths = this.findAllPaths(targetId, { skipMaintenance: false });
    if (allPaths.length === 0) return { blocked: true, blockerName: "no-path", endsAt: null, remainingMs: 0 };
    var firstBlocker = null;
    var firstPath = allPaths[0];
    for (var bi = 0; bi < firstPath.length; bi++) {
      var bsrv = this._servers[firstPath[bi].id];
      if (bsrv && bsrv.isInMaintenance) {
        var bRemaining = bsrv.maintenanceEndsAt ? new Date(bsrv.maintenanceEndsAt).getTime() - Date.now() : 0;
        if (bRemaining > 0) {
          firstBlocker = { blocked: true, blockerName: bsrv.name, endsAt: bsrv.maintenanceEndsAt, remainingMs: bRemaining };
          break;
        }
      }
    }
    return firstBlocker || { blocked: true, blockerName: "unknown", endsAt: null, remainingMs: 0 };
  };
  ServerMap.prototype.findBestReachablePath = function(targetServerNameOrId) {
    if (!this._ready) return null;
    var targetId = this._servers[targetServerNameOrId] ? targetServerNameOrId : this.getServerIdByName(targetServerNameOrId);
    if (!targetId) return null;
    var allPaths = this.findAllPaths(targetId);
    return allPaths.length > 0 ? allPaths[0] : null;
  };
  ServerMap.prototype.getMaintenanceFingerprint = function() {
    var parts = [];
    for (var id in this._servers) {
      var s = this._servers[id];
      if (s.isInMaintenance) {
        parts.push(id + ":M:" + (s.maintenanceEndsAt || ""));
      } else if (s.timeUntilMaintenance) {
        parts.push(id + ":U:" + s.timeUntilMaintenance);
      }
    }
    parts.sort();
    return parts.join("|");
  };
  ServerMap.prototype.getServerPriority = function() {
    if (this._serverPriority) return this._serverPriority;
    if (!this._ready || !this._homeId) return [];
    var result = [];
    for (var id in this._servers) {
      if (id === this._homeId) continue;
      var s = this._servers[id];
      var path = this.getShortestPath(id);
      if (path) {
        result.push({ id, name: s.name, pathLength: path.length });
      }
    }
    result.sort(function(a, b) {
      return b.pathLength - a.pathLength;
    });
    this._serverPriority = result.map(function(r) {
      return r.name;
    });
    return this._serverPriority;
  };
  ServerMap.prototype.getServerPriorityIndex = function(serverName) {
    if (!serverName || serverName === "None") return -1;
    var priority = this.getServerPriority();
    var idx = priority.indexOf(serverName);
    return idx >= 0 ? idx : priority.length;
  };
  ServerMap.prototype.getMaintenanceInfo = function() {
    var info = {};
    for (var id in this._servers) {
      var s = this._servers[id];
      info[id] = {
        serverName: s.name,
        isInMaintenance: s.isInMaintenance,
        maintenanceEndsAt: s.maintenanceEndsAt,
        timeUntilMaintenance: s.timeUntilMaintenance
      };
    }
    return info;
  };
  ServerMap.prototype.getServerTypeMap = function() {
    var map = {};
    for (var id in this._servers) {
      var s = this._servers[id];
      map[id] = {
        serverName: s.name,
        serverTypeName: s.typeName,
        serverDefenceRate: s.defenceRate
      };
    }
    return map;
  };
  ServerMap.prototype.toJSON = function() {
    return {
      servers: this._servers,
      adjacency: this._adjacency,
      homeId: this._homeId,
      ready: this._ready
    };
  };
  ServerMap.prototype.fromJSON = function(json) {
    if (!json) return;
    this._servers = json.servers || {};
    this._adjacency = json.adjacency || {};
    this._homeId = json.homeId || null;
    this._ready = !!json.ready;
    this._pathCache = {};
    this._serverPriority = null;
  };
  ServerMap.prototype.getPathForServer = function(serverName) {
    if (this._ready) {
      var id = this.getServerIdByName(serverName);
      if (id) {
        var path = this.getShortestPath(id);
        if (path) return path;
      }
    }
    return FALLBACK_PATH_MAP[serverName] || null;
  };
  ServerMap.prototype.getServerNameById = function(serverId) {
    if (this._ready) {
      var s = this._servers[serverId];
      if (s) return s.name;
    }
    for (var name in FALLBACK_PATH_MAP) {
      var path = FALLBACK_PATH_MAP[name];
      for (var i = 0; i < path.length; i++) {
        if (path[i].id === serverId) return path[i].name;
      }
    }
    return null;
  };
  ServerMap.prototype.getPathForServerId = function(serverId) {
    if (this._ready) {
      var path = this.getShortestPath(serverId);
      if (path) return path;
    }
    for (var name in FALLBACK_PATH_MAP) {
      var path = FALLBACK_PATH_MAP[name];
      if (path.length > 0 && path[path.length - 1].id === serverId) {
        return path;
      }
    }
    return null;
  };
  ServerMap.prototype.getServerIdByNameOrFallback = function(serverName) {
    if (this._ready) {
      var id = this.getServerIdByName(serverName);
      if (id) return id;
    }
    var fb = FALLBACK_PATH_MAP[serverName];
    if (fb && fb.length > 0) return fb[fb.length - 1].id;
    return null;
  };
  ServerMap.prototype.getAllServerIds = function() {
    if (this._ready) {
      var result = {};
      for (var id in this._servers) {
        result[id] = this._servers[id].name;
      }
      return result;
    }
    var result = {};
    for (var name in FALLBACK_PATH_MAP) {
      var path = FALLBACK_PATH_MAP[name];
      var last = path[path.length - 1];
      result[last.id] = name;
    }
    return result;
  };
  ServerMap.prototype.getPathLength = function(serverId) {
    if (this._ready) {
      var path = this.getShortestPath(serverId);
      if (path) return path.length;
    }
    for (var name in FALLBACK_PATH_MAP) {
      var p = FALLBACK_PATH_MAP[name];
      var last = p[p.length - 1];
      if (last.id === serverId) return p.length;
    }
    return 0;
  };
  var FALLBACK_PATH_MAP = {
    "RM7-E1L3": [
      { name: "RM7-E1L3", id: "019d1b0a-13a9-77dd-b41f-33f06f2df284" }
    ],
    "RM7-E1L5": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" }
    ],
    "RM7-E1L2CT": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1L2CT", id: "019d53aa-5101-7f08-b3dd-378b0ddcf7d0" }
    ],
    "RM7-E1SCP": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" }
    ],
    "RM7-S4L4": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" },
      { name: "RM7-S4L4", id: "019d1b0a-13a9-77dd-b41f-3ffb5f671742" }
    ],
    "D4RK RM7CE": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" },
      { name: "D4RK RM7CE", id: "019d29c5-4b37-7436-aef9-89af09560af3" }
    ],
    "D4RK RM7MI": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" },
      { name: "D4RK RM7CE", id: "019d29c5-4b37-7436-aef9-89af09560af3" },
      { name: "D4RK RM7MI", id: "019d29c5-4b37-79bf-b23e-304d8ea03c15" }
    ],
    "D4RK 2IV2": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" },
      { name: "D4RK RM7CE", id: "019d29c5-4b37-7436-aef9-89af09560af3" },
      { name: "D4RK 2IV2", id: "019d29c5-4b37-7de9-b46c-022179bcb5eb" }
    ],
    "RM7-N2ECP": [
      { name: "RM7-E1L3", id: "019d1b0a-13a9-77dd-b41f-33f06f2df284" },
      { name: "RM7-N2ECP", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a105" }
    ],
    "RM7-N2L2": [
      { name: "RM7-E1L3", id: "019d1b0a-13a9-77dd-b41f-33f06f2df284" },
      { name: "RM7-N2ECP", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a105" },
      { name: "RM7-N2L2", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a101" }
    ],
    "RM7-N2L3": [
      { name: "RM7-E1L3", id: "019d1b0a-13a9-77dd-b41f-33f06f2df284" },
      { name: "RM7-N2ECP", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a105" },
      { name: "RM7-N2L2", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a101" },
      { name: "RM7-N2L3", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a102" }
    ],
    "RM7-W3NCP": [
      { name: "RM7-E1L3", id: "019d1b0a-13a9-77dd-b41f-33f06f2df284" },
      { name: "RM7-N2ECP", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a105" },
      { name: "RM7-N2L2", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a101" },
      { name: "RM7-N2L3", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a102" },
      { name: "RM7-W3NCP", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a106" }
    ],
    "RM7-N1L1": [
      { name: "RM7-E1L3", id: "019d1b0a-13a9-77dd-b41f-33f06f2df284" },
      { name: "RM7-N2ECP", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a105" },
      { name: "RM7-N2L2", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a101" },
      { name: "RM7-N2L3", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a102" },
      { name: "RM7-W3NCP", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a106" },
      { name: "RM7-N1L1", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a104" }
    ],
    "RM7-S4L2": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" },
      { name: "RM7-S4L2", id: "019e4052-c316-73aa-81f6-38c323c58eb2" }
    ],
    "RM7-S4L3": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" },
      { name: "RM7-S4L2", id: "019e4052-c316-73aa-81f6-38c323c58eb2" },
      { name: "RM7-S4L3", id: "019e4052-c316-73aa-81f6-3dcef4d6873e" }
    ],
    "RM7-S4L1": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" },
      { name: "RM7-S4L4", id: "019d1b0a-13a9-77dd-b41f-3ffb5f671742" },
      { name: "RM7-S4L1", id: "019e4052-c315-71df-80da-4e334b96c9e6" }
    ],
    "RM7-S4WCP": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" },
      { name: "RM7-S4L2", id: "019e4052-c316-73aa-81f6-38c323c58eb2" },
      { name: "RM7-S4WCP", id: "019e4052-c316-73aa-81f6-448645a38c9e" }
    ],
    "D4RK RM7EG": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" },
      { name: "D4RK RM7CE", id: "019d29c5-4b37-7436-aef9-89af09560af3" },
      { name: "D4RK RM7MI", id: "019d29c5-4b37-79bf-b23e-304d8ea03c15" },
      { name: "D4RK RM7EG", id: "019e4052-c316-73aa-81f6-483e50247e61" }
    ],
    "B43271N": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1L2CT", id: "019d53aa-5101-7f08-b3dd-378b0ddcf7d0" },
      { name: "B43271N", id: "019e4052-c316-73aa-81f6-567c9a8f5738" }
    ],
    "B43272N": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1L2CT", id: "019d53aa-5101-7f08-b3dd-378b0ddcf7d0" },
      { name: "B43271N", id: "019e4052-c316-73aa-81f6-567c9a8f5738" },
      { name: "B43272N", id: "019e4052-c316-73aa-81f6-5aa82fc72bdd" }
    ],
    "B43274N": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" },
      { name: "D4RK RM7CE", id: "019d29c5-4b37-7436-aef9-89af09560af3" },
      { name: "D4RK RM7MI", id: "019d29c5-4b37-79bf-b23e-304d8ea03c15" },
      { name: "D4RK RM7EG", id: "019e4052-c316-73aa-81f6-483e50247e61" },
      { name: "B43274N", id: "019e4052-c316-73aa-81f6-60ec61b61f0a" }
    ],
    "URM7-S5L2": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" },
      { name: "RM7-S4L2", id: "019e4052-c316-73aa-81f6-38c323c58eb2" },
      { name: "RM7-S4L3", id: "019e4052-c316-73aa-81f6-3dcef4d6873e" },
      { name: "URM7-S5L2", id: "019e4052-c317-7388-9d71-85b98a02d5fb" }
    ],
    "URM7-M": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" },
      { name: "RM7-S4L2", id: "019e4052-c316-73aa-81f6-38c323c58eb2" },
      { name: "RM7-S4L3", id: "019e4052-c316-73aa-81f6-3dcef4d6873e" },
      { name: "URM7-S5L2", id: "019e4052-c317-7388-9d71-85b98a02d5fb" },
      { name: "URM7-M", id: "019e4052-c317-7388-9d71-883ffb1560cd" }
    ],
    "URM7-H": [
      { name: "RM7-E1L5", id: "019d1b0a-13a9-77dd-b41f-374ee144bd07" },
      { name: "RM7-E1SCP", id: "019d1b0a-13a9-77dd-b41f-3a21d490cb2d" },
      { name: "RM7-S4L4", id: "019d1b0a-13a9-77dd-b41f-3ffb5f671742" },
      { name: "RM7-S4L1", id: "019e4052-c315-71df-80da-4e334b96c9e6" },
      { name: "URM7-H", id: "019e4052-c317-7388-9d71-8fed6faaaf99" }
    ],
    "SRM7-M": [
      { name: "RM7-E1L3", id: "019d1b0a-13a9-77dd-b41f-33f06f2df284" },
      { name: "RM7-N2ECP", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a105" },
      { name: "RM7-N2L2", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a101" },
      { name: "RM7-N2L3", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a102" },
      { name: "RM7-W3NCP", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a106" },
      { name: "RM7-N1L1", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a104" },
      { name: "RM7-N3L1", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a107" },
      { name: "SRM7-M", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a108" }
    ],
    "SRM7-N3L2": [
      { name: "RM7-E1L3", id: "019d1b0a-13a9-77dd-b41f-33f06f2df284" },
      { name: "RM7-N2ECP", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a105" },
      { name: "RM7-N2L2", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a101" },
      { name: "RM7-N2L3", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a102" },
      { name: "RM7-W3NCP", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a106" },
      { name: "RM7-N1L1", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a104" },
      { name: "RM7-N3L1", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a107" },
      { name: "SRM7-M", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a108" },
      { name: "SRM7-N3L2", id: "019da6f1-16f7-75a6-b6d3-0b1d5f92a109" }
    ]
  };
  function findMaintenanceBlocker(serverMaintenanceMap, marketKey) {
    var pathKey = marketKey === "dark" ? "D4RK RM7MI" : marketKey === "soyuz" ? "SRM7-M" : marketKey === "usol" ? "URM7-M" : null;
    if (!pathKey || !serverMaintenanceMap) return null;
    var path = FALLBACK_PATH_MAP[pathKey];
    if (!path) return null;
    var now = Date.now();
    for (var i = 0; i < path.length; i++) {
      var info = serverMaintenanceMap[path[i].id];
      if (info && info.isInMaintenance && info.maintenanceEndsAt) {
        var remaining = new Date(info.maintenanceEndsAt).getTime() - now;
        if (remaining > 0) {
          return { blockerName: info.serverName || path[i].name, maintenanceEndsAt: info.maintenanceEndsAt };
        }
      }
    }
    return null;
  }

  // src/popup/markets.js
  var marketContainer = document.getElementById("marketContainer");
  var darkMarketContainer = document.getElementById("darkMarketContainer");
  var soyuzMarketContainer = document.getElementById("soyuzMarketContainer");
  var usolMarketContainer = document.getElementById("usolMarketContainer");
  var refreshMarketBtn = document.getElementById("refreshMarketBtn");
  var refreshDarkMarketBtn = document.getElementById("refreshDarkMarketBtn");
  var refreshSoyuzMarketBtn = document.getElementById("refreshSoyuzMarketBtn");
  var refreshUsolMarketBtn = document.getElementById("refreshUsolMarketBtn");
  var coreMarketLabel = document.getElementById("coreMarketLabel");
  var darkMarketLabel = document.getElementById("darkMarketLabel");
  var soyuzMarketLabel = document.getElementById("soyuzMarketLabel");
  var usolMarketLabel = document.getElementById("usolMarketLabel");
  function updateMarketLabel(labelEl, wsName, placeholder) {
    const img = labelEl.querySelector("img.faction-icon");
    const text = wsName || placeholder;
    if (img) labelEl.replaceChildren(img, document.createTextNode(text));
    else labelEl.textContent = text;
  }
  async function showMarketFitPreview(popup, lot, projection) {
    const content = _h("div", { "aria-live": "polite" , "data-i18n-key": "popup.checkingCachedLoadout"}, popupMessage("popup.checkingCachedLoadout", undefined, "Checking cached loadout…"));
    const preview = _h("section", { className: "market-fit-preview" },
      _h("h2", { "data-i18n-key": "popup.loadoutPreview" }, popupMessage("popup.loadoutPreview", undefined, "Loadout preview")), content);
    popup.insertBefore(preview, popup.querySelector(".info-specs"));
    const cache = await Cor3CenterStore.get(["loadoutData", "loadoutUpdatedAt", "loadoutError"]).catch(() => null);
    if (!preview.isConnected || !popup.classList.contains("open")) return;
    if (cache === null) {
      setPopupMessage(content, "popup.couldNotVerifyTheLoadoutCacheReopenThis", undefined, "Could not verify the loadout cache. Reopen this item to retry.");
      return;
    }
    const fit = projection.marketFit(lot, cache, Date.now());
    if (!fit) return;
    const software = fit.kind === "software";
    const messages = {
      "needs-loadout": popupMessage("popup.refreshLoadoutToCompareWithYourCurrentSetup", undefined, "Refresh Loadout to compare with your current setup."),
      installed: popupMessage("popup.alreadyInstalled", undefined, "Already installed"),
      short: software ? popupMessage("popup.minimumRequirementsExceedCurrentSpareCapacity", undefined, "Minimum requirements exceed current spare capacity.") : popupMessage("popup.currentUsageExceedsTheReplacementCapacity", undefined, "Current usage exceeds the replacement capacity."),
      limited: popupMessage("popup.spareCapacityCoversTheMinimumPeakDemandIs", undefined, "Spare capacity covers the minimum. Peak demand is higher."),
      within: software ? popupMessage("popup.currentSpareCapacityCoversListedRequirements", undefined, "Current spare capacity covers listed requirements.") : popupMessage("popup.theReplacementCoversRecordedUsage", undefined, "The replacement covers recorded usage."),
      unknown: popupMessage("popup.someResourceFiguresAreUnavailable", undefined, "Some resource figures are unavailable."),
    };
    content.dataset.fit = fit.state;
    content.replaceChildren(_h("p", { className: "market-fit-summary" }, messages[fit.state]));
    if (fit.observedAt) {
      const time = new Date(fit.observedAt).toLocaleTimeString(popupLocaleTag());
      content.append(_h("p", { className: "market-fit-observation" }, popupMessage("popup.loadoutCachedAt", undefined, "Loadout cached at"), " · ", time));
    }
    if (fit.currentName) content.append(_h("p", null, popupMessage("popup.equipped", undefined, "Equipped"), " · ", fit.currentName));
    if (!fit.rows?.length) return;

    const headings = [popupMessage("popup.resource", undefined, "Resource"), software ? popupMessage("popup.demandRange", undefined, "Demand range") : popupMessage("popup.estimatedUse", undefined, "Estimated use"),
      software ? popupMessage("popup.spareCapacity", undefined, "Spare capacity") : popupMessage("popup.newCapacity", undefined, "New capacity")];
    const resourceLabels = {
      cpuFrequency: popupMessage("popup.cpuFrequency", undefined, "CPU frequency"), cpuCores: popupMessage("popup.cpuCores", undefined, "CPU cores"),
      gpuPower: popupMessage("popup.gpuCompute", undefined, "GPU compute"), gpuMemory: popupMessage("popup.gpuMemory", undefined, "GPU memory"),
      ramFrequency: popupMessage("popup.ramFrequency", undefined, "RAM frequency"),
      ramMemory: _h("span", { "data-i18n-key": "popup.ramCapacity" }, popupMessage("popup.ramCapacity2", undefined, "RAM capacity")),
      psuPower: popupMessage("popup.psuPower", undefined, "PSU power"),
    };
    const formatAmount = new Intl.NumberFormat(popupLocaleTag(), { maximumSignificantDigits: 8 });
    const number = value => value == null ? "—" : formatAmount.format(value);
    const rows = fit.rows.map(({ key, unit, min, max, available }) => _h("tr", null,
      _h("th", { scope: "row" }, resourceLabels[key], unit ? ` (${unit})` : ""),
      _h("td", null, min === max ? number(min) : `${number(min)}–${number(max)}`), _h("td", null, number(available))));
    content.append(_h("table", null,
      _h("thead", null, _h("tr", null, headings.map(label => _h("th", { scope: "col" }, label)))),
      _h("tbody", null, rows)));
  }
  function showMarketInfoPopup(lot, trigger, marketRegion) {
    const popup = document.getElementById("marketInfoPopup");
    const overlay = document.getElementById("marketInfoOverlay");
    if (!popup || !overlay) return;
    const det = lot.details || {};
    const isAccess = typeof lot.category === "string" && lot.category.toUpperCase() === "ACCESS";
    const INFO_SVG = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="color:currentColor"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/><path d="M12 17V12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="12" cy="8" r="0.75" fill="currentColor"/></svg>';
    let itemName;
    if (isAccess) {
      itemName = [det.serverName, det.accessType, "access"].filter(value => typeof value === "string" && value).join(" ");
    } else {
      itemName = typeof det.name === "string" && det.name ? det.name : "Unknown";
    }
    const closeLabel = _escapeMarkupValue(popupMessage("popup.closeItemDetails", undefined, "Close item details"));
    let h = '<div class="info-title">' + INFO_SVG + ' <span id="marketInfoTitle">' + _escapeMarkupValue(itemName.toUpperCase()) +
      '</span><button class="header-icon-btn market-info-close" type="button" data-i18n-aria-label-key="popup.closeItemDetails" aria-label="' + closeLabel + '">×</button></div>';
    h += '<div class="info-desc">';
    const matchedSbstr = itemName ? Object.keys(zoomList).find((substring) => itemName.includes(substring)) : "";
    let zoomMarketImg = "";
    if (matchedSbstr) {
      zoomMarketImg = `style="transform:scale(${zoomList[matchedSbstr]});object-fit:contain;"`;
    }
    const imageUrl = _gameImageUrl(det.image);
    if (imageUrl) h += `<div style="overflow:clip;"><img ${zoomMarketImg} src="${_escapeMarkupValue(imageUrl)}" alt="" referrerpolicy="no-referrer"></div>`;
    h += _itemDescription(det.description);
    h += "</div>";
    h += '<div class="info-specs">';
    h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.price\">Price</div><div class=\"info-spec-val\">" + _escapeMarkupValue((lot.price ? lot.price.toLocaleString(popupLocaleTag()) : "--")) + "</div></div>";
    if (lot.priceModifier) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.priceModifier\">Price Modifier</div><div class=\"info-spec-val\">" + (lot.priceModifier > 0 ? "+" : "") + _escapeMarkupValue(lot.priceModifier) + "</div></div>";
    if (isAccess) {
      if (lot.accessLevel) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.accessLevel\">Access Level</div><div class=\"info-spec-val\">" + _escapeMarkupValue(lot.accessLevel) + "</div></div>";
      if (det.durationHours !== void 0) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.duration\">Duration</div><div class=\"info-spec-val\">" + _escapeMarkupValue(det.durationHours) + "h</div></div>";
      if (det.accessType) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.accessType\">Access Type</div><div class=\"info-spec-val\">" + _escapeMarkupValue(det.accessType) + "</div></div>";
      if (det.serverName) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.server2\">Server</div><div class=\"info-spec-val\">" + _escapeMarkupValue(det.serverName) + "</div></div>";
      h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.available\">Available</div><div class=\"info-spec-val\">" + _escapeMarkupValue((lot.availableCount !== void 0 ? lot.availableCount : "--")) + "</div></div>";
      if (lot.lockedByQuest) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.lockedByQuest\">Locked By Quest</div><div class=\"info-spec-val\">" + _escapeMarkupValue(lot.lockedByQuest) + "</div></div>";
      if (lot.unavailableReason) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"c3.tabs.status\">Status</div><div class=\"info-spec-val\">" + _escapeMarkupValue(lot.unavailableReason) + "</div></div>";
    } else {
      if (det.manufacturer) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.manufacturer\">Manufacturer</div><div class=\"info-spec-val\">" + _escapeMarkupValue(det.manufacturer) + "</div></div>";
      if (det.tier) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.tier\">Tier</div><div class=\"info-spec-val\">" + _escapeMarkupValue(det.tier) + "</div></div>";
      if (det.itemVulnerability !== void 0) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.vulnerability\">Vulnerability</div><div class=\"info-spec-val\">" + _escapeMarkupValue(det.itemVulnerability) + " %</div></div>";
      if (lot.accessLevel) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.accessLevel\">Access Level</div><div class=\"info-spec-val\">" + _escapeMarkupValue(lot.accessLevel) + "</div></div>";
      if (det.specs && typeof det.specs === "object") {
        if (Array.isArray(det.specs)) {
          for (const spec of det.specs) {
            if (spec && typeof spec === "object") {
              if (spec.type) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.type\">Type</div><div class=\"info-spec-val\">" + _escapeMarkupValue(spec.type) + "</div></div>";
              if (spec.power && Array.isArray(spec.power)) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.power\">Power</div><div class=\"info-spec-val\">" + _escapeMarkupValue(spec.power[0]) + " \u2013 " + _escapeMarkupValue(spec.power[1]) + "</div></div>";
              if (spec.fileTypes && Array.isArray(spec.fileTypes)) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.fileTypes\">File Types</div><div class=\"info-spec-val\">" + _escapeMarkupValue(spec.fileTypes.join(", ")) + "</div></div>";
              if (spec.serverTypes && Array.isArray(spec.serverTypes)) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.serverTypes\">Server Types</div><div class=\"info-spec-val\">" + _escapeMarkupValue(spec.serverTypes.join(", ")) + "</div></div>";
              if (spec.remote !== void 0) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.remote\">Remote</div><div class=\"info-spec-val\">" + (spec.remote ? "Yes" : "No") + "</div></div>";
            }
          }
        } else {
          for (const [specKey, specVal] of Object.entries(det.specs)) {
            const label = specKey.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
            let displayVal;
            if (Array.isArray(specVal)) {
              displayVal = specVal.join(", ");
            } else if (specVal !== null && typeof specVal === "object") {
              displayVal = JSON.stringify(specVal);
            } else {
              displayVal = specVal;
            }
            h += '<div class="info-spec-item"><div class="info-spec-label">' + _escapeMarkupValue(label) + '</div><div class="info-spec-val">' + _escapeMarkupValue(displayVal) + "</div></div>";
          }
        }
      }
    }
    h += "</div>";
    _setTrustedMarkup(popup, h);
    popup.classList.add("open");
    overlay.classList.add("open");
    const closeButton = popup.querySelector(".market-info-close");
    const close = () => {
      popup.classList.remove("open");
      overlay.classList.remove("open");
      popup.onkeydown = null;
      overlay.onclick = null;
      if (trigger?.isConnected) trigger.focus();
      else if (marketRegion?.isConnected) {
        marketRegion.tabIndex = -1;
        marketRegion.focus();
      }
    };
    popup.onkeydown = event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      } else if (event.key === "Tab") {
        event.preventDefault();
        (closeButton || popup).focus();
      }
    };
    overlay.onclick = close;
    if (closeButton) closeButton.onclick = close;
    (closeButton || popup).focus();
    const projection = globalThis.Cor3LoadoutDetails;
    if (projection?.marketFitKind?.(lot)) observeCenterRead(showMarketFitPreview(popup, lot, projection));
  }
  function marketJobRows(market, now = Date.now()) {
    return globalThis.Cor3JobBatchFactory.marketJobRows(market, now, undefined, true);
  }
  function marketJobTable(rows) {
    const statusLabels = {
      available: ["popup.marketJobAvailable", "Available", "var(--accent-cyan)"],
      taken: ["popup.marketJobTaken", "Accepted", "var(--accent-orange)"],
      ready: ["popup.marketJobReady", "Ready to turn in", "var(--accent-green)"],
      failed: ["popup.marketJobFailed", "Failed", "var(--accent-red)"],
      completed: ["popup.marketJobCompleted", "Completed", "var(--accent-green)"],
      expired: ["popup.expired", "Expired", "var(--text-muted)"],
    };
    let html = `<table class="market-job-table"><thead><tr>
      <th scope="col" data-i18n-key="popup.job">Job</th><th scope="col" data-i18n-key="popup.server2">Server</th>
      <th scope="col" data-i18n-key="c3.tabs.status">Status</th><th scope="col" data-i18n-key="popup.rewardPenalty">Reward/Penalty</th>
      </tr></thead><tbody>`;
    const format = value => _escapeMarkupValue(Number(value).toLocaleString(popupLocaleTag()));
    for (const { job, status } of rows) {
      const [key, fallback, color] = statusLabels[status];
      const name = job.name || job.id || "—";
      const server = job.relatedServers?.[0]?.serverName || "—";
      const amounts = [];
      if (status === "failed" || status === "expired") {
        if (job.reputationPenalty > 0) amounts.push(`⭐ −${format(job.reputationPenalty)}`);
        else if (job.deposit > 0) amounts.push(`💰 −${format(job.deposit)}`);
      } else {
        if (job.rewardCredits > 0) amounts.push(`💰 ${format(job.rewardCredits)}`);
        if (job.deposit > 0 && status !== "completed") amounts.push(`(−${format(job.deposit)})`);
        if (job.rewardReputation > 0) amounts.push(`⭐ ${format(job.rewardReputation)}`);
      }
      html += `<tr><td>${_escapeMarkupValue(name)}</td><td>${_escapeMarkupValue(server)}</td>
        <td style="color:${color}" data-i18n-key="${key}">${fallback}</td><td>${amounts.join(" · ") || "—"}</td></tr>`;
    }
    return html + "</tbody></table>";
  }
  function renderMarketInto(container, data, labelPrefix, idPrefix) {
    var openSections = Object.create(null);
    container.querySelectorAll(".expandable-header.open").forEach((hdr) => {
      var key = hdr.getAttribute("data-expand") || hdr.id;
      if (key) openSections[key] = true;
    });
    const currentWasOpen = container.querySelector(".market-job-current")?.open === true;
    const previousHistory = container.querySelector(".market-job-history");
    const historyWasOpen = previousHistory?.open === true;
    const previousRows = historyWasOpen ? previousHistory.querySelectorAll?.("tbody tr")?.length || 0 : 0;
    const focused = document.activeElement;
    const restoreMore = historyWasOpen && focused?.classList?.contains("market-job-more") && previousHistory.contains(focused);
    _clearEl(container);
    if (!data || !data.market) {
      container.replaceChildren(_noData(["popup.noMarketDataAvailable", "No market data available."], ["popup.makeSureYouHaveTheCor3GgTab", "Make sure you have the cor3.gg tab open."]));
      return;
    }
    const md = data;
    const market = md.market;
    const rep = md.reputation;
    let html = "";
    if (md.userCredits !== void 0 && md.userCredits !== null) {
      html += `<div style="font-size:11px;color:var(--accent-green);margin-bottom:4px;"><span data-i18n-key="popup.credits">💰 Credits:</span> ${_escapeMarkupValue(md.userCredits.toLocaleString(popupLocaleTag()))}</div>`;
    }
    if (rep) {
      const rank = globalThis.Cor3JobBatchFactory.reputationState(rep);
      const formatMetric = value => Number.isFinite(value) && value >= 0 ? _escapeMarkupValue(value.toLocaleString(popupLocaleTag())) : "—";
      const hint = rank.restricted ? ' data-i18n-title-key="c3.market.levelRestriction"' : '';
      html += `<div class="market-rank"><span${hint}><span data-i18n-key="popup.reputationLevel">Reputation — Level</span> ${formatMetric(rep.level)}</span>`;
      if (rank.max) html += '<span class="market-rank-max" data-i18n-key="c3.copy.max-level">Max level</span>';
      else if (rank.locked) html += '<span class="market-rank-locked" data-i18n-key="c3.copy.level-locked">Level locked</span>';
      if (rank.known) {
        html += `<span class="market-xp"><span data-i18n-key="popup.marketReputationProgress">Progress</span> ${formatMetric(rep.progress)} / ${formatMetric(rep.requiredReputation)}</span>`;
      }
      html += "</div>";
      if (rank.known) html += `<div class="market-rep-bar"><div class="market-rep-fill" style="width:${rank.percent}%"></div></div>`;
    }
    const { current: currentJobs, history: jobHistory } = marketJobRows(md);
    const lots = Array.isArray(md.lots) ? md.lots.filter(lot => lot && typeof lot === "object") : [];
    if (md.nextJobsResetAt) {
      const remaining = formatTimeRemaining(md.nextJobsResetAt);
      const timer = popupMessage("popup.jobsResetRemaining", { remaining }, `⏳ Jobs Reset: ${remaining}`);
      html += `<div class="${_escapeMarkupValue(idPrefix)}-reset-timer" style="font-size:11px;color:var(--accent-orange);margin-bottom:8px;">${_escapeMarkupValue(timer)}</div>`;
    }
    html += `<div class="expandable-header" id="${_escapeMarkupValue(idPrefix)}ItemsToggle"><span class="expand-arrow">▶</span><span class="expand-label"><span data-i18n-key="popup.itemsList">Items List (</span>${lots.length})</span></div>`;
    html += `<div class="expandable-body" id="${_escapeMarkupValue(idPrefix)}ItemsBody">`;
    if (lots.length > 0) {
      const groups = Object.create(null);
      for (const lot of lots) {
        const cat = typeof lot.category === "string" && lot.category ? lot.category : "OTHER";
        if (!groups[cat]) groups[cat] = [];
        groups[cat].push(lot);
      }
      const INFO_BTN_SVG = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><g clip-path="url(#mi2)"><path d="M3.759 1.2H12.243c.703 0 1.3.246 1.81.75.502.503.748 1.095.748 1.797v8.495c0 .71-.246 1.305-.748 1.807-.51.505-1.107.751-1.81.751H3.76c-.71 0-1.306-.246-1.809-.749-.502-.502-.749-1.097-.749-1.808V3.747c0-.703.246-1.295.75-1.798.502-.503 1.098-.75 1.808-.75z" stroke="currentColor" stroke-width="0.8"/><path d="M6.994 3.837h2.002v1.992H6.994V3.837zM6.994 7.124h2.002v5.049H6.994V7.124z" fill="currentColor"/></g><defs><clipPath id="mi2"><rect width="16" height="16" fill="currentColor"/></clipPath></defs></svg>';
      var lotMap = [];
      const categories = {HARDWARE: "popup.categoryHardware", SOFTWARE: "popup.categorySoftware",
        ACCESS: "popup.categoryAccess", OTHER: "popup.categoryOther"};
      for (const [cat, items] of Object.entries(groups)) {
        const code = cat.toUpperCase();
        const key = Object.hasOwn(categories, code) ? ` data-i18n-key="${categories[code]}"` : "";
        html += `<div class="market-category-title"${key}>${_escapeMarkupValue(key ? code.charAt(0) + code.slice(1).toLowerCase() : cat)}</div>`;
        for (const lot of items) {
          const det = lot.details || {};
          const isAccess = cat === "ACCESS";
          const isBought = lot.availableCount === 0;
          const boughtTag = isBought && !isAccess ? "<span class=\"market-item-bought\" data-i18n-key=\"popup.bought\">BOUGHT</span>" : "";
          const name = typeof det.name === "string" ? det.name : "";
          const matchedSubstring = name ? Object.keys(zoomList).find((substring) => name.includes(substring)) : "";
          let zoomLotImg = "";
          if (matchedSubstring) {
            zoomLotImg = `style="transform:scale(${_escapeMarkupValue(zoomList[matchedSubstring])});object-fit:contain;"`;
          }
          const imageUrl = _gameImageUrl(det.image);
          const imgHtml = imageUrl ? `<div style="overflow:hidden;border-radius:6px;width:40px;height:40px;margin-top:6px;"><img src="${_escapeMarkupValue(imageUrl)}" alt="${_escapeMarkupValue(det.name || "")}" loading="lazy" referrerpolicy="no-referrer" ${zoomLotImg}></div>` : "";
          let itemName;
          if (isAccess) {
            itemName = [det.serverName, det.accessType, "access"].filter(value => typeof value === "string" && value).join(" ");
          } else {
            itemName = name || "Unknown";
          }
          const unavailTag = typeof lot.unavailableReason === "string" && lot.unavailableReason ? `<span class="market-item-bought" style="background:rgba(255,160,0,0.2);color:var(--accent-orange);">${_escapeMarkupValue(lot.unavailableReason.toUpperCase())}</span>` : "";
          const lotIdx = lotMap.length;
          lotMap.push(lot);
          html += `<div class="market-item-card">`;
          html += imgHtml;
          html += `<div class="market-item-info">`;
          html += `<div class="market-item-header">`;
          html += `<div class="market-item-name">${_escapeMarkupValue(itemName)}${boughtTag}${unavailTag}</div>`;
          html += `<button type="button" class="market-item-info-btn" data-lot-idx="${_escapeMarkupValue(lotIdx)}">${INFO_BTN_SVG} <span data-i18n-key="popup.view">View</span></button>`;
          html += `</div>`;
          html += `<div class="market-item-price">\u{1F4B0} ${_escapeMarkupValue(lot.price ? lot.price.toLocaleString(popupLocaleTag()) : "--")}</div>`;
          const uid = idPrefix + "_mitem_" + lot.id;
          html += `<div class="expandable-header" data-expand="${_escapeMarkupValue(uid)}"><span class="expand-arrow">▶</span><span class="expand-label" data-i18n-key="popup.details">Details</span></div>`;
          html += `<div class="expandable-body" id="${_escapeMarkupValue(uid)}">`;
          if (isAccess) {
            if (lot.accessLevel) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.accessLevel2">Access Level:</span> ${_escapeMarkupValue(lot.accessLevel)}</div>`;
            if (det.durationHours !== void 0) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.duration2">Duration:</span> ${_escapeMarkupValue(det.durationHours)}h</div>`;
            if (det.accessType) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.accessType2">Access Type:</span> ${_escapeMarkupValue(det.accessType)}</div>`;
            if (det.serverName) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.server">Server:</span> ${_escapeMarkupValue(det.serverName)}</div>`;
            html += `<div class="detail-row"><span class="label" data-i18n-key="popup.available2">Available:</span> ${_escapeMarkupValue(lot.availableCount !== void 0 ? lot.availableCount : "--")}</div>`;
            if (lot.lockedByQuest) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.lockedByQuest2">Locked By Quest:</span> ${_escapeMarkupValue(lot.lockedByQuest)}</div>`;
            if (lot.unavailableReason) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.status">Status:</span> ${_escapeMarkupValue(lot.unavailableReason)}</div>`;
          } else {
            if (det.manufacturer) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.manufacturer2">Manufacturer:</span> ${_escapeMarkupValue(det.manufacturer)}</div>`;
            if (det.tier) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.tier2">Tier:</span> ${_escapeMarkupValue(det.tier)}</div>`;
            if (det.itemVulnerability !== void 0) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.vulnerability2">Vulnerability:</span> ${_escapeMarkupValue(det.itemVulnerability)}%</div>`;
            if (det.price) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.basePrice">Base Price:</span> 💰 ${_escapeMarkupValue(det.price.toLocaleString(popupLocaleTag()))}</div>`;
            if (lot.priceModifier) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.priceModifier2">Price Modifier:</span> ${_escapeMarkupValue(lot.priceModifier > 0 ? "+" : "")}${_escapeMarkupValue(lot.priceModifier)}</div>`;
            if (lot.accessLevel) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.accessLevel2">Access Level:</span> ${_escapeMarkupValue(lot.accessLevel)}</div>`;
            if (det.specs && typeof det.specs === "object") {
              if (Array.isArray(det.specs)) {
                for (const spec of det.specs) {
                  if (spec && typeof spec === "object") {
                    if (spec.type) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.type2">Type:</span> ${_escapeMarkupValue(spec.type)}</div>`;
                    if (spec.power && Array.isArray(spec.power)) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.power2">Power:</span> ${_escapeMarkupValue(spec.power[0])} \u2013 ${_escapeMarkupValue(spec.power[1])}</div>`;
                    if (spec.fileTypes && Array.isArray(spec.fileTypes)) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.fileTypes2">File Types:</span> ${_escapeMarkupValue(spec.fileTypes.join(", "))}</div>`;
                    if (spec.serverTypes && Array.isArray(spec.serverTypes)) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.serverTypes2">Server Types:</span> ${_escapeMarkupValue(spec.serverTypes.join(", "))}</div>`;
                    if (spec.remote !== void 0) html += `<div class="detail-row"><span class="label" data-i18n-key="popup.remote2">Remote:</span> ${_escapeMarkupValue(spec.remote ? "Yes" : "No")}</div>`;
                  }
                }
              } else {
                for (const [specKey, specVal] of Object.entries(det.specs)) {
                  const label = specKey.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
                  let displayVal;
                  if (Array.isArray(specVal)) {
                    displayVal = specVal.join(", ");
                  } else if (specVal !== null && typeof specVal === "object") {
                    displayVal = JSON.stringify(specVal);
                  } else {
                    displayVal = specVal;
                  }
                  html += `<div class="detail-row"><span class="label">${_escapeMarkupValue(label)}:</span> ${_escapeMarkupValue(displayVal)}</div>`;
                }
              }
            }
            if (det.description) html += `<div class="detail-row" style="color:var(--text-dim);font-style:italic;margin-top:2px;">${_escapeMarkupValue(det.description)}</div>`;
          }
          html += `</div>`;
          html += `</div></div>`;
        }
      }
    } else {
      html += "<div class=\"no-decisions\" data-i18n-key=\"popup.noItemsInMarket\">No items in market.</div>";
    }
    html += `</div>`;
    html += `<details class="market-job-current"${currentWasOpen ? " open data-relay-restored" : ""}>
      <summary><span data-i18n-key="popup.marketJobsCurrent">Current jobs</span> (${currentJobs.length})</summary>`;
    if (currentJobs.length > 0) html += marketJobTable(currentJobs);
    else if (Array.isArray(md.jobs) || Array.isArray(md.recentJobs)) {
      html += '<div class="no-decisions" data-i18n-key="popup.noJobsAvailable">No jobs available.</div>';
    } else {
      html += '<div class="no-decisions" data-i18n-key="popup.noJobsAvailableClickToRefreshMarketData">No jobs available. Click 🔄 to refresh market data.</div>';
    }
    html += `</details>`;
    if (jobHistory.length > 0) {
      html += `<details class="market-job-history"${historyWasOpen ? " open data-relay-restored" : ""}>
        <summary><span data-i18n-key="popup.marketJobsHistory">Job history</span> (${jobHistory.length})</summary>
        <div class="market-job-history-rows"></div>
        <button type="button" class="market-job-more" data-i18n-key="popup.marketJobsShowMore" hidden>Show more</button>
      </details>`;
    }
    _setTrustedMarkup(container, html);
    const history = container.querySelector(".market-job-history");
    if (history) {
      const list = history.querySelector(".market-job-history-rows");
      const more = history.querySelector(".market-job-more");
      let shown = 0;
      const showNext = () => {
        if (shown >= jobHistory.length) return;
        shown = Math.min(shown ? shown + 15 : Math.max(15, previousRows), jobHistory.length);
        _setTrustedMarkup(list, marketJobTable(jobHistory.slice(0, shown)));
        more.hidden = shown === jobHistory.length;
        if (more.hidden && document.activeElement === more) history.querySelector("summary").focus();
      };
      history.addEventListener("toggle", () => { if (history.open && !shown) showNext(); });
      more.addEventListener("click", showNext);
      if (history.open) showNext();
      if (restoreMore) (more.hidden ? history.querySelector("summary") : more).focus({ preventScroll: true });
    }
    container.querySelectorAll(".expandable-header").forEach((hdr) => {
      var key = hdr.getAttribute("data-expand") || hdr.id;
      if (key && openSections[key]) {
        hdr.classList.add("open");
        var bodyId = hdr.getAttribute("data-expand") || hdr.id.replace("Toggle", "Body");
        var body = container.querySelector("#" + CSS.escape(bodyId));
        if (body) body.classList.add("open");
      }
      const targetId = hdr.getAttribute("data-expand") || hdr.id.replace("Toggle", "Body");
      hdr.tabIndex = 0;
      hdr.setAttribute("role", "button");
      hdr.setAttribute("aria-controls", targetId);
      hdr.setAttribute("aria-expanded", String(hdr.classList.contains("open")));
      hdr.addEventListener("keydown", event => {
        if (event.target !== hdr || !["Enter", " "].includes(event.key)) return;
        event.preventDefault();
        if (!event.repeat) hdr.click();
      });
      hdr.addEventListener("click", () => {
        const open = hdr.classList.toggle("open");
        hdr.setAttribute("aria-expanded", String(open));
        const body2 = container.querySelector("#" + CSS.escape(targetId));
        if (body2) {
          body2.classList.toggle("open", open);
          globalThis.Cor3RelayMotion?.disclose(body2, open);
        }
      });
    });
    if (lotMap && lotMap.length > 0) {
      container.querySelectorAll(".market-item-info-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const idx = parseInt(btn.dataset.lotIdx, 10);
          if (!isNaN(idx) && lotMap[idx]) showMarketInfoPopup(lotMap[idx], btn, container);
        });
      });
    }
    const cleanupBtnMap = { home: "cleanupCoreMarketBtn", dark: "cleanupDarkMarketBtn", soyuz: "cleanupSoyuzMarketBtn", usol: "cleanupUsolMarketBtn" };
    const cleanupBtn = document.getElementById(cleanupBtnMap[idPrefix]);
    if (cleanupBtn) {
      const hasFailedJobs = Array.isArray(md.recentJobs) && md.recentJobs.some(job => job?.status === "FAILED" || job?.status === "EXPIRED");
      cleanupBtn.style.display = hasFailedJobs ? "" : "none";
    }
  }
  function renderMarket(data) {
    if (data && data.nextJobsResetAt) state.coreNextJobsResetAt = data.nextJobsResetAt;
    if (data && data.market && data.market.marketName) {
      state.coreMarketName = data.market.marketName;
      updateMarketLabel(coreMarketLabel, state.coreMarketName, "CORE");
      renderPinnedTimers();
    }
    renderMarketInto(marketContainer, data, "Market-1", "home");
  }
  function marketUnavailableWarning(market, maintenanceEndsAt, blockerServer) {
    const warning = _h("div", { className: "warning-banner" });
    const message = _h("span");
    setPopupMessage(message, "popup.marketServerUnreachable", { market }, `⚠️ ${market} market server is currently unreachable.`);
    warning.appendChild(message);
    const diff = new Date(maintenanceEndsAt).getTime() - Date.now();
    if (blockerServer || diff > 0) {
      const status = _h("span");
      if (diff > 0) {
        const minutes = Math.ceil(diff / 60000);
        setPopupMessage(status, "popup.maintenanceRemaining", { minutes }, `Maintenance (~${minutes}m remaining)`);
      } else {
        setPopupMessage(status, "popup.maintenance", {}, "Maintenance");
      }
      warning.append(" ", blockerServer ? `${blockerServer} · ` : "", status);
    }
    return warning;
  }
  function renderDarkMarket(data, available, maintenanceEndsAt, blockerServer) {
    if (available === false) {
      const warningEl = marketUnavailableWarning("D4RK", maintenanceEndsAt, blockerServer);
      if (data && data.market) {
        if (data.nextJobsResetAt) state.bmiNextJobsResetAt = data.nextJobsResetAt;
        if (data.market.marketName) {
          state.darkMarketName = data.market.marketName;
          updateMarketLabel(darkMarketLabel, state.darkMarketName, "D4RK");
        }
        renderMarketInto(darkMarketContainer, data, "Market-2 (cached)", "dark");
        darkMarketContainer.prepend(warningEl);
      } else {
        darkMarketContainer.replaceChildren(warningEl, _noData(["popup.noCachedMarketDataAvailable", "No cached market data available."]));
      }
      return;
    }
    if (data && data.nextJobsResetAt) state.bmiNextJobsResetAt = data.nextJobsResetAt;
    if (data && data.market && data.market.marketName) {
      state.darkMarketName = data.market.marketName;
      updateMarketLabel(darkMarketLabel, state.darkMarketName, "D4RK");
      renderPinnedTimers();
    }
    renderMarketInto(darkMarketContainer, data, "Market-2", "dark");
  }
  function renderSoyuzMarket(data, available, maintenanceEndsAt, blockerServer) {
    if (available === false) {
      const warningEl = marketUnavailableWarning("SOYUZ", maintenanceEndsAt, blockerServer);
      if (data && data.market) {
        if (data.nextJobsResetAt) state.soyuzNextJobsResetAt = data.nextJobsResetAt;
        if (data.market.marketName) {
          state.soyuzMarketName = data.market.marketName;
          updateMarketLabel(soyuzMarketLabel, state.soyuzMarketName, "SOYUZ");
        }
        renderMarketInto(soyuzMarketContainer, data, "Market-3 (cached)", "soyuz");
        soyuzMarketContainer.prepend(warningEl);
      } else {
        soyuzMarketContainer.replaceChildren(warningEl, _noData(["popup.noCachedMarketDataAvailable", "No cached market data available."]));
      }
      return;
    }
    if (data && data.nextJobsResetAt) state.soyuzNextJobsResetAt = data.nextJobsResetAt;
    if (data && data.market && data.market.marketName) {
      state.soyuzMarketName = data.market.marketName;
      updateMarketLabel(soyuzMarketLabel, state.soyuzMarketName, "SOYUZ");
      renderPinnedTimers();
    }
    renderMarketInto(soyuzMarketContainer, data, "Market-3", "soyuz");
  }
  function renderUsolMarket(data, available, maintenanceEndsAt, blockerServer) {
    if (available === false) {
      const warningEl = marketUnavailableWarning("USOL", maintenanceEndsAt, blockerServer);
      if (data && data.market) {
        if (data.nextJobsResetAt) state.usolNextJobsResetAt = data.nextJobsResetAt;
        if (data.market.marketName) {
          state.usolMarketName = data.market.marketName;
          updateMarketLabel(usolMarketLabel, state.usolMarketName, "USOL");
        }
        renderMarketInto(usolMarketContainer, data, "Market-4 (cached)", "usol");
        usolMarketContainer.prepend(warningEl);
      } else {
        usolMarketContainer.replaceChildren(warningEl, _noData(["popup.noCachedMarketDataAvailable", "No cached market data available."]));
      }
      return;
    }
    if (data && data.nextJobsResetAt) state.usolNextJobsResetAt = data.nextJobsResetAt;
    if (data && data.market && data.market.marketName) {
      state.usolMarketName = data.market.marketName;
      updateMarketLabel(usolMarketLabel, state.usolMarketName, "USOL");
      renderPinnedTimers();
    }
    renderMarketInto(usolMarketContainer, data, "Market-4", "usol");
  }
  async function loadMarket() {
    const { marketData } = await Cor3CenterStore.get("marketData");
    renderMarket(marketData);
  }
  async function loadDarkMarket() {
    const { darkMarketData, darkMarketAvailable, darkMarketMaintenanceEndsAt, darkMarketBlockerServer } = await Cor3CenterStore.get(["darkMarketData", "darkMarketAvailable", "darkMarketMaintenanceEndsAt", "darkMarketBlockerServer"]);
    renderDarkMarket(darkMarketData, darkMarketAvailable, darkMarketMaintenanceEndsAt, darkMarketBlockerServer);
  }
  async function loadSoyuzMarket() {
    const { soyuzMarketData, soyuzMarketAvailable, soyuzMarketMaintenanceEndsAt, soyuzMarketBlockerServer } = await Cor3CenterStore.get(["soyuzMarketData", "soyuzMarketAvailable", "soyuzMarketMaintenanceEndsAt", "soyuzMarketBlockerServer"]);
    renderSoyuzMarket(soyuzMarketData, soyuzMarketAvailable, soyuzMarketMaintenanceEndsAt, soyuzMarketBlockerServer);
  }
  async function loadUsolMarket() {
    const { usolMarketData, usolMarketAvailable, usolMarketMaintenanceEndsAt, usolMarketBlockerServer } = await Cor3CenterStore.get(["usolMarketData", "usolMarketAvailable", "usolMarketMaintenanceEndsAt", "usolMarketBlockerServer"]);
    renderUsolMarket(usolMarketData, usolMarketAvailable, usolMarketMaintenanceEndsAt, usolMarketBlockerServer);
  }
  function getMarketContainers() {
    return { marketContainer, darkMarketContainer, soyuzMarketContainer, usolMarketContainer };
  }
  function initMarketRefreshButtons() {
    for (const [button, refresh] of [[refreshMarketBtn, refreshMarket1Only], [refreshDarkMarketBtn, refreshMarket2Only],
      [refreshSoyuzMarketBtn, refreshMarket3Only], [refreshUsolMarketBtn, refreshMarket4Only]]) {
      button?.addEventListener("click", () => void refresh());
    }
  }
  function refreshMarket1Only() {
    return requestCachedRefresh(marketContainer, "marketDataUpdatedAt", { action: "refreshMarket" }, loadMarket);
  }
  function refreshMarket2Only() {
    return requestCachedRefresh(darkMarketContainer, "darkMarketDataUpdatedAt", { action: "refreshDarkMarket" }, loadDarkMarket, 10000);
  }
  function refreshMarket3Only() {
    return requestCachedRefresh(soyuzMarketContainer, "soyuzMarketDataUpdatedAt", { action: "refreshSoyuzMarket" }, loadSoyuzMarket, 15000);
  }
  function refreshMarket4Only() {
    return requestCachedRefresh(usolMarketContainer, "usolMarketDataUpdatedAt", { action: "refreshUsolMarket" }, loadUsolMarket, 15000);
  }
  function initMarketStorageListener() {
    Cor3CenterStore.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.marketData) {
        const md = changes.marketData.newValue;
        if (md) {
          if (md.nextJobsResetAt) state.coreNextJobsResetAt = md.nextJobsResetAt;
          if (md.market && md.market.marketName) {
            state.coreMarketName = md.market.marketName;
            updateMarketLabel(coreMarketLabel, state.coreMarketName, "CORE");
          }
          renderMarket(md);
          refreshAllTimestamps();
        }
      }
      if (changes.darkMarketData || changes.darkMarketAvailable) {
        observeCenterRead(loadDarkMarket());
        refreshAllTimestamps();
      }
      if (changes.soyuzMarketData || changes.soyuzMarketAvailable) {
        observeCenterRead(loadSoyuzMarket());
        refreshAllTimestamps();
      }
      if (changes.usolMarketData || changes.usolMarketAvailable) {
        observeCenterRead(loadUsolMarket());
        refreshAllTimestamps();
      }
      if (changes.networkMapSummaryV1) renderMapSummary(changes.networkMapSummaryV1.newValue);
      if (changes.serverMaintenanceMap) {
        Cor3CenterStore.get(["darkMarketData", "darkMarketAvailable", "soyuzMarketData", "soyuzMarketAvailable", "usolMarketData", "usolMarketAvailable"], (r) => {
          const map = changes.serverMaintenanceMap.newValue;
          if (!r.darkMarketData && r.darkMarketAvailable === void 0) {
            const b = findMaintenanceBlocker(map, "dark");
            if (b) renderDarkMarket(null, false, b.maintenanceEndsAt, b.blockerName);
          }
          if (!r.soyuzMarketData && r.soyuzMarketAvailable === void 0) {
            const b = findMaintenanceBlocker(map, "soyuz");
            if (b) renderSoyuzMarket(null, false, b.maintenanceEndsAt, b.blockerName);
          }
          if (!r.usolMarketData && r.usolMarketAvailable === void 0) {
            const b = findMaintenanceBlocker(map, "usol");
            if (b) renderUsolMarket(null, false, b.maintenanceEndsAt, b.blockerName);
          }
        });
      }
    });
  }
  function marketCachePlaceholder() {
    const message = _noData(["popup.noMarketDataCachedUseRefreshToRead", "No market data cached. Use Refresh to read it."]);
    message.dataset.marketCacheMissing = "";
    return message;
  }
  function renderMapSummary(row){
    const el=document.getElementById('mapSummary');
    if(!el)return;
    el.hidden=!row||![row.servers,row.links,row.hidden,row.at].every(v=>Number.isSafeInteger(v)&&v>=0)||row.hidden>row.links;
    if(el.hidden)return;
    setPopupMessage(el,'popup.mapSummary',{servers:row.servers,links:row.links,hidden:row.hidden},
      'Map · '+row.servers+' servers · '+row.links+' links · '+row.hidden+' hidden');
    el.title=new Date(row.at).toLocaleString();
  }
  function initMarketCacheLoad() {
    Cor3CenterStore.get(["marketData", "darkMarketData", "darkMarketAvailable", "darkMarketMaintenanceEndsAt", "darkMarketBlockerServer", "soyuzMarketData", "soyuzMarketAvailable", "soyuzMarketMaintenanceEndsAt", "soyuzMarketBlockerServer", "usolMarketData", "usolMarketAvailable", "usolMarketMaintenanceEndsAt", "usolMarketBlockerServer", "serverMaintenanceMap", "networkMapSummaryV1"], (result) => {
      renderMapSummary(result.networkMapSummaryV1);
      if (result.marketData) {
        if (result.marketData.nextJobsResetAt) state.coreNextJobsResetAt = result.marketData.nextJobsResetAt;
        if (result.marketData.market && result.marketData.market.marketName) {
          state.coreMarketName = result.marketData.market.marketName;
          updateMarketLabel(coreMarketLabel, state.coreMarketName, "CORE");
        }
        renderMarket(result.marketData);
      } else {
        marketContainer.replaceChildren(marketCachePlaceholder());
      }
      if (result.darkMarketData || result.darkMarketAvailable === false) {
        if (result.darkMarketData) {
          if (result.darkMarketData.nextJobsResetAt) state.bmiNextJobsResetAt = result.darkMarketData.nextJobsResetAt;
          if (result.darkMarketData.market && result.darkMarketData.market.marketName) {
            state.darkMarketName = result.darkMarketData.market.marketName;
            updateMarketLabel(darkMarketLabel, state.darkMarketName, "D4RK");
          }
        }
        renderDarkMarket(result.darkMarketData || null, result.darkMarketAvailable, result.darkMarketMaintenanceEndsAt, result.darkMarketBlockerServer);
      } else {
        const darkBlocker = findMaintenanceBlocker(result.serverMaintenanceMap, "dark");
        if (darkBlocker) {
          renderDarkMarket(null, false, darkBlocker.maintenanceEndsAt, darkBlocker.blockerName);
        } else {
          darkMarketContainer.replaceChildren(marketCachePlaceholder());
        }
      }
      if (result.soyuzMarketData || result.soyuzMarketAvailable === false) {
        if (result.soyuzMarketData) {
          if (result.soyuzMarketData.nextJobsResetAt) state.soyuzNextJobsResetAt = result.soyuzMarketData.nextJobsResetAt;
          if (result.soyuzMarketData.market && result.soyuzMarketData.market.marketName) {
            state.soyuzMarketName = result.soyuzMarketData.market.marketName;
            updateMarketLabel(soyuzMarketLabel, state.soyuzMarketName, "SOYUZ");
          }
        }
        renderSoyuzMarket(result.soyuzMarketData || null, result.soyuzMarketAvailable, result.soyuzMarketMaintenanceEndsAt, result.soyuzMarketBlockerServer);
      } else {
        const soyuzBlocker = findMaintenanceBlocker(result.serverMaintenanceMap, "soyuz");
        if (soyuzBlocker) {
          renderSoyuzMarket(null, false, soyuzBlocker.maintenanceEndsAt, soyuzBlocker.blockerName);
        } else {
          soyuzMarketContainer.replaceChildren(marketCachePlaceholder());
        }
      }
      if (result.usolMarketData || result.usolMarketAvailable === false) {
        if (result.usolMarketData) {
          if (result.usolMarketData.nextJobsResetAt) state.usolNextJobsResetAt = result.usolMarketData.nextJobsResetAt;
          if (result.usolMarketData.market && result.usolMarketData.market.marketName) {
            state.usolMarketName = result.usolMarketData.market.marketName;
            updateMarketLabel(usolMarketLabel, state.usolMarketName, "USOL");
          }
        }
        renderUsolMarket(result.usolMarketData || null, result.usolMarketAvailable, result.usolMarketMaintenanceEndsAt, result.usolMarketBlockerServer);
      } else {
        const usolBlocker = findMaintenanceBlocker(result.serverMaintenanceMap, "usol");
        if (usolBlocker) {
          renderUsolMarket(null, false, usolBlocker.maintenanceEndsAt, usolBlocker.blockerName);
        } else {
          usolMarketContainer.replaceChildren(marketCachePlaceholder());
        }
      }
    });
  }
  initMarketRefreshButtons();
  initMarketCacheLoad();
  initMarketStorageListener();

  // src/popup/market-toggles.js
  function wireMarketToggle(toggleId, bodyId, containerId, onExpand) {
    const toggle = document.getElementById(toggleId);
    const body = document.getElementById(bodyId);
    const container = document.getElementById(containerId);
    if (!toggle || !body) return;
    toggle.addEventListener("click", () => {
      const wasOpen = body.classList.contains("open");
      toggle.classList.toggle("open");
      body.classList.toggle("open");
      globalThis.Cor3RelayMotion?.disclose(body, body.classList.contains("open"));
      if (!wasOpen && container?.querySelector("[data-market-cache-missing]")) {
        onExpand();
      }
    });
  }
  wireMarketToggle("coreMarketToggle", "coreMarketBody", "marketContainer", () => refreshMarket1Only());
  wireMarketToggle("darkMarketToggle", "darkMarketBody", "darkMarketContainer", () => refreshMarket2Only());
  wireMarketToggle("soyuzMarketToggle", "soyuzMarketBody", "soyuzMarketContainer", () => refreshMarket3Only());
  wireMarketToggle("usolMarketToggle", "usolMarketBody", "usolMarketContainer", () => refreshMarket4Only());

  // src/popup/ui-toggles.js
  var autoDecryptToggle = document.getElementById("autoDecryptToggle");
  var decryptStatus = document.getElementById("decryptStatus");
  var autoIceWallToggle = document.getElementById("autoIceWallToggle");
  var iceWallStatus = document.getElementById("iceWallStatus");
  var iceWallSolverStatusLine = document.getElementById("iceWallSolverStatusLine");
  var autoSimpleDecryptToggle = document.getElementById("autoSimpleDecryptToggle");
  var simpleDecryptStatus = document.getElementById("simpleDecryptStatus");
  var simpleDecryptSolverStatusLine = document.getElementById("simpleDecryptSolverStatusLine");
  var autoDailyHackToggle = document.getElementById("autoDailyHackToggle");
  var dailyHackStatus = document.getElementById("dailyHackStatus");
  var dailyHackLogEl = document.getElementById("dailyHackLog");
  var dailyHackDiagDetails = document.getElementById("dailyHackDiagDetails");
  var dailyHackDiagActions = document.getElementById("dailyHackDiagActions");
  var dailyHackSchedule = document.getElementById("dailyHackSchedule");
  var copyDailyHackDiagBtn = document.getElementById("copyDailyHackDiagBtn");
  var clearDailyHackDiagBtn = document.getElementById("clearDailyHackDiagBtn");
  var disableBackgroundToggle = document.getElementById("disableBackgroundToggle");
  var backgroundStatus = document.getElementById("backgroundStatus");
  var disableNetworkFogToggle = document.getElementById("disableNetworkFogToggle");
  var networkFogStatus = document.getElementById("networkFogStatus");
  var moveNotificationsToggle = document.getElementById("moveNotificationsToggle");
  var moveNotificationsStatus = document.getElementById("moveNotificationsStatus");
  var autoUpdateMarketsToggle = document.getElementById("autoUpdateMarketsToggle");
  var autoUpdateMarketsStatus = document.getElementById("autoUpdateMarketsStatus");
  var secretFinderToggle = document.getElementById("secretFinderToggle");
  var secretFinderStatus = document.getElementById("secretFinderStatus");
  var secretFinderLogEl = document.getElementById("secretFinderLog");
  var autoChatToggle = document.getElementById("autoChatToggle");
  var autoChatStatus = document.getElementById("autoChatStatus");
  var autoChatLogEl = document.getElementById("autoChatLog");
  var autoCleanupFailedJobsToggle = document.getElementById("autoCleanupFailedJobsToggle");
  var autoCleanupFailedJobsStatus = document.getElementById("autoCleanupFailedJobsStatus");
  var togglesBody = document.getElementById("togglesBody");
  var togglesShowMoreBtn = document.getElementById("togglesShowMoreBtn");
  function statusLabel(el, enabled) {
    if (!el) return;
    const key = enabled ? "popup.active" : "popup.off";
    el.setAttribute("data-i18n-key", key);
    setPopupMessage(el, key, undefined, enabled ? "Active" : "Off");
    el.style.color = enabled ? "var(--accent-green)" : "var(--text-dim)";
  }
  function renderSolverStatus(el, statusObj) {
    if (!el) return;
    if (!statusObj || !statusObj.message || Date.now() - statusObj.timestamp > 5 * 60 * 1e3) {
      el.style.display = "none";
      return;
    }
    const colorMap = { success: "var(--accent-green)", error: "var(--accent-red, #ff5555)", warn: "var(--accent-orange)", info: "var(--accent-cyan)" };
    el.textContent = statusObj.message;
    el.style.color = colorMap[statusObj.level] || "var(--text-dim)";
    el.style.display = "";
  }
  function updateDecryptStatusLabel(enabled) {
    statusLabel(decryptStatus, enabled);
  }
  function updateIceWallStatusLabel(enabled) {
    statusLabel(iceWallStatus, enabled);
  }
  function updateSimpleDecryptStatusLabel(enabled) {
    statusLabel(simpleDecryptStatus, enabled);
  }
  function updateDailyHackStatusLabel(enabled) {
    statusLabel(dailyHackStatus, enabled);
  }
  let dailyHackScheduleValue = null;
  function renderDailyHackSchedule(nextCheckAt) {
    dailyHackScheduleValue = nextCheckAt;
    if (!dailyHackSchedule) return;
    const checking = nextCheckAt === "checking";
    const next = new Date(Number(nextCheckAt));
    if (!autoDailyHackToggle?.checked || (!checking && !(next.getTime() > Date.now()))) {
      dailyHackSchedule.style.display = "none";
      if (popupLanguage?.setText) popupLanguage.setText(dailyHackSchedule, "");
      else dailyHackSchedule.textContent = "";
      return;
    }
    if (checking) {
      setPopupMessage(dailyHackSchedule, "popup.checking", undefined, "Checking...");
    } else {
      const time = next.toLocaleString(popupLocaleTag());
      setPopupMessage(dailyHackSchedule, "popup.nextAutoCheck", { time }, `Next auto check: ${time}`);
    }
    dailyHackSchedule.style.display = "block";
  }
  onLangChange(() => renderDailyHackSchedule(dailyHackScheduleValue));
  function updateBackgroundStatus() {
    if (disableBackgroundToggle) statusLabel(backgroundStatus, disableBackgroundToggle.checked);
  }
  function updateNetworkFogStatus() {
    if (disableNetworkFogToggle) statusLabel(networkFogStatus, disableNetworkFogToggle.checked);
  }
  function updateMoveNotificationsStatus() {
    if (moveNotificationsToggle) statusLabel(moveNotificationsStatus, moveNotificationsToggle.checked);
  }
  function updateAutoUpdateMarketsStatus() {
    if (autoUpdateMarketsToggle) statusLabel(autoUpdateMarketsStatus, autoUpdateMarketsToggle.checked);
  }
  function updateSecretFinderStatusLabel(enabled) {
    statusLabel(secretFinderStatus, enabled);
  }
  function showCenterPreferenceUnknown(toggle, label) {
    if(toggle){toggle.indeterminate=true;toggle.disabled=true;const parent=toggle.closest('label');if(parent)parent.style.filter='grayscale(1)';}
    if(label){setPopupMessage(label, "popup.notRead", {}, "未读取");label.style.color='var(--text-secondary)';}
  }
  async function saveCenterSolverPreference(key, action, enabled) {
    const allowed = {autoDecryptEnabled:'toggleDecryptSolver',autoIceWallEnabled:'toggleIceWallSolver',autoSimpleDecryptEnabled:'toggleSimpleDecryptSolver'};
    if (allowed[key] !== action || typeof enabled !== 'boolean') throw Error('CENTER_PREFERENCE_INVALID');
    return Cor3SolverPopup.set({[key]:enabled});
  }
  function initAutoDecrypt() {
    showCenterPreferenceUnknown(autoDecryptToggle, decryptStatus);
    Cor3SolverPopup.get("autoDecryptEnabled").then(data => {
      if(typeof data.autoDecryptEnabled !== 'boolean') { showCenterPreferenceUnknown(autoDecryptToggle, decryptStatus); return; }
      autoDecryptToggle.indeterminate = false; autoDecryptToggle.disabled = !centerPreferenceReady; autoDecryptToggle.closest('label')?.style.removeProperty('filter');
      autoDecryptToggle.checked = data.autoDecryptEnabled;
      updateDecryptStatusLabel(autoDecryptToggle.checked);
    }).catch(() => showCenterPreferenceUnknown(autoDecryptToggle, decryptStatus));
    autoDecryptToggle.addEventListener("change", async () => {
      const enabled = autoDecryptToggle.checked;
      autoDecryptToggle.disabled = true;
      try {
        const result = await saveCenterSolverPreference("autoDecryptEnabled", "toggleDecryptSolver", enabled);
        updateDecryptStatusLabel(enabled);
        if (result.savedOnly && helperStatus) helperStatus.textContent = result.modeChanged ? popupMessage("popup.preferenceSavedButTheMasterSwitchChangedDuring", undefined, "偏好已保存，但总闸在保存期间改变；未发送运行命令。") : popupMessage("popup.preferenceSavedAutomationRemainsPaused", undefined, "偏好已保存；当前暂停，不启动自动化。");
      } catch (error) {
        if (helperStatus) setPopupMessage(helperStatus, "popup.preferenceSaveUnconfirmed", { reason: error.message }, `Preference save unconfirmed: ${error.message}`);
      } finally { await refreshMasterAdmission(true); }
    });
  }
  function initAutoIceWall() {
    showCenterPreferenceUnknown(autoIceWallToggle, iceWallStatus);
    Cor3SolverPopup.get("autoIceWallEnabled").then(data => {
      if(typeof data.autoIceWallEnabled !== 'boolean') { showCenterPreferenceUnknown(autoIceWallToggle, iceWallStatus); return; }
      autoIceWallToggle.indeterminate = false; autoIceWallToggle.disabled = !centerPreferenceReady; autoIceWallToggle.closest('label')?.style.removeProperty('filter');
      autoIceWallToggle.checked = data.autoIceWallEnabled;
      updateIceWallStatusLabel(autoIceWallToggle.checked);
    }).catch(() => showCenterPreferenceUnknown(autoIceWallToggle, iceWallStatus));
    autoIceWallToggle.addEventListener("change", async () => {
      const enabled = autoIceWallToggle.checked;
      autoIceWallToggle.disabled = true;
      try {
        const result = await saveCenterSolverPreference("autoIceWallEnabled", "toggleIceWallSolver", enabled);
        updateIceWallStatusLabel(enabled);
        if (result.savedOnly && helperStatus) helperStatus.textContent = result.modeChanged ? popupMessage("popup.preferenceSavedButTheMasterSwitchChangedDuring", undefined, "偏好已保存，但总闸在保存期间改变；未发送运行命令。") : popupMessage("popup.preferenceSavedAutomationRemainsPaused", undefined, "偏好已保存；当前暂停，不启动自动化。");
      } catch (error) {
        if (helperStatus) setPopupMessage(helperStatus, "popup.preferenceSaveUnconfirmed", { reason: error.message }, `Preference save unconfirmed: ${error.message}`);
      } finally { await refreshMasterAdmission(true); }
    });
    Cor3CenterStore.get("iceWallSolverStatus", (data) => {
      renderSolverStatus(iceWallSolverStatusLine, data.iceWallSolverStatus);
    });
  }
  function initAutoSimpleDecrypt() {
    showCenterPreferenceUnknown(autoSimpleDecryptToggle, simpleDecryptStatus);
    Cor3SolverPopup.get("autoSimpleDecryptEnabled").then(data => {
      if(typeof data.autoSimpleDecryptEnabled !== 'boolean') { showCenterPreferenceUnknown(autoSimpleDecryptToggle, simpleDecryptStatus); return; }
      autoSimpleDecryptToggle.indeterminate = false; autoSimpleDecryptToggle.disabled = !centerPreferenceReady; autoSimpleDecryptToggle.closest('label')?.style.removeProperty('filter');
      autoSimpleDecryptToggle.checked = data.autoSimpleDecryptEnabled;
      updateSimpleDecryptStatusLabel(autoSimpleDecryptToggle.checked);
    }).catch(() => showCenterPreferenceUnknown(autoSimpleDecryptToggle, simpleDecryptStatus));
    autoSimpleDecryptToggle.addEventListener("change", async () => {
      const enabled = autoSimpleDecryptToggle.checked;
      autoSimpleDecryptToggle.disabled = true;
      try {
        const result = await saveCenterSolverPreference("autoSimpleDecryptEnabled", "toggleSimpleDecryptSolver", enabled);
        updateSimpleDecryptStatusLabel(enabled);
        if (result.savedOnly && helperStatus) helperStatus.textContent = result.modeChanged ? popupMessage("popup.preferenceSavedButTheMasterSwitchChangedDuring", undefined, "偏好已保存，但总闸在保存期间改变；未发送运行命令。") : popupMessage("popup.preferenceSavedAutomationRemainsPaused", undefined, "偏好已保存；当前暂停，不启动自动化。");
      } catch (error) {
        if (helperStatus) setPopupMessage(helperStatus, "popup.preferenceSaveUnconfirmed", { reason: error.message }, `Preference save unconfirmed: ${error.message}`);
      } finally { await refreshMasterAdmission(true); }
    });
    Cor3CenterStore.get("simpleDecryptSolverStatus", (data) => {
      renderSolverStatus(simpleDecryptSolverStatusLine, data.simpleDecryptSolverStatus);
    });
  }
  function formatDailyHackDiagEntry(entry) {
    const time = new Date(entry.ts || Date.now()).toLocaleTimeString(popupLocaleTag());
    const level = entry.level || "info";
    const step = entry.step || "log";
    let details = "";
    if (entry.details) {
      try {
        details = " " + JSON.stringify(entry.details);
      } catch (e) {
        details = "";
      }
    }
    return `[${time}] [${level}] [${step}] ${entry.message || ""}${details}`;
  }
  function renderDailyHackDiagnostics() {
    if (!dailyHackLogEl) return;
    Cor3CenterStore.get(["dailyHackDiagnostics", "dailyHackLog"], (data) => {
      const entries = Array.isArray(data.dailyHackDiagnostics) ? data.dailyHackDiagnostics : [];
      if (entries.length === 0) {
        dailyHackLogEl.style.display = "none";
        dailyHackLogEl.textContent = "";
        if (dailyHackDiagDetails) {
          dailyHackDiagDetails.open = false;
          dailyHackDiagDetails.style.display = "none";
        }
        if (dailyHackDiagActions) dailyHackDiagActions.style.display = "none";
        return;
      }
      dailyHackLogEl.textContent = entries.slice(-100).map(formatDailyHackDiagEntry).join("\n");
      dailyHackLogEl.style.display = "";
      if (dailyHackDiagDetails) dailyHackDiagDetails.style.display = "";
      if (dailyHackDiagActions) dailyHackDiagActions.style.display = "flex";
    });
  }
  function initAutoDailyHack() {
    Cor3CenterStore.get("autoDailyHackEnabled", (data) => {
      if(typeof data?.autoDailyHackEnabled!=="boolean") {
        if(centerFullPreferenceReady)return;
        autoDailyHackToggle.indeterminate=true;autoDailyHackToggle.disabled=true;
        if(dailyHackStatus)setPopupMessage(dailyHackStatus, "popup.notRead", {}, "未读取");
        return;
      }
      autoDailyHackToggle.checked = !!data.autoDailyHackEnabled;
      autoDailyHackToggle.indeterminate=false;
      autoDailyHackToggle.disabled=!!state.isHelper||!centerFullPreferenceReady;
      updateDailyHackStatusLabel(autoDailyHackToggle.checked);
      Cor3CenterStore.get("dailyHackNextCheckAt", (local) => {
        renderDailyHackSchedule(local.dailyHackNextCheckAt);
      });
    });
    renderDailyHackDiagnostics();
    autoDailyHackToggle.addEventListener("change", async () => {
      const enabled = autoDailyHackToggle.checked;
      await Cor3CenterStore.set({ autoDailyHackEnabled: enabled });
      updateDailyHackStatusLabel(enabled);
      if (!enabled) renderDailyHackSchedule(0);
      else if (!(Number(dailyHackScheduleValue) > Date.now())) renderDailyHackSchedule("checking");
      // The bound game page observes the saved preference.
      setTimeout(renderDailyHackDiagnostics, 500);
    });
    if (copyDailyHackDiagBtn) {
      copyDailyHackDiagBtn.addEventListener("click", async () => {
        if (!dailyHackLogEl) return;
        try {
          await navigator.clipboard.writeText(dailyHackLogEl.textContent || "");
          setPopupMessage(copyDailyHackDiagBtn, "popup.copied", {}, "✅ Copied");
          setTimeout(() => {
            setPopupMessage(copyDailyHackDiagBtn, "popup.copyLog", {}, "📋 Copy log");
          }, 1500);
        } catch (e) {
          setPopupMessage(copyDailyHackDiagBtn, "popup.copyFailed", {}, "❌ Copy failed");
          setTimeout(() => {
            setPopupMessage(copyDailyHackDiagBtn, "popup.copyLog", {}, "📋 Copy log");
          }, 1500);
        }
      });
    }
    if (clearDailyHackDiagBtn) {
      clearDailyHackDiagBtn.addEventListener("click", async () => {
        await Cor3CenterStore.remove(["dailyHackDiagnostics", "dailyHackLog", "dailyHackLogUpdatedAt"]);
        renderDailyHackDiagnostics();
      });
    }
  }
  function initBackgroundToggle() {
    if (!disableBackgroundToggle) return;
    disableBackgroundToggle.addEventListener("change", async () => {
      const isEnabled = disableBackgroundToggle.checked;
      Cor3CenterStore.set({ disableBackground: isEnabled });
      updateBackgroundStatus();
      try {
        const tab = await getCor3Tab();
        if (tab) await Cor3CenterUi.send(tab.id, { action: isEnabled ? "disableBackground" : "enableBackground" });
      } catch (e) {
        cor3LogError("popup.js", e, { action: "toggleBackground" });
      }
    });
  }
  function initNetworkFogToggle() {
    if (!disableNetworkFogToggle) return;
    disableNetworkFogToggle.addEventListener("change", async () => {
      const isEnabled = disableNetworkFogToggle.checked;
      Cor3CenterStore.set({ disableNetworkFog: isEnabled });
      updateNetworkFogStatus();
      try {
        const tab = await getCor3Tab();
        if (tab) await Cor3CenterUi.send(tab.id, { action: isEnabled ? "disableNetworkFog" : "enableNetworkFog" });
      } catch (e) {
        cor3LogError("popup.js", e, { action: "toggleNetworkFog" });
      }
    });
  }
  function initMoveNotificationsToggle() {
    if (!moveNotificationsToggle) return;
    moveNotificationsToggle.addEventListener("change", async () => {
      const isEnabled = moveNotificationsToggle.checked;
      Cor3CenterStore.set({ moveNotificationsLeft: isEnabled });
      updateMoveNotificationsStatus();
      try {
        const tab = await getCor3Tab();
        if (tab) await Cor3CenterUi.send(tab.id, { action: isEnabled ? "moveNotificationsLeft" : "moveNotificationsRight" });
      } catch (e) {
        cor3LogError("popup.js", e, { action: "toggleNotificationPosition" });
      }
    });
  }
  let marketPreferenceRevision=0;
  async function syncMarketPreference(){
    if(!autoUpdateMarketsToggle)return;
    const revision=++marketPreferenceRevision;
    try{
      const values=await Cor3CenterStore.get('autoUpdateMarkets');
      if(revision!==marketPreferenceRevision)return;
      if(typeof values.autoUpdateMarkets!=='boolean')throw Error();
      autoUpdateMarketsToggle.checked=values.autoUpdateMarkets;
      autoUpdateMarketsToggle.indeterminate=false;
      autoUpdateMarketsToggle.disabled=!!state.isHelper||!centerFullPreferenceReady;
      updateAutoUpdateMarketsStatus();
    }catch{
      if(revision===marketPreferenceRevision)showCenterPreferenceUnknown(autoUpdateMarketsToggle,autoUpdateMarketsStatus);
    }
  }
  function initAutoUpdateMarketsToggle() {
    if (!autoUpdateMarketsToggle) return;
    autoUpdateMarketsToggle.addEventListener("change", async () => {
      const enabled=autoUpdateMarketsToggle.checked;
      ++marketPreferenceRevision;
      autoUpdateMarketsToggle.disabled=true;
      try{await Cor3CenterStore.set({autoUpdateMarkets:enabled});}
      catch{setPopupMessage(autoUpdateMarketsStatus,'popup.toolsRetry');}
      await syncMarketPreference();
    });
  }
  function autoChatStatusLabel(entry) {
    if (entry.status === "manual") return popupMessage("popup.manual", undefined, "manual");
    if (entry.status === "endpoint-switch") {
      const label = entry.already ? popupMessage("popup.endpointAlready", undefined, "endpoint already") : popupMessage("popup.endpointSwitched", undefined, "endpoint switched");
      return label + (entry.serverName ? " (" + entry.serverName + ")" : "");
    }
    if (entry.status === "endpoint-failed") {
      return popupMessage("popup.endpointFailed", undefined, "endpoint failed") + (entry.serverName ? " (" + entry.serverName + ")" : "") + (entry.reason ? " \u2014 " + entry.reason : "");
    }
    return popupMessage("popup.auto2", undefined, "auto");
  }
  function renderAutoChatLog(logs) {
    if (!autoChatLogEl) return;
    const entries = Array.isArray(logs) ? logs.slice(-50) : [];
    if (entries.length === 0) {
      setPopupMessage(autoChatLogEl, "popup.noAutoChatActivityYet", undefined, "No auto chat activity yet.");
      return;
    }
    autoChatLogEl.textContent = entries.map((entry) => {
      const time = entry.timestamp ? String(entry.timestamp).slice(11, 19) : "--:--:--";
      const status = autoChatStatusLabel(entry);
      return "[" + time + "] " + (entry.npc || "NPC") + " \xB7 " + status + (entry.summary ? " \u2014 " + entry.summary : "");
    }).join("\n");
  }
  function initAutoChat() {
    if (!autoChatToggle) return;
    Cor3CenterStore.get("autoChatEnabled", (data) => {
      const enabled = !!data.autoChatEnabled;
      autoChatToggle.checked = enabled;
      statusLabel(autoChatStatus, enabled);
    });
    autoChatToggle.addEventListener("change", async () => {
      const enabled = autoChatToggle.checked;
      await Cor3CenterStore.set({ autoChatEnabled: enabled });
      statusLabel(autoChatStatus, enabled);
    });
    Cor3CenterStore.get("autoChatLogs", (data) => renderAutoChatLog(data.autoChatLogs));
  }
  function initAutoCleanupFailedJobsToggle() {
    if (!autoCleanupFailedJobsToggle) return;
    Cor3CenterStore.get("autoCleanupFailedJobsEnabled", (data) => {
      const enabled = !!data.autoCleanupFailedJobsEnabled;
      autoCleanupFailedJobsToggle.checked = enabled;
      statusLabel(autoCleanupFailedJobsStatus, enabled);
    });
    autoCleanupFailedJobsToggle.addEventListener("change", async () => {
      const enabled = autoCleanupFailedJobsToggle.checked;
      await Cor3CenterStore.set({ autoCleanupFailedJobsEnabled: enabled });
      statusLabel(autoCleanupFailedJobsStatus, enabled);
      if (enabled) {
        Cor3CenterUi.command({ action: "runAutoCleanupFailedJobs" }).catch(() => {
        });
      }
    });
  }
  function renderStoredSearchLog(value) {
    if (!secretFinderLogEl) return;
    if (typeof value !== "string" || !value) {
      secretFinderLogEl.textContent = "";
      secretFinderLogEl.style.display = "none";
      return;
    }
    const text = globalThis.Cor3RunLog?.plainLog(value) || "";
    secretFinderLogEl.textContent = text;
    secretFinderLogEl.style.whiteSpace = "pre-wrap";
    secretFinderLogEl.style.display = text ? "" : "none";
  }
  function initSecretFinder() {
    Cor3CenterStore.get("secretFinderEnabled", (data) => {
      secretFinderToggle.checked = !!data.secretFinderEnabled;
      updateSecretFinderStatusLabel(secretFinderToggle.checked);
    });
    Cor3CenterStore.get("secretFinderLog", (data) => {
      if (data.secretFinderLog && secretFinderLogEl && secretFinderToggle.checked) {
        renderStoredSearchLog(data.secretFinderLog);
      }
    });
    secretFinderToggle.addEventListener("change", async () => {
      const enabled = secretFinderToggle.checked;
      await Cor3CenterStore.set({ secretFinderEnabled: enabled });
      updateSecretFinderStatusLabel(enabled);
      if (enabled) {
        if (secretFinderLogEl) {
          secretFinderLogEl.replaceChildren(_h("span", { style: "color:var(--accent-cyan);" , "data-i18n-key": "popup.startingSearch"}, popupMessage("popup.startingSearch", undefined, "Starting search...")));
          secretFinderLogEl.style.display = "";
        }
        try {
          const tab = await getCor3Tab();
          if (tab) {
            await Cor3CenterUi.send(tab.id, { action: "startIpSearch" });
          } else {
            if (secretFinderLogEl) secretFinderLogEl.replaceChildren(_h("span", { style: "color:var(--accent-red);" , "data-i18n-key": "popup.noCor3GgTabFound2"}, popupMessage("popup.noCor3GgTabFound2", undefined, "No cor3.gg tab found")));
            secretFinderToggle.checked = false;
            await Cor3CenterStore.set({ secretFinderEnabled: false });
            updateSecretFinderStatusLabel(false);
          }
        } catch (e) {
          if (secretFinderLogEl) secretFinderLogEl.replaceChildren(_h("span", { style: "color:var(--accent-red);" }, "Error: " + e.message));
          secretFinderToggle.checked = false;
          await Cor3CenterStore.set({ secretFinderEnabled: false });
          updateSecretFinderStatusLabel(false);
        }
      }
    });
  }
  function initTogglesShowMore() {
    if (togglesShowMoreBtn && togglesBody) {
      const update = () => {
        const expanded = togglesBody.style.display !== "none";
        togglesShowMoreBtn.setAttribute("aria-expanded", String(expanded));
        setPopupMessage(togglesShowMoreBtn, expanded ? "popup.hideToggles" : "popup.showToggles",
          undefined, expanded ? "Collapse" : "Settings");
      };
      togglesShowMoreBtn.addEventListener("click", () => {
        togglesBody.style.display = togglesBody.style.display === "none" ? "" : "none";
        globalThis.Cor3RelayMotion?.disclose(togglesBody,togglesBody.style.display!=="none");
        update();
      });
      update();
    }
  }
  function initSettingsLoad() {
    Cor3CenterStore.get(["disableBackground", "disableNetworkFog", "moveNotificationsLeft", "autoUpdateMarkets"], (result) => {
      if (disableBackgroundToggle) {
        disableBackgroundToggle.checked = result.disableBackground || false;
        updateBackgroundStatus();
      }
      if (disableNetworkFogToggle) {
        disableNetworkFogToggle.checked = result.disableNetworkFog || false;
        updateNetworkFogStatus();
      }
      if (moveNotificationsToggle) {
        moveNotificationsToggle.checked = result.moveNotificationsLeft || false;
        updateMoveNotificationsStatus();
      }
      if (autoUpdateMarketsToggle) {
        if(typeof result.autoUpdateMarkets==='boolean') {
          autoUpdateMarketsToggle.checked=result.autoUpdateMarkets;
          autoUpdateMarketsToggle.indeterminate=false;
          updateAutoUpdateMarketsStatus();
        } else {
          autoUpdateMarketsToggle.indeterminate=true;autoUpdateMarketsToggle.disabled=true;
          if(autoUpdateMarketsStatus)setPopupMessage(autoUpdateMarketsStatus, "popup.notRead", {}, "未读取");
        }
      }
    });
  }
  function initToggleStorageListeners() {
    let dailyRevision = 0;
    Cor3CenterStore.onChanged.addListener((changes, area) => {
      if(area==='local'&&changes.autoUpdateMarkets)void syncMarketPreference();
      if (area === "local" && (changes.dailyHackDiagnostics || changes.dailyHackLog)) {
        renderDailyHackDiagnostics();
      }
      if (area === "local" && changes.autoDailyHackEnabled) {
        const revision = ++dailyRevision;
        Cor3CenterStore.get(["autoDailyHackEnabled", "dailyHackNextCheckAt"], data => {
          if (revision !== dailyRevision) return;
          if (typeof data.autoDailyHackEnabled !== "boolean") {
            showCenterPreferenceUnknown(autoDailyHackToggle, dailyHackStatus);
            renderDailyHackSchedule(0);
            return;
          }
          autoDailyHackToggle.checked = data.autoDailyHackEnabled;
          autoDailyHackToggle.indeterminate = false;
          updateDailyHackStatusLabel(data.autoDailyHackEnabled);
          renderDailyHackSchedule(data.dailyHackNextCheckAt);
        });
      }
      if (area === "local" && changes.dailyHackNextCheckAt) {
        renderDailyHackSchedule(changes.dailyHackNextCheckAt.newValue);
      }

      if (area === "local" && changes.iceWallSolverStatus) {
        renderSolverStatus(iceWallSolverStatusLine, changes.iceWallSolverStatus.newValue);
      }

      if (area === "local" && changes.simpleDecryptSolverStatus) {
        renderSolverStatus(simpleDecryptSolverStatusLine, changes.simpleDecryptSolverStatus.newValue);
      }
      if (area === "local" && changes.secretFinderLog) {
        renderStoredSearchLog(changes.secretFinderLog.newValue);
      }
      if (area === "local" && changes.secretFinderEnabled) {
        secretFinderToggle.checked = !!changes.secretFinderEnabled.newValue;
        updateSecretFinderStatusLabel(secretFinderToggle.checked);
      }
      if (area === "local" && changes.autoChatEnabled && autoChatToggle) {
        autoChatToggle.checked = !!changes.autoChatEnabled.newValue;
        statusLabel(autoChatStatus, autoChatToggle.checked);
      }
      if (area === "local" && changes.autoCleanupFailedJobsEnabled && autoCleanupFailedJobsToggle) {
        autoCleanupFailedJobsToggle.checked = !!changes.autoCleanupFailedJobsEnabled.newValue;
        statusLabel(autoCleanupFailedJobsStatus, autoCleanupFailedJobsToggle.checked);
      }
      if (area === "local" && changes.autoChatLogs) {
        renderAutoChatLog(changes.autoChatLogs.newValue);
      }
    });
  }
  initAutoDecrypt();
  initAutoIceWall();
  initAutoSimpleDecrypt();
  initAutoDailyHack();
  initSettingsLoad();
  initBackgroundToggle();
  initNetworkFogToggle();
  initMoveNotificationsToggle();
  initAutoUpdateMarketsToggle();
  initSecretFinder();
  initAutoChat();
  initAutoCleanupFailedJobsToggle();
  initTogglesShowMore();
  initToggleStorageListeners();

  // src/popup/info-panels.js
  var marketsPanelToggle = document.getElementById("marketsPanelToggle");
  var marketsPanelStatus = document.getElementById("marketsPanelStatus");
  var marketsPanelSection = document.getElementById("marketsPanelSection");
  function applyPanelVisibility(toggleEl, statusEl2, section, key) {
    const enabled = toggleEl.checked;
    if (statusEl2) {
      statusEl2.textContent = enabled ? popupMessage("popup.on", undefined, "On") : popupMessage("popup.off", undefined, "Off");
      statusEl2.style.color = enabled ? "var(--accent-green)" : "var(--text-dim)";
    }
    if (section) {
      section.style.display = enabled ? "" : "none";
      const card = section.closest(".popout-card");
      if (card) card.style.display = enabled ? "" : "none";
    }
    Cor3CenterStore.set({ [key]: enabled });
  }
  Cor3CenterStore.get("marketsPanelEnabled", (data) => {
    if (marketsPanelToggle) marketsPanelToggle.checked = data.marketsPanelEnabled !== false;
    if (marketsPanelToggle && marketsPanelStatus && marketsPanelSection) {
      applyPanelVisibility(marketsPanelToggle, marketsPanelStatus, marketsPanelSection, "marketsPanelEnabled");
    }
  });
  if (marketsPanelToggle && marketsPanelStatus && marketsPanelSection) {
    marketsPanelToggle.addEventListener("change", () => applyPanelVisibility(marketsPanelToggle, marketsPanelStatus, marketsPanelSection, "marketsPanelEnabled"));
  }

  // src/popup/inventory.js
  var inventoryContainer = document.getElementById("inventoryContainer");
  var inventorySectionToggle = document.getElementById("inventorySectionToggle");
  var inventorySectionBody = document.getElementById("inventorySectionBody");
  var spaceInfo = document.getElementById("spaceInfo");
  var refreshInventoryBtn = document.getElementById("refreshInventoryBtn");
  var specialistTimerInfo = document.getElementById("specialistTimerInfo");
  let specialistReadRevision = 0;
  let specialistClock = null;
  inventorySectionToggle.addEventListener("click", () => {
    inventorySectionToggle.classList.toggle("open");
    const open = inventorySectionBody.classList.toggle("open");
    globalThis.Cor3RelayMotion?.disclose(inventorySectionBody, inventorySectionBody.classList.contains("open"));
    if (open && !document.hidden) specialistClock?.(Date.now());
  });
  refreshInventoryBtn.addEventListener("click", () => requestAndLoadInventory());
  async function requestAndLoadInventory() {
    const inventoryRead=refreshInventoryOnly();
    try {
      const tab=await getCor3Tab();
      if(tab)await Cor3CenterUi.send(tab.id,{action:'requestSpecialists'});
    }catch{}
    await inventoryRead;
    observeCenterRead(loadSpecialistTimers());
  }
  async function loadInventory() {
    const { stashData } = await Cor3CenterStore.get("stashData");
    renderInventory(stashData);
  }
  function renderRentalActions(saved) {
    const root=document.getElementById('rentalTools');
    if(!root)return;
    const notice=document.getElementById('rentalNotice'),renew=document.getElementById('renewStorage');
    const {offers,renewal}=globalThis.Cor3StashRental.catalog(saved.specialistsData);
    const box=document.getElementById('rentalOffers'),pending=saved.stashRentalIntentV1;
    const report=key=>{notice.hidden=!key;if(key)setPopupMessage(notice,key);};
    const waiting=pending?.status==='waiting';
    report(waiting?'popup.rentalWaiting':pending?.updated>Date.now()-600000?(pending.status==='confirmed'?'popup.rentalConfirmed':'popup.rentalReview'):null);
    renew.checked=saved.autoStashRenewEnabled===true;
    renew.disabled=false;
    renew.onchange=async()=>{
      renew.disabled=true;
      try{await Cor3CenterStore.set({autoStashRenewEnabled:renew.checked});}
      catch{renew.checked=saved.autoStashRenewEnabled===true;report('popup.toolsRetry');}
      finally{renew.disabled=false;}
    };
    function attach(button,plan){
      if(!button||!plan)return;
      button.disabled=waiting;
      let until=0;
      const label=()=>setPopupMessage(button,plan.prior?'popup.extendRental':'popup.rentalBuy',plan.prior?{price:plan.credits}:{price:plan.credits,slots:plan.bonusSlots});
      label();
      button.onclick=async()=>{
        if(button.disabled)return;
        if(Date.now()>=until){
          until=Date.now()+8000;
          setPopupMessage(button,'popup.rentalConfirm',{price:plan.credits});
          setTimeout(()=>{if(button.isConnected&&!button.disabled&&Date.now()>=until)label();},8100);
          return;
        }
        until=0;
        button.disabled=true;
        report('popup.rentalCheck');
        try{
          const tab=await getCor3Tab();
          if(!tab||!button.isConnected)throw Error();
          const result=await Cor3CenterUi.send(tab.id,{action:'purchaseSpecialist',plan});
          if(!result?.queued)throw Error();
          setTimeout(()=>observeCenterRead(loadSpecialistTimers()),11000);
        }catch{
          report('popup.rentalReview');
          label();button.disabled=false;
        }
      };
    }
    box.replaceChildren();
    for(const offer of offers){
      const btn=document.createElement('button');
      btn.type='button';
      box.append(btn);attach(btn,offer);
    }
    attach(document.getElementById('stashExtendBtn'),renewal);
  }
  function clearSpecialistCard() {
    specialistClock = null;
    specialistTimerInfo.style.display = "none";
    if (specialistTimerInfo.firstChild) specialistTimerInfo.replaceChildren();
  }
  async function loadSpecialistTimers() {
    const revision = ++specialistReadRevision;
    try {
      const saved = await Cor3CenterStore.get(["specialistsData","autoStashRenewEnabled","stashRentalIntentV1"]);
      const {specialistsData}=saved;
      if (revision !== specialistReadRevision) return;
      await renderSpecialistTimers(specialistsData, revision);
      if(revision===specialistReadRevision&&globalThis.Cor3StashRental)renderRentalActions(saved);
    } catch (e) {
      if (revision === specialistReadRevision) clearSpecialistCard();
    }
  }
  async function renderSpecialistTimers(data, revision) {
    clearSpecialistCard();
    if (!Array.isArray(data?.specialists)) return;
    const catalog=globalThis.Cor3StashRental?.catalog(data);
    let activeTemp = catalog?.current?.item || null;
    if(!catalog){
    for (const specialist of data.specialists) {
      if (!Array.isArray(specialist?.temporary)) continue;
      for (const temp of specialist.temporary) {
        if (temp?.owned && temp.expiresAt) {
          activeTemp = temp;
          break;
        }
      }
      if (activeTemp) break;
    }
    }
    if (!activeTemp || !activeTemp.expiresAt) return;
    const expiresAt = catalog?.current?.until ?? new Date(activeTemp.expiresAt).getTime();
    const gracePeriodEndAt = catalog?.current ? catalog.current.grace || null : activeTemp.gracePeriodEndAt ? new Date(activeTemp.gracePeriodEndAt).getTime() : null;
    if (!Number.isFinite(expiresAt)) return;
    const bonusSlots = activeTemp.bonusSlots ?? "?";
    const isInGrace = catalog?.current ? expiresAt<=Date.now()&&gracePeriodEndAt>Date.now() : activeTemp.status === "IN_GRACE";
    let extendPriceId = null;
    let extendCredits = null;
    const prices = Array.isArray(activeTemp.prices) ? activeTemp.prices.filter(Boolean) : [];
    if (prices.length > 0) {
      var creditsOnly = prices.find(function(p) {
        return !p.items || p.items.length === 0;
      });
      var priceEntry = creditsOnly || prices[0];
      extendPriceId = priceEntry.id;
      extendCredits = priceEntry.credits;
    }
    if(catalog){
      extendPriceId=catalog.renewal?.priceId;
      extendCredits=catalog.renewal?.credits;
    }
    var itemsToLose = 0;
    if (isInGrace) {
      try {
        var result = await Cor3CenterStore.get("stashData");
        var stash = result.stashData;
        if (stash) {
          var capacity = stash.maxCapacity || 0;
          var used = stash.currentUsage ?? (Array.isArray(stash.items) ? stash.items.length : 0);
          var overflow = used - capacity;
          if (overflow > 0) itemsToLose = overflow;
        }
      } catch (e) {
      }
    }
    if (revision !== specialistReadRevision) return;
    const renderExtendLabel = (button) => {
      const price = extendCredits ?? "?";
      setPopupMessage(button, "popup.extendRental", { price }, `Extend (💰${price.toLocaleString(popupLocaleTag())})`);
    };
    function formatCountdown(ms) {
      if (!Number.isFinite(ms)) return "--";
      if (ms <= 0) return popupMessage("popup.expired", {}, "Expired");
      const days = Math.floor(ms / 864e5);
      const hours = Math.floor(ms % 864e5 / 36e5);
      const minutes = Math.floor(ms % 36e5 / 6e4);
      const seconds = Math.floor(ms % 6e4 / 1e3);
      return days > 0
        ? popupMessage("popup.rentalClockWithDays", { days, hours, minutes, seconds }, `${days}d ${hours}h ${minutes}m ${seconds}s`)
        : popupMessage("popup.rentalClock", { hours, minutes, seconds }, `${hours}h ${minutes}m ${seconds}s`);
    }
    const rentalBadge = _h("span", { className: "rented-tag" + (isInGrace ? " grace" : "") });
    setPopupMessage(rentalBadge, "popup.rentedStashSlots", { count: bonusSlots }, `Rented slots: ${bonusSlots}`);
    var detailsEl = _h(
      "div",
      { className: "item-details" },
      _h("div", { className: "item-name", style: "margin-bottom: 6px;" , "data-i18n-key": "popup.stashExpansionService"}, popupMessage("popup.stashExpansionService", undefined, "Stash Expansion Service")),
      _h("div", { className: "item-badges" }, rentalBadge)
    );
    const expiry = _h("span", { className: "specialist-timer" });
    const grace = _h("span", { className: isInGrace ? "grace-value" : "specialist-grace" });
    if (isInGrace) {
      var graceBox = _h(
        "div",
        { className: "stash-grace-box" },
        _h("div", { className: "stash-grace-header" , "data-i18n-key": "popup.theRentHasEnded"}, popupMessage("popup.theRentHasEnded", undefined, "THE RENT HAS ENDED")),
        _h(
          "div",
          { className: "stash-grace-body" },
          _h("div", { className: "stash-grace-row" }, _h("span", { "data-i18n-key": "popup.itemsToLose" }, popupMessage("popup.itemsToLose", undefined, "Items to lose")), _h("span", { className: "grace-value" }, String(itemsToLose))),
          _h("div", { className: "stash-grace-row" }, _h("span", { "data-i18n-key": "popup.expiredSlots" }, popupMessage("popup.expiredSlots", undefined, "Expired slots")), _h("span", { className: "grace-value" }, String(bonusSlots))),
          _h("div", { className: "stash-grace-row" }, _h("span", { "data-i18n-key": "popup.leftTime" }, popupMessage("popup.leftTime", undefined, "Left time")), grace)
        )
      );
      detailsEl.appendChild(graceBox);
      if (extendPriceId) {
        const extendButton = _h("button", { className: "stash-extend-btn", id: "stashExtendBtn" });
        renderExtendLabel(extendButton);
        detailsEl.appendChild(_h(
          "div",
          { style: "display:flex;justify-content:flex-end;margin-top:4px;" },
          extendButton
        ));
      }
    } else {
      detailsEl.appendChild(_h("div", { className: "specialist-timer-row" },
        _h("span", { "data-i18n-key": "popup.expiresIn" }, popupMessage("popup.expiresIn", undefined, "Expires in:")), " ", expiry));
      if (gracePeriodEndAt !== null) {
        detailsEl.appendChild(_h("div", { className: "specialist-timer-row" },
          _h("span", { "data-i18n-key": "popup.gracePeriodEnds" }, popupMessage("popup.gracePeriodEnds", undefined, "Grace period ends:")), " ", grace));
      }
    }
    specialistTimerInfo.replaceChildren(_h(
      "div",
      { className: "item-card tier-quest" },
      _h("img", { src: "https://cdn.cor3.gg/corie/characters/avatars/veran_avatar.png", alt: popupMessage("popup.specialist", undefined, "Specialist"), loading: "lazy" , "data-i18n-alt-key": "popup.specialist"}),
      detailsEl
    ));
    specialistTimerInfo.style.display = "";
    specialistClock = now => {
      if (!isInGrace) setClockText(expiry, formatCountdown(expiresAt - now));
      if (isInGrace || gracePeriodEndAt !== null) {
        setClockText(grace, gracePeriodEndAt === null ? "--" : formatCountdown(gracePeriodEndAt - now));
      }
      if (expiresAt <= now && (!Number.isFinite(gracePeriodEndAt) || gracePeriodEndAt <= now)) specialistClock = null;
    };
    specialistClock(Date.now());
  }
  function stockQuery(){return (document.getElementById('invStockSearch')?.value||'').trim().toLocaleLowerCase();}
  function stockKeywords(item){return [item.name,item.shortName,item.tier].filter(Boolean).join(' ').toLocaleLowerCase();}
  function filterStock(){
    const query=stockQuery();
    let count=0;
    for(const row of inventoryContainer.querySelectorAll('.item-card')){
      row.hidden=!!query&&!row.dataset.stockKeywords.includes(query);
      if(!row.hidden)count++;
    }
    const empty=document.getElementById('invSearchEmpty');
    if(empty)empty.hidden=!query||count>0;
  }
  document.getElementById('invStockSearch')?.addEventListener('input',()=>{filterStock();updateInventoryBatchSell();});
  function renderInventory(data) {
    _clearEl(inventoryContainer);
    const emptyResult=document.getElementById('invSearchEmpty');
    if(emptyResult)emptyResult.hidden=true;
    spaceInfo.textContent=data&&Array.isArray(data.items)?String(data.currentUsage??data.items.length)+' / '+(data.maxCapacity||'?'):'—';
    const oldTotal=document.getElementById('totalValue');
    if(oldTotal)oldTotal.textContent='';
    if (!data || !data.items || data.items.length === 0) {
      inventoryContainer.replaceChildren(_noData(["popup.noItemsFound", "No items found."], ["popup.makeSureYouHaveTheCor3GgTab", "Make sure you have the cor3.gg tab open."]));
      spaceInfo.textContent = "-- / --";
      return;
    }
    const used = data.currentUsage ?? data.items.length;
    const max = data.maxCapacity || "?";
    spaceInfo.textContent = `${used} / ${max}`;
    const groups = /* @__PURE__ */ new Map();
    for (const item of data.items) {
      const key = item.itemConfigId || (item.name || "") + "|" + (item.tier || "") + "|" + (item.canCraft ? "1" : "0");
      let g = groups.get(key);
      if (!g) {
        g = { first: item, count: 0, totalQty: 0, totalValue: 0 };
        groups.set(key, g);
      }
      g.count++;
      g.totalQty += item.quantity || 1;
      if (item.canSell && item.sellPrice) g.totalValue += item.sellPrice * (item.quantity || 1);
    }
    let totalSellValue = 0;
    for (const g of groups.values()) totalSellValue += g.totalValue;
    const totalValueEl = document.getElementById("totalValue");
    if (totalValueEl) totalValueEl.textContent = totalSellValue > 0 ? `(\u{1F4B0} ${totalSellValue.toLocaleString(popupLocaleTag())})` : "";
    const RARITY_ORDER = { quest: 0, legendary: 1, epic: 2, superrare: 3, rare: 4, common: 5 };
    const sortedGroups = [...groups.values()].sort((a, b) => {
      const ia = a.first, ib = b.first;
      const ra = RARITY_ORDER[(ia.tier || "common").toLowerCase()] ?? 6;
      const rb = RARITY_ORDER[(ib.tier || "common").toLowerCase()] ?? 6;
      if (ra !== rb) return ra - rb;
      const na = String(ia.name || ia.shortName || "");
      const nb = String(ib.name || ib.shortName || "");
      const byName = na.localeCompare(nb, void 0, { sensitivity: "base" });
      if (byName !== 0) return byName;
      const pa = ia.canSell && ia.sellPrice ? ia.sellPrice : 0;
      const pb = ib.canSell && ib.sellPrice ? ib.sellPrice : 0;
      return pb - pa;
    });
    var invItemMap = [];
    for (const g of sortedGroups) {
      const item = g.first;
      const card = document.createElement("div");
      card.dataset.stockKeywords=stockKeywords(item);
      const tierClass = "tier-" + (item.tier || "common").toLowerCase();
      card.className = "item-card " + tierClass;
      const tierTagClass = "tier-tag tier-tag-" + (item.tier || "common").toLowerCase();
      const badgesEl = _h("div", { className: "item-badges" }, _h("span", { className: tierTagClass }, item.tier || popupMessage("popup.common", undefined, "COMMON")));
      if (item.canCraft) badgesEl.appendChild(_h("span", { className: "badge badge-craft" , "data-i18n-key": "popup.craft"}, popupMessage("popup.craft", undefined, "CRAFT")));
      if (item.canUse) badgesEl.appendChild(_h("span", { className: "badge badge-use" , "data-i18n-key": "popup.use"}, popupMessage("popup.use", undefined, "USE")));
      if (g.totalQty > 1) badgesEl.appendChild(_h("span", { className: "badge badge-qty" }, "x" + g.totalQty));
      const invIdx = invItemMap.length;
      invItemMap.push(item);
      const infoBtn = _h("button", { className: "market-item-info-btn inv-info-btn", dataset: { invIdx: String(invIdx) }, style: "width: 10%;padding-left: 4px;" });
      setPopupAttribute(infoBtn,'aria-label','popup.details',{},'Details');
      _setTrustedMarkup(infoBtn, '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><g clip-path="url(#mi2)"><path d="M3.759 1.2H12.243c.703 0 1.3.246 1.81.75.502.503.748 1.095.748 1.797v8.495c0 .71-.246 1.305-.748 1.807-.51.505-1.107.751-1.81.751H3.76c-.71 0-1.306-.246-1.809-.749-.502-.502-.749-1.097-.749-1.808V3.747c0-.703.246-1.295.75-1.798.502-.503 1.098-.75 1.808-.75z" stroke="currentColor" stroke-width="0.8"></path><path d="M6.994 3.837h2.002v1.992H6.994V3.837zM6.994 7.124h2.002v5.049H6.994V7.124z" fill="currentColor"></path></g><defs><clipPath id="mi2"><rect width="16" height="16" fill="currentColor"></rect></clipPath></defs></svg>');
      const detailsEl = _h(
        "div",
        { className: "item-details" },
        _h(
          "div",
          { style: "display: flex; justify-content: space-between; align-items: center;" },
          _h("div", { className: "item-name" }, item.name),
          infoBtn
        ),
        badgesEl
      );
      if (item.canSell && item.sellPrice) {
        detailsEl.appendChild(_h(
          "div",
          { className: "item-action-row" },
          _h("div", { className: "item-price" }, "\u{1F4B0} " + item.sellPrice.toLocaleString(popupLocaleTag())),
          _h("button", { className: "sell-btn", dataset: { itemId: item.id, itemName: item.name }, title: "1 × " + item.name , "data-i18n-key": "popup.sell2"}, popupMessage("popup.sell2", undefined, "💰 Sell"))
        ));
      }
      const imageUrl = _gameImageUrl(item.imageUrl);
      if (imageUrl) card.appendChild(_h("img", { src: imageUrl, alt: item.name, loading: "lazy", referrerpolicy: "no-referrer" }));
      card.appendChild(detailsEl);
      inventoryContainer.appendChild(card);
    }
    filterStock();
    inventoryContainer.querySelectorAll(".sell-btn").forEach((btn) => {
      let confirmTimeout = null;
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const itemId = btn.dataset.itemId;
        if(_sorting||_invBatchSelling)return;
        if (!btn.classList.contains("sell-confirm")) {
          btn.classList.add("sell-confirm");
          setPopupMessage(btn, "popup.confirm", {}, "✓ Confirm");
          confirmTimeout = setTimeout(() => {
            btn.classList.remove("sell-confirm");
            setPopupMessage(btn, "popup.sell2", {}, "💰 Sell");
          }, 3e3);
          return;
        }
        if (confirmTimeout) clearTimeout(confirmTimeout);
        btn.classList.remove("sell-confirm");
        btn.disabled = true;
        btn.textContent = "\u23F3";
        try {
          const tab = await getCor3Tab();
          saleNotice(null);
          if(!tab||!btn.isConnected||_sorting||_invBatchSelling)throw Error('STASH_CHANGED');
          const receipt=await Cor3CenterUi.send(tab.id,{action:'sellItem',itemId,quantity:1});
          if(!receipt?.success)throw Error('SALE_UNCONFIRMED');
          // A dispatch acknowledgement does not establish an inventory delta.
          setTimeout(()=>{
            if(!btn.isConnected)return;
            saleNotice('popup.saleUnknown');
            observeCenterRead(refreshInventoryOnly());
          },5000);
        } catch (err) {
          saleNotice('popup.saleUnknown');
          btn.disabled=false;
          setPopupMessage(btn,'popup.sell2',{},'Sell');
          cor3LogError("popup.js", err, { action: "sellItem" });
        }
      });
    });
    inventoryContainer.querySelectorAll(".inv-info-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.invIdx, 10);
        if (!isNaN(idx) && invItemMap[idx]) showInventoryInfoPopup(invItemMap[idx]);
      });
    });
  }
  function showInventoryInfoPopup(item) {
    const popup = document.getElementById("inventoryInfoPopup");
    const overlay = document.getElementById("inventoryInfoOverlay");
    if (!popup || !overlay) return;
    const INFO_SVG = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="color:currentColor"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/><path d="M12 17V12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="12" cy="8" r="0.75" fill="currentColor"/></svg>';
    let h = '<div class="info-title">' + INFO_SVG + " " + _escapeMarkupValue((item.name || "Unknown").toUpperCase()) + "</div>";
    h += '<div class="info-desc">';
    const imageUrl = _gameImageUrl(item.imageUrl);
    if (imageUrl) h += '<img src="' + _escapeMarkupValue(imageUrl) + '" alt="" referrerpolicy="no-referrer">';
    h += _itemDescription(item.description);
    h += "</div>";
    const tags = item.tags || [];
    if (tags.length > 0) {
      h += '<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:8px;border-top:1px solid rgba(96,108,124,0.5);padding-top:8px;">';
      for (const tag of tags) {
        h += '<span style="font-size:9px;padding:2px 8px;border-radius:10px;background:rgba(118,193,209,0.15);color:rgba(118,193,209,1);border:1px solid rgba(118,193,209,0.3);">' + _escapeMarkupValue(tag) + "</span>";
      }
      h += "</div>";
    }
    h += '<div class="info-specs">';
    if (item.tier) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.rarity\">Rarity</div><div class=\"info-spec-val\">" + _escapeMarkupValue(item.tier) + "</div></div>";
    if (item.sellPrice) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.sellPrice\">Sell Price</div><div class=\"info-spec-val\">" + _escapeMarkupValue(item.sellPrice.toLocaleString(popupLocaleTag())) + "</div></div>";
    if (item.canCraft) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.craftable\">Craftable</div><div class=\"info-spec-val\" data-i18n-key=\"popup.yes\">Yes</div></div>";
    if (item.canUse) h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.usable\">Usable</div><div class=\"info-spec-val\" data-i18n-key=\"popup.yes\">Yes</div></div>";
    h += "</div>";
    _setTrustedMarkup(popup, h);
    popup.classList.add("open");
    overlay.classList.add("open");
    const close = () => {
      popup.classList.remove("open");
      overlay.classList.remove("open");
      overlay.removeEventListener("click", close);
    };
    overlay.addEventListener("click", close);
  }
  function initInventoryStorageListener() {
    Cor3CenterStore.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.stashData) {
        observeCenterRead(loadInventory());
        observeCenterRead(loadSpecialistTimers());
        refreshAllTimestamps();
      }
      if (changes.specialistsData || changes.autoStashRenewEnabled || changes.stashRentalIntentV1) {
        observeCenterRead(loadSpecialistTimers());
      }
    });
  }
  observeCenterRead(loadInventory());
  observeCenterRead(loadSpecialistTimers());
  initInventoryStorageListener();

  // src/popup/inventory-batch.js
  var invBatchRarity = document.getElementById("invBatchRarity");
  var invBatchTag = document.getElementById("invBatchTag");
  var invBatchCount = document.getElementById("invBatchCount");
  var invBatchSellBtn = document.getElementById("invBatchSellBtn");
  var _stashData = null;
  var _invBatchSelling = false;
  var _invBatchTimer = null;
  var _invBatchConfirmTimer = null;
  function inventoryBatchMatches() {
    if (!_stashData || !Array.isArray(_stashData.items)) return [];
    const rarity = invBatchRarity ? invBatchRarity.value : "COMMON";
    const tag = invBatchTag ? invBatchTag.value : "NONE";
    const wantCraft = tag === "CRAFT";
    const query=stockQuery();
    return _stashData.items.filter(
      (it) => (!query||stockKeywords(it).includes(query)) && it.canSell && it.sellPrice && it.sellPrice > 0 && (it.tier || "").toUpperCase() === rarity && !!it.canCraft === wantCraft
    );
  }
  function saleSnapshot(items){
    return JSON.stringify(items.map(item=>[item.id,item.quantity||1,item.sellPrice]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
  }
  async function checkSaleStock(tab,selection){
    const before=Date.now();
    const result=await Cor3CenterUi.send(tab.id,{action:'requestStash'});
    if(result?.success===false)return false;
    for(let i=0;i<16&&_invBatchSelling;i++){
      await new Promise(resolve=>setTimeout(resolve,350));
      const {stashData,stashDataUpdatedAt}=await Cor3CenterStore.get(['stashData','stashDataUpdatedAt']);
      if(!Array.isArray(stashData?.items)||!Number.isFinite(stashDataUpdatedAt)||stashDataUpdatedAt<before)continue;
      _stashData=stashData;
      return !_sorting&&_invBatchSelling&&selection===saleSnapshot(inventoryBatchMatches());
    }
    return false;
  }
  function saleNotice(key){
    const note=document.getElementById('invSaleNotice');
    if(!note)return;
    note.hidden=!key;
    if(key)setPopupMessage(note,key,{},'Check stock before selling.');
  }
  function updateInventoryBatchSell() {
    if (!invBatchCount || !invBatchSellBtn) return;
    const matches = inventoryBatchMatches();
    const count = matches.length;
    if (count === 0) setPopupMessage(invBatchCount, "popup.noMatches", {}, "no matches");
    else {
      const credits = matches.reduce((total, item) => total + item.sellPrice * (item.quantity || 1), 0);
      setPopupMessage(invBatchCount, "popup.inventoryMatchCount", { count, credits }, `${count} item(s) · 💰 ${credits.toLocaleString(popupLocaleTag())}`);
    }
    if (!_invBatchSelling) {
      invBatchSellBtn.disabled = _sorting||count === 0;
      invBatchSellBtn.style.opacity = count === 0 ? "0.4" : "";
      setPopupMessage(invBatchSellBtn, "popup.sell", {}, "Sell");
      invBatchSellBtn.style.borderColor = "var(--accent-green)";
      invBatchSellBtn.style.color = "var(--accent-green)";
      invBatchSellBtn.classList.remove("inv-sell-confirm");
    }
  }
  function finishInventoryBatch() {
    if (!_invBatchSelling) return;
    _invBatchSelling = false;
    if (_invBatchTimer) {
      clearTimeout(_invBatchTimer);
      _invBatchTimer = null;
    }
    updateInventoryBatchSell();
  }
  async function loadBatchStash() {
    const { stashData } = await Cor3CenterStore.get("stashData");
    _stashData = stashData || null;
    updateInventoryBatchSell();
  }
  if (invBatchRarity) invBatchRarity.addEventListener("change", updateInventoryBatchSell);
  if (invBatchTag) invBatchTag.addEventListener("change", updateInventoryBatchSell);
  if (invBatchSellBtn) {
    invBatchSellBtn.addEventListener("click", async () => {
      const matches = inventoryBatchMatches();
      if (matches.length === 0 || _invBatchSelling || _sorting) return;
      saleNotice(null);
      const selection=saleSnapshot(matches);
      if (!invBatchSellBtn.classList.contains("inv-sell-confirm")||invBatchSellBtn.dataset.selection!==selection) {
        invBatchSellBtn.dataset.selection=selection;
        invBatchSellBtn.classList.add("inv-sell-confirm");
        setPopupMessage(invBatchSellBtn, "popup.confirmSellCount", { count: matches.length }, `Confirm sell ${matches.length}?`);
        invBatchSellBtn.style.borderColor = "var(--accent-orange)";
        invBatchSellBtn.style.color = "var(--accent-orange)";
        if (_invBatchConfirmTimer) clearTimeout(_invBatchConfirmTimer);
        _invBatchConfirmTimer = setTimeout(() => updateInventoryBatchSell(), 4e3);
        return;
      }
      if (_invBatchConfirmTimer) clearTimeout(_invBatchConfirmTimer);
      _invBatchSelling = true;
      invBatchSellBtn.classList.remove("inv-sell-confirm");
      invBatchSellBtn.disabled = true;
      setPopupMessage(invBatchSellBtn, "popup.sellingCount", { count: matches.length }, `Selling ${matches.length}…`);
      invBatchSellBtn.style.opacity = "";
      _invBatchTimer = setTimeout(finishInventoryBatch, Math.max(60000,matches.length*1000+15000));
      try {
        const tab = await getCor3Tab();
        if (!tab) {
          finishInventoryBatch();
          return;
        }
        if(!await checkSaleStock(tab,selection)){
          saleNotice('popup.saleChanged');
          finishInventoryBatch();
          return;
        }
        const result=await Cor3CenterUi.send(tab.id, {
          action: "batchSellItems",
          items: matches.map((m) => ({ itemId: m.id, quantity: m.quantity || 1 }))
        });
        if(!result?.success||result.count!==matches.length)saleNotice('popup.saleUnknown');
        await Cor3CenterUi.send(tab.id, { action: "requestStash" });
        setTimeout(finishInventoryBatch, 1200);
      } catch (err) {
        saleNotice('popup.saleUnknown');
        console.log("[COR3 Helper] Batch sell error:", err);
        finishInventoryBatch();
      }
    });
  }
  Cor3CenterStore.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.stashData) {
      _stashData = changes.stashData.newValue || null;
      updateInventoryBatchSell();
    }
  });
  observeCenterRead(loadBatchStash());

  // src/popup/inventory-sort.js
  var officialBtn = document.getElementById("invSortOfficialBtn");
  var smartBtn = document.getElementById("invSortSmartBtn");
  var compactBtn = document.getElementById("invSortCompactBtn");
  var statusEl = document.getElementById("invSortStatus");
  var hintEl = document.getElementById("invSortHint");
  var noticeEl = document.getElementById("invSortNotice");
  var _sorting = false;
  var _confirmMode = null;
  var _confirmTimer = null;
  function setButtonsEnabled(enabled) {
    [officialBtn, smartBtn, compactBtn].forEach((btn) => {
      if (!btn) return;
      btn.disabled = !enabled;
      btn.style.opacity = enabled ? "" : "0.45";
    });
  }
  function resetConfirm() {
    if (_confirmTimer) {
      clearTimeout(_confirmTimer);
      _confirmTimer = null;
    }
    _confirmMode = null;
    [officialBtn, smartBtn, compactBtn].forEach((btn) => {
      if (!btn) return;
      btn.classList.remove("inv-sort-confirm");
      if (btn === officialBtn) setPopupMessage(btn, "popup.officialSort", {}, "Game sort");
      else if (btn === smartBtn) setPopupMessage(btn, "popup.smartSort", {}, "Smart Sort");
      else setPopupMessage(btn, "popup.compactSort", {}, "Compact Sort");
    });
  }
  function showNotice(text) {
    if (!noticeEl) return;
    if (text) {
      noticeEl.textContent = text;
      noticeEl.style.display = "";
    } else {
      noticeEl.textContent = "";
      noticeEl.style.display = "none";
    }
  }
  function render(progress, sorting, notice) {
    _sorting = !!sorting;
    if(invBatchSellBtn&&!_invBatchSelling)invBatchSellBtn.disabled=_sorting||!inventoryBatchMatches().length;
    inventoryContainer?.querySelectorAll('.sell-btn').forEach(button=>{button.disabled=_sorting;});
    setButtonsEnabled(!_sorting);
    if (hintEl) hintEl.style.display = _sorting ? "" : "none";
    if (statusEl) {
      if (progress?.mode==='official') {
        const key=_sorting?'sorting':progress.phase==='done'?'stockSorted':'sortUnknown';
        setPopupMessage(statusEl,'popup.'+key,{},key==='sorting'?'Sorting…':key==='stockSorted'?'Sorted':'Check warehouse');
        statusEl.style.display='';
        statusEl.style.color=progress.error?'var(--accent-orange)':'var(--accent-cyan)';
      } else if (progress && progress.text) {
        statusEl.textContent = progress.text;
        statusEl.style.display = "";
        statusEl.style.color = progress.error ? "var(--accent-red)" : progress.phase === "done" ? "var(--accent-green)" : "var(--accent-cyan)";
      } else if (_sorting) {
        setPopupMessage(statusEl, "popup.sorting", {}, "Sorting…");
        statusEl.style.display = "";
        statusEl.style.color = "var(--accent-cyan)";
      } else {
        statusEl.textContent = "";
        statusEl.style.display = "none";
      }
    }
    showNotice(notice || null);
    if (!_sorting) resetConfirm();
  }
  async function startSort(mode) {
    if (_sorting) return;
    if(_invBatchSelling)return;
    const btn = mode === "official" ? officialBtn : mode === "smart" ? smartBtn : compactBtn;
    if (!btn) return;
    if (_confirmMode !== mode) {
      resetConfirm();
      _confirmMode = mode;
      btn.classList.add("inv-sort-confirm");
      setPopupMessage(btn, "popup.confirm2", {}, "Confirm?");
      if(mode==='official')setPopupMessage(btn,'popup.confirmOfficial',{},'Close table and sort?');
      _confirmTimer = setTimeout(resetConfirm, 4e3);
      return;
    }
    resetConfirm();
    _sorting = true;
    setButtonsEnabled(false);
    showNotice(null);
    if (statusEl) {
      setPopupMessage(statusEl, "popup.startingSort", {}, "Starting sort…");
      statusEl.style.display = "";
      statusEl.style.color = "var(--accent-cyan)";
    }
    if (hintEl) hintEl.style.display = "";
    try {
      const tab = await getCor3Tab();
      if (!tab) throw new Error("No cor3.gg tab found.");
      const res = await Cor3CenterUi.send(tab.id, { action: "sortStash", mode });
      if (!res || res.ok === false) {
        _sorting = false;
        setButtonsEnabled(true);
        if (statusEl) {
          statusEl.textContent = res && (res.reason || res.error) || popupMessage("popup.sortFailedNoResponseFromThePage", undefined, "Sort failed (no response from the page).");
          statusEl.style.color = "var(--accent-red)";
          statusEl.style.display = "";
        }
        if (hintEl) hintEl.style.display = "none";
        if (res && res.notice) showNotice(res.notice);
      } else if (res.notice) {
        showNotice(res.notice);
      }
    } catch (err) {
      _sorting = false;
      setButtonsEnabled(true);
      if (statusEl) {
        const reason = err?.message || String(err);
        setPopupMessage(statusEl, "popup.sortFailedReason", { reason }, `Sort failed: ${reason}`);
        statusEl.style.color = "var(--accent-red)";
        statusEl.style.display = "";
      }
      if (hintEl) hintEl.style.display = "none";
    }
  }
  officialBtn?.addEventListener('click',()=>startSort('official'));
  if (smartBtn) {
    smartBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      startSort("smart");
    });
  }
  if (compactBtn) {
    compactBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      startSort("compact");
    });
  }
  function loadState() {
    Cor3CenterStore.get(["stashSortProgress", "stashSorting", "stashSortNotice"], (data) => {
      render(data.stashSortProgress || null, !!data.stashSorting, data.stashSortNotice || null);
    });
  }
  Cor3CenterStore.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.stashSortProgress || changes.stashSorting || changes.stashSortNotice) {
      Cor3CenterStore.get(["stashSortProgress", "stashSorting", "stashSortNotice"], (data) => {
        render(data.stashSortProgress || null, !!data.stashSorting, data.stashSortNotice || null);
      });
    }
  });
  loadState();

  // src/popup/loadout.js
  var loadoutError = document.getElementById("loadoutError");
  var loadoutHwContainer = document.getElementById("loadoutHwContainer");
  var loadoutOverviewContainer = document.getElementById("loadoutOverviewContainer");
  var loadoutSwContainer = document.getElementById("loadoutSwContainer");
  var loadoutSwCount = document.getElementById("loadoutSwCount");
  var refreshLoadoutBtn = document.getElementById("refreshLoadoutBtn");
  var loadoutHwToggle = document.getElementById("loadoutHwToggle");
  var loadoutHwBody = document.getElementById("loadoutHwBody");
  var loadoutOverviewToggle = document.getElementById("loadoutOverviewToggle");
  var loadoutOverviewBody = document.getElementById("loadoutOverviewBody");
  var loadoutSwToggle = document.getElementById("loadoutSwToggle");
  var loadoutSwBody = document.getElementById("loadoutSwBody");
  var loadoutSwSort = document.getElementById("loadoutSwSort");
  var loadoutSwSearch = document.getElementById("loadoutSwSearch");
  var cachedLoadoutData = null;
  let loadoutDataRevision = 0, loadoutErrorRevision = 0, loadoutErrorTimer = null;
  loadoutHwToggle.addEventListener("click", () => {
    loadoutHwToggle.classList.toggle("open");
    loadoutHwBody.classList.toggle("open");
    globalThis.Cor3RelayMotion?.disclose(loadoutHwBody, loadoutHwBody.classList.contains("open"));
  });
  loadoutOverviewToggle.addEventListener("click", () => {
    loadoutOverviewToggle.classList.toggle("open");
    loadoutOverviewBody.classList.toggle("open");
    globalThis.Cor3RelayMotion?.disclose(loadoutOverviewBody, loadoutOverviewBody.classList.contains("open"));
  });
  loadoutSwToggle.addEventListener("click", () => {
    loadoutSwToggle.classList.toggle("open");
    loadoutSwBody.classList.toggle("open");
    globalThis.Cor3RelayMotion?.disclose(loadoutSwBody, loadoutSwBody.classList.contains("open"));
  });
  const LOADOUT_SPEC_MAP = {
    cpuFrequency: ["popup.cpuFrequency", "CPU frequency"],
    cpuCores: ["popup.cpuCores", "CPU cores"],
    cpuConsuming: ["popup.hardwarePowerConsumption", "Power consumption"],
    gpuPower: ["popup.gpuCompute", "GPU compute"],
    gpuMemory: ["popup.gpuMemory", "GPU memory"],
    gpuConsuming: ["popup.hardwarePowerConsumption", "Power consumption"],
    ramFrequency: ["popup.ramFrequency", "RAM frequency"],
    ramMemory: ["popup.ramCapacity", "RAM capacity"],
    psuPower: ["popup.psuPower", "PSU power"],
    psuProtection: ["popup.hardwareProtection", "Protection"],
    psuTotal: ["popup.psuTotal", "PSU total"],
  };
  var LOADOUT_UNIT_MAP = {
    cpu_frequency: "GHz",
    cpuFrequency: "GHz",
    cpu_cores: "Count",
    cpuCores: "Count",
    gpu_power: "PFLOPS",
    gpuPower: "PFLOPS",
    gpu_memory: "TB",
    gpuMemory: "TB",
    ram_frequency: "GHz",
    ramFrequency: "GHz",
    ram_memory: "TB",
    ramMemory: "TB",
    psu_power: "kW",
    psuPower: "kW",
    psu_total: "kW",
    cpuConsuming: "kW",
    gpuConsuming: "kW"
  };
  function loadoutSpecLabelMarkup(key) {
    const property = key.replace(/_([a-z])/g, (_, initial) => initial.toUpperCase());
    if (!Object.hasOwn(LOADOUT_SPEC_MAP, property)) return _escapeMarkupValue(key);
    const [id, label] = LOADOUT_SPEC_MAP[property];
    return `<span data-i18n-key="${id}">${label}</span>`;
  }
  function loadoutUnitLabel(key) {
    return LOADOUT_UNIT_MAP[key] || "";
  }
  var LOADOUT_INFO_SVG = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="color:currentColor"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/><path d="M12 17V12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="12" cy="8" r="0.75" fill="currentColor"/></svg>';
  var LOADOUT_INFO_SQUARE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none"><g clip-path="url(#li)"><path d="M3.759 1.2H12.243c.703 0 1.3.246 1.81.75.502.503.748 1.095.748 1.797v8.495c0 .71-.246 1.305-.748 1.807-.51.505-1.107.751-1.81.751H3.76c-.71 0-1.306-.246-1.809-.749-.502-.502-.749-1.097-.749-1.808V3.747c0-.703.246-1.295.75-1.798.502-.503 1.098-.75 1.808-.75z" stroke="currentColor" stroke-width="0.8"/><path d="M6.994 3.837h2.002v1.992H6.994V3.837zM6.994 7.124h2.002v5.049H6.994V7.124z" fill="currentColor"/></g><defs><clipPath id="li"><rect width="16" height="16" fill="currentColor"/></clipPath></defs></svg>';
  var LOADOUT_CHANGE_SVG = '<svg width="15" height="15" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg"><mask id="mc" maskUnits="userSpaceOnUse" x="0" y="0" width="15" height="15" style="mask-type:alpha"><rect width="15" height="15" fill="#D9D9D9"/></mask><g mask="url(#mc)"><path d="M4.375 13.125L1.25 10L4.375 6.875L5.26562 7.75L3.64062 9.375H13.125V10.625H3.64062L5.26562 12.25L4.375 13.125ZM10.625 8.125L9.73438 7.25L11.3594 5.625H1.875V4.375H11.3594L9.73438 2.75L10.625 1.875L13.75 5L10.625 8.125Z" fill="#76C1D1"/></g></svg>';
  var LOADOUT_INSTALL_SVG = '<svg width="15" height="15" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg"><mask id="mi" maskUnits="userSpaceOnUse" x="0" y="0" width="15" height="15" style="mask-type:alpha"><rect width="15" height="15" fill="#D9D9D9"/></mask><g mask="url(#mi)"><path d="M7.5 9.894L3.95 6.345l1.167-1.18L6.67 6.728V2.2h1.656v4.528l1.554-1.563 1.167 1.18L7.5 9.894zM3.855 12.8c-.461 0-.853-.16-1.174-.482A1.614 1.614 0 012.2 11.144V9.27h1.656v1.875h7.288V9.27H12.8v1.875c0 .461-.16.853-.482 1.174-.321.322-.713.482-1.174.482H3.855z" fill="#00CDAB"/></g></svg>';
  var LOADOUT_UNINSTALL_SVG = '<svg width="15" height="15" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg"><mask id="mu" maskUnits="userSpaceOnUse" x="0" y="0" width="15" height="15" style="mask-type:alpha"><rect width="15" height="15" fill="#D9D9D9"/></mask><g mask="url(#mu)"><path d="M4.277 13.425a1.614 1.614 0 01-1.174-.482 1.614 1.614 0 01-.482-1.174V3.847H1.793V2.191h3.628V1.363H9.56v.828h3.646v1.656h-.828v7.922c0 .461-.16.853-.482 1.174-.321.322-.713.482-1.174.482H4.277zm6.445-9.578H4.277v7.922h6.445V3.847zM5.466 10.616h1.453V4.991H5.466v5.625zm2.614 0h1.453V4.991H8.08v5.625z" fill="#FF5050"/></g></svg>';
  var HW_SPEC_DISPLAY = {
    cpuFrequency: ["Frequency", "GHz", "popup.hardwareFrequency"],
    cpuCores: ["Cores count", "", "popup.hardwareCoreCount"],
    cpuConsuming: ["Power consumption", "kW", "popup.hardwarePowerConsumption"],
    gpuPower: ["Power", "PFLOPS", "popup.power"],
    gpuMemory: ["Memory", "TB", "popup.hardwareMemory"],
    gpuConsuming: ["Power consumption", "kW", "popup.hardwarePowerConsumption"],
    ramFrequency: ["Frequency", "GHz", "popup.hardwareFrequency"],
    ramMemory: ["Memory", "TB", "popup.hardwareMemory"],
    psuPower: ["Power", "kW", "popup.power"],
    psuProtection: ["Protection", "%", "popup.hardwareProtection"]
  };
  function hwSpecRows(specs, vuln) {
    let h = "";
    Object.entries(specs).forEach(([k, v]) => {
      const d = HW_SPEC_DISPLAY[k];
      if (!Object.hasOwn(HW_SPEC_DISPLAY,k)) return;
      h += `<div class="loadout-hw-stat-row"><span><span data-i18n-key="${d[2]}">${d[0]}</span> ${d[1]}</span><span class="stat-val">${_escapeMarkupValue(v)}</span></div>`;
    });
    if (vuln !== void 0 && vuln !== null) {
      h += "<div class=\"loadout-hw-stat-row\"><span data-i18n-key=\"popup.vulnerability3\">Vulnerability %</span><span class=\"stat-val\">" + _escapeMarkupValue(vuln) + "</span></div>";
    }
    return h;
  }
  function hwSpecRowsSmall(specs, vuln, cls) {
    let h = "";
    Object.entries(specs).forEach(([k, v]) => {
      const d = HW_SPEC_DISPLAY[k];
      if (!Object.hasOwn(HW_SPEC_DISPLAY,k)) return;
      h += `<div class="${cls}"><span><span data-i18n-key="${d[2]}">${d[0]}</span> ${d[1]}</span><span class="stat-val">${_escapeMarkupValue(v)}</span></div>`;
    });
    if (vuln !== void 0 && vuln !== null) {
      h += '<div class="' + cls + "\"><span data-i18n-key=\"popup.vulnerability3\">Vulnerability %</span><span class=\"stat-val\">" + _escapeMarkupValue(vuln) + "</span></div>";
    }
    return h;
  }
  function showHwInfoPopup(item) {
    const popup = document.getElementById("hwInfoPopup");
    const overlay = document.getElementById("hwInfoOverlay");
    let h = '<div class="info-title">' + LOADOUT_INFO_SVG + " " + _escapeMarkupValue((item.name || "").toUpperCase()) + "</div>";
    h += '<div class="info-desc">';
    const matchedSubstr = item.name ? Object.keys(zoomList).find((substring) => item.name.includes(substring)) : "";
    let zoomHWImg = "";
    if (matchedSubstr) {
      zoomHWImg = `style="transform:scale(${zoomList[matchedSubstr]});object-fit:contain;"`;
    }
    const imageUrl = _gameImageUrl(item.image);
    if (imageUrl) h += `<div style="overflow:clip;"><img ${zoomHWImg} src="${_escapeMarkupValue(imageUrl)}" alt="" referrerpolicy="no-referrer"></div>`;
    h += _itemDescription(item.description);
    h += "</div>";
    h += '<div class="info-specs">';
    const specs = item.specs || {};
    Object.entries(specs).forEach(([k, v]) => {
      const d = HW_SPEC_DISPLAY[k];
      if (!Object.hasOwn(HW_SPEC_DISPLAY,k)) return;
      h += `<div class="info-spec-item"><div class="info-spec-label" data-i18n-key="${d[2]}">${d[0]}</div><div class="info-spec-val">${_escapeMarkupValue(v)} ${d[1]}</div></div>`;
    });
    if (item.itemVulnerability !== void 0) {
      h += "<div class=\"info-spec-item\"><div class=\"info-spec-label\" data-i18n-key=\"popup.vulnerability\">Vulnerability</div><div class=\"info-spec-val\">" + _escapeMarkupValue(item.itemVulnerability) + " %</div></div>";
    }
    h += "</div>";
    _setTrustedMarkup(popup, h);
    popup.classList.add("open");
    overlay.classList.add("open");
    const close = () => {
      popup.classList.remove("open");
      overlay.classList.remove("open");
      overlay.removeEventListener("click", close);
    };
    overlay.addEventListener("click", close);
  }
  function renderLoadoutHardware(data) {
    if (!data || !data.equippedHardware) {
      loadoutHwContainer.replaceChildren(_noData(["popup.noHardwareData", "No hardware data"]));
      return;
    }
    // A background refresh can arrive while the user is filtering replacements.
    // Carry only view state, and only for the same equipped part.
    const expanded = new Map();
    for (const list of loadoutHwContainer.querySelectorAll(".loadout-hw-replace-list.open")) {
      const input = list.querySelector(".loadout-hw-replace-search");
      if (!input || !list.dataset.part) continue;
      expanded.set(list.dataset.cat, {part: list.dataset.part, value: input.value,
        selection: input === document.activeElement ? [input.selectionStart, input.selectionEnd, input.selectionDirection] : null});
    }
    const hw = data.equippedHardware;
    const avail = data.ownedHardware || [];
    const cats = ["cpu", "gpu", "ram", "psu"];
    let html = "";
    cats.forEach((cat) => {
      const item = hw[cat];
      if (!item) return;
      const replacements = avail.filter((a) => a.category && a.category.toLowerCase() === cat && a.id !== item.id);
      html += '<div class="loadout-hw-card">';
      html += '<div class="loadout-hw-left">';
      html += '<div class="loadout-hw-header">';
      html += '<div class="loadout-hw-cat">' + _escapeMarkupValue((item.category || cat.toUpperCase())) + "</div>";
      html += '<div class="loadout-hw-name">' + _escapeMarkupValue((item.name || "Unknown")) + "</div>";
      html += "</div>";
      html += '<div class="loadout-hw-stats">' + hwSpecRows(item.specs || {}, item.itemVulnerability) + "</div>";
      html += "</div>";
      html += '<div class="loadout-hw-right">';
      html += '<button type="button" aria-expanded="false" class="loadout-hw-change-btn" data-cat="' + cat + '">' + LOADOUT_CHANGE_SVG + '<span data-i18n-key="popup.changeHardware">Change</span></button>';
      html += '<button type="button" class="loadout-hw-info-btn" data-hw-cat="' + cat + '">' + LOADOUT_INFO_SVG + '<span data-i18n-key="popup.view">View</span></button>';
      html += "</div>";
      html += "</div>";
      html += '<div class="loadout-hw-replace-list" data-cat="' + cat + '" data-part="' + _escapeMarkupValue(item.id ?? "") + '">';
      html += '<input type="text" class="loadout-hw-replace-search" placeholder="Search..." data-i18n-placeholder-key="popup.search2" data-cat="' + cat + '">';
      html += '<div class="replace-items-wrap" data-cat="' + cat + '">';
      replacements.forEach((r) => {
        html += '<div class="loadout-hw-replace-item" data-search-name="' + _escapeMarkupValue((r.name || "").toLowerCase()) + '">';
        html += '<div class="replace-left">';
        html += '<div class="replace-header">';
        html += '<div class="replace-cat">' + _escapeMarkupValue((r.category || cat.toUpperCase())) + "</div>";
        html += '<div class="replace-name">' + _escapeMarkupValue((r.name || "")) + "</div>";
        html += "</div>";
        html += '<div class="replace-stats">' + hwSpecRowsSmall(r.specs || {}, r.itemVulnerability, "replace-stat-row") + "</div>";
        html += "</div>";
        html += '<div class="replace-right">';
        html += '<button type="button" class="replace-btn" data-id="' + _escapeMarkupValue(r.id) + '">' + LOADOUT_CHANGE_SVG + '<span data-i18n-key="popup.equipHardware">Equip</span></button>';
        html += '<button class="replace-info-btn" data-hw-id="' + _escapeMarkupValue(r.id) + '">' + LOADOUT_INFO_SVG + '<span data-i18n-key="popup.view">View</span></button>';
        html += "</div>";
        html += "</div>";
      });
      html += "</div>";
      html += "</div>";
    });
    if (html) {
      _setTrustedMarkup(loadoutHwContainer, html);
    } else {
      loadoutHwContainer.replaceChildren(_noData(["popup.noHardwareEquipped", "No hardware equipped"]));
    }
    loadoutHwContainer.querySelectorAll(".loadout-hw-change-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const cat = btn.dataset.cat;
        const list = loadoutHwContainer.querySelector('.loadout-hw-replace-list[data-cat="' + cat + '"]');
        if (list) btn.setAttribute("aria-expanded",String(list.classList.toggle("open")));
        if (list) globalThis.Cor3RelayMotion?.disclose(list,list.classList.contains("open"));
      });
    });
    loadoutHwContainer.querySelectorAll(".loadout-hw-replace-search").forEach((input) => {
      const cat = input.dataset.cat;
      const filter = () => {
        const val = input.value.toLowerCase().trim();
        const wrap = loadoutHwContainer.querySelector('.replace-items-wrap[data-cat="' + cat + '"]');
        if (!wrap) return;
        wrap.querySelectorAll(".loadout-hw-replace-item").forEach((item) => {
          item.style.display = !val || item.dataset.searchName.includes(val) ? "" : "none";
        });
      };
      input.addEventListener("input", filter);
      const saved = expanded.get(cat);
      const list = input.closest(".loadout-hw-replace-list");
      if (!saved || saved.part !== list.dataset.part) return;
      list.classList.add("open");
      loadoutHwContainer.querySelector('.loadout-hw-change-btn[data-cat="' + cat + '"]').setAttribute("aria-expanded", "true");
      input.value = saved.value;
      if (saved.value) filter();
      if (saved.selection) {
        input.focus({preventScroll: true});
        input.setSelectionRange(...saved.selection);
      }
    });
    loadoutHwContainer.querySelectorAll(".replace-btn").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        clearLoadoutError();
        const moduleConfigId = btn.dataset.id;
        btn.disabled = true;
        btn.textContent = "...";
        try {
          const tab = await getCor3Tab();
          if (tab) await Cor3CenterUi.send(tab.id, { action: "equipHardware", moduleConfigId });
        } catch (err) {
          showLoadoutError("Equip failed: " + err.message);
        }
      });
    });
    loadoutHwContainer.querySelectorAll(".loadout-hw-info-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const cat = btn.dataset.hwCat;
        const item = hw[cat];
        if (item) showHwInfoPopup(item);
      });
    });
    loadoutHwContainer.querySelectorAll(".replace-info-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = btn.dataset.hwId;
        const item = avail.find((a) => a.id === id);
        if (item) showHwInfoPopup(item);
      });
    });
  }
  function renderLoadoutOverview(data) {
    if (!data || !data.resources) {
      loadoutOverviewContainer.replaceChildren(_noData(["popup.noResourceData", "No resource data"]));
      return;
    }
    const res = data.resources;
    const supply = res.supply || {};
    const demand = res.demand || {};
    const TOTAL_CELLS = 20;
    const UNIT_LABELS = { cpu_frequency: "GHZ", cpu_cores: "COUNT", gpu_power: "PFLOPS", gpu_memory: "TB", ram_frequency: "GHZ", ram_memory: "TB", psu_power: "KW" };
    let html = '<div class="loadout-res-stats">';
    html += "<div class=\"loadout-res-header\"><div class=\"loadout-res-header-cell\" data-i18n-key=\"popup.type\">Type</div><div class=\"loadout-res-header-cell\" data-i18n-key=\"popup.usageAvailable\">Usage / Available</div></div>";
    const keys = ["cpu_frequency", "cpu_cores", "gpu_power", "gpu_memory", "ram_frequency", "ram_memory", "psu_power"];
    keys.forEach((key) => {
      const s = supply[key];
      const d = demand[key] || demand[key === "psu_power" ? "psu_total" : key] || 0;
      if (!Number.isFinite(s) || !Number.isFinite(d)) return;
      const ratio = s > 0 ? Math.min(d / s, 1) : 0;
      let colorFill = "";
      if (ratio > 0.95) {
        colorFill = "red";
      } else if (ratio > 0.75) {
        colorFill = "yellow";
      } else {
        colorFill = "blue";
      }
      const filledCount = Math.round(ratio * TOTAL_CELLS);
      const unit = UNIT_LABELS[key] || "";
      html += '<div class="loadout-res-row">';
      html += '<div class="loadout-res-name">' + loadoutSpecLabelMarkup(key) + "</div>";
      html += '<div class="loadout-res-bar-wrap">';
      html += '<div class="loadout-res-bar-edge ' + colorFill + '"></div>';
      html += '<div class="loadout-res-bar-cells">';
      for (let i = 0; i < TOTAL_CELLS; i++) {
        html += '<div class="loadout-res-bar-cell ' + (i < filledCount ? "filled-" : "empty-") + colorFill + '"></div>';
      }
      html += "</div>";
      html += '<div class="loadout-res-bar-edge ' + colorFill + '"></div>';
      html += "</div>";
      const dFmt = Number.isInteger(d) ? d : parseFloat(d.toFixed(2));
      const sFmt = Number.isInteger(s) ? s : parseFloat(s.toFixed(2));
      html += '<div class="loadout-res-vals"><span class="res-highlight">' + dFmt + " / " + sFmt + "</span> " + unit + "</div>";
      html += "</div>";
    });
    html += "</div>";
    _setTrustedMarkup(loadoutOverviewContainer, html);
  }
  function loadoutToolSvg(type) {
    const t2 = (type || "").toUpperCase();
    if (t2 === "DECRYPT") return '<svg class="loadout-sw-tool-icon" width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M14.28 6.929c-.018.67.407 1.005 1.276 1.005h5.455L14.28 1.2V6.93zM4.428 1.2c-.96 0-1.439.475-1.439 1.425v18.75c0 .95.48 1.425 1.44 1.425h15.158c.95 0 1.425-.475 1.425-1.425V9.712h-5.456c-.94 0-1.633-.212-2.076-.638-.679-.47-1.004-1.204-.977-2.2V1.2H4.428zm3.88 10.169l1.046 1.059-2.579 2.593 2.592 2.593-1.058 1.06-3.637-3.653 3.637-3.652zm3.678 0h1.52l-1.466 7.304h-1.52l1.466-7.304zm2.66 1.059l1.072-1.06 3.637 3.653-3.664 3.652-1.045-1.059 2.606-2.579-2.606-2.607z" fill="#F1F4F5"/></svg>';
    if (t2 === "HACK") return '<svg class="loadout-sw-tool-icon" width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M11.259 11.23H6.067v6.844c0 .811.285 1.496.855 2.055.569.574 1.257.861 2.063.861h2.275V11.23zm6.674 0h-5.192v9.76h2.275c.811 0 1.499-.287 2.063-.861.57-.56.854-1.244.854-2.055V11.23zm1.965 3.203h-.862v1.594h.862c.866 0 1.3.436 1.3 1.307v3.936H22.8v-3.936c0-1.934-.967-2.9-2.902-2.9zm2.759-2h-3.598v1.217h3.598V12.44zm-1.466-5.955c0 .866-.431 1.3-1.293 1.3h-1.323v1.601h1.323c1.925 0 2.887-.967 2.887-2.9V2.73h-1.595v3.755zM4.964 14.433H4.102c-1.935 0-2.902.967-2.902 2.9v3.937h1.602v-3.936c0-.871.434-1.307 1.3-1.307h.862v-1.594zm-.023-1.994v-1.217H1.344v1.217h3.597zM5.425 9.386V7.784H4.102c-.862 0-1.293-.433-1.293-1.3V2.731H1.215v3.754c0 1.934.963 2.901 2.887 2.901h1.323zM6.725 6.334v3.143h10.55V6.334c0-.403-.063-.813-.189-1.232a3.063 3.063 0 00-.574-1.08c-.509-.509-1.129-.763-1.86-.763H9.347c-.73 0-1.35.254-1.859.763a3.063 3.063 0 00-.574 1.08c-.126.42-.189.83-.189 1.232z" fill="white"/></svg>';
    if (t2 === "SEARCH") return '<svg class="loadout-sw-tool-icon" width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M17.171 3.934C15.348 2.111 13.144 1.2 10.56 1.2 7.979 1.2 5.775 2.111 3.948 3.934 2.125 5.761 1.214 7.967 1.214 10.552c-.001 2.58.91 4.782 2.734 6.605 1.827 1.827 4.231 2.74 6.812 2.74 1.759 0 3.342-.422 4.749-1.267.278-.167.549-.351.812-.552l1.765 1.765-.001-.005 2.962 2.962 1.939-1.977-2.962-2.956.054-.06-.06.06-1.743-1.738c1.224-1.607 1.836-3.466 1.836-5.578 0-2.584-.914-4.69-2.74-6.517zm.574 6.617c0 1.983-.702 3.674-2.106 5.074-1.4 1.404-3.094 2.106-5.08 2.106-1.982 0-3.675-.702-5.079-2.106-1.4-1.4-2.101-3.091-2.101-5.074 0-1.986.7-3.681 2.101-5.085C6.884 4.066 8.577 3.366 10.56 3.366c1.986 0 3.679.7 5.079 2.1 1.404 1.405 2.106 3.1 2.106 5.085z" fill="white"/></svg>';
    return '<svg class="loadout-sw-tool-icon" width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="white" stroke-width="1.5"/><path d="M12 8v4l2 2" stroke="white" stroke-width="1.5" stroke-linecap="round"/></svg>';
  }
  function getSwToolGroup(sw) {
    const specs = loadoutSoftwareSpecs(sw);
    const order = { hack: 0, decrypt: 1, search: 2, view: 3, load: 4 };
    let best = 99;
    specs.forEach((s) => {
      const t2 = (s.type || "").toLowerCase();
      if (order[t2] !== void 0 && order[t2] < best) best = order[t2];
    });
    return best;
  }
  function swMatchesFilter(sw, filterVal) {
    if (filterVal === "all") return true;
    const specs = loadoutSoftwareSpecs(sw);
    return specs.some((s) => (s.type || "").toLowerCase() === filterVal);
  }
  function loadoutSoftwareSpecs(sw) {
    const specs = Array.isArray(sw.specs) ? sw.specs : [sw.specs];
    return specs.filter(spec => spec && typeof spec.type === "string");
  }
  function renderLoadoutSoftware(data) {
    if (!data) {
      loadoutSwContainer.replaceChildren(_noData(["popup.noSoftwareData", "No software data"]));
      return;
    }
    const expanded = new Set(Array.from(loadoutSwContainer.querySelectorAll(".loadout-sw-details.open"),
      node => node.dataset.detailsId).filter(Boolean));
    const equipped = data.equippedSoftware || [];
    const available = data.ownedSoftware || [];
    const softwarePower = data.resources && data.resources.softwarePower || [];
    const equippedIds = new Set(equipped.map((s) => s.id));
    const all = [];
    equipped.forEach((s) => all.push({ ...s, installed: true }));
    available.filter((s) => !equippedIds.has(s.id)).forEach((s) => all.push({ ...s, installed: false }));
    const filterVal = loadoutSwSort.value;
    const searchVal = (loadoutSwSearch.value || "").toLowerCase().trim();
    let filtered = all.filter((s) => swMatchesFilter(s, filterVal));
    if (searchVal) filtered = filtered.filter((s) => (s.name || "").toLowerCase().includes(searchVal) || (s.manufacturer || "").toLowerCase().includes(searchVal));
    const installedItems = filtered.filter((s) => s.installed).sort((a, b) => getSwToolGroup(a) - getSwToolGroup(b));
    const uninstalledItems = filtered.filter((s) => !s.installed).sort((a, b) => getSwToolGroup(a) - getSwToolGroup(b));
    const sorted = [...installedItems, ...uninstalledItems];
    const installedCount = equipped.length;
    const totalCount = all.length;
    loadoutSwCount.textContent = "(" + installedCount + "/" + totalCount + ")";
    if (sorted.length === 0) {
      loadoutSwContainer.replaceChildren(_noData(["popup.noProgramsFound", "No programs found"]));
      return;
    }
    let html = "";
    sorted.forEach((sw) => {
      const pwInfo = softwarePower.find((p) => p.moduleId === sw.id);
      const specs = loadoutSoftwareSpecs(sw);
      const consuming = sw.consuming || {};
      html += '<div class="loadout-sw-card' + (sw.installed ? " installed" : "") + '">';
      html += '<div class="loadout-sw-header">';
      html += '<div class="loadout-sw-row">';
      html += '<div style="overflow:hidden;border-radius:4px;width:40px;height:40px;">';
      const imageUrl = _gameImageUrl(sw.image);
      if (imageUrl) {
        const matchedSubstring = Object.keys(zoomList).find(substring => (sw.name || "").includes(substring));
        const zoom = matchedSubstring ? ` style="transform:scale(${zoomList[matchedSubstring]});"` : "";
        html += `<img class="loadout-sw-img"${zoom} src="${_escapeMarkupValue(imageUrl)}" alt="" referrerpolicy="no-referrer">`;
      }
      html += "</div>";
      html += '<div class="loadout-sw-name">' + _escapeMarkupValue((sw.name || "Unknown")) + "</div>";
      html += "</div>";
      if (sw.installed) {
        html += '<button class="loadout-sw-install-btn uninstall" data-id="' + _escapeMarkupValue(sw.id) + '" data-action="uninstall">' + LOADOUT_UNINSTALL_SVG + "UNINSTALL</button>";
      } else {
        html += '<button class="loadout-sw-install-btn install" data-id="' + _escapeMarkupValue(sw.id) + '" data-action="install">' + LOADOUT_INSTALL_SVG + "INSTALL</button>";
      }
      html += "</div>";
      const funcLines = specs.map((spec) => {
        const typeLabel = (spec.type || "").toUpperCase();
        let line = "<div>";
        line += "<span class=\"func-label\" data-i18n-key=\"popup.func\">FUNC:</span>";
        line += '<span class="func-tags">' + _escapeMarkupValue(typeLabel);
        if (spec.power) line += " " + _escapeMarkupValue(spec.power[0]) + "/" + _escapeMarkupValue(spec.power[1]);
        line += "</span>";
        line += "</div>";
        return line;
      });
      html += '<div class="loadout-sw-func">';
      html += '<div class="func-left">' + funcLines.join(" ") + "</div>";
      html += '<button class="loadout-sw-info-btn" data-sw-id="' + _escapeMarkupValue(sw.id) + '">' + LOADOUT_INFO_SVG + ' <span data-i18n-key="popup.view">View</span></button>';
      html += "</div>";
      html += '<div class="loadout-sw-details" data-details-id="' + _escapeMarkupValue(sw.id) + '">';
      html += "<div class=\"loadout-sw-details-header\" data-i18n-key=\"popup.basicRequired\">Basic Required</div>";
      const consumeKeys = ["cpu_frequency", "cpu_cores", "gpu_power", "gpu_memory", "ram_frequency", "ram_memory"];
      const noAllocKeys = /* @__PURE__ */ new Set(["cpu_frequency", "ram_frequency"]);
      const supply = data.resources && data.resources.supply || {};
      let hasConsume = false;
      if (sw.installed) {
        const rowList = [];
        let minPct = 100;
        let minPctIndex = 0;
        let counter = 0;
        consumeKeys.forEach((ck) => {
          const vals = consuming[ck];
          if (!Array.isArray(vals) || vals.length < 2 || !vals.every(Number.isFinite)) return;
          hasConsume = true;
          const unit = loadoutUnitLabel(ck);
          let allocV, minV, maxV;
          if (noAllocKeys.has(ck)) {
            allocV = null;
            minV = vals[0];
            maxV = vals[1];
          } else {
            allocV = vals[0];
            minV = vals.length >= 2 ? vals[1] : vals[0];
            maxV = vals.length >= 3 ? vals[2] : vals[vals.length - 1];
          }
          let otherBaseDemand = 0;
          equipped.forEach((otherSw) => {
            if (otherSw.id === sw.id) return;
            const otherVals = otherSw.consuming && otherSw.consuming[ck];
            if (!otherVals || !Array.isArray(otherVals)) return;
            otherBaseDemand += otherVals.length === 3 ? otherVals[0] : 0;
          });
          const availableV = (supply[ck] || 0) - otherBaseDemand;
          let pct;
          if (maxV > minV) {
            pct = Math.max(0, Math.min((availableV - minV) / (maxV - minV), 1)) * 100;
          } else {
            pct = availableV >= minV ? 100 : 0;
          }
          if (pct < minPct) {
            minPct = pct;
            minPctIndex = counter;
          }
          rowList.push({
            "label": loadoutSpecLabelMarkup(ck),
            "supplyV": supply[ck] || 0,
            "allocV": allocV,
            "unit": unit,
            "minV": minV,
            "maxV": maxV,
            "pct": pct
          });
          counter++;
        });
        counter = 0;
        let color = "blue";
        rowList.forEach((obj) => {
          html += '<div class="loadout-sw-stat-row">';
          html += '<span class="stat-name">' + obj["label"];
          if (obj["allocV"] !== null) {
            html += ' <span class="stat-alloc">(' + obj["allocV"].toFixed(2) + " " + obj["unit"] + ")</span>";
          } else if (obj["unit"]) {
            html += ' <span class="stat-alloc">(' + obj["unit"] + ")</span>";
          }
          html += "</span>";
          html += '<span class="stat-val">' + obj["minV"].toFixed(2) + "/" + obj["maxV"].toFixed(2) + "</span>";
          html += "</div>";
          if (counter === minPctIndex && obj["pct"] !== 100) {
            color = "yellow";
          } else {
            color = "blue";
          }
          html += '<div class="loadout-sw-stat-bar"><div class="stat-bar-fill-' + color + '" style="width:' + obj["pct"].toFixed(1) + '%"></div></div>';
          counter++;
        });
        if (!hasConsume) html += "<div style=\"font-size:9px;color:rgba(107,120,136,1);\" data-i18n-key=\"popup.noConsumptionData\">No consumption data</div>";
      } else {
        consumeKeys.forEach((ck) => {
          const vals = consuming[ck];
          if (!Array.isArray(vals) || vals.length < 2 || !vals.every(Number.isFinite)) return;
          hasConsume = true;
          const unit = loadoutUnitLabel(ck);
          let minV, maxV;
          if (noAllocKeys.has(ck)) {
            minV = vals[0];
            maxV = vals[1];
          } else {
            minV = vals.length >= 2 ? vals[1] : vals[0];
            maxV = vals.length >= 3 ? vals[2] : vals[vals.length - 1];
          }
          html += '<div class="loadout-sw-stat-row">';
          html += '<span class="stat-name">' + loadoutSpecLabelMarkup(ck);
          if (unit) html += ' <span class="stat-alloc">(' + unit + ")</span>";
          html += "</span>";
          html += '<span class="stat-val">' + minV.toFixed(2) + "/" + maxV.toFixed(2) + "</span>";
          html += "</div>";
          html += '<div class="loadout-sw-stat-bar"><div class="stat-bar-fill"></div></div>';
        });
        if (!hasConsume) html += "<div style=\"font-size:9px;color:rgba(107,120,136,1);\" data-i18n-key=\"popup.noConsumptionData\">No consumption data</div>";
      }
      html += '<div class="loadout-sw-tool-section">';
      specs.forEach((spec) => {
        const typeLabel = (spec.type || "").toUpperCase() + " TOOL";
        html += '<div class="loadout-sw-tool-row">';
        html += "<div>" + loadoutToolSvg(spec.type) + "</div>";
        html += "<div>";
        html += '<div class="loadout-sw-tool-name">' + _escapeMarkupValue(typeLabel) + "</div>";
        html += '<div class="loadout-sw-tool-detail">';
        if (Array.isArray(spec.fileTypes) && spec.fileTypes.length > 0) {
          html += spec.fileTypes.length + " files";
          html += ' <span class="info-tooltip">' + LOADOUT_INFO_SQUARE_SVG + '<span class="tooltip-text">' + _escapeMarkupValue(spec.fileTypes.join(", ")) + "</span></span>";
        }
        if (Array.isArray(spec.serverTypes) && spec.serverTypes.length > 0) {
          html += spec.serverTypes.length + " servers";
          html += ' <span class="info-tooltip">' + LOADOUT_INFO_SQUARE_SVG + '<span class="tooltip-text">' + _escapeMarkupValue(spec.serverTypes.join(", ")) + "</span></span>";
        }
        html += "</div>";
        html += "</div>";
        html += "</div>";
        if (spec.power) {
          const pwEntry = pwInfo && pwInfo.abilities ? pwInfo.abilities.find((a) => a.type === spec.type) : null;
          html += '<div class="loadout-sw-power-row">';
          html += "<span class=\"power-label\" data-i18n-key=\"popup.power\">Power</span>";
          if (pwEntry) {
            html += '<span class="power-val" style="color:rgba(0,205,171,1);font-weight:bold;">' + _escapeMarkupValue(pwEntry.computedPower) + "/" + _escapeMarkupValue(spec.power[1]) + "</span>";
          } else {
            html += '<span class="power-val">' + _escapeMarkupValue(spec.power[0]) + "/" + _escapeMarkupValue(spec.power[1]) + "</span>";
          }
          html += "</div>";
          const pwPct = spec.power[1] > 0 ? Math.min((pwEntry ? pwEntry.computedPower : spec.power[0]) / spec.power[1] * 100, 100) : 0;
          if (sw.installed) {
            html += '<div class="loadout-sw-stat-bar"><div class="stat-bar-fill-blue" style="width:' + pwPct.toFixed(1) + '%"></div></div>';
          } else {
            html += '<div class="loadout-sw-stat-bar"><div class="stat-bar-fill"></div></div>';
          }
        }
      });
      html += "</div>";
      if (pwInfo && pwInfo.ratio !== void 0) {
        html += "<div class=\"loadout-sw-stat-row\" style=\"margin-top:4px;border-top:1px solid rgba(44,52,62,1);padding-top:4px;\"><span class=\"stat-name\" data-i18n-key=\"popup.performanceRatio\">Performance Ratio</span><span class=\"stat-val\">" + (pwInfo.ratio * 100).toFixed(1) + "%</span></div>";
      }
      html += "</div>";
      html += "</div>";
    });
    _setTrustedMarkup(loadoutSwContainer, html);
    loadoutSwContainer.querySelectorAll(".loadout-sw-install-btn").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        clearLoadoutError();
        const moduleConfigId = btn.dataset.id;
        const action = btn.dataset.action;
        btn.disabled = true;
        btn.textContent = "...";
        try {
          const tab = await getCor3Tab();
          if (tab) {
            if (action === "install") {
              await Cor3CenterUi.send(tab.id, { action: "equipSoftware", moduleConfigId });
            } else {
              await Cor3CenterUi.send(tab.id, { action: "unequipSoftware", moduleConfigId });
            }
          }
        } catch (err) {
          showLoadoutError((action === "install" ? "Install" : "Uninstall") + " failed: " + err.message);
        }
      });
    });
    loadoutSwContainer.querySelectorAll(".loadout-sw-info-btn").forEach((btn) => {
      const details = btn.closest(".loadout-sw-card")?.querySelector(".loadout-sw-details");
      if (!details) return;
      const open = expanded.has(btn.dataset.swId);
      btn.setAttribute("aria-expanded", String(open));
      details.classList.toggle("open", open);
      btn.addEventListener("click", () => {
        btn.setAttribute("aria-expanded", String(details.classList.toggle("open")));
        globalThis.Cor3RelayMotion?.disclose(details, details.classList.contains("open"));
      });
    });
  }
  function showLoadoutError(msg) {
    ++loadoutErrorRevision;
    clearTimeout(loadoutErrorTimer);
    setPopupMessage(loadoutError, "popup.loadoutGameError", undefined,
      "The game reported a loadout error. Refresh the loadout to check its current state.");
    loadoutError.title = globalThis.Cor3RunLog?.diagnosticMessage(msg).slice(0, 240) || "";
    loadoutError.style.display = "block";
    loadoutErrorTimer = setTimeout(clearLoadoutError, 1e4);
  }
  function clearLoadoutError() {
    ++loadoutErrorRevision;
    clearTimeout(loadoutErrorTimer);
    loadoutErrorTimer = null;
    loadoutError.removeAttribute?.("data-i18n-key");
    loadoutError.title = "";
    loadoutError.textContent = "";
    loadoutError.style.display = "none";
  }
  function renderCachedLoadoutError(error) {
    if (error) showLoadoutError(error.message || error);
    else clearLoadoutError();
  }
  function renderLoadout(data) {
    cachedLoadoutData = data || null;
    if (!data) {
      loadoutSwCount.textContent = "";
      loadoutHwContainer.replaceChildren(_noData(["popup.noLoadoutDataYet", "No loadout data yet"]));
      loadoutOverviewContainer.replaceChildren(_noData(["popup.noLoadoutDataYet", "No loadout data yet"]));
      loadoutSwContainer.replaceChildren(_noData(["popup.noLoadoutDataYet", "No loadout data yet"]));
      return;
    }
    renderLoadoutHardware(data);
    renderLoadoutOverview(data);
    renderLoadoutSoftware(data);
  }
  async function loadLoadout() {
    const dataRevision = ++loadoutDataRevision, errorRevision = ++loadoutErrorRevision;
    const { loadoutData, loadoutError: storedError } = await Cor3CenterStore.get(["loadoutData", "loadoutError"]);
    if (dataRevision === loadoutDataRevision) renderLoadout(loadoutData);
    if (errorRevision === loadoutErrorRevision) renderCachedLoadoutError(storedError);
  }
  async function refreshLoadout() { return refreshLoadoutOnly(); }
  refreshLoadoutBtn.addEventListener("click", () => {
    clearLoadoutError();
    refreshLoadout();
  });
  loadoutSwSort.addEventListener("change", () => {
    if (cachedLoadoutData) renderLoadoutSoftware(cachedLoadoutData);
  });
  loadoutSwSearch.addEventListener("input", () => {
    if (cachedLoadoutData) renderLoadoutSoftware(cachedLoadoutData);
  });
  function initLoadoutStorageListener() {
    Cor3CenterStore.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.loadoutData) {
        ++loadoutDataRevision;
        renderLoadout(changes.loadoutData.newValue);
        refreshAllTimestamps();
      }
      if (changes.loadoutError) renderCachedLoadoutError(changes.loadoutError.newValue);
    });
  }
  observeCenterRead(loadLoadout());
  initLoadoutStorageListener();

  // src/popup/mercenaries.js
  var autoSendMercenaryToggle = document.getElementById("autoSendMercenaryToggle");
  var mercInsuranceToggle = document.getElementById("mercInsuranceToggle");
  var mercWarning = document.getElementById("mercWarning");
  var PAUSE_REASONS = {
    stash_full: ["popup.expeditionStashFull", "The stash is full. Free up space, then turn Auto expedition off and on to resume."],
    insufficient_credits: ["popup.expeditionCreditsInsufficient", "Credits are too low. Earn more, then turn Auto expedition off and on to resume."]
  };
  var _settings = { enabled: false, hasInsurance: false, disabledReason: null };
  var _localWarning2 = "";
  function normalizeSettings(raw) {
    const settings = raw || {};
    return {
      enabled: !!settings.enabled,
      hasInsurance: !!settings.hasInsurance,
      autoInsurance: settings.autoInsurance===true,
      disabledReason: settings.disabledReason || null
    };
  }
  function setWarningText(text) {
    if (!mercWarning) return;
    if (!text) {
      mercWarning.style.display = "none";
      mercWarning.textContent = "";
      return;
    }
    mercWarning.textContent = "\u26A0\uFE0F " + text;
    mercWarning.style.borderColor = "var(--accent-orange)";
    mercWarning.style.color = "var(--accent-orange)";
    mercWarning.style.background = "rgba(255,160,0,0.15)";
    mercWarning.style.display = "";
  }
  function renderWarning() {
    const parts = [];
    const reason = _settings.disabledReason;
    if (reason) {
      if (Object.hasOwn(PAUSE_REASONS, reason)) {
        const [key, english] = PAUSE_REASONS[reason];
        parts.push(popupMessage(key, {}, english));
      } else parts.push(popupMessage("popup.expeditionPauseReason", { reason }, `Auto expedition paused. Turn Auto expedition off and on to retry. ${reason}`));
    }
    if (_localWarning2) parts.push(translateErrorText(_localWarning2, "merc-launch-refused"));
    setWarningText(parts.join(" "));
  }
  onLangChange(renderWarning);
  let mercenaryRead=null;
  function requestMercenaries(){
    if(mercenaryRead)return mercenaryRead;
    mercenaryRead=(async()=>{
      const tab=await getCor3Tab();
      if(!tab)return false;
      await Cor3CenterStore.remove(['coreMercsDone','usolMercsDone']);
      let complete=true;
      for(const [action,key] of [['requestMercenaries','coreMercsDone'],['requestUsolMercenaries','usolMercsDone']]){
        try{
          const receipt=await Cor3CenterUi.send(tab.id,{action});
          if(receipt?.success===false||!await waitForStorageKey(key,30000))complete=false;
        }catch{complete=false;}
      }
      return complete;
    })().catch(()=>false).finally(()=>{mercenaryRead=null;});
    return mercenaryRead;
  }
  function applySettingsToUi2(raw) {
    _settings = normalizeSettings(raw);
    if (autoSendMercenaryToggle) autoSendMercenaryToggle.checked = _settings.enabled;
    if (mercInsuranceToggle) {
      mercInsuranceToggle.checked = _settings.hasInsurance;
      mercInsuranceToggle.disabled = _settings.autoInsurance;
    }
    renderWarning();
  }
  Cor3CenterStore.get("autoSendMerc", (data) => {
    const raw = data.autoSendMerc || {};
    applySettingsToUi2(raw);
    Cor3CenterStore.get("mercWarning", (local) => {
      _localWarning2 = local.mercWarning || "";
      renderWarning();
    });
  });
  if (autoSendMercenaryToggle) {
    autoSendMercenaryToggle.addEventListener("change", async () => {
      if (state.isHelper) return;
      const enabled = autoSendMercenaryToggle.checked;
      const finish = beginExpeditionPreferenceSave("mercSaveStatus");
      try {
        await Cor3CenterStore.update("autoSendMerc", { enabled, disabledReason: null });
        finish(true);
      } catch (error) {
        finish(false, error);
        applySettingsToUi2(_settings);
        return;
      }
      if (autoSendMercenaryToggle.checked !== enabled) return;
      if (enabled) {
        _localWarning2 = "";
        if (mercWarning) mercWarning.style.display = "none";
        Cor3CenterStore.remove(["expeditionLaunchError", "mercWarning"]);
        observeCenterRead(loadExpeditions());
      } else {
        _localWarning2 = "";
        Cor3CenterStore.remove(["expeditionLaunchError", "mercWarning"]);
        renderWarning();
      }
    });
  }
  if (mercInsuranceToggle) {
    mercInsuranceToggle.addEventListener("change", async () => {
      if (state.isHelper || _settings.autoInsurance) return;
      const finish = beginExpeditionPreferenceSave("mercSaveStatus");
      try {
        await Cor3CenterStore.update("autoSendMerc", { hasInsurance: mercInsuranceToggle.checked });
        finish(true);
        setTimeout(() => requestMercenaries(), 300);
      } catch (error) {
        finish(false, error);
        applySettingsToUi2(_settings);
      }
    });
  }
  Cor3CenterStore.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.autoSendMerc) {
      applySettingsToUi2(changes.autoSendMerc.newValue || {});
    }
    if (area === "local" && changes.mercWarning) {
      _localWarning2 = changes.mercWarning.newValue || "";
      renderWarning();
    }
  });

  // src/popup/archived-expeditions.js
  var archivedExpSectionToggle = document.getElementById("archivedExpSectionToggle");
  var archivedExpSectionBody = document.getElementById("archivedExpSectionBody");
  var archivedExpContainer = document.getElementById("archivedExpContainer");
  var refreshArchivedBtn = document.getElementById("refreshArchivedBtn");
  archivedExpSectionToggle.addEventListener("click", () => {
    archivedExpSectionToggle.classList.toggle("open");
    archivedExpSectionBody.classList.toggle("open");
    globalThis.Cor3RelayMotion?.disclose(archivedExpSectionBody, archivedExpSectionBody.classList.contains("open"));
  });
  function requestArchivedExpeditions() {
    return requestCachedRefresh(archivedExpContainer, "archivedExpeditionsUpdatedAt",
      { action: "requestArchivedExpeditions" }, loadArchivedExpeditions);
  }
  if (refreshArchivedBtn) {
    refreshArchivedBtn.addEventListener("click", () => requestArchivedExpeditions());
  }
  async function loadArchivedExpeditions() {
    const { archivedExpeditionsData } = await Cor3CenterStore.get("archivedExpeditionsData");
    renderArchivedExpeditions(archivedExpeditionsData);
    refreshAllTimestamps();
  }
  function renderArchivedExpeditions(data) {
    if (!archivedExpContainer) return;
    const items = Array.isArray(data) ? data : data?.data || data?.items;
    const expeditions = Array.isArray(items) ? items.filter(exp => exp && typeof exp === "object" && !Array.isArray(exp)) : [];
    if (!expeditions.length) {
      archivedExpContainer.replaceChildren(_noData(["popup.noArchivedExpeditionsFound", "No archived expeditions found."]));
      return;
    }
    const outcomeClasses = {
      SUCCESS: "outcome-full",
      FULL_SUCCESS: "outcome-full",
      PARTIAL_SUCCESS: "outcome-partial",
      FAILURE: "outcome-fail",
      FAILED: "outcome-fail",
      DEATH: "outcome-death",
      ARCHIVED: "",
      COMPLETED: ""
    };
    const cards = document.createDocumentFragment();
    const locale = popupLocaleTag();
    const text = value => typeof value === "string" ? value : "";
    for (const exp of expeditions) {
      const factionName = text(exp.mercenary?.faction?.name);
      const factionDisplay = factionName.replace("factions.", "").replace(/([A-Z])/g, " $1").trim().split(" ")[0].toUpperCase() || "UNEMPLOYED";
      const mercName = text(exp.mercenary?.callsign) || popupMessage("popup.unknown2", undefined, "Unknown");
      const outcome = (text(exp.outcome) || text(exp.status)).trim().toUpperCase();
      const knownOutcome = Object.hasOwn(outcomeClasses, outcome);
      const outcomeClass = knownOutcome ? outcomeClasses[outcome] : "";
      const outcomeText = knownOutcome ? outcome : popupMessage("popup.outcomeUnconfirmed", undefined, "Outcome unconfirmed");
      const card = _h("div", { className: "archived-exp-card" },
        _h("div", { className: "archived-exp-header" },
          _h("span", { className: "archived-exp-merc" }, "🧑 ", mercName),
          _h("span", { className: ["outcome-tag", outcomeClass].filter(Boolean).join(" ") }, outcomeText)
        )
      );
      const loc = text(exp.locationName) || "--";
      const zone = text(exp.zoneName) || "--";
      const objective = text(exp.objectiveName);
      const info = _h("div", { className: "archived-exp-info" },
        popupMessage("popup.faction", undefined, "Faction:"), " ", _h("b", null, factionDisplay), _h("br"),
        "📍 ", loc, " / ", loc.length + zone.length > 30 ? _h("br") : null, zone,
        objective ? " — " + objective : null
      );
      const cost = typeof exp.totalCost === "number" && Number.isFinite(exp.totalCost) ? exp.totalCost.toLocaleString(locale) : text(exp.totalCost);
      const risk = typeof exp.riskScore === "number" && Number.isFinite(exp.riskScore) ? String(exp.riskScore) : text(exp.riskScore);
      if (cost || risk) {
        info.appendChild(_h("br"));
        if (cost) info.appendChild(document.createTextNode("💰 " + popupMessage("popup.cost", undefined, "Cost:") + " " + cost));
        if (cost && risk) info.appendChild(document.createTextNode(" · "));
        if (risk) info.appendChild(document.createTextNode("⚠️ " + popupMessage("popup.risk", undefined, "Risk:") + " " + risk));
      }
      card.appendChild(info);
      const rawContainer = exp.containerData || exp.container;
      const containerItems = Array.isArray(rawContainer) ? rawContainer : rawContainer && Array.isArray(rawContainer.items) ? rawContainer.items : null;
      if (containerItems && containerItems.length > 0) {
        const count = containerItems.length;
        const lootCount = _h("span");
        setPopupMessage(lootCount, "popup.lootItemCount", { count }, `Loot (${count} items)`);
        const lootButton = _h("button", { type: "button", className: "expandable-header", "aria-expanded": "false", style: "background:transparent;border:0;" },
          _h("span", { className: "expand-arrow", "aria-hidden": "true" }, "▶"),
          _h("span", { className: "expand-label" }, "📦 ", lootCount)
        );
        const loot = _h("div", { className: "expandable-body" });
        lootButton.addEventListener("click", () => {
          const open = loot.classList.toggle("openExtended");
          globalThis.Cor3RelayMotion?.disclose(loot, loot.classList.contains("openExtended"));
          lootButton.setAttribute("aria-expanded", String(open));
          lootButton.classList.toggle("open", open);
        });
        for (const entry of containerItems) {
          const item = entry?.item || entry;
          const link = globalThis.Cor3LoadoutDetails?.imageUrl(item?.imageUrl) || globalThis.Cor3LoadoutDetails?.imageUrl(item?.image);
          const row = _h("div", { style: "font-size:10px;margin:2px 0;" },
            link ? _h("img", { src: link, alt: "", loading: "lazy", referrerpolicy: "no-referrer", style: "width:24px;height:24px;border-radius:4px;vertical-align:middle;margin-right:4px;" }) : null,
            text(item?.name) || text(item?.id) || text(item) || "?"
          );
          const tier = text(item?.tier);
          if (tier) {
            const kind = /^[a-z0-9_-]+$/i.test(tier) ? " tier-tag-" + tier.toLowerCase() : "";
            row.appendChild(_h("span", { className: "tier-tag" + kind }, tier));
          }
          if (item?.isCollected) row.appendChild(_h("span", { style: "color:var(--accent-green);font-size:9px;" }, " ✓ ", popupMessage("popup.collected", undefined, "Collected")));
          else if (item?.isDeleted) row.appendChild(_h("span", { style: "color:var(--accent-red);font-size:9px;" }, " ✗ ", popupMessage("popup.deleted", undefined, "Deleted")));
          loot.appendChild(row);
        }
        card.appendChild(_h("div", { className: "container-items" }, lootButton, loot));
      }
      if (exp.completedAt && Number.isFinite(new Date(exp.completedAt).getTime())) {
        const completedText = new Date(exp.completedAt).toLocaleString(locale);
        card.appendChild(_h("span", { style: "font-size:9px;color:var(--text-dim);display:flex;flex-direction:row-reverse;" }, "🕐 ", popupMessage("popup.completed", undefined, "Completed"), " ", completedText));
      }
      cards.appendChild(card);
    }
    archivedExpContainer.replaceChildren(cards);
  }
  async function refreshArchivedOnly() {
    if (!await requestArchivedExpeditions()) throw Error("EXPEDITION_REFRESH_UNCONFIRMED");
  }
  observeCenterRead(loadArchivedExpeditions());

  // src/popup/auto-job-solver-ui.js
  var autoJobSolverToggle = document.getElementById("autoJobSolverToggle");
  var autoJobSolverStatus = document.getElementById("autoJobSolverStatus");
  var autoJobSolverSection = document.getElementById("autoJobSolverSection");
  var autoJobsTabHome = document.getElementById("autoJobsTabHome");
  var autoJobsTabDark = document.getElementById("autoJobsTabDark");
  var autoJobsTabSoyuz = document.getElementById("autoJobsTabSoyuz");
  var autoJobsTabUsol = document.getElementById("autoJobsTabUsol");
  var autoJobsContentHome = document.getElementById("autoJobsContentHome");
  var autoJobsContentDark = document.getElementById("autoJobsContentDark");
  var autoJobsContentSoyuz = document.getElementById("autoJobsContentSoyuz");
  var autoJobsContentUsol = document.getElementById("autoJobsContentUsol");
  var autoJobsStartBtn = document.getElementById("autoJobsStartBtn");
  var autoJobsDebugToggle = document.getElementById("autoJobsDebugToggle");
  var autoJobsDebugConsole = document.getElementById("autoJobsDebugConsole");
  var debugTabJobs = document.getElementById("debugTabJobs");
  var debugTabLogs = document.getElementById("debugTabLogs");
  var debugJobsBody = document.getElementById("debugJobsBody");
  var debugLogsBody = document.getElementById("debugLogsBody");
  var refreshAutoJobsBtn = document.getElementById("refreshAutoJobsBtn");
  var copyAllLogsBtn = document.getElementById("copyAllLogsBtn");
  var autoFinishAllJobsToggle = document.getElementById("autoFinishAllJobsToggle");
  var autoFinishAllTypesDetails = document.getElementById("autoFinishAllTypesDetails");
  var autoFinishAllTypesList = document.getElementById("autoFinishAllTypesList");
  var autoFinishAllTypesCount = document.getElementById("autoFinishAllTypesCount");
  var autoFinishAllTypesSelectAll = document.getElementById("autoFinishAllTypesSelectAll");
  var SUPPORTED_JOB_TYPES = [
    "File Decryption",
    "IP Injection",
    "Data Download",
    "Log Deletion",
    "Log Download",
    "Decrypt & Extract",
    "File Elimination",
    "Data Upload",
    "IP Cleanup"
  ];
  var AUTO_FINISH_ALL_JOB_TYPES_KEY = "autoFinishAllJobTypes";
  var autoFinishAllJobTypes = [...SUPPORTED_JOB_TYPES];
  var MARKET_IDS2 = {
    home: "019d3ea4-85bd-7389-904d-8f7c85841134",
    dark: "019d3ea4-85bd-7389-904d-908ba9194aa0",
    soyuz: "019da731-2db5-7d76-9447-1ea3b9b78001",
    usol: "019e4065-6ae8-760d-8724-58ab4f2cf7d7"
  };
  var SERVER_PRIORITY = ["RM7-N1L1", "RM7-W3NCP", "RM7-N2L3", "RM7-N2L2", "RM7-N2ECP", "D4RK RM7CE", "RM7-S4L4", "RM7-E1SCP", "RM7-E1L2CT", "RM7-E1L5", "RM7-E1L3"];
  function getServerPriority(name) {
    const idx = SERVER_PRIORITY.indexOf(name);
    return idx >= 0 ? idx : SERVER_PRIORITY.length;
  }
  var JOB_TYPE_PRIORITY = [
    "IP Injection",
    "IP Cleanup",
    "Data Upload",
    "Data Download",
    "Log Deletion",
    "Log Download",
    "File Elimination",
    "File Decryption",
    "Decrypt & Extract"
  ];
  function getJobTypePriority(name) {
    const idx = JOB_TYPE_PRIORITY.indexOf(name);
    return idx >= 0 ? idx : JOB_TYPE_PRIORITY.length;
  }
  function resolveRecentJobMarket(recentJob, fallbackMarketKey, allMarketData) {
    if (recentJob.marketId) {
      for (const [key, id] of Object.entries(MARKET_IDS2)) {
        if (id === recentJob.marketId) return key;
      }
    }
    const jobId = recentJob.id;
    for (const [key, storageKey] of [["home", "marketData"], ["dark", "darkMarketData"], ["soyuz", "soyuzMarketData"], ["usol", "usolMarketData"]]) {
      const md = allMarketData[storageKey];
      if (md && md.jobs) {
        const match = md.jobs.find((j) => j.id === jobId);
        if (match) return key;
      }
    }
    return fallbackMarketKey;
  }
  var LOG_JOB_TYPES = ["Log Deletion", "Log Download"];
  function isJobBugged(job) {
    const serverName = job.relatedServers && job.relatedServers[0] ? job.relatedServers[0].serverName : job.serverName || "";
    return serverName === "D4RK RM7CE" && LOG_JOB_TYPES.includes(job.name || job.type);
  }
  var autoJobsRunning = false;
  var autoFinishAllActive = false;
  var autoJobsSelectedTypes = { home: [], dark: [], soyuz: [], usol: [] };
  var autoJobsDebugLogs = [];
  var AUTO_JOBS_MAX_LOGS = 200;
  var autoJobsTracker = [];
  function updateAutoJobSolverStatus(enabled) {
    autoJobSolverStatus.textContent = enabled ? popupMessage("popup.active", undefined, "Active") : popupMessage("popup.off", undefined, "Off");
    autoJobSolverStatus.style.color = enabled ? "var(--accent-green)" : "var(--text-dim)";
    autoJobSolverSection.style.display = enabled ? "" : "none";
    var card = autoJobSolverSection.closest(".popout-card");
    if (card) card.style.display = enabled ? "" : "none";
  }
  Cor3CenterStore.get("autoJobSolverEnabled", (data) => {
    const enabled = !!data.autoJobSolverEnabled;
    autoJobSolverToggle.checked = enabled;
    updateAutoJobSolverStatus(enabled);
    if (enabled) renderAutoJobsTabs();
  });
  autoJobSolverToggle.addEventListener("change", async () => {
    const enabled = autoJobSolverToggle.checked;
    await Cor3CenterStore.set({ autoJobSolverEnabled: enabled });
    updateAutoJobSolverStatus(enabled);
    if (enabled) renderAutoJobsTabs();
  });
  autoJobsTabHome.addEventListener("click", () => switchAutoJobsTab("home"));
  autoJobsTabDark.addEventListener("click", () => switchAutoJobsTab("dark"));
  autoJobsTabSoyuz.addEventListener("click", () => switchAutoJobsTab("soyuz"));
  autoJobsTabUsol.addEventListener("click", () => switchAutoJobsTab("usol"));
  function switchAutoJobsTab(market) {
    autoJobsTabHome.classList.toggle("active", market === "home");
    autoJobsTabDark.classList.toggle("active", market === "dark");
    autoJobsTabSoyuz.classList.toggle("active", market === "soyuz");
    autoJobsTabUsol.classList.toggle("active", market === "usol");
    autoJobsContentHome.classList.toggle("active", market === "home");
    autoJobsContentDark.classList.toggle("active", market === "dark");
    autoJobsContentSoyuz.classList.toggle("active", market === "soyuz");
    autoJobsContentUsol.classList.toggle("active", market === "usol");
  }
  async function renderAutoJobsTabs() {
    const { marketData, darkMarketData, darkMarketAvailable, darkMarketMaintenanceEndsAt, darkMarketBlockerServer, soyuzMarketData, soyuzMarketAvailable, soyuzMarketMaintenanceEndsAt, soyuzMarketBlockerServer, usolMarketData, usolMarketAvailable, usolMarketMaintenanceEndsAt, usolMarketBlockerServer, serverMaintenanceMap } = await Cor3CenterStore.get(["marketData", "darkMarketData", "darkMarketAvailable", "darkMarketMaintenanceEndsAt", "darkMarketBlockerServer", "soyuzMarketData", "soyuzMarketAvailable", "soyuzMarketMaintenanceEndsAt", "soyuzMarketBlockerServer", "usolMarketData", "usolMarketAvailable", "usolMarketMaintenanceEndsAt", "usolMarketBlockerServer", "serverMaintenanceMap"]);
    renderAutoJobsMarket(autoJobsContentHome, marketData, "home");
    const darkB = darkMarketAvailable === false ? null : findMaintenanceBlocker(serverMaintenanceMap, "dark");
    renderAutoJobsMarket(autoJobsContentDark, darkMarketData, "dark", darkB ? false : darkMarketAvailable, darkB ? darkB.maintenanceEndsAt : darkMarketMaintenanceEndsAt, darkB ? darkB.blockerName : darkMarketBlockerServer);
    const soyuzB = soyuzMarketAvailable === false ? null : findMaintenanceBlocker(serverMaintenanceMap, "soyuz");
    renderAutoJobsMarket(autoJobsContentSoyuz, soyuzMarketData, "soyuz", soyuzB ? false : soyuzMarketAvailable, soyuzB ? soyuzB.maintenanceEndsAt : soyuzMarketMaintenanceEndsAt, soyuzB ? soyuzB.blockerName : soyuzMarketBlockerServer);
    const usolB = usolMarketAvailable === false ? null : findMaintenanceBlocker(serverMaintenanceMap, "usol");
    renderAutoJobsMarket(autoJobsContentUsol, usolMarketData, "usol", usolB ? false : usolMarketAvailable, usolB ? usolB.maintenanceEndsAt : usolMarketMaintenanceEndsAt, usolB ? usolB.blockerName : usolMarketBlockerServer);
    if (marketData && marketData.market && marketData.market.marketName) {
      autoJobsTabHome.textContent = "\u{1F3E0} " + marketData.market.marketName;
    }
    if (darkMarketData && darkMarketData.market && darkMarketData.market.marketName) {
      autoJobsTabDark.textContent = "\u{1F311} " + darkMarketData.market.marketName;
    }
    if (soyuzMarketData && soyuzMarketData.market && soyuzMarketData.market.marketName) {
      autoJobsTabSoyuz.replaceChildren(_h("span", { style: "color:#c33b3b;" }, "\u262D"), " " + soyuzMarketData.market.marketName);
    }
    if (usolMarketData && usolMarketData.market && usolMarketData.market.marketName) {
      autoJobsTabUsol.replaceChildren(_h("span", { style: "color:#2592A7;margin-right:1px" }, "\u262E"), " " + usolMarketData.market.marketName);
    }
  }
  function renderAutoJobsMarket(container, data, marketKey, marketAvailable, maintenanceEndsAt, blockerServer) {
    _clearEl(container);
    if (marketAvailable === false) {
      const marketLabel2 = marketKey === "dark" ? "D4RK" : marketKey === "soyuz" ? "SOYUZ" : marketKey === "usol" ? "USOL" : "HOME";
      container.appendChild(marketUnavailableWarning(marketLabel2, maintenanceEndsAt, blockerServer));
    }
    if (!data || !data.jobs && !data.recentJobs) {
      container.appendChild(_h("div", { className: "auto-jobs-no-jobs" , "data-i18n-key": "popup.noJobsAvailableClickToRefreshMarketData"}, popupMessage("popup.noJobsAvailableClickToRefreshMarketData", undefined, "No jobs available. Click 🔄 to refresh market data.")));
      return;
    }
    if (data.nextJobsResetAt) {
      const timerDiv = document.createElement("div");
      timerDiv.className = "auto-jobs-reset-timer";
      timerDiv.dataset.resetAt = data.nextJobsResetAt;
      const remaining = formatTimeRemaining(data.nextJobsResetAt);
      setPopupMessage(timerDiv, "popup.jobsResetRemaining", { remaining }, `⏳ Jobs Reset: ${remaining}`);
      container.appendChild(timerDiv);
    }
    const rows = globalThis.Cor3JobBatchFactory.marketJobRows(data, Date.now(), MARKET_IDS2[marketKey]).current;
    const availableJobs = rows.map(row => row.job);
    const accepted = new Set(rows.filter(row => row.status !== "available").map(row => row.job.id));
    if (availableJobs.length === 0) {
      const noJobsDiv = document.createElement("div");
      noJobsDiv.className = "auto-jobs-no-jobs";
      setPopupMessage(noJobsDiv, "popup.allJobsCompletedOrExpired", undefined, "All jobs completed or expired.");
      container.appendChild(noJobsDiv);
      return;
    }
    const typeMap = {};
    for (const job of availableJobs) {
      const typeName = job.name || "Unknown";
      if (!typeMap[typeName]) typeMap[typeName] = [];
      typeMap[typeName].push(job);
    }
    const checkboxes = [];
    for (const [typeName, jobs] of Object.entries(typeMap)) {
      const isSupported = SUPPORTED_JOB_TYPES.includes(typeName);
      const row = document.createElement("div");
      row.className = "auto-jobs-type-row";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.dataset.jobType = typeName;
      cb.dataset.market = marketKey;
      cb.disabled = !isSupported;
      if (isSupported && autoJobsSelectedTypes[marketKey] && autoJobsSelectedTypes[marketKey].includes(typeName)) {
        cb.checked = true;
      }
      cb.addEventListener("change", () => {
        updateAutoJobsSelectedTypes(marketKey, container);
        updateSelectAllState(selectAllCb, checkboxes);
      });
      const label = document.createElement("span");
      label.className = "job-type-label";
      label.textContent = typeName;
      const takenCount = jobs.filter((j) => accepted.has(j.id)).length;
      const buggedCount = jobs.filter((j) => isJobBugged(j)).length;
      const count = document.createElement("span");
      count.className = "job-type-count";
      let countText = `(${jobs.length}`;
      if (takenCount > 0) countText += `, ${takenCount} in-progress`;
      if (buggedCount > 0) countText += `, ${buggedCount} bugged`;
      countText += ")";
      count.textContent = countText;
      row.appendChild(label);
      if (!isSupported) {
        const tooltip = document.createElement("span");
        tooltip.className = "unsupported-tooltip";
        setPopupMessage(tooltip, "popup.notSupported", {}, "Not supported");
        setPopupAttribute(tooltip, "title", "popup.thisJobTypeIsCurrentlyNotSupported", {}, "This job type is currently not supported");
        row.appendChild(tooltip);
      } else if (buggedCount > 0 && buggedCount === jobs.length) {
        const tooltip = document.createElement("span");
        tooltip.className = "unsupported-tooltip";
        tooltip.style.color = "var(--accent-orange)";
        setPopupMessage(tooltip, "popup.bugged", {}, "Bugged");
        setPopupAttribute(tooltip, "title", "popup.logJobsOnD4rkRm7ceAreBuggedLogs", {}, "Log jobs on D4RK RM7CE are bugged (logs tab unavailable)");
        row.appendChild(tooltip);
      }
      row.appendChild(count);
      row.appendChild(cb);
      container.appendChild(row);
      if (isSupported) checkboxes.push(cb);
    }
    const selectAllDiv = document.createElement("div");
    selectAllDiv.className = "auto-jobs-select-all";
    const selectAllCb = document.createElement("input");
    selectAllCb.type = "checkbox";
    selectAllCb.id = "selectAll_" + marketKey;
    const selectAllLabel = document.createElement("label");
    selectAllLabel.className = "job-type-label";
    selectAllLabel.setAttribute("for", selectAllCb.id);
    setPopupMessage(selectAllLabel, "popup.selectAll", {}, "Select All");
    const totalTaken = accepted.size;
    const selectAllCount = document.createElement("span");
    selectAllCount.className = "job-type-count";
    if (totalTaken > 0) {
      const available = availableJobs.length;
      setPopupMessage(selectAllCount, "popup.jobSelectionCounts", { available, inProgress: totalTaken }, `(${available}, ${totalTaken} in progress)`);
    } else selectAllCount.textContent = `(${availableJobs.length})`;
    selectAllDiv.appendChild(selectAllLabel);
    selectAllDiv.appendChild(selectAllCount);
    selectAllDiv.appendChild(selectAllCb);
    container.appendChild(selectAllDiv);
    selectAllCb.addEventListener("change", () => {
      const checked = selectAllCb.checked;
      for (const cb of checkboxes) {
        cb.checked = checked;
      }
      updateAutoJobsSelectedTypes(marketKey, container);
    });
    updateSelectAllState(selectAllCb, checkboxes);
  }
  function updateAutoJobsSelectedTypes(marketKey, container) {
    const cbs = container.querySelectorAll('input[type="checkbox"][data-job-type]');
    autoJobsSelectedTypes[marketKey] = [];
    cbs.forEach((cb) => {
      if (cb.checked) autoJobsSelectedTypes[marketKey].push(cb.dataset.jobType);
    });
    Cor3CenterStore.set({ autoJobsSelectedTypes });
  }
  Cor3CenterStore.get("autoJobsSelectedTypes", (data) => {
    if (data.autoJobsSelectedTypes) {
      autoJobsSelectedTypes = data.autoJobsSelectedTypes;
    }
  });
  refreshAutoJobsBtn.addEventListener("click", async () => {
    const refreshingText = popupMessage("popup.refreshingSequential", undefined, "Refreshing (sequential)...");
    autoJobsContentHome.replaceChildren(_h("div", { className: "auto-jobs-no-jobs" }, refreshingText));
    autoJobsContentDark.replaceChildren(_h("div", { className: "auto-jobs-no-jobs" }, refreshingText));
    autoJobsContentSoyuz.replaceChildren(_h("div", { className: "auto-jobs-no-jobs" }, refreshingText));
    autoJobsContentUsol.replaceChildren(_h("div", { className: "auto-jobs-no-jobs" }, refreshingText));
    try {
      const tab = await getCor3Tab();
      if (tab) {
        await Cor3CenterUi.send(tab.id, { action: "refreshAllMarketsSeq" });
      }
    } catch (e) {
    }
    await new Promise((r) => {
      let done = false;
      const listener = (changes, area) => {
        if (area === "local" && changes._allMarketsRefreshed) {
          done = true;
          Cor3CenterStore.onChanged.removeListener(listener);
          clearTimeout(tmr);
          r();
        }
      };
      Cor3CenterStore.onChanged.addListener(listener);
      const tmr = setTimeout(() => {
        if (!done) {
          Cor3CenterStore.onChanged.removeListener(listener);
          r();
        }
      }, 3e4);
    });
    renderAutoJobsTabs();
  });
  copyAllLogsBtn.addEventListener("click", async () => {
    if (copyAllLogsBtn.dataset.busy === "true") return;
    copyAllLogsBtn.dataset.busy = "true";
    copyAllLogsBtn.textContent = "\u23F3";
    setPopupAttribute(copyAllLogsBtn, "title", "popup.collectingLogs", {}, "Collecting logs...");
    const MAX_COPY_BYTES = 10 * 1024 * 1024;
    try {
      const scrubRows = globalThis.Cor3RunLog?.diagnosticRows;
      if (typeof scrubRows !== "function") throw Error("COPY_LOG_SCRUBBER_UNAVAILABLE");
      const storageKeys = ["autoJobsDebugLogs", "valuableDebugLogs", "cor3_errors"];
      const storageData = await Cor3CenterStore.get(storageKeys);
      const tab = await getCor3Tab();
      let indexed = {};
      try {
        if (tab) {
          const results = await Cor3CenterUi.execute({
            target: { tabId: tab.id },
            func: () => {
              return new Promise((resolve) => {
                const rows = globalThis.Cor3RunLog?.diagnosticRows;
                const errors = globalThis.Cor3RunLog?.errorRows;
                const result = { ws: [], autoJobs: [], autoValuable: [], errors: [], pageConsole: [], extConsole: [] };
                if (typeof rows !== "function" || typeof errors !== "function") {
                  resolve(result);
                  return;
                }
                let db, finished = false;
                function finish() {
                  if (finished) return;
                  finished = true;
                  clearTimeout(deadline);
                  db?.close();
                  for (const list of Object.values(result)) list.reverse();
                  resolve(result);
                }
                const deadline = setTimeout(finish, 3500);
                const req = indexedDB.open("cor3_ws_db");
                req.onerror = finish;
                req.onblocked = finish;
                req.onupgradeneeded = () => req.transaction.abort();
                req.onsuccess = () => {
                  db = req.result;
                  if (finished) {
                    db.close();
                    return;
                  }
                  try {
                    const stores = ["messages", "logs"].filter(name => db.objectStoreNames.contains(name));
                    if (!stores.length) { finish(); return; }
                    const tx = db.transaction(stores, "readonly");
                    tx.oncomplete = finish;
                    tx.onabort = finish;
                    const categories = {
                      "auto-jobs": "autoJobs", "auto-valuable": "autoValuable", "error-logs": "errors",
                      "page-console": "pageConsole", "ext-console": "extConsole"
                    };
                    for (const name of stores) {
                      const store = tx.objectStore(name);
                      const source = store.indexNames.contains("timestamp") ? store.index("timestamp") : store;
                      const cur = source.openCursor(null, "prev");
                      const network = name === "messages";
                      const maxScan = network ? 2000 : 4000;
                      const maxRows = network ? 2000 : 500;
                      let scanned = 0;
                      let remaining = 4 * 1024 * 1024;
                      cur.onsuccess = () => {
                        const cursor = cur.result;
                        if (!cursor || finished || remaining <= 0 || scanned >= maxScan) return;
                        ++scanned;
                        const row = cursor.value;
                        const category = network ? "ws" : row && Object.hasOwn(categories, row.category) ? categories[row.category] : null;
                        if (category && result[category].length < maxRows) {
                          const [entry] = category === "errors" ? errors([row]) : rows([row], { network, limit: 1 });
                          if (entry) {
                            const cost = JSON.stringify(entry).length * 3 + 8;
                            if (cost <= remaining) {
                              remaining -= cost;
                              result[category].push(entry);
                            } else {
                              remaining = 0;
                            }
                          }
                        }
                        if (remaining > 0 && scanned < maxScan) cursor.continue();
                      };
                    }
                  } catch {
                    finish();
                  }
                };
              });
            },
            args: []
          });
          indexed = results?.[0]?.result || {};
        }
      } catch (e) {
        cor3LogError("popup.js", e, { action: "readExportLogs" });
      }
      const section = (fromIndex, fromStorage) => {
        const recent = scrubRows(fromIndex);
        return recent.length ? recent : scrubRows(fromStorage);
      };
      const idbErrorLogs = Array.isArray(indexed.errors) ? indexed.errors : [];
      const mergedErrors = await cor3GetErrors(idbErrorLogs.length > 0 ? idbErrorLogs : storageData.cor3_errors || []);
      const payload = {
        exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
        extensionVersion: chrome.runtime.getManifest().version,
        autoJobSolverLogs: section(indexed.autoJobs, storageData.autoJobsDebugLogs),
        autoValuableSellerLogs: section(indexed.autoValuable, storageData.valuableDebugLogs),
        extensionErrors: mergedErrors,
        wsLogs: scrubRows(indexed.ws, { network: true }),
        pageConsoleLogs: scrubRows(indexed.pageConsole),
        extensionConsoleLogs: scrubRows(indexed.extConsole)
      };
      const sections = ["wsLogs", "autoJobSolverLogs", "autoValuableSellerLogs", "extensionErrors", "pageConsoleLogs", "extensionConsoleLogs"];
      const encoder = new TextEncoder();
      for (const key of sections) {
        const entries = payload[key];
        let available = Math.floor((MAX_COPY_BYTES - 1024) / sections.length);
        let first = entries.length;
        while (first > 0) {
          const row = JSON.stringify(entries[first - 1], null, 2);
          const cost = encoder.encode(row).byteLength + row.split("\n").length * 4 + 2;
          if (cost > available) break;
          available -= cost;
          --first;
        }
        payload[key] = entries.slice(first);
      }
      const wrapped = "```json\n" + JSON.stringify(payload, null, 2) + "\n```";
      const bytes = encoder.encode(wrapped).byteLength;
      if (bytes > MAX_COPY_BYTES) throw Error("COPY_LOG_LIMIT");
      await navigator.clipboard.writeText(wrapped);
      const sizeMB = (bytes / 1024 / 1024).toFixed(1);
      copyAllLogsBtn.textContent = "\u2705";
      setPopupAttribute(copyAllLogsBtn, "title", "popup.logsCopiedSize", { size: sizeMB }, `Logs copied (${sizeMB} MB)`);
      setTimeout(() => {
        copyAllLogsBtn.textContent = "\u{1F4CB}";
        setPopupAttribute(copyAllLogsBtn, "title", "popup.copyAllDebugLogsToClipboard", {}, "Copy all debug logs to clipboard");
        copyAllLogsBtn.dataset.busy = "false";
      }, 2e3);
    } catch (e) {
      cor3LogError("popup.js", e, { action: "copyAllLogs" });
      copyAllLogsBtn.textContent = "\u274C";
      setPopupAttribute(copyAllLogsBtn, "title", "popup.failedToCopyLogs", {}, "Failed to copy logs");
      setTimeout(() => {
        copyAllLogsBtn.textContent = "\u{1F4CB}";
        setPopupAttribute(copyAllLogsBtn, "title", "popup.copyAllDebugLogsToClipboard", {}, "Copy all debug logs to clipboard");
        copyAllLogsBtn.dataset.busy = "false";
      }, 2e3);
    }
  });
  autoJobsStartBtn.addEventListener("click", async () => {
    if (autoJobsRunning) {
      try {
        const tab = await getCor3Tab();
        if (tab) {
          await Cor3CenterUi.send(tab.id, { action: "stopAutoJobs" });
          addAutoJobLog("Stop requested. Waiting for the executor to exit.", "info");
        }
      } catch (e) {
        addAutoJobLog("Failed to request a stop: " + e.message, "error");
      }
    } else {
      autoJobsRunning = true;
      setPopupMessage(autoJobsStartBtn, "popup.stopAutoJobs", undefined, "■ Stop Auto Jobs");
      autoJobsStartBtn.className = "auto-jobs-btn-start stop";
      const { marketData, darkMarketData, soyuzMarketData, usolMarketData } = await Cor3CenterStore.get(["marketData", "darkMarketData", "soyuzMarketData", "usolMarketData"]);
      const jobsToRun = [];
      const seenJobIds = new Set();
      const markets = { marketData, darkMarketData, soyuzMarketData, usolMarketData };
      const at = Date.now();
      for (const [marketKey, meta] of Object.entries(globalThis.Cor3JobBatchFactory.markets)) {
        const md = markets[meta.key];
        if (!md) continue;
        const rows = globalThis.Cor3JobBatchFactory.marketJobRows(md, at, meta.id).current;
        for (const { job, status } of rows) {
          const alreadyTaken = status !== "available";
          const owner = alreadyTaken ? resolveRecentJobMarket(job, marketKey, markets) : marketKey;
          if (seenJobIds.has(job.id) || !autoJobsSelectedTypes[owner]?.includes(job.name)) continue;
          seenJobIds.add(job.id);
          const server = job.relatedServers?.[0];
          jobsToRun.push({
            jobId: job.id, name: job.name, type: job.name,
            serverName: server?.serverName || "None",
            serverId: server?.id || job.conditions?.serverConfigId || null,
            marketId: MARKET_IDS2[owner], marketKey: owner,
            rewardCredits: job.rewardCredits, rewardReputation: job.rewardReputation,
            deposit: job.deposit || 0,
            conditions: job.conditions?.items || job.conditions || [],
            alreadyTaken, canComplete: status === "ready", status: "pending"
          });
        }
      }
      jobsToRun.sort((a, b) => {
        const sp = getServerPriority(a.serverName) - getServerPriority(b.serverName);
        if (sp !== 0) return sp;
        return getJobTypePriority(a.type || a.name) - getJobTypePriority(b.type || b.name);
      });
      if (jobsToRun.length === 0) {
        addAutoJobLog("No jobs selected or available to run.", "warn");
        autoJobsRunning = false;
        setPopupMessage(autoJobsStartBtn, "popup.startAutoJobs", undefined, "▶ Start Auto Jobs");
        autoJobsStartBtn.className = "auto-jobs-btn-start start";
        return;
      }
      const newJobIds = new Set(jobsToRun.map((j) => j.jobId));
      const previousJobs = autoJobsTracker.filter(
        (j) => !newJobIds.has(j.jobId) && (j.status === "done" || j.status === "failed")
      );
      autoJobsTracker = [...previousJobs, ...jobsToRun];
      renderDebugJobs();
      addAutoJobLog(`Starting auto jobs: ${jobsToRun.length} job(s) queued.`, "info");
      try {
        const tab = await getCor3Tab();
        if (tab) {
          const reply=await Cor3CenterUi.send(tab.id, {
            action: "startAutoJobs",
            jobs: jobsToRun,
            settings: {}
          });
          if(reply?.success&&['started','queued','already-running','already-queued'].includes(reply.queueResult))return;
        }
        throw Error("Executor admission was not confirmed");
      } catch (e) {
        addAutoJobLog("Failed to send auto jobs to content script: " + e.message, "error");
        autoJobsRunning = false;
        setPopupMessage(autoJobsStartBtn, "popup.startAutoJobs", undefined, "▶ Start Auto Jobs");
        autoJobsStartBtn.className = "auto-jobs-btn-start start";
      }
    }
  });
  Cor3CenterStore.get("autoJobsDebugConsoleEnabled", (data) => {
    const enabled = !!data.autoJobsDebugConsoleEnabled;
    autoJobsDebugToggle.checked = enabled;
    autoJobsDebugConsole.style.display = enabled ? "" : "none";
    if (enabled) {
      renderDebugJobs();
      renderDebugLogs();
    }
  });
  autoJobsDebugToggle.addEventListener("change", () => {
    const enabled = autoJobsDebugToggle.checked;
    Cor3CenterStore.set({ autoJobsDebugConsoleEnabled: enabled });
    autoJobsDebugConsole.style.display = enabled ? "" : "none";
    if (enabled) {
      renderDebugJobs();
      renderDebugLogs();
    }
  });
  debugTabJobs.addEventListener("click", () => {
    debugTabJobs.classList.add("active");
    debugTabLogs.classList.remove("active");
    debugJobsBody.classList.add("active");
    debugLogsBody.classList.remove("active");
  });
  debugTabLogs.addEventListener("click", () => {
    debugTabLogs.classList.add("active");
    debugTabJobs.classList.remove("active");
    debugLogsBody.classList.add("active");
    debugJobsBody.classList.remove("active");
  });
  function normalizeAutoFinishAllJobTypes(value) {
    const valid = Array.isArray(value) ? SUPPORTED_JOB_TYPES.filter((type) => value.includes(type)) : [];
    return Array.isArray(value) ? valid : [...SUPPORTED_JOB_TYPES];
  }
  function updateAutoFinishAllTypesCount() {
    if (!autoFinishAllTypesCount) return;
    const count = normalizeAutoFinishAllJobTypes(autoFinishAllJobTypes).length, total = SUPPORTED_JOB_TYPES.length;
    setPopupMessage(autoFinishAllTypesCount, "popup.jobTypesEnabled", { count, total }, `${count}/${total} types enabled`);
  }
  function getAutoFinishAllTypeCheckboxes() {
    return [...autoFinishAllTypesList.querySelectorAll("input[data-auto-finish-job-type]")];
  }
  function renderAutoFinishAllTypes() {
    if (!autoFinishAllTypesList) return;
    const frag = document.createDocumentFragment();
    const checkboxes = [];
    for (const typeName of SUPPORTED_JOB_TYPES) {
      const row = document.createElement("div");
      row.className = "auto-jobs-type-row";
      const label = document.createElement("span");
      label.className = "job-type-label";
      label.textContent = typeName;
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.dataset.autoFinishJobType = typeName;
      cb.checked = autoFinishAllJobTypes.includes(typeName);
      cb.addEventListener("change", () => {
        saveAutoFinishAllTypes();
        updateSelectAllState(autoFinishAllTypesSelectAll, checkboxes);
      });
      row.append(label, cb);
      frag.appendChild(row);
      checkboxes.push(cb);
    }
    autoFinishAllTypesList.replaceChildren(frag);
    updateSelectAllState(autoFinishAllTypesSelectAll, checkboxes);
    updateAutoFinishAllTypesCount();
  }
  function saveAutoFinishAllTypes() {
    autoFinishAllJobTypes = getAutoFinishAllTypeCheckboxes().filter((cb) => cb.checked).map((cb) => cb.dataset.autoFinishJobType);
    Cor3CenterStore.set({ [AUTO_FINISH_ALL_JOB_TYPES_KEY]: autoFinishAllJobTypes });
    updateAutoFinishAllTypesCount();
    Cor3CenterUi.command({ action: "scheduleAutoFinishAll" }).catch(() => {
    });
  }
  function updateAutoFinishAllTypesVisibility(enabled) {
    if (autoFinishAllTypesDetails) autoFinishAllTypesDetails.style.display = enabled ? "" : "none";
  }
  autoFinishAllTypesSelectAll.addEventListener("change", () => {
    const checked = autoFinishAllTypesSelectAll.checked;
    getAutoFinishAllTypeCheckboxes().forEach((cb) => {
      cb.checked = checked;
    });
    autoFinishAllTypesSelectAll.indeterminate = false;
    saveAutoFinishAllTypes();
  });
  Cor3CenterStore.get(AUTO_FINISH_ALL_JOB_TYPES_KEY, (data) => {
    autoFinishAllJobTypes = normalizeAutoFinishAllJobTypes(data[AUTO_FINISH_ALL_JOB_TYPES_KEY]);
    renderAutoFinishAllTypes();
  });
  Cor3CenterStore.get("autoFinishAllJobsEnabled", (data) => {
    autoFinishAllActive = !!data.autoFinishAllJobsEnabled;
    autoFinishAllJobsToggle.checked = autoFinishAllActive;
    updateAutoFinishAllTypesVisibility(autoFinishAllActive);
  });
  autoFinishAllJobsToggle.addEventListener("change", async () => {
    autoFinishAllActive = autoFinishAllJobsToggle.checked;
    await Cor3CenterStore.set({ autoFinishAllJobsEnabled: autoFinishAllActive });
    updateAutoFinishAllTypesVisibility(autoFinishAllActive);
    if (autoFinishAllActive) {
      addAutoJobLog("\u{1F504} Auto Finish All Jobs enabled", "info");
    } else {
      addAutoJobLog("\u{1F504} Auto Finish All Jobs disabled", "warn");
    }
    Cor3CenterUi.command({ action: "scheduleAutoFinishAll" }).catch(() => {
    });
  });
  const cleanupNotice=document.getElementById('cleanupNotice');
  function showCleanup(id,args){
    if(!cleanupNotice)return;
    cleanupNotice.hidden=!id;
    if(id)setPopupMessage(cleanupNotice,id,args);
  }
  function showCleanupResult(result){
    if(!result||Date.now()-result.at>180000)return;
    if(!result.submitted)showCleanup('popup.cleanupNone');
    else showCleanup('popup.cleanupDone',{count:result.cleared,waiting:result.outstanding});
  }
  if(cleanupNotice){
    Cor3CenterStore.get('marketCleanupResultV1',d=>showCleanupResult(d?.marketCleanupResultV1));
    Cor3CenterStore.onChanged.addListener((changes,area)=>{
      if(area==='local'&&changes.marketCleanupResultV1)showCleanupResult(changes.marketCleanupResultV1.newValue);
    });
  }
  for(const [marketKey,id] of Object.entries({home:'cleanupCoreMarketBtn',dark:'cleanupDarkMarketBtn',soyuz:'cleanupSoyuzMarketBtn',usol:'cleanupUsolMarketBtn'})){
    const btn=document.getElementById(id);
    if(!btn)continue;
    let signature='',until=0;
    btn.addEventListener('click',async()=>{
      if(btn.disabled)return;
      btn.disabled=true;
      try{
        const {key}=Cor3JobBatchFactory.markets[marketKey];
        const data=await Cor3CenterStore.get([key,'autoJobsUnconfirmedIds','autoJobsReceiptHoldsV1','marketDismissPendingV1','autoJobsDispatch']);
        const jobs=Cor3MarketCleanup.eligible(data[key],marketKey,MARKET_IDS2[marketKey],{failed:true,expired:true},data);
        if(!jobs.length){showCleanup('popup.cleanupNone');return;}
        const next=JSON.stringify(jobs);
        if(signature!==next||until<=Date.now()){
          signature=next;until=Date.now()+10000;
          showCleanup('popup.cleanupConfirm',{count:jobs.length});
          btn.textContent='✓';
          setTimeout(()=>{
            if(until&&Date.now()>=until){until=0;btn.textContent='🧹';showCleanup(null);}
          },10100);
          return;
        }
        signature='';until=0;btn.textContent='🧹';
        const tab=await getCor3Tab();
        const reply=tab&&await Cor3CenterUi.send(tab.id,{action:'dismissFailedJobs',jobs,marketKey});
        showCleanup(reply?.success?'popup.cleanupChecking':'popup.toolsRetry');
      }catch{showCleanup('popup.toolsRetry');}
      finally{btn.disabled=false;}
    });
  }
  function addAutoJobLog(msg, level = "info") {
    autoJobsDebugLogs.push({ timestamp: (/* @__PURE__ */ new Date()).toISOString(), msg, level });
    if (autoJobsDebugLogs.length > AUTO_JOBS_MAX_LOGS) {
      autoJobsDebugLogs.shift();
    }
    renderDebugLogs();
    Cor3CenterStore.set({ autoJobsDebugLogs });
  }
  function formatLocalLogTime(ts) {
    if (!ts) return "";
    var date = new Date(ts);
    if (isNaN(date.getTime())) return String(ts).slice(11, 19);
    return date.toLocaleTimeString(popupLocaleTag(), { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }
  function renderDebugLogs() {
    if (autoJobsDebugLogs.length === 0) {
      debugLogsBody.replaceChildren(_h("div", { style: "color:var(--text-dim);" , "data-i18n-key": "popup.noLogsYet"}, popupMessage("popup.noLogsYet", undefined, "No logs yet.")));
      return;
    }
    const frag = document.createDocumentFragment();
    for (const log of autoJobsDebugLogs) {
      const row = document.createElement("div");
      let levelClass = "";
      if (log.level === "error") levelClass = " log-error";
      else if (log.level === "success") levelClass = " log-success";
      else if (log.level === "warn") levelClass = " log-warn";
      row.className = "debug-log-row" + levelClass;
      const displayTime = formatLocalLogTime(log.timestamp) || log.time || "";
      row.appendChild(_h("span", { className: "log-time" }, "[" + displayTime + "]"));
      row.appendChild(document.createTextNode(" " + log.msg));
      frag.appendChild(row);
    }
    debugLogsBody.replaceChildren(frag);
    debugLogsBody.scrollTop = debugLogsBody.scrollHeight;
  }
  var _renderDebugJobsId = 0;
  async function renderDebugJobs() {
    const renderId = ++_renderDebugJobsId;
    const storageData = await Cor3CenterStore.get(["autoJobsCompletedResults", "marketData", "darkMarketData", "soyuzMarketData", "usolMarketData", "autoJobsTracker", "autoJobsRunning", "autoJobsRunDocumentId", "networkRuntimeStatus"]);
    const scope = await globalThis.Cor3CenterUi?.pinnedBinding();
    if (renderId !== _renderDebugJobsId) return;
    const queue = storageData.networkRuntimeStatus;
    const trackerIsRunning = storageData.autoJobsRunning === true && scope?.documentId &&
      storageData.autoJobsRunDocumentId === scope.documentId && queue?.documentId === scope.documentId &&
      queue.active === "auto-jobs";
    const { autoJobsCompletedResults, marketData, darkMarketData, soyuzMarketData, usolMarketData } = storageData;
    if (storageData.autoJobsTracker) {
      autoJobsTracker = storageData.autoJobsTracker;
    }
    const completedMap = {};
    if (autoJobsCompletedResults) {
      for (const cj of autoJobsCompletedResults) {
        completedMap[cj.jobId] = cj;
      }
    }
    const trackerMap = {};
    for (const tj of autoJobsTracker) {
      trackerMap[tj.jobId] = tj;
    }
    const marketSources = [
      { key: "home", label: () => ["\u{1F3E0} HOME"], data: marketData },
      { key: "dark", label: () => ["\u{1F311} D4RK"], data: darkMarketData },
      { key: "soyuz", label: () => [_h("span", { style: "color:#c33b3b;margin-left:2px;margin-right:2px" }, "\u262D"), " SOYUZ"], data: soyuzMarketData },
      { key: "usol", label: () => [_h("span", { style: "color:#2592A7;margin-right:2px" }, "\u262E"), " USOL"], data: usolMarketData }
    ];
    let hasAny = false;
    const frag = document.createDocumentFragment();
    for (const ms of marketSources) {
      let resolveStatus = function(jobId, fallbackStatus) {
        const completed = completedMap[jobId];
        if (completed) return { status: completed.status, reward: completed.reward, error: completed.error, lockExpiresAt: completed.lockExpiresAt || null, maintenanceEndsAt: completed.maintenanceEndsAt || null };
        const tracked = trackerMap[jobId];
        if (tracked && tracked.status && tracked.status !== "pending" && tracked.status !== "not-started") {
          const status = tracked.status === "running" && !trackerIsRunning ?
            (fallbackStatus === "done" ? "done" : "unconfirmed") : tracked.status;
          return { status, reward: tracked.reward || null, error: tracked.error || null, lockExpiresAt: tracked.lockExpiresAt || null, maintenanceEndsAt: tracked.maintenanceEndsAt || null };
        }
        return { status: fallbackStatus, reward: tracked && tracked.reward || null, error: tracked && tracked.error || null, lockExpiresAt: tracked && tracked.lockExpiresAt || null, maintenanceEndsAt: tracked && tracked.maintenanceEndsAt || null };
      };
      const allJobs = [];
      const seenIds = /* @__PURE__ */ new Set();
      if (ms.data && ms.data.jobs) {
        for (const j of ms.data.jobs) {
          if (j.isCompleted || j.isExpired) continue;
          const sn = j.relatedServers && j.relatedServers[0] ? j.relatedServers[0].serverName : "None";
          const resolved = resolveStatus(j.id, "open");
          allJobs.push({ id: j.id, name: j.name, type: j.jobType || j.name, serverName: sn, status: resolved.status, reward: resolved.reward, error: resolved.error, lockExpiresAt: resolved.lockExpiresAt, maintenanceEndsAt: resolved.maintenanceEndsAt });
          seenIds.add(j.id);
        }
      }
      if (ms.data && ms.data.recentJobs) {
        for (const j of ms.data.recentJobs) {
          if (j.status !== "TAKEN" && j.status !== "COMPLETED" || seenIds.has(j.id)) continue;
          const sn = j.relatedServers && j.relatedServers[0] ? j.relatedServers[0].serverName : "None";
          const marketStatus = j.status === "COMPLETED" ? "done" : "in-progress";
          const resolved = resolveStatus(j.id, marketStatus);
          allJobs.push({ id: j.id, name: j.name, type: j.jobType || j.name, serverName: sn, status: resolved.status, reward: resolved.reward, error: resolved.error, lockExpiresAt: resolved.lockExpiresAt, maintenanceEndsAt: resolved.maintenanceEndsAt });
          seenIds.add(j.id);
        }
      }
      for (const tj of autoJobsTracker) {
        if ((tj.marketKey || "home") !== ms.key || seenIds.has(tj.jobId)) continue;
        const resolved = resolveStatus(tj.jobId, ["pending","not-started"].includes(tj.status) ? "open" : tj.status || "open");
        allJobs.push({ id: tj.jobId, name: tj.name, type: tj.type || tj.name, serverName: tj.serverName || "None", status: resolved.status, reward: resolved.reward, error: resolved.error, lockExpiresAt: resolved.lockExpiresAt, maintenanceEndsAt: resolved.maintenanceEndsAt });
        seenIds.add(tj.jobId);
      }
      if (autoJobsCompletedResults) {
        for (const cj of autoJobsCompletedResults) {
          if (cj.marketKey !== ms.key || seenIds.has(cj.jobId)) continue;
          allJobs.push({
            id: cj.jobId,
            name: cj.name,
            type: cj.type || cj.name,
            serverName: cj.serverName || "None",
            status: cj.status,
            reward: cj.reward,
            error: cj.error,
            lockExpiresAt: cj.lockExpiresAt || null,
            maintenanceEndsAt: cj.maintenanceEndsAt || null
          });
          seenIds.add(cj.jobId);
        }
      }
      if (allJobs.length === 0) continue;
      hasAny = true;
      allJobs.sort((a, b) => {
        const sp = getServerPriority(a.serverName) - getServerPriority(b.serverName);
        if (sp !== 0) return sp;
        return getJobTypePriority(a.type || a.name) - getJobTypePriority(b.type || b.name);
      });
      const group = document.createElement("div");
      group.className = "debug-market-group";
      const title = document.createElement("div");
      title.className = "debug-market-group-title";
      title.replaceChildren(...ms.label(), " (" + allJobs.length + ")");
      group.appendChild(title);
      for (const job of allJobs) {
        group.appendChild(createDebugJobRow(job));
      }
      frag.appendChild(group);
    }
    if (!hasAny) {
      const empty = document.createElement("div");
      empty.style.color = "var(--text-dim)";
      setPopupMessage(empty, "popup.noJobDataYet", undefined, "No job data yet.");
      frag.appendChild(empty);
    }
    debugJobsBody.replaceChildren(frag);
  }
  function createDebugJobRow(job) {
    const row = document.createElement("div");
    row.className = "debug-job-row";
    const statusEl2 = document.createElement("span");
    let st = job.status || "open";
    if (st === "open" && isJobBugged(job)) st = "bugged";
    statusEl2.className = "debug-job-status " + st;
    statusEl2.textContent = st === "unconfirmed" ? popupMessage("popup.outcomeUnconfirmed", undefined, "Outcome unconfirmed") : st.toUpperCase();
    if (job.lockExpiresAt || job.maintenanceEndsAt) {
      const expiryDate = job.lockExpiresAt || job.maintenanceEndsAt;
      const diff = new Date(expiryDate).getTime() - Date.now();
      const minutes = diff > 0 ? Math.ceil(diff / 6e4) : 0;
      if (job.lockExpiresAt) {
        if (minutes > 0) setPopupAttribute(statusEl2, "title", "popup.minigameLockRemaining", { minutes }, `Minigame lock (~${minutes}m remaining)`);
        else setPopupAttribute(statusEl2, "title", "popup.minigameLockExpired", {}, "Minigame lock (expired)");
      } else if (minutes > 0) setPopupAttribute(statusEl2, "title", "popup.maintenanceRemaining", { minutes }, `Maintenance (~${minutes}m remaining)`);
      else setPopupAttribute(statusEl2, "title", "popup.maintenanceExpired", {}, "Maintenance (expired)");
      statusEl2.style.cursor = "help";
    } else if (job.error) {
      statusEl2.title = job.error;
      statusEl2.style.cursor = "help";
    }
    row.appendChild(statusEl2);
    const info = document.createElement("span");
    info.style.cssText = "font-size:10px;color:var(--text-secondary);flex:1;";
    info.textContent = `${job.name} \u2014 ${job.serverName}`;
    row.appendChild(info);
    if (job.status === "failed" || job.status === "skipped") {
      const penaltyVal = job.reputationPenalty || job.reward && job.reward.deposit || job.deposit || 0;
      if (penaltyVal > 0) {
        const penEl = document.createElement("span");
        penEl.style.cssText = "font-size:9px;color:var(--accent-red, #f38ba8);white-space:nowrap;";
        penEl.textContent = `-${penaltyVal}`;
        row.appendChild(penEl);
      }
    } else if (job.reward) {
      const rewardEl = document.createElement("span");
      rewardEl.style.cssText = "font-size:9px;color:var(--accent-green);white-space:nowrap;";
      const dep = job.reward.deposit ? ` (-${job.reward.deposit})` : "";
      rewardEl.textContent = `\u{1F4B0}${job.reward.credits}${dep} \u2B50${job.reward.reputation || 0} \u{1F3C5}${job.reward.renown || 0}`;
      row.appendChild(rewardEl);
    }
    return row;
  }
  Cor3CenterStore.onChanged.addListener((changes, area) => {
    if (area === "local") {
      if (changes[AUTO_FINISH_ALL_JOB_TYPES_KEY]) {
        const next = normalizeAutoFinishAllJobTypes(changes[AUTO_FINISH_ALL_JOB_TYPES_KEY].newValue);
        if (next.join("|") !== normalizeAutoFinishAllJobTypes(autoFinishAllJobTypes).join("|")) {
          autoFinishAllJobTypes = next;
          renderAutoFinishAllTypes();
        }
      }
      if (changes.autoFinishAllJobsEnabled) {
        autoFinishAllActive = !!changes.autoFinishAllJobsEnabled.newValue;
        autoFinishAllJobsToggle.checked = autoFinishAllActive;
        updateAutoFinishAllTypesVisibility(autoFinishAllActive);
      }
      return;
    }
    if (area !== "local") return;
    if (changes.autoJobsTracker) {
      autoJobsTracker = changes.autoJobsTracker.newValue || [];
    }
    if (changes.autoJobsTracker || changes.autoJobsRunning) {
      renderDebugJobs();
    }
    if (changes.autoJobsDebugLogs) {
      const newLogs = changes.autoJobsDebugLogs.newValue;
      if (Array.isArray(newLogs)) {
        autoJobsDebugLogs = newLogs;
        renderDebugLogs();
      }
    }
    if (changes.autoJobsRunning) {
      const running = changes.autoJobsRunning.newValue;
      autoJobsRunning = !!running;
      if (autoJobsRunning) {
        setPopupMessage(autoJobsStartBtn, "popup.stopAutoJobs", undefined, "■ Stop Auto Jobs");
        autoJobsStartBtn.className = "auto-jobs-btn-start stop";
      } else {
        setPopupMessage(autoJobsStartBtn, "popup.startAutoJobs", undefined, "▶ Start Auto Jobs");
        autoJobsStartBtn.className = "auto-jobs-btn-start start";
      }
    }
    if (changes.marketData || changes.darkMarketData || changes.soyuzMarketData || changes.usolMarketData) {
      const now = Date.now();
      const checkReset = (change, marketKey) => {
        if (!change) return false;
        const oldReset = change.oldValue && change.oldValue.nextJobsResetAt;
        const newReset = change.newValue && change.newValue.nextJobsResetAt;
        if (!newReset) return false;
        if (oldReset) {
          const oldMs = new Date(oldReset).getTime();
          const newMs = new Date(newReset).getTime();
          if (newMs - oldMs > 6e4) return true;
          const cycleDuration = MARKET_RESET_DURATIONS_MS[marketKey] || 0;
          if (oldMs < now && cycleDuration > 0 && now - oldMs < cycleDuration) return true;
        }
        return false;
      };
      const homeReset = checkReset(changes.marketData, "home");
      const darkReset = checkReset(changes.darkMarketData, "dark");
      const soyuzReset = checkReset(changes.soyuzMarketData, "soyuz");
      const usolReset = checkReset(changes.usolMarketData, "usol");
      if (homeReset || darkReset || soyuzReset || usolReset) {
        const resetMarkets = [homeReset && "HOME", darkReset && "D4RK", soyuzReset && "SOYUZ", usolReset && "USOL"].filter(Boolean).join(", ");
        addAutoJobLog("Job reset detected (" + resetMarkets + ") \u2014 clearing old tracker/results", "info");
        const cutoffs={};
        for(const [market,reset,change] of [
          ['home',homeReset,changes.marketData],['dark',darkReset,changes.darkMarketData],
          ['soyuz',soyuzReset,changes.soyuzMarketData],['usol',usolReset,changes.usolMarketData]
        ]){
          if(!reset)continue;
          const previous=Date.parse(change.oldValue?.nextJobsResetAt);
          cutoffs[market]=Number.isFinite(previous)?Math.min(previous,now):now;
        }
        Cor3CenterStore.marketJobRun({action:'prune',cutoffs}).then(()=>{
          if (autoJobSolverToggle.checked) renderAutoJobsTabs();
          if (autoJobsDebugToggle.checked) renderDebugJobs();
        }).catch(()=>{});
      } else {
        if (autoJobSolverToggle.checked) renderAutoJobsTabs();
        if (autoJobsDebugToggle.checked) renderDebugJobs();
      }
    }
    if (changes.autoJobsCompletedResults) {
      if (autoJobsDebugToggle.checked) {
        renderDebugJobs();
      }
    }
    if (changes.darkMarketAvailable || changes.soyuzMarketAvailable || changes.usolMarketAvailable || changes.serverMaintenanceMap) {
      if (autoJobSolverToggle.checked) renderAutoJobsTabs();
    }
  });
  Cor3CenterStore.get(["autoJobsDebugLogs", "autoJobsTracker", "autoJobsRunning"], (data) => {
    if (data.autoJobsDebugLogs) {
      autoJobsDebugLogs = data.autoJobsDebugLogs;
      renderDebugLogs();
    }
    if (data.autoJobsTracker) {
      autoJobsTracker = data.autoJobsTracker;
      renderDebugJobs();
    }
    if (data.autoJobsRunning) {
      autoJobsRunning = true;
      setPopupMessage(autoJobsStartBtn, "popup.stopAutoJobs", undefined, "■ Stop Auto Jobs");
      autoJobsStartBtn.className = "auto-jobs-btn-start stop";
    }
  });

  // src/popup/auto-valuable-seller-ui.js
  var valuableToggle = document.getElementById("autoValuableSellerToggle");
  var valuableStatus = document.getElementById("autoValuableSellerStatus");
  var valuableSection = document.getElementById("autoValuableSellerSection");
  var valuableTabServers = document.getElementById("valuableTabServers");
  var valuableTabDownloads = document.getElementById("valuableTabDownloads");
  var valuableTabMaintenance = document.getElementById("valuableTabMaintenance");
  var valuableContentServers = document.getElementById("valuableContentServers");
  var valuableContentDownloads = document.getElementById("valuableContentDownloads");
  var valuableContentMaintenance = document.getElementById("valuableContentMaintenance");
  var valuableSellerBtn = document.getElementById("valuableSellerBtn");
  var valuableSearchBtn = document.getElementById("valuableSearchBtn");
  var valuableDebugToggle = document.getElementById("valuableDebugToggle");
  var valuableDebugConsole = document.getElementById("valuableDebugConsole");
  var valuableDebugLogsBody = document.getElementById("valuableDebugLogsBody");
  var valuableSearchRunning = false;
  var valuableSellerRunning = false;
  var valuableDebugLogs = [];
  var VALUABLE_MAX_LOGS = 200;
  function updateValuableStatus(enabled) {
    valuableStatus.textContent = enabled ? popupMessage("popup.active", undefined, "Active") : popupMessage("popup.off", undefined, "Off");
    valuableStatus.style.color = enabled ? "var(--accent-green)" : "var(--text-dim)";
    valuableSection.style.display = enabled ? "" : "none";
    var card = valuableSection.closest(".popout-card");
    if (card) card.style.display = enabled ? "" : "none";
  }
  Cor3CenterStore.get("autoValuableSellerEnabled", (data) => {
    const enabled = !!data.autoValuableSellerEnabled;
    valuableToggle.checked = enabled;
    updateValuableStatus(enabled);
    if (enabled) renderValuableTabs();
  });
  valuableToggle.addEventListener("change", async () => {
    const enabled = valuableToggle.checked;
    await Cor3CenterStore.set({ autoValuableSellerEnabled: enabled });
    updateValuableStatus(enabled);
    if (enabled) renderValuableTabs();
  });
  function switchValuableTab(tab) {
    valuableTabServers.classList.toggle("active", tab === "servers");
    valuableTabDownloads.classList.toggle("active", tab === "downloads");
    valuableTabMaintenance.classList.toggle("active", tab === "maintenance");
    valuableContentServers.classList.toggle("active", tab === "servers");
    valuableContentDownloads.classList.toggle("active", tab === "downloads");
    valuableContentMaintenance.classList.toggle("active", tab === "maintenance");
  }
  valuableTabServers.addEventListener("click", () => switchValuableTab("servers"));
  valuableTabDownloads.addEventListener("click", () => switchValuableTab("downloads"));
  valuableTabMaintenance.addEventListener("click", () => switchValuableTab("maintenance"));
  async function renderValuableTabs() {
    const data = await Cor3CenterStore.get(["valuableServersData", "valuableDownloadsData", "valuableMaintenanceData"]);
    renderValuableServers(data.valuableServersData);
    renderValuableDownloads(data.valuableDownloadsData);
    renderValuableMaintenance(data.valuableMaintenanceData);
  }
  function renderValuableServers(data) {
    _clearEl(valuableContentServers);
    if (!data || !data.servers || data.servers.length === 0) {
      valuableContentServers.replaceChildren(_h("div", { className: "auto-jobs-no-jobs" , "data-i18n-key": "popup.noValuableDataYetClickStartValuableSearch"}, popupMessage("popup.noValuableDataYetClickStartValuableSearch", undefined, "No valuable data yet. Click \"Start Valuable Search\" to scan servers.")));
      return;
    }
    const selectAllDiv = document.createElement("div");
    selectAllDiv.className = "auto-valuable-seller-select-all";
    const selectAllCb = document.createElement("input");
    selectAllCb.type = "checkbox";
    selectAllCb.id = "valuableSelectAllServers";
    const selectAllLabel = document.createElement("label");
    selectAllLabel.className = "job-type-label";
    selectAllLabel.setAttribute("for", selectAllCb.id);
    setPopupMessage(selectAllLabel, "popup.selectAllResults", undefined, "Select All Results");
    const selectAllCount = document.createElement("span");
    selectAllCount.className = "job-type-count";
    setPopupMessage(selectAllCount, "popup.serverResultCount", { count: data.servers.length }, `(${data.servers.length} servers)`);
    selectAllDiv.appendChild(selectAllLabel);
    selectAllDiv.appendChild(selectAllCount);
    selectAllDiv.appendChild(selectAllCb);
    valuableContentServers.appendChild(selectAllDiv);
    const checkboxes = [];
    for (const server of data.servers) {
      const row = document.createElement("div");
      row.className = "valuable-server-row";
      const header = document.createElement("div");
      header.className = "valuable-server-header";
      const arrow = document.createElement("span");
      arrow.className = "expand-arrow";
      arrow.textContent = "\u25B6";
      const nameSpan = document.createElement("span");
      nameSpan.className = "server-name";
      nameSpan.textContent = server.name;
      const countSpan = document.createElement("span");
      countSpan.className = "valuable-count";
      const totalValuables = (server.files || []).length + (server.logs || []).length;
      countSpan.textContent = `(${_escapeMarkupValue(totalValuables)})`;
      const statusSpan = document.createElement("span");
      const statusClass = (server.status || "open").toLowerCase().replace(/\s+/g, "-");
      statusSpan.className = "valuable-status " + statusClass;
      statusSpan.textContent = (server.status || "OPEN").toUpperCase();
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.dataset.serverId = server.id;
      cb.checked = !!server.selected;
      cb.addEventListener("change", () => {
        updateValuableServerSelection();
        updateSelectAllState(selectAllCb, checkboxes);
      });
      checkboxes.push(cb);
      header.appendChild(arrow);
      header.appendChild(nameSpan);
      header.appendChild(countSpan);
      header.appendChild(statusSpan);
      header.appendChild(cb);
      const detailDiv = document.createElement("div");
      detailDiv.className = "valuable-detail-table";
      if (totalValuables > 0) {
        let tableHtml = "<table><tr><th data-i18n-key=\"popup.type\">Type</th><th data-i18n-key=\"popup.name\">Name</th><th data-i18n-key=\"popup.tags\">Tags</th><th data-i18n-key=\"popup.basePrice2\">Base Price</th><th data-i18n-key=\"popup.detectRate\">Detect Rate</th></tr>";
        for (const f of server.files || []) {
          const tags = (f.tags || []).map((t2) => t2.label || t2.key || t2).join(", ");
          tableHtml += `<tr><td data-i18n-key="popup.file">📄 File</td><td>${_escapeMarkupValue(f.name || "\u2014")}</td><td>${_escapeMarkupValue(tags || "\u2014")}</td><td>${_escapeMarkupValue(f.basePrice || 0)}</td><td>${_escapeMarkupValue(f.detectRate || 0)}</td></tr>`;
        }
        for (const l of server.logs || []) {
          const tags = (l.tags || []).map((t2) => t2.label || t2.key || t2).join(", ");
          tableHtml += `<tr><td data-i18n-key="popup.log">📋 Log</td><td>${_escapeMarkupValue(l.message || "\u2014")}</td><td>${_escapeMarkupValue(tags || "\u2014")}</td><td>${_escapeMarkupValue(l.basePrice || 0)}</td><td>${_escapeMarkupValue(l.detectRate || 0)}</td></tr>`;
        }
        tableHtml += "</table>";
        _setTrustedMarkup(detailDiv, tableHtml);
      }
      header.addEventListener("click", (e) => {
        if (e.target.tagName === "INPUT") return;
        arrow.classList.toggle("open");
        detailDiv.classList.toggle("open");
      });
      row.appendChild(header);
      row.appendChild(detailDiv);
      valuableContentServers.appendChild(row);
    }
    selectAllCb.addEventListener("change", () => {
      for (const cb of checkboxes) cb.checked = selectAllCb.checked;
      updateValuableServerSelection();
    });
    updateSelectAllState(selectAllCb, checkboxes);
  }
  var VALUABLE_SERVER_PATH_LENGTHS = {
    "RM7-E1L3": 1,
    "RM7-E1L5": 1,
    "RM7-E1L2CT": 2,
    "RM7-E1SCP": 2,
    "RM7-N2ECP": 2,
    "RM7-S4L4": 3,
    "D4RK RM7CE": 3,
    "RM7-N2L2": 3,
    "RM7-S4L2": 3,
    "B43271N": 3,
    "RM7-N2L3": 4,
    "RM7-S4L3": 4,
    "RM7-S4L1": 4,
    "RM7-S4WCP": 4,
    "B43272N": 4,
    "RM7-W3NCP": 5,
    "URM7-S5L2": 5,
    "URM7-H": 5,
    "D4RK RM7EG": 5,
    "RM7-N1L1": 6,
    "URM7-M": 6,
    "B43274N": 6
  };
  function renderValuableDownloads(data) {
    _clearEl(valuableContentDownloads);
    if (!data || !data.files || data.files.length === 0) {
      valuableContentDownloads.replaceChildren(_h("div", { className: "auto-jobs-no-jobs" , "data-i18n-key": "popup.noDownloadDataYetClickStartValuableSearch"}, popupMessage("popup.noDownloadDataYetClickStartValuableSearch", undefined, "No download data yet. Click \"Start Valuable Search\" to scan.")));
      return;
    }
    const selectAllDiv = document.createElement("div");
    selectAllDiv.className = "auto-valuable-seller-select-all";
    const selectAllCb = document.createElement("input");
    selectAllCb.type = "checkbox";
    selectAllCb.id = "valuableSelectAllDownloads";
    const selectAllLabel = document.createElement("label");
    selectAllLabel.className = "job-type-label";
    selectAllLabel.setAttribute("for", selectAllCb.id);
    setPopupMessage(selectAllLabel, "popup.selectAllResults", undefined, "Select All Results");
    const selectAllCount = document.createElement("span");
    selectAllCount.className = "job-type-count";
    setPopupMessage(selectAllCount, "popup.fileResultCount", { count: data.files.length }, `(${data.files.length} files)`);
    selectAllDiv.appendChild(selectAllLabel);
    selectAllDiv.appendChild(selectAllCount);
    selectAllDiv.appendChild(selectAllCb);
    valuableContentDownloads.appendChild(selectAllDiv);
    const checkboxes = [];
    const serverGroups = {};
    for (const file of data.files) {
      const source = file.source || "\u2014";
      if (!serverGroups[source]) serverGroups[source] = [];
      serverGroups[source].push(file);
    }
    const sortedSources = Object.keys(serverGroups).sort((a, b) => {
      const lenA = VALUABLE_SERVER_PATH_LENGTHS[a] || 99;
      const lenB = VALUABLE_SERVER_PATH_LENGTHS[b] || 99;
      return lenB - lenA;
    });
    for (const source of sortedSources) {
      const groupFiles = serverGroups[source];
      const groupDiv = document.createElement("div");
      groupDiv.className = "valuable-dl-server-group";
      const headerDiv = document.createElement("div");
      headerDiv.className = "valuable-dl-server-header";
      const nameSpan = document.createElement("span");
      nameSpan.className = "dl-server-name";
      nameSpan.textContent = source;
      const countSpan = document.createElement("span");
      countSpan.className = "dl-server-count";
      countSpan.textContent = `(${groupFiles.length})`;
      headerDiv.appendChild(nameSpan);
      headerDiv.appendChild(countSpan);
      groupDiv.appendChild(headerDiv);
      for (const file of groupFiles) {
        const row = document.createElement("div");
        row.className = "valuable-file-row";
        const nameEl = document.createElement("span");
        nameEl.className = "file-source";
        nameEl.textContent = file.name || file.id;
        const tagSpan = document.createElement("span");
        tagSpan.className = "file-tag";
        const tags = (file.tags || []).map((t2) => t2.label || t2.key || t2).join(", ");
        tagSpan.textContent = tags || "\u2014";
        const statusSpan = document.createElement("span");
        const statusClass = (file.status || "open").toLowerCase().replace(/\s+/g, "-");
        statusSpan.className = "valuable-status " + statusClass;
        statusSpan.textContent = (file.status || "OPEN").toUpperCase();
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.dataset.fileId = file.id;
        cb.checked = !!file.selected;
        cb.addEventListener("change", () => {
          updateValuableDownloadSelection();
          updateSelectAllState(selectAllCb, checkboxes);
        });
        checkboxes.push(cb);
        row.appendChild(nameEl);
        row.appendChild(tagSpan);
        row.appendChild(statusSpan);
        row.appendChild(cb);
        groupDiv.appendChild(row);
      }
      valuableContentDownloads.appendChild(groupDiv);
    }
    selectAllCb.addEventListener("change", () => {
      for (const cb of checkboxes) cb.checked = selectAllCb.checked;
      updateValuableDownloadSelection();
    });
    updateSelectAllState(selectAllCb, checkboxes);
  }
  var _maintTimerInterval = null;
  function renderValuableMaintenance(data) {
    _clearEl(valuableContentMaintenance);
    if (_maintTimerInterval) {
      clearInterval(_maintTimerInterval);
      _maintTimerInterval = null;
    }
    if (!data || !data.servers || data.servers.length === 0) {
      valuableContentMaintenance.replaceChildren(_h("div", { className: "auto-jobs-no-jobs" , "data-i18n-key": "popup.runStartValuableSearchToSeeTheMaintenance"}, popupMessage("popup.runStartValuableSearchToSeeTheMaintenance", undefined, "Run \"Start Valuable Search\" to see the maintenance status of servers. If no servers are shown after the search, there is no upcoming or active maintenance.")));
      return;
    }
    const timerEls = [];
    let hasUpcoming = false;
    for (const srv of data.servers) {
      const row = document.createElement("div");
      row.className = "maint-row";
      const isUpcoming = srv.timeUntilMaintenance && !srv.maintenanceEndsAt;
      const nameEl = document.createElement("span");
      nameEl.className = "maint-name";
      nameEl.textContent = srv.serverName;
      const timerEl = document.createElement("span");
      timerEl.className = "maint-timer";
      timerEl.dataset.target = srv.maintenanceEndsAt || srv.timeUntilMaintenance || "";
      timerEls.push(timerEl);
      const statusEl2 = document.createElement("span");
      statusEl2.className = "maint-status";
      statusEl2.dataset.serverId = srv.id;
      if (srv.maintenanceEndsAt) {
        statusEl2.classList.add("in-maintenance");
        setPopupMessage(statusEl2, "popup.inMaintenance", {}, "IN MAINTENANCE");
      } else {
        statusEl2.classList.add("upcoming");
        setPopupMessage(statusEl2, "popup.upcoming", {}, "UPCOMING");
      }
      row.appendChild(nameEl);
      row.appendChild(timerEl);
      row.appendChild(statusEl2);
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "maint-checkbox";
      cb.dataset.serverId = srv.id;
      cb.dataset.serverName = srv.serverName;
      if (isUpcoming) {
        hasUpcoming = true;
        cb.disabled = false;
      } else {
        cb.disabled = true;
      }
      row.appendChild(cb);
      valuableContentMaintenance.appendChild(row);
    }
    if (hasUpcoming) {
      const bottomRow = document.createElement("div");
      bottomRow.className = "maint-force-selected-row";
      const batchBtn = document.createElement("button");
      batchBtn.className = "maint-force-selected-btn";
      batchBtn.id = "maintForceSelectedBtn";
      setPopupMessage(batchBtn, "popup.forceSelected", {}, "Force selected!");
      setPopupAttribute(batchBtn, "title", "popup.forceMaintenanceOnAllCheckedServersFurthestFirst", {}, "Force maintenance on all checked servers (furthest first)");
      const all = document.createElement("input");
      all.type="checkbox";
      const allLabel=document.createElement("label");
      allLabel.append(all,document.createTextNode(popupMessage("popup.selectAllAvailable", undefined, "Select all available")));
      const review=document.createElement("p");
      review.setAttribute("aria-live","polite");
      let reviewed=null;
      const choices=()=>Array.from(valuableContentMaintenance.querySelectorAll(".maint-checkbox:not(:disabled)"));
      const reset=()=>{
        reviewed=null;
        review.textContent="";
        const boxes=choices(),count=boxes.filter(box=>box.checked).length;
        all.checked=boxes.length>0&&count===boxes.length;
        all.indeterminate=count>0&&count<boxes.length;
        batchBtn.disabled=!count;
        setPopupMessage(batchBtn, "popup.reviewSelected", undefined, "Review selected");
      };
      all.addEventListener("change",()=>{for(const box of choices())box.checked=all.checked;reset();});
      for(const box of choices())box.addEventListener("change",reset);
      batchBtn.addEventListener("click",()=>{
        const selected=choices().filter(box=>box.checked);
        const ids=JSON.stringify(selected.map(box=>box.dataset.serverId));
        if(!selected.length){reset();return;}
        if(reviewed===ids){reviewed=null;void handleForceMaintenanceBatch();return;}
        reviewed=ids;
        review.textContent=selected.map(box=>box.dataset.serverName).join(" · ");
        setPopupMessage(batchBtn, "popup.confirmMaintenanceCount", { count: selected.length }, `Confirm maintenance (${selected.length})`);
      });
      reset();
      bottomRow.append(allLabel,review,batchBtn);
      valuableContentMaintenance.appendChild(bottomRow);
    }
    function updateTimers() {
      for (const el of timerEls) {
        const diff = new Date(el.dataset.target).getTime() - Date.now();
        if (!Number.isFinite(diff)) {
          setClockText(el, "\u2014");
          continue;
        }
        if (diff <= 0) {
          setPopupMessage(el, "popup.now", {}, "now");
          continue;
        }
        const hours = Math.floor(diff / 36e5);
        const minutes = Math.floor(diff % 36e5 / 6e4);
        const seconds = Math.floor(diff % 6e4 / 1e3);
        setClockText(el, hours > 0
          ? popupMessage("popup.rentalClock", { hours, minutes, seconds }, `${hours}h ${minutes}m ${seconds}s`)
          : popupMessage("popup.minutesAndSeconds", { minutes, seconds }, `${minutes}m ${seconds}s`));
      }
    }
    updateTimers();
    _maintTimerInterval = setInterval(updateTimers, 1e3);
    Cor3CenterStore.get("forceMaintenanceInProgress", (fmState) => {
      const fm = fmState.forceMaintenanceInProgress;
      const allCbs = valuableContentMaintenance.querySelectorAll(".maint-checkbox");
      const batchBtn = document.getElementById("maintForceSelectedBtn");
      if (fm && fm.batch) {
        allCbs.forEach((cb) => {
          cb.disabled = true;
        });
        if (batchBtn) {
          batchBtn.disabled = true;
          batchBtn.classList.add("in-progress");
          setPopupMessage(batchBtn, "popup.inProgress", {}, "In-progress...");
        }
        const batchIds = fm.serverIds || [];
        const currentId = fm.currentServerId || null;
        batchIds.forEach((sid) => {
          const statusEl2 = valuableContentMaintenance.querySelector(`.maint-status[data-server-id="${sid}"]`);
          if (statusEl2 && !statusEl2.classList.contains("in-maintenance")) {
            statusEl2.classList.remove("upcoming");
            statusEl2.classList.add("in-progress");
            statusEl2.style.background = sid === currentId ? "var(--accent-orange)" : "var(--accent-light-cyan)";
            statusEl2.style.color = "var(--bg-primary)";
            statusEl2.style.textAlign = "center";
            statusEl2.style.justifySelf = "end";
            statusEl2.style.width = "80px";
            statusEl2.textContent = sid === currentId ? popupMessage("popup.forcing", undefined, "FORCING...") : popupMessage("popup.queued", undefined, "QUEUED");
          }
        });
      }
    });
  }
  async function handleForceMaintenanceBatch() {
    const fmCheck = await Cor3CenterStore.get("forceMaintenanceInProgress");
    if (fmCheck.forceMaintenanceInProgress && fmCheck.forceMaintenanceInProgress.batch) {
      addValuableLog("\u{1F527} Force maintenance already running", "warn");
      return;
    }
    const checkedCbs = valuableContentMaintenance.querySelectorAll(".maint-checkbox:checked");
    if (checkedCbs.length === 0) {
      addValuableLog("\u{1F527} No servers selected for batch force maintenance", "warn");
      return;
    }
    const selected = [];
    checkedCbs.forEach((cb) => {
      selected.push({ id: cb.dataset.serverId, name: cb.dataset.serverName });
    });
    const serverIds = selected.map((s) => s.id);
    const allCbs = valuableContentMaintenance.querySelectorAll(".maint-checkbox");
    const batchBtn = document.getElementById("maintForceSelectedBtn");
    allCbs.forEach((cb) => {
      cb.disabled = true;
    });
    if (batchBtn) {
      batchBtn.disabled = true;
      batchBtn.classList.add("in-progress");
      setPopupMessage(batchBtn, "popup.inProgress", {}, "In-progress...");
    }
    serverIds.forEach((sid) => {
      const statusEl2 = valuableContentMaintenance.querySelector(`.maint-status[data-server-id="${sid}"]`);
      if (statusEl2 && !statusEl2.classList.contains("in-maintenance")) {
        statusEl2.classList.remove("upcoming");
        statusEl2.classList.add("in-progress");
        statusEl2.style.background = "var(--accent-light-cyan)";
        statusEl2.style.color = "var(--bg-primary)";
        statusEl2.style.textAlign = "center";
        statusEl2.style.justifySelf = "end";
        statusEl2.style.width = "80px";
        setPopupMessage(statusEl2, "popup.queued", {}, "QUEUED");
      }
    });
    await Cor3CenterStore.set({ forceMaintenanceInProgress: { batch: true, serverIds, servers: selected, startedAt: Date.now() } });
    addValuableLog(`\u{1F527} Batch force maintenance: ${selected.length} server(s) selected \u2014 starting...`, "info");
    try {
      const tab = await getCor3Tab();
      if (tab) {
        await Cor3CenterUi.send(tab.id, {
          action: "forceMaintenanceBatch",
          servers: selected
        });
      }
    } catch (e) {
      addValuableLog(`\u{1F527} Batch force maintenance failed: ${e.message}`, "error");
      allCbs.forEach((cb) => {
        cb.disabled = false;
      });
      if (batchBtn) {
        batchBtn.disabled = false;
        batchBtn.classList.remove("in-progress");
        setPopupMessage(batchBtn, "popup.forceSelected", {}, "Force selected!");
      }
      await Cor3CenterStore.remove("forceMaintenanceInProgress");
    }
  }
  async function updateValuableServerSelection() {
    const cbs = valuableContentServers.querySelectorAll('input[type="checkbox"][data-server-id]');
    const selected = [];
    cbs.forEach((cb) => {
      if (cb.checked) selected.push(cb.dataset.serverId);
    });
    await Cor3CenterStore.set({ valuableSelectedServers: selected });
  }
  async function updateValuableDownloadSelection() {
    const cbs = valuableContentDownloads.querySelectorAll('input[type="checkbox"][data-file-id]');
    const selected = [];
    cbs.forEach((cb) => {
      if (cb.checked) selected.push(cb.dataset.fileId);
    });
    await Cor3CenterStore.set({ valuableSelectedDownloads: selected });
  }
  function updateValuableButtons() {
    if (valuableSearchRunning) {
      setPopupMessage(valuableSearchBtn, "popup.stopValuableSearch", undefined, "■ Stop Valuable Search");
      valuableSearchBtn.className = "valuable-btn stop";
      valuableSellerBtn.disabled = true;
    } else if (valuableSellerRunning) {
      setPopupMessage(valuableSellerBtn, "popup.stopValuableSeller", undefined, "■ Stop Valuable Seller");
      valuableSellerBtn.className = "valuable-btn stop";
      valuableSearchBtn.disabled = true;
    } else {
      setPopupMessage(valuableSearchBtn, "popup.startValuableSearch", undefined, "▶ Start Valuable Search");
      valuableSearchBtn.className = "valuable-btn start";
      valuableSearchBtn.disabled = false;
      setPopupMessage(valuableSellerBtn, "popup.startValuableSeller", undefined, "▶ Start Valuable Seller");
      valuableSellerBtn.className = "valuable-btn start";
      valuableSellerBtn.disabled = false;
    }
  }
  valuableSearchBtn.addEventListener("click", async () => {
    if (valuableSearchRunning) {
      valuableSearchRunning = false;
      updateValuableButtons();
      addValuableLog("Valuable Search stopped by user.", "warn");
      try {
        const tab = await getCor3Tab();
        if (tab) await Cor3CenterUi.send(tab.id, { action: "stopValuable" });
      } catch (e) {
      }
      await Cor3CenterStore.set({ valuableSearchRunning: false, valuableSellerRunning: false });
    } else {
      valuableSearchRunning = true;
      updateValuableButtons();
      addValuableLog("Starting Valuable Search...", "info");
      await Cor3CenterStore.set({ valuableSearchRunning: true, valuableSellerRunning: false });
      try {
        const tab = await getCor3Tab();
        if (tab) {
          await Cor3CenterUi.send(tab.id, {
            action: "startValuableSearch"
          });
        }
      } catch (e) {
        addValuableLog("Failed to start Valuable Search: " + e.message, "error");
      }
    }
  });
  valuableSellerBtn.addEventListener("click", async () => {
    if (valuableSellerRunning) {
      valuableSellerRunning = false;
      updateValuableButtons();
      addValuableLog("Valuable Seller stopped by user.", "warn");
      try {
        const tab = await getCor3Tab();
        if (tab) await Cor3CenterUi.send(tab.id, { action: "stopValuable" });
      } catch (e) {
      }
      await Cor3CenterStore.set({ valuableSellerRunning: false, valuableSearchRunning: false });
    } else {
      const { valuableSelectedServers, valuableSelectedDownloads } = await Cor3CenterStore.get(["valuableSelectedServers", "valuableSelectedDownloads"]);
      const selectedServers = valuableSelectedServers || [];
      const selectedDownloads = valuableSelectedDownloads || [];
      if (selectedServers.length === 0 && selectedDownloads.length === 0) {
        addValuableLog("No servers or downloads selected for selling.", "warn");
        return;
      }
      valuableSellerRunning = true;
      updateValuableButtons();
      addValuableLog(`Starting Valuable Seller: ${selectedServers.length} server(s), ${selectedDownloads.length} download(s) selected.`, "info");
      await Cor3CenterStore.set({ valuableSellerRunning: true, valuableSearchRunning: false });
      try {
        const tab = await getCor3Tab();
        if (tab) {
          await Cor3CenterUi.send(tab.id, {
            action: "startValuableSeller",
            selectedServers,
            selectedDownloads
          });
        }
      } catch (e) {
        addValuableLog("Failed to start Valuable Seller: " + e.message, "error");
      }
    }
  });
  Cor3CenterStore.get("valuableDebugConsoleEnabled", (data) => {
    const enabled = !!data.valuableDebugConsoleEnabled;
    valuableDebugToggle.checked = enabled;
    valuableDebugConsole.style.display = enabled ? "" : "none";
    if (enabled) renderValuableDebugLogs();
  });
  valuableDebugToggle.addEventListener("change", () => {
    const enabled = valuableDebugToggle.checked;
    Cor3CenterStore.set({ valuableDebugConsoleEnabled: enabled });
    valuableDebugConsole.style.display = enabled ? "" : "none";
    if (enabled) renderValuableDebugLogs();
  });
  function addValuableLog(msg, level = "info") {
    valuableDebugLogs.push({ timestamp: (/* @__PURE__ */ new Date()).toISOString(), msg, level });
    if (valuableDebugLogs.length > VALUABLE_MAX_LOGS) valuableDebugLogs.shift();
    renderValuableDebugLogs();
    Cor3CenterStore.set({ valuableDebugLogs });
  }
  function formatLocalLogTime2(ts) {
    if (!ts) return "";
    var date = new Date(ts);
    if (isNaN(date.getTime())) return String(ts).slice(11, 19);
    return date.toLocaleTimeString(popupLocaleTag(), { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }
  function renderValuableDebugLogs() {
    if (valuableDebugLogs.length === 0) {
      valuableDebugLogsBody.replaceChildren(_h("div", { style: "color:var(--text-dim);" , "data-i18n-key": "popup.noLogsYet"}, popupMessage("popup.noLogsYet", undefined, "No logs yet.")));
      return;
    }
    const frag = document.createDocumentFragment();
    for (const log of valuableDebugLogs) {
      const row = document.createElement("div");
      let levelClass = "";
      if (log.level === "error") levelClass = " log-error";
      else if (log.level === "success") levelClass = " log-success";
      else if (log.level === "warn") levelClass = " log-warn";
      row.className = "debug-log-row" + levelClass;
      const displayTime = formatLocalLogTime2(log.timestamp) || log.time || "";
      row.appendChild(_h("span", { className: "log-time" }, "[" + displayTime + "]"));
      row.appendChild(document.createTextNode(" " + log.msg));
      frag.appendChild(row);
    }
    valuableDebugLogsBody.replaceChildren(frag);
    valuableDebugLogsBody.scrollTop = valuableDebugLogsBody.scrollHeight;
  }
  Cor3CenterStore.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.valuableServersData) {
      renderValuableServers(changes.valuableServersData.newValue);
    }
    if (changes.valuableDownloadsData) {
      renderValuableDownloads(changes.valuableDownloadsData.newValue);
    }
    if (changes.valuableMaintenanceData) {
      renderValuableMaintenance(changes.valuableMaintenanceData.newValue);
    }
    if (changes.forceMaintenanceInProgress && changes.forceMaintenanceInProgress.newValue) {
      const fm = changes.forceMaintenanceInProgress.newValue;
      if (fm.batch && fm.currentServerId) {
        const batchIds = fm.serverIds || [];
        batchIds.forEach((sid) => {
          const statusEl2 = valuableContentMaintenance.querySelector(`.maint-status[data-server-id="${sid}"]`);
          if (statusEl2 && !statusEl2.classList.contains("in-maintenance")) {
            statusEl2.style.background = sid === fm.currentServerId ? "var(--accent-orange)" : "var(--accent-light-cyan)";
            statusEl2.style.color = "var(--bg-primary)";
            statusEl2.style.textAlign = "center";
            statusEl2.style.justifySelf = "end";
            statusEl2.style.width = "80px";
            statusEl2.textContent = sid === fm.currentServerId ? popupMessage("popup.forcing", undefined, "FORCING...") : popupMessage("popup.queued", undefined, "QUEUED");
          }
        });
      }
    }
    if (changes.valuableForceMaintenanceServerDone && changes.valuableForceMaintenanceServerDone.newValue) {
      const sd = changes.valuableForceMaintenanceServerDone.newValue;
      const statusEl2 = valuableContentMaintenance.querySelector(`.maint-status[data-server-id="${sd.serverId}"]`);
      if (statusEl2) {
        statusEl2.classList.remove("upcoming", "in-progress");
        statusEl2.classList.add("in-maintenance");
        statusEl2.style.background = "";
        statusEl2.style.color = "";
        statusEl2.style.textAlign = "";
        statusEl2.style.justifySelf = "";
        statusEl2.style.width = "";
        setPopupMessage(statusEl2, "popup.inMaintenance", {}, "IN MAINTENANCE");
      }
    }
    if (changes.valuableForceMaintenanceDone) {
      Cor3CenterStore.remove("forceMaintenanceInProgress");
      const allCbs = valuableContentMaintenance.querySelectorAll(".maint-checkbox");
      const batchBtn = document.getElementById("maintForceSelectedBtn");
      allCbs.forEach((cb) => {
        cb.disabled = false;
        cb.checked = false;
      });
      if (batchBtn) {
        batchBtn.disabled = false;
        batchBtn.classList.remove("in-progress");
        setPopupMessage(batchBtn, "popup.forceSelected", {}, "Force selected!");
      }
    }
    if (changes.valuableSearchRunning) {
      valuableSearchRunning = !!changes.valuableSearchRunning.newValue;
      updateValuableButtons();
    }
    if (changes.valuableSellerRunning) {
      valuableSellerRunning = !!changes.valuableSellerRunning.newValue;
      updateValuableButtons();
    }
    if (changes.valuableDebugLogs) {
      valuableDebugLogs = changes.valuableDebugLogs.newValue || [];
      renderValuableDebugLogs();
    }
  });
  Cor3CenterStore.get(["valuableDebugLogs", "valuableSearchRunning", "valuableSellerRunning", "forceMaintenanceInProgress"], (data) => {
    if (data.valuableDebugLogs) {
      valuableDebugLogs = data.valuableDebugLogs;
      renderValuableDebugLogs();
    }
    if (data.valuableSearchRunning) {
      valuableSearchRunning = true;
      updateValuableButtons();
    }
    if (data.valuableSellerRunning) {
      valuableSellerRunning = true;
      updateValuableButtons();
    }
    if (data.forceMaintenanceInProgress && data.forceMaintenanceInProgress.batch) {
      var fm = data.forceMaintenanceInProgress;
      var batchIds = fm.serverIds || [];
      setTimeout(() => {
        batchIds.forEach((sid) => {
          const statusEl2 = valuableContentMaintenance.querySelector(`.maint-status[data-server-id="${sid}"]`);
          if (statusEl2 && !statusEl2.classList.contains("in-maintenance")) {
            statusEl2.classList.remove("upcoming");
            statusEl2.classList.add("in-progress");
            statusEl2.style.background = sid === fm.currentServerId ? "var(--accent-orange)" : "var(--accent-light-cyan)";
            statusEl2.style.color = "var(--bg-primary)";
            statusEl2.style.textAlign = "center";
            statusEl2.style.justifySelf = "end";
            statusEl2.style.width = "80px";
            statusEl2.textContent = sid === fm.currentServerId ? popupMessage("popup.forcing", undefined, "FORCING...") : popupMessage("popup.queued", undefined, "QUEUED");
          }
        });
        const allCbs = valuableContentMaintenance.querySelectorAll(".maint-checkbox");
        const batchBtn = document.getElementById("maintForceSelectedBtn");
        allCbs.forEach((cb) => {
          cb.disabled = true;
        });
        if (batchBtn) {
          batchBtn.disabled = true;
          batchBtn.classList.add("in-progress");
          setPopupMessage(batchBtn, "popup.forcing2", {}, "Forcing...");
        }
      }, 100);
    }
  });

  // Master switch keeps individual preferences intact. Resume needs a fresh game document.
  var centerPreferenceReady = false;
  var centerFullPreferenceReady = false;
  // A delayed account read can outlive the first popup initialization. Only
  // retry the two reads, and discard anything returned after this panel left.
  let preferenceReadTimer=null, preferenceReadGeneration=0;
  async function readAccountPreferences(generation,attempt=0){
    if(generation!==preferenceReadGeneration||centerFullPreferenceReady)return;
    try{
      await Cor3CenterUi.binding();
      if(generation!==preferenceReadGeneration)return;
      const values=await Cor3CenterStore.get(['autoUpdateMarkets','autoDailyHackEnabled']);
      // The scoped store checks the original binding again before resolving.
      if(generation!==preferenceReadGeneration)return;
      if(typeof values?.autoUpdateMarkets!=='boolean'||typeof values.autoDailyHackEnabled!=='boolean')throw Error('CENTER_ACCOUNT_NOT_READY');
      centerFullPreferenceReady=true;
      if(autoUpdateMarketsToggle){autoUpdateMarketsToggle.checked=values.autoUpdateMarkets;autoUpdateMarketsToggle.indeterminate=false;updateAutoUpdateMarketsStatus();}
      if(autoDailyHackToggle){autoDailyHackToggle.checked=values.autoDailyHackEnabled;autoDailyHackToggle.indeterminate=false;autoDailyHackToggle.disabled=!!state.isHelper;updateDailyHackStatusLabel(values.autoDailyHackEnabled);}
      renderMaster(state.isHelper);
    }catch(error){
      if(generation!==preferenceReadGeneration||attempt>=3||![
        'CENTER_RECEIVER_UNAVAILABLE','CENTER_PROBE_TIMEOUT','CENTER_ACCOUNT_NOT_READY',
        'CENTER_IDENTITY_SELECTOR_MISSING','CENTER_IDENTITY_HIDDEN','CENTER_STORE_TIMEOUT','CENTER_STORE_UNAVAILABLE'
      ].includes(error?.message))return;
      preferenceReadTimer=setTimeout(()=>{preferenceReadTimer=null;void readAccountPreferences(generation,attempt+1);},2500*2**attempt);
    }
  }
  window.addEventListener('pagehide',()=>{++preferenceReadGeneration;clearTimeout(preferenceReadTimer);preferenceReadTimer=null;});
  window.addEventListener('pageshow',e=>{if(e.persisted)void readAccountPreferences(preferenceReadGeneration);});
  function retryPagePreferences(){
    if(centerPreferenceReady)return;
    clearTimeout(masterReadRetry);
    masterReadRetry=null;
    masterReadAttempts=0;
    void refreshMasterAdmission();
  }
  Cor3CenterUi.onGamePage?.(retryPagePreferences);
  Cor3CenterUi.ready.then(result=>{
    if(!result)Cor3CenterUi.onBound?.(()=>{
      clearTimeout(preferenceReadTimer);
      preferenceReadTimer=null;
      void readAccountPreferences(++preferenceReadGeneration);
      retryPagePreferences();
    });
    void readAccountPreferences(0);
  });
  var helperModeToggle = document.getElementById("helperModeToggle");
  var helperStatus = document.getElementById("helperMasterStatus");
  if (helperStatus) setPopupMessage(helperStatus, "popup.settingsNotRead", {}, "Settings not read");
  function renderMasterUnknown(message, preserveMessage = false) {
    centerPreferenceReady=false;
    if(helperModeToggle){helperModeToggle.indeterminate=true;helperModeToggle.disabled=true;const parent=helperModeToggle.closest('label');if(parent)parent.style.filter='grayscale(1)';}
    for(const [id,label] of [['autoDecryptToggle','decryptStatus'],['autoIceWallToggle','iceWallStatus'],['autoSimpleDecryptToggle','simpleDecryptStatus']])showCenterPreferenceUnknown(document.getElementById(id),document.getElementById(label));
    document.querySelectorAll('.auto-decrypt-row input, .auto-choose-row input, .pinned-auto-refresh input').forEach(el=>el.disabled=true);
    if (helperStatus && !preserveMessage) {
      setPopupMessage(helperStatus, ...message);
      helperStatus.style.color = 'var(--text-secondary)';
    }
  }
  function renderMaster(paused, message, failed) {
    state.isHelper = paused;
    if (helperModeToggle) { helperModeToggle.checked = paused; helperModeToggle.indeterminate=false; helperModeToggle.closest("label")?.style.removeProperty("filter"); }
    if (helperStatus) {
      if (message) setPopupMessage(helperStatus, ...message);
      else if (paused) setPopupMessage(helperStatus, "popup.automationIsPausedPuzzlePreferencesCanBeSaved", {}, "Automation is paused. Puzzle preferences can still be saved. Game actions already submitted cannot be undone.");
      else setClockText(helperStatus, "");
      helperStatus.style.color = failed ? "var(--accent-red)" : "var(--text-secondary)";
    }
    document.querySelectorAll(".auto-decrypt-row input, .auto-choose-row input, .pinned-auto-refresh input, #autoDailyHackToggle").forEach(el => { el.disabled = paused || !centerFullPreferenceReady; });
    for (const id of ["autoDecryptToggle","autoIceWallToggle","autoSimpleDecryptToggle"]) { const el=document.getElementById(id); if(el) el.disabled=!centerPreferenceReady || el.indeterminate===true; }
  }
  // Global safety-flag read grants no account access or action.
  let masterReadRetry = null, masterReadAttempts = 0, masterReadGeneration = 0;
  globalThis.addEventListener?.('pagehide',()=>{++masterReadGeneration;clearTimeout(masterReadRetry);masterReadRetry=null;});
  globalThis.addEventListener?.('pageshow',event=>{if(event.persisted)void refreshMasterAdmission();});
  async function refreshMasterAdmission(preserveMessage = false) {
    const generation=++masterReadGeneration;
    if(helperModeToggle)helperModeToggle.disabled=true;
    try {
      const result=await Cor3SolverPopup.current();
      if(generation!==masterReadGeneration)return false;
      clearTimeout(masterReadRetry); masterReadRetry = null; masterReadAttempts = 0;
      centerPreferenceReady=true;
      if(!preserveMessage)renderMaster(result.values.helperMode);
      for(const [id,key,label] of [['autoDecryptToggle','autoDecryptEnabled','decryptStatus'],['autoIceWallToggle','autoIceWallEnabled','iceWallStatus'],['autoSimpleDecryptToggle','autoSimpleDecryptEnabled','simpleDecryptStatus']]){
        const el=document.getElementById(id);if(el){el.checked=result.values[key];el.indeterminate=false;el.disabled=false;el.closest('label')?.style.removeProperty('filter');statusLabel(document.getElementById(label),result.values[key]);}
      }
      if(helperModeToggle)helperModeToggle.disabled=false;
      return true;
    } catch (_) {
      if(generation!==masterReadGeneration)return false;
      renderMasterUnknown(["popup.pageSettingsUnconfirmed", {}, "The game page is unconfirmed. Settings have yet to be read."], preserveMessage);
      if (!masterReadRetry && masterReadAttempts++ < 8) masterReadRetry = setTimeout(() => {
        masterReadRetry = null; void refreshMasterAdmission();
      }, Math.min(4000, masterReadAttempts * 500));
      return false;
    }
  }
  refreshMasterAdmission();
  Cor3CenterStore.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.helperMode) refreshMasterAdmission();
  });
  if (helperModeToggle) helperModeToggle.addEventListener("change", async () => {
    const paused = helperModeToggle.checked;
    if (!await refreshMasterAdmission()) return;
    helperModeToggle.disabled = true;
    renderMaster(paused, paused ? ["popup.savingPause", {}, "Saving pause settings…"] : ["popup.savingResume", {}, "Saving resume settings…"]);
    try {
      const response = await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error(popupMessage("popup.masterCheckTimedOut", {}, "Background verification timed out. The outcome is unknown."))), 12000);
        Cor3SolverPopup.master(paused).then(value => { clearTimeout(timeout); resolve(value); }, error => { clearTimeout(timeout); reject(error); });
      });
      if (!response) throw new Error(popupMessage("popup.masterCheckNoResponse", {}, "The background process did not respond. The main switch is unconfirmed."));
      const missing = response.unconfirmed || [];
      const issues = response.issues || [];
      if (!response.ok) {
        const count = missing.length;
        const detail = issues.join(" ") || response.error || popupMessage("popup.gameContextsNotConfirmed", { count }, `${count} game contexts are unconfirmed. Check the page and open the extension again.`);
        renderMasterUnknown(["popup.masterPartlyConfirmed", { detail }, `Some changes are unconfirmed: ${detail}`]);
      } else {
        renderMaster(response.paused, response.paused
          ? ["popup.pauseSaved", {}, "Pause settings saved. Game actions already submitted cannot be undone."]
          : ["popup.resumeSaved", {}, "Puzzle automation can run using this page’s preferences. Other features verify the account separately."]);
      }
      if(centerFullPreferenceReady)await loadPinnedState();
    } catch (error) { renderMasterUnknown(["popup.masterSaveUnconfirmed", { detail: error.message }, `The change is unconfirmed: ${error.message}`]); }
    finally { await refreshMasterAdmission(true); }
  });

  // src/popup/fork-config.js
  var FORK_REPO = "RedeatI/cor3-relay";
  var FORK_REPO_URL = `https://github.com/${FORK_REPO}`;
  var FORK_RELEASES_URL = `${FORK_REPO_URL}/releases`;
  var FORK_DISPLAY_NAME = "COR3 Relay";
  var UPSTREAM_REPO = "Femtoce11/cor3-helper";
  var UPSTREAM_URL = `https://github.com/${UPSTREAM_REPO}`;

  // src/popup/version-info.js
  var checkUpdateBtn = document.getElementById("checkUpdateBtn");
  var updateResult = document.getElementById("updateResult");
  function compareVersions(v1, v2) {
    if (!v1 || !v2) return 0;
    const parse = (v) => {
      const stripped = String(v).replace(/^v/, "");
      const match = stripped.match(/^([\d.]+)(.*)$/);
      if (!match) return { parts: [0], suffix: stripped };
      return {
        parts: match[1].split(".").map((n) => parseInt(n) || 0),
        suffix: match[2] || ""
      };
    };
    const a = parse(v1);
    const b = parse(v2);
    const maxLength = Math.max(a.parts.length, b.parts.length);
    for (let i = 0; i < maxLength; i++) {
      const num1 = a.parts[i] || 0;
      const num2 = b.parts[i] || 0;
      if (num1 < num2) return -1;
      if (num1 > num2) return 1;
    }
    const hasSuffix1 = a.suffix.length > 0;
    const hasSuffix2 = b.suffix.length > 0;
    if (!hasSuffix1 && hasSuffix2) return -1;
    if (hasSuffix1 && !hasSuffix2) return 1;
    if (hasSuffix1 && hasSuffix2) return a.suffix.localeCompare(b.suffix);
    return 0;
  }
  function pickNewer(a, b) {
    if (!a) return b;
    if (!b) return a;
    return compareVersions(a, b) > 0 ? a : b;
  }
  async function getBundledVersions() {
    try {
      const resp = await fetch(chrome.runtime.getURL("versions.json"), { cache: "no-store" });
      if (!resp.ok) return null;
      return await resp.json();
    } catch (e) {
      return null;
    }
  }
  async function getReferenceVersions() {
    let remote = null;
    try {
      const resp = await fetch(`https://raw.githubusercontent.com/${FORK_REPO}/main/versions.json`, { cache: "no-store" });
      if (resp.ok) remote = await resp.json();
    } catch (e) {
    }
    const bundled = await getBundledVersions();
    if (!remote) return bundled;
    if (!bundled) return remote;
    return {
      web: pickNewer(bundled.web, remote.web),
      system: pickNewer(bundled.system, remote.system),
      patch: pickNewer(bundled.patch, remote.patch)
    };
  }
  let renderUpdateResult;
  function setUpdateResult(render) {
    renderUpdateResult = render;
    render();
  }
  function showUpdateMessage(key, english, color) {
    setUpdateResult(() => {
      const text = document.createElement("span");
      setPopupMessage(text, key, {}, english);
      updateResult.replaceChildren(text);
      updateResult.style.color = color;
    });
  }
  updateResult.setAttribute("role", "status");
  onLangChange(() => renderUpdateResult?.());
  checkUpdateBtn.addEventListener("click", async () => {
    if (checkUpdateBtn.disabled) return;
    checkUpdateBtn.disabled = true;
    showUpdateMessage("popup.releaseChecking", "Checking GitHub releases…", "var(--text-dim)");
    try {
      const response = await fetch(`https://api.github.com/repos/${FORK_REPO}/releases/latest`, {
        credentials: "omit",
        signal: AbortSignal.timeout(10000)
      });
      if (response.status === 403 || response.status === 429) {
        showUpdateMessage("popup.releaseRateLimited", "GitHub rejected the update check. Try again later.", "var(--accent-orange)");
        return;
      }
      if (!response.ok) throw new Error("Release lookup failed");
      const release = await response.json();
      const tag = typeof release?.tag_name === "string" ? release.tag_name : "";
      const match = /^v(\d{1,5}\.\d{1,5}\.\d{1,5})(?:-relay)?$/.exec(tag);
      if (!match || release.draft !== false || release.prerelease !== false) {
        throw new Error("Invalid public release metadata");
      }
      const manifest = chrome.runtime.getManifest();
      const display = /^(\d+(?:\.\d+){1,2})(-beta(?:\.\d+)?)?$/.exec(manifest.version_name || "");
      const installed = display?.[1] || manifest.version;
      const installedLabel = display?.[0] || installed;
      const published = match[1];
      const order = compareVersions(installed, published) || (display?.[2] ? -1 : 0);
      setUpdateResult(() => {
        const status = order < 0
          ? popupMessage("popup.updateAvailable", undefined, "Update available")
          : order > 0
            ? popupMessage("popup.installedVersionIsNewerThanThePublicRelease", undefined, "Installed version is newer than the public release")
            : popupMessage("popup.installedVersionMatchesThePublicRelease", undefined, "Installed version matches the public release");
        const link = document.createElement("a");
        link.href = `${FORK_RELEASES_URL}/tag/${tag}`;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        setPopupMessage(link, "popup.viewPublicRelease", undefined, "View public release");
        updateResult.replaceChildren(
          document.createTextNode(status + " · " + popupMessage("popup.installedAndPublicVersions", { installed: installedLabel, published }, `Installed v${installedLabel} / Public v${published}`)),
          document.createElement("br"),
          link
        );
        updateResult.style.color = order < 0 ? "var(--accent-orange)" : "var(--text-dim)";
      });
    } catch (e) {
      cor3LogError("popup.js", e, { action: "checkForUpdates" });
      showUpdateMessage("popup.releaseUnconfirmed", "Could not verify the public release. Try again later.", "var(--accent-red)");
    } finally {
      checkUpdateBtn.disabled = false;
    }
  });
  const installedVersion = chrome.runtime.getManifest();
  let renderedVersions = { extVersionName: installedVersion.version_name || installedVersion.version };
  let versionReadRevision = 0, versionReadRetry = null;
  function renderVersionInfo() {
    const versionSection = document.getElementById("versionInfoSection");
    if (!versionSection || !renderedVersions) return;
    const { extVersionName, finalWebVersion, finalSystemVersion, finalPatchVersion } = renderedVersions;
    const parts = [];
    const forkName = _h("span", { style: "color:var(--accent-cyan);" }, `(${FORK_DISPLAY_NAME})`);
    const versions = [
      [popupMessage("popup.web", undefined, "Web"), finalWebVersion],
      [popupMessage("popup.system", undefined, "System"), finalSystemVersion],
      [popupMessage("popup.patch", undefined, "Patch"), finalPatchVersion]
    ];
    for (const [label, value] of versions) {
      if (typeof value === "string" && value || Number.isFinite(value)) parts.push(` · ${label}: ${value}`);
    }
    const linkAttrs = { target: "_blank", rel: "noopener noreferrer", style: "color:var(--accent-cyan);" };
    versionSection.replaceChildren(
      document.createTextNode(`${popupMessage("popup.extension", undefined, "Extension")}: v${extVersionName} `), forkName, document.createTextNode(parts.join("")),
      _h("br"), _h("span", { style: "font-size:9px;color:var(--text-muted);" },
        popupMessage("popup.fork", undefined, "Fork") + ": ", _h("a", { ...linkAttrs, href: FORK_REPO_URL }, FORK_REPO),
        " · " + popupMessage("popup.upstream", undefined, "Upstream") + ": ", _h("a", { ...linkAttrs, href: UPSTREAM_URL }, UPSTREAM_REPO))
    );
    versionSection.style.display = "block";
  }
  onLangChange(renderVersionInfo);
  async function displayVersionInfo(retryCount = 0) {
    const versionSection = document.getElementById("versionInfoSection");
    if (!versionSection) return;
    const revision = ++versionReadRevision;
    clearTimeout(versionReadRetry);
    renderVersionInfo();
    let stored;
    try {
      stored = await Cor3CenterStore.get(["webVersion", "systemVersion", "patchVersion"]);
    } catch {
      return;
    }
    if (revision !== versionReadRevision) return;
    const { webVersion, systemVersion, patchVersion } = stored;
    let finalWebVersion = webVersion;
    let finalSystemVersion = systemVersion;
    let finalPatchVersion = patchVersion;
    if (!webVersion || !systemVersion || !patchVersion) {
      try {
        const tab = await getCor3Tab();
        if (tab) {
          const response = await Cor3CenterUi.send(tab.id, { action: "getVersionFallbacks" });
          if (revision !== versionReadRevision) return;
          if (response) {
            if (!finalWebVersion && response.webVersion) {
              finalWebVersion = response.webVersion;
              Cor3CenterStore.set({ webVersion: response.webVersion });
            }
            if (!finalSystemVersion && response.systemVersion) {
              finalSystemVersion = response.systemVersion;
              Cor3CenterStore.set({ systemVersion: response.systemVersion });
            }
            if (!finalPatchVersion && response.patchVersion) {
              finalPatchVersion = response.patchVersion;
              Cor3CenterStore.set({ patchVersion: response.patchVersion });
            }
          }
        }
      } catch (e) {
        console.log("[COR3 Helper] Could not get version fallbacks:", e);
      }
    }
    if (revision !== versionReadRevision) return;
    renderedVersions = { ...renderedVersions, finalWebVersion, finalSystemVersion, finalPatchVersion };
    renderVersionInfo();
    if ((!finalWebVersion || !finalSystemVersion || !finalPatchVersion) && retryCount < 5) {
      versionReadRetry = setTimeout(() => displayVersionInfo(retryCount + 1), 2e3);
    }
  }
  displayVersionInfo(0);
  async function autoCheckWebsiteUpdated() {
    const webVersionNotice = document.getElementById("webVersionNotice");
    const webVersionData = document.getElementById("webVersionData");
    const systemVersionNotice = document.getElementById("systemVersionNotice");
    const systemVersionData = document.getElementById("systemVersionData");
    const patchVersionNotice = document.getElementById("patchVersionNotice");
    const patchVersionData = document.getElementById("patchVersionData");
    if (!webVersionNotice || !webVersionData || !systemVersionNotice || !systemVersionData) return;
    try {
      const remote = await getReferenceVersions();
      if (!remote) return;
      const { webVersion, systemVersion, patchVersion } = await Cor3CenterStore.get(["webVersion", "systemVersion", "patchVersion"]);
      if (webVersion && remote.web) {
        const comparison = compareVersions(webVersion, remote.web);
        if (comparison > 0) {
          setPopupMessage(webVersionNotice, "popup.gameWebsiteVersionIsNewerThanTheExtension", undefined, "⚠️ Game website version is newer than the extension reference");
          webVersionNotice.style.display = "block";
          setPopupMessage(webVersionData, "popup.detectedAndReference", { detected: webVersion, reference: remote.web }, `Detected: ${webVersion} · Reference: ${remote.web}`);
          webVersionData.style.display = "block";
        }
      }
      if (systemVersion && remote.system) {
        const comparison = compareVersions(systemVersion, remote.system);
        if (comparison < 0) {
          setPopupMessage(systemVersionNotice, "popup.yourSystemVersionIsBehindTheExtensionReference", undefined, "⚠️ Your System version is behind the extension reference!");
          systemVersionNotice.style.display = "block";
          setPopupMessage(systemVersionData, "popup.targetSystemVersion", { reference: remote.system }, `Aim for ${remote.system} system version!`);
          systemVersionData.style.display = "block";
        }
      }
      if (patchVersion && remote.patch && patchVersionNotice && patchVersionData) {
        const comparison = compareVersions(patchVersion, remote.patch);
        if (comparison > 0) {
          setPopupMessage(patchVersionNotice, "popup.gamePatchVersionDiffersFromTheExtensionReference", undefined, "⚠️ Game patch version differs from the extension reference. Check patch notes!");
          patchVersionNotice.style.display = "block";
          setPopupMessage(patchVersionData, "popup.detectedAndReference", { detected: patchVersion, reference: remote.patch }, `Detected: ${patchVersion} · Reference: ${remote.patch}`);
          patchVersionData.style.display = "block";
        }
      }
    } catch (e) {
    }
  }
  autoCheckWebsiteUpdated();
  Cor3CenterStore.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.webVersion || changes.systemVersion || changes.patchVersion) {
      displayVersionInfo();
      autoCheckWebsiteUpdated();
    }
  });

  // src/popup/refresh-all.js
  var refreshAllBtn = document.getElementById("refreshAllBtn");
  var refreshDailyBtn2 = document.getElementById("refreshDailyBtn");
  var refreshExpeditionsBtn = document.getElementById("refreshExpeditionsBtn");
  var isRefreshing = false;
  refreshExpeditionsBtn.addEventListener("click", () => void requestExpeditions());
  async function refreshExpeditionsOnly() {
    if (!await requestExpeditions()) throw Error("EXPEDITION_REFRESH_UNCONFIRMED");
  }
  async function refreshInventoryOnly() {
    return requestCachedRefresh(inventoryContainer,"stashDataUpdatedAt",{action:"requestStash"},loadInventory);
  }
  async function refreshMercenariesOnly() {
    const received=await requestMercenaries();
    refreshAllTimestamps();
    return received;
  }
  async function refreshLoadoutOnly() {
    return requestCachedRefresh(loadoutHwContainer,"loadoutUpdatedAt",{action:"requestLoadout"},loadLoadout);
  }
  const sequence=[
    ['popup.dailyOps2',fetchDailyOps],['CORE',refreshMarket1Only],['D4RK',refreshMarket2Only],
    ['SOYUZ',refreshMarket3Only],['USOL',refreshMarket4Only],['popup.expeditions',refreshExpeditionsOnly],
    ['popup.inventory',refreshInventoryOnly],['popup.mercenaries',refreshMercenariesOnly],
    ['popup.archivedExpeditions',refreshArchivedOnly],['relay.nav.gear',refreshLoadoutOnly]
  ];
  const feedback=document.getElementById('refreshFeedback'),stepText=document.getElementById('refreshStep');
  const stopRefresh=document.getElementById('stopRefresh'),meter=document.getElementById('refreshProgress');
  let stopping=false,stepIndex=0,missed=[];
  function showRefreshStep(){
    const label=key=>key.includes('.')?popupMessage(key,{},key):key;
    if(feedback.hidden)return;
    const message=isRefreshing ? (stepIndex+1)+' / '+sequence.length+' · '+label(sequence[stepIndex][0])
      :popupMessage('relay.nav.checkRefresh',{},'Check refresh results')+' · '+missed.map(label).join(' · ');
    stepText.textContent=message;
  }
  onLangChange(showRefreshStep);
  stopRefresh.addEventListener('click',()=>{stopping=true;stopRefresh.disabled=true;});
  refreshAllBtn.addEventListener("click", async () => {
    if(isRefreshing)return;
    isRefreshing=true;stopping=false;missed=[];
    refreshAllBtn.classList.add("spinning");
    refreshAllBtn.disabled=true;
    refreshAllBtn.setAttribute('aria-busy','true');
    feedback.hidden=stopRefresh.hidden=stopRefresh.disabled=meter.hidden=false;
    feedback.dataset.review='false';
    meter.max=sequence.length;meter.value=0;
    try{
      for(let i=0;i<sequence.length;i++){
        if(i&&!stopping)await humanDelay();
        if(stopping)break;
        stepIndex=i;showRefreshStep();
        const [name,operation]=sequence[i];
        try{if(await operation()===false)missed.push(name);}
        catch(error){missed.push(name);cor3LogError('popup.js',error,{action:'refreshStep-'+name});}
        meter.value=i+1;
      }
    }finally{
      isRefreshing=false;
      refreshAllBtn.disabled=false;
      refreshAllBtn.removeAttribute('aria-busy');
      refreshAllBtn.classList.remove("spinning");
      stopRefresh.hidden=meter.hidden=true;
      feedback.hidden=!missed.length;
      feedback.dataset.review=String(!!missed.length);
      showRefreshStep();
      observeCenterRead(refreshAllTimestamps());
    }
  });
  // src/popup/auto-refresh.js
  async function sendAutoRefreshToContent2() {
    const tab = await getCor3Tab().catch(()=>null);
    if (tab) {
      Cor3CenterUi.send(tab.id, {
        action: "updateAutoRefresh",
        autoRefresh: state.autoRefresh
      }).catch(() => {
      });
    }
  }
  Cor3CenterStore.get("autoRefresh", (data) => {
    if (data.autoRefresh) state.autoRefresh = data.autoRefresh;
    sendAutoRefreshToContent2();
  });
  function checkAutoRefreshFromPopup() {
  }
  var { marketContainer: marketContainer2, darkMarketContainer: darkMarketContainer2, soyuzMarketContainer: soyuzMarketContainer2, usolMarketContainer: usolMarketContainer2 } = getMarketContainers();
  function updatePopupCountdowns(includeCollapsed = false) {
    if (document.hidden) return;
    const now = Date.now();
    const readings = new Map();
    const remaining = deadline => {
      if (!readings.has(deadline)) readings.set(deadline, formatTimeRemaining(deadline, now));
      return readings.get(deadline);
    };
    const visible = element => element && (includeCollapsed || !element.closest(".expandable-body:not(.open,.openExtended)"));
    const setReset = (element, deadline) => {
      if (!visible(element) || !deadline) return;
      const countdown = remaining(deadline);
      setPopupMessage(element, "popup.jobsResetRemaining", { remaining: countdown }, `⏳ Jobs Reset: ${countdown}`);
    };
    updateDailyTimer(now);
    for (const [container, selector, deadline] of [
      [marketContainer2, ".home-reset-timer", state.coreNextJobsResetAt],
      [darkMarketContainer2, ".dark-reset-timer", state.bmiNextJobsResetAt],
      [soyuzMarketContainer2, ".soyuz-reset-timer", state.soyuzNextJobsResetAt],
      [usolMarketContainer2, ".usol-reset-timer", state.usolNextJobsResetAt]
    ]) {
      if (visible(container) && deadline) setReset(container.querySelector(selector), deadline);
    }
    document.querySelectorAll(".exp-timer").forEach((el) => {
      if (!visible(el)) return;
      const endTime = state.expeditionEndTimes[el.dataset.expId];
      if (endTime) setClockText(el, remaining(endTime));
    });
    document.querySelectorAll(".auto-jobs-reset-timer").forEach(el => setReset(el, el.dataset.resetAt));
    updatePinnedTimerValues(now, remaining);
    expeditionRetryClock?.(now);
    if (inventorySectionBody.classList.contains("open")) specialistClock?.(now);
  }
  setInterval(() => {
    updatePopupCountdowns();
    checkAutoRefreshFromPopup();
  }, 1e3);
  // Reformat both the sentence and its localized duration before the next paint.
  onLangChange(() => updatePopupCountdowns(true));
  setInterval(() => {
    if (!document.hidden) refreshAllTimestamps();
  }, 3e4);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      expeditionWarningRevision++;
      renderExpeditionWarning();
      return;
    }
    updatePopupCountdowns(true);
    refreshAllTimestamps();
    observeCenterRead(loadExpeditionWarning());
  });

  // src/popup/storage-listeners.js
  Cor3CenterStore.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const [container, { phase, previous, key }] of cachedRefreshNotices) {
      if (phase === "unconfirmed" && key && confirmsCacheUpdate(changes[key], previous)) {
        showCachedRefresh(container, null);
      }
    }
    expeditionWarningChanged(changes.expeditionLaunchError);
    if (changes.expeditionsData) {
      observeCenterRead(loadExpeditions());
      refreshAllTimestamps();
    }
    if (changes.archivedExpeditionsData) {
      observeCenterRead(loadArchivedExpeditions());
    }
    if (changes.dailyOpsData) {
      observeCenterRead(loadCachedDailyOps());
      refreshAllTimestamps();
    }
  });

  // src/popup/index.js
  console.log("[COR3 Helper] popup modules loaded");
})();






