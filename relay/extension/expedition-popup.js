/* Expedition priorities for the native popup and sidebar. */
(() => {
  "use strict";
  const rules = Cor3ExpeditionPriority;
  const byId = id => document.getElementById(id);
  const fields = (prefix, pairs) => Object.fromEntries(Object.entries(pairs).map(([key, suffix]) => [key, byId(prefix + suffix)]));
  const merc = fields("mercPriority", {
    autoClaim:"AutoClaimToggle", autoDecide:"AutoDecideToggle", autoChooseUsolFirst:"UsolFirstToggle",
    ignoreEliteMerc:"IgnoreEliteToggle", autoChooseMerc:"CheapestToggle", mercenaryId:"MercenarySelect",
    locationConfigId:"LocationSelect", smartBudgetEnabled:"SmartBudgetToggle", applyMercCostLimiter:"CostLimiterToggle", maxMercCost:"MaxCostInput",
    decisionWeightsEnabled:"WeightsToggle", lootWeight:"LootWeightInput", riskWeight:"RiskWeightInput",
    getRidOfVeterans:"VeteransToggle", pauseBelowCredits:"PauseBelowCreditsToggle", minCredits:"MinCreditsInput"
  });
  const drone = fields("dronePriority", {
    autoClaim:"AutoClaimToggle", autoDecide:"AutoDecideToggle", autoChooseLocation:"AutoChooseToggle",
    locationConfigId:"LocationSelect", missionId:"MissionSelect", fullChargeOnly:"FullChargeToggle",
    repairDurabilityThreshold:"DurabilityInput", lowBatteryThreshold:"LowBatteryInput",
    repairOnLowBattery:"RepairOnLowBatteryToggle", pauseOnRepairFail:"PauseOnFailToggle",
    decisionWeightsEnabled:"WeightsToggle", lootWeight:"LootWeightInput", riskWeight:"RiskWeightInput"
  });
  for (const prefix of ["mercPriority", "dronePriority"]) {
    byId(prefix + "Toggle").addEventListener("click", () => {
      byId(prefix + "Toggle").classList.toggle("open");
      byId(prefix + "Body").classList.toggle("open");
    });
  }

  const optionsRendered = new WeakMap();
  const array = value => Array.isArray(value) ? value : [];
  function setOptions(control, values, selected) {
    const rows = new Map();
    for (const value of values) if (value?.id) rows.set(value.id, value.name || value.id);
    if (selected && !rows.has(selected)) rows.set(selected, selected);
    const signature = JSON.stringify([...rows]);
    if (optionsRendered.get(control) !== signature) {
      optionsRendered.set(control, signature);
      const automatic = new Option("Automatic", "");
      globalThis.Cor3UiLanguage?.setMessage(automatic, "popup.expeditionAutomatic");
      control.replaceChildren(automatic);
      for (const [id, name] of rows) control.append(new Option(name, id));
    }
    if (control.value !== (selected || "")) control.value = selected || "";
  }
  const configKeys = ["autoSendMerc", "autoDrone", "mercenariesData", "usolMercenariesData", "expeditionConfigData", "usolExpeditionConfigData", "droneData"];
  let cache = {};
  let loaded = false;
  let closed = false, parked = false, reading = null, readAgain = false, configGeneration = 0;
  const canReadConfig = () => !closed && !parked && document.visibilityState !== "hidden";
  function render() {
    const mercRules = { ...rules.normalizeMercPriority(cache.autoSendMerc), ...rules.normalizeDecisionPriority(cache.autoSendMerc),
      smartBudgetEnabled: cache.autoSendMerc?.smartBudgetEnabled === true };
    const droneRules = { ...rules.normalizeDronePriority(cache.autoDrone), ...rules.normalizeDecisionPriority(cache.autoDrone) };
    for (const [form, values] of [[merc, mercRules], [drone, droneRules]]) {
      for (const [key, el] of Object.entries(form)) {
        if (el.type === "checkbox") el.checked = values[key];
        if (el.type === "number") el.value = values[key];
        el.disabled = !loaded;
      }
      form.lootWeight.disabled ||= !values.decisionWeightsEnabled;
      form.riskWeight.disabled ||= !values.decisionWeightsEnabled;
    }
    const mercenaries = [cache.mercenariesData, cache.usolMercenariesData].flatMap(data =>
      Array.isArray(data) ? data : [...array(data?.mercenaries), ...array(data?.eliteSlots).map(slot => slot?.mercenary)]);
    setOptions(merc.mercenaryId, mercenaries.filter(Boolean).map(m => ({ id: m.id, name: m.callsign || m.name })), mercRules.mercenaryId);
    setOptions(merc.locationConfigId, [cache.expeditionConfigData, cache.usolExpeditionConfigData].flatMap(data => array(data?.locations)), mercRules.locationConfigId);
    const locations = array(cache.droneData?.locations);
    setOptions(drone.locationConfigId, locations, droneRules.locationConfigId);
    setOptions(drone.missionId, array(locations.find(loc => loc?.id === droneRules.locationConfigId)?.missions), droneRules.missionId);
    byId("dronePriorityDestinationRow").style.display = droneRules.autoChooseLocation ? "none" : "";
    merc.maxMercCost.disabled ||= !mercRules.applyMercCostLimiter;
    merc.minCredits.disabled ||= !mercRules.pauseBelowCredits;
  }
  function read() {
    if (!canReadConfig()) return;
    if (reading) {
      readAgain = true;
      return;
    }
    reading = readSnapshots().finally(() => {
      reading = null;
      if (readAgain && canReadConfig()) read();
    });
  }
  async function readSnapshots() {
    do {
      readAgain = false;
      const generation = configGeneration;
      let data;
      try { data = await Cor3CenterStore.get(configKeys); } catch {}
      if (!canReadConfig()) return;
      if (generation !== configGeneration) continue;
      cache = data || {};
      loaded = data != null;
      render();
    } while (readAgain && canReadConfig());
  }
  const missionNotice = byId("dronePriorityMissionNotice");
  let writes = Promise.resolve();
  for (const [storageKey, form] of [["autoSendMerc", merc], ["autoDrone", drone]]) {
    for (const [key, element] of Object.entries(form)) {
      element.addEventListener("change", () => {
        if (!loaded) return;
        const value = element.type === "checkbox" ? element.checked : element.type === "number"
          ? Math.min(Number(element.max), Math.max(Number(element.min), Math.round(element.valueAsNumber)))
          : element.value;
        if (typeof value === "number" && !Number.isFinite(value)) { render(); return; }
        const choosesMission = storageKey === "autoDrone" && key === "missionId";
        const location = choosesMission ? drone.locationConfigId.value || null : null;
        if (storageKey === "autoDrone" && (key === "locationConfigId" || choosesMission)) missionNotice.hidden = true;
        if (storageKey === "autoDrone" && key === "locationConfigId") {
          const missions = array(array(cache.droneData?.locations).find(row => row?.id === value)?.missions);
          setOptions(drone.missionId, missions, null);
        }
        writes = writes.then(async () => {
          if (closed) return;
          const patch = { [key]: value };
          if (storageKey === "autoDrone" && key === "locationConfigId") patch.missionId = "";
          if (choosesMission) {
            const result = await Cor3CenterStore.updateDroneAtLocation({ missionId: value || null }, location);
            if (!closed && result?.updated !== true) missionNotice.hidden = false;
          } else await Cor3CenterStore.update(storageKey,patch);
        }).catch(() => {}).then(read);
      });
    }
  }
  function changeConfig(changes) {
    if (configKeys.some(key => Object.hasOwn(changes, key))) {
      ++configGeneration;
      read();
    }
  }
  Cor3CenterStore.onChanged.addListener(changeConfig);
  render();
  void read();

  const toggle = byId("autoExpDebugToggle");
  const consoleBox = byId("autoExpDebugConsole");
  const body = byId("expDebugLogsBody");
  let timer = null, logGeneration = 0, readingLog = false;
  const wantsLog = () => canReadConfig() && toggle.checked;
  function cancelLog() {
    ++logGeneration;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }
  function scheduleLog(delay) {
    if (!wantsLog() || timer !== null || readingLog) return;
    timer = setTimeout(() => {
      timer = null;
      void readLog();
    }, delay);
  }
  async function readLog() {
    if (!wantsLog() || readingLog) return;
    const generation = logGeneration;
    readingLog = true;
    let text;
    try {
      const binding = await Cor3CenterUi.pinnedBinding();
      if (generation !== logGeneration || !wantsLog()) return;
      const response = await Cor3CenterUi.send(binding.tabId, { action: "cor3ExpeditionReadLog" });
      if (response?.documentId !== binding.documentId || !Array.isArray(response.entries)) throw Error("STALE_DOCUMENT");
      text = response.entries.map(entry => new Date(entry.at).toLocaleTimeString("zh-CN", { hour12: false }) + " " + entry.text).join("\n") || "当前页暂无远征事件";
    } catch {
      text = "当前游戏页日志不可用";
    } finally {
      readingLog = false;
      if (generation === logGeneration && wantsLog() && text !== undefined) {
        body.style.whiteSpace = "pre-wrap";
        if (body.textContent !== text) body.textContent = text;
      }
      scheduleLog(generation === logGeneration ? 2000 : 0);
    }
  }
  function updateLog() {
    cancelLog();
    scheduleLog(0);
  }
  toggle.addEventListener("change", () => {
    consoleBox.style.display = toggle.checked ? "" : "none";
    updateLog();
  });
  function visibilityChanged() {
    ++configGeneration;
    if (canReadConfig()) read();
    else {
      loaded = false;
      render();
    }
    updateLog();
  }
  function pauseView(event) {
    if (event?.isTrusted === false) return;
    if (event?.persisted === true) {
      parked = true;
      visibilityChanged();
      return;
    }
    closed = true;
    cancelLog();
    document.removeEventListener("visibilitychange", visibilityChanged);
    window.removeEventListener("pagehide", pauseView);
    window.removeEventListener("pageshow", restoreView);
    Cor3CenterStore.onChanged.removeListener(changeConfig);
  }
  function restoreView(event) {
    if (event?.isTrusted === false || !event?.persisted || !parked) return;
    parked = false;
    visibilityChanged();
  }
  document.addEventListener("visibilitychange", visibilityChanged);
  window.addEventListener("pagehide", pauseView);
  window.addEventListener("pageshow", restoreView);
})();
