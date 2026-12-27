/* Expedition priorities for the native popup and sidebar. */
(() => {
  "use strict";
  const rules = Cor3ExpeditionPriority;
  const byId = id => document.getElementById(id);
  const fields = (prefix, pairs) => Object.fromEntries(Object.entries(pairs).map(([key, suffix]) => [key, byId(prefix + suffix)]));
  const merc = fields("mercPriority", {
    autoClaim:"AutoClaimToggle", autoDecide:"AutoDecideToggle", decideWhenManual:"ManualEventsToggle", autoChooseUsolFirst:"UsolFirstToggle", autoInsurance:"AutoInsuranceToggle", goal:"GoalSelect",
    ignoreEliteMerc:"IgnoreEliteToggle", autoChooseMerc:"CheapestToggle", mercenaryId:"MercenarySelect",
    locationConfigId:"LocationSelect", smartBudgetEnabled:"SmartBudgetToggle", applyMercCostLimiter:"CostLimiterToggle", maxMercCost:"MaxCostInput",
    decisionWeightsEnabled:"WeightsToggle", lootWeight:"LootWeightInput", riskWeight:"RiskWeightInput",
    getRidOfVeterans:"VeteransToggle", pauseBelowCredits:"PauseBelowCreditsToggle", minCredits:"MinCreditsInput"
  });
  const drone = fields("dronePriority", {
    autoClaim:"AutoClaimToggle", autoDecide:"AutoDecideToggle", decideWhenManual:"ManualEventsToggle", autoChooseLocation:"AutoChooseToggle",
    locationConfigId:"LocationSelect", missionId:"MissionSelect", fullChargeOnly:"FullChargeToggle",
    repairDurabilityThreshold:"DurabilityInput", repairTarget:"RepairTargetInput", lowBatteryThreshold:"LowBatteryInput",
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
  const configKeys = ["autoSendMerc", "autoDrone", "mercLaunchDecisionV1", "mercenariesData", "usolMercenariesData", "expeditionConfigData", "usolExpeditionConfigData", "droneData"];
  let cache = {};
  let loaded = false, readAttempted = false;
  let closed = false, parked = false, reading = null, readAgain = false, configGeneration = 0;
  const canReadConfig = () => !closed && !parked && document.visibilityState !== "hidden";
  const priorityForms = [
    ["autoSendMerc", "mercPriority", merc],
    ["autoDrone", "dronePriority", drone]
  ].map(([key, prefix, form]) => ({
    key, form, drafts: new Map(), feedbackRevision: 0, savingNumbers: false,
    goal: byId(prefix + "Goal"), status: byId(prefix + "SaveStatus"), saveNumbers: byId(prefix + "SaveNumbers")
  }));
  const setPreferenceMessage = (node, key, fallback, values) => {
    if (globalThis.Cor3UiLanguage?.setMessage) globalThis.Cor3UiLanguage.setMessage(node, key, values);
    else node.textContent = fallback;
  };
  const goalLabels = {
    value: ["c3.mercValue","Best value"],
    "market-highest": ["c3.copy.market-highest","Highest price by market (non-elite)"],
    default: ["c3.copy.use-current-rules", "Use current rules"],
    fast: ["c3.copy.prefer-shorter-missions", "Prefer shorter missions"],
    "low-risk": ["c3.copy.prefer-lower-risk", "Prefer lower risk"],
    economy: ["c3.copy.prefer-lower-cost", "Prefer lower cost"]
  };
  function renderGoals() {
    const selected=cache.autoSendMerc?.goal;
    const visible=loaded&&cache.autoSendMerc?.autoInsurance===true;
    byId("mercFixedCover").style.display=visible?"none":"";
    byId("mercAutoHelp").hidden=!visible;
    byId("mercValueHelp").hidden=!loaded||selected!=="value";
    const choices=Object.entries({...goalLabels, sprint:["c3.copy.renown-sprint","Renown sprint"]});
    const options=choices.map(([id,[key,fallback]])=>[id,globalThis.Cor3UiLanguage?.message?.(key)??fallback]);
    const signature=JSON.stringify(options);
    if(optionsRendered.get(merc.goal)!==signature){
      merc.goal.replaceChildren(...options.map(([id,text])=>new Option(text,id)));
      optionsRendered.set(merc.goal,signature);
    }
    merc.goal.value=loaded&&options.some(([id])=>id===selected)?selected:"default";
    const decision=loaded&&globalThis.Cor3MercenaryValue?.describe(cache.mercLaunchDecisionV1,(key,values)=>globalThis.Cor3UiLanguage?.message?.(key,values));
    byId("mercDecision").hidden=!decision;
    byId("mercDecision").textContent=decision||"";
    for (const section of priorityForms) {
      if (!readAttempted) {
        setPreferenceMessage(section.goal, "popup.readingExpeditions", "Reading expeditions…");
        continue;
      }
      if (!loaded) {
        setPreferenceMessage(section.goal, "popup.expeditionGoalUnavailable", "Saved goal unavailable. Reopen Relay from the game window.");
        continue;
      }
      const value = cache[section.key]?.goal;
      const label = value === "sprint"
        ? section.key === "autoDrone" ? ["c3.copy.endurance-cycling", "Endurance cycling"] : ["c3.copy.renown-sprint", "Renown sprint"]
        : Object.hasOwn(goalLabels, value) ? goalLabels[value] : goalLabels.default;
      const goal = globalThis.Cor3UiLanguage?.message?.(label[0]) ?? label[1];
      setPreferenceMessage(section.goal, "popup.expeditionGoalCurrent", "Saved goal: " + goal, { goal });
    }
  }
  globalThis.Cor3UiLanguage?.onChanged?.(renderGoals);
  function updateNumberButton(section) {
    section.saveNumbers.hidden = section.drafts.size === 0;
    section.saveNumbers.disabled = !loaded || section.savingNumbers || section.drafts.size === 0;
  }
  function showSaveStatus(section, key, fallback) {
    section.status.hidden = false;
    setPreferenceMessage(section.status, key, fallback);
  }
  function render() {
    const mercRules = { ...rules.normalizeMercPriority(cache.autoSendMerc), ...rules.normalizeDecisionPriority(cache.autoSendMerc),
      smartBudgetEnabled: cache.autoSendMerc?.smartBudgetEnabled === true };
    const droneRules = { ...rules.normalizeDronePriority(cache.autoDrone), ...rules.normalizeDecisionPriority(cache.autoDrone) };
    for (const section of priorityForms) {
      const { form, drafts } = section;
      const values = section.key === "autoDrone" ? droneRules : mercRules;
      for (const [key, el] of Object.entries(form)) {
        if (el.type === "checkbox") el.checked = values[key];
        if (el.type === "number" && !drafts.has(key)) el.value = values[key];
        el.disabled = !loaded;
      }
      form.decideWhenManual.disabled ||= !values.autoDecide;
      form.lootWeight.disabled ||= !values.decisionWeightsEnabled;
      form.riskWeight.disabled ||= !values.decisionWeightsEnabled;
      updateNumberButton(section);
    }
    renderGoals();
    const mercenaries = [cache.mercenariesData, cache.usolMercenariesData].flatMap(data =>
      Array.isArray(data) ? data : [...array(data?.mercenaries), ...array(data?.eliteSlots).map(slot => slot?.mercenary)]);
    setOptions(merc.mercenaryId, mercenaries.filter(Boolean).map(m => ({ id: m.id, name: m.callsign || m.name })), mercRules.mercenaryId);
    setOptions(merc.locationConfigId, [cache.expeditionConfigData, cache.usolExpeditionConfigData].flatMap(data => array(data?.locations)), mercRules.locationConfigId);
    const locations = array(cache.droneData?.locations);
    setOptions(drone.locationConfigId, locations, droneRules.locationConfigId);
    setOptions(drone.missionId, array(locations.find(loc => loc?.id === droneRules.locationConfigId)?.missions), droneRules.missionId);
    byId("dronePriorityDestinationRow").style.display = droneRules.autoChooseLocation ? "none" : "";
    merc.autoChooseMerc.disabled ||= mercRules.goal === "market-highest";
    merc.ignoreEliteMerc.disabled ||= mercRules.goal === "market-highest";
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
      readAttempted = true;
      cache = data || {};
      loaded = data != null;
      render();
    } while (readAgain && canReadConfig());
  }
  const missionNotice = byId("dronePriorityMissionNotice");
  let writes = Promise.resolve();
  function savePreference(section, write, onFinish) {
    const revision = ++section.feedbackRevision;
    showSaveStatus(section, "popup.expeditionPreferenceSaving", "Saving settings…");
    writes = writes.then(async () => {
      if (closed) return;
      let saved = false;
      let reopen = false;
      if (!parked) {
        try { saved = await write() !== false; }
        catch (error) { reopen = ["CENTER_UI_REOPEN_REQUIRED", "CENTER_STORE_UNBOUND", "CENTER_BINDING_UNAVAILABLE"].includes(error?.message); }
      }
      if (closed) return;
      onFinish?.(saved);
      if (revision === section.feedbackRevision) {
        if (saved) showSaveStatus(section, "popup.expeditionPreferenceSaved", "Settings saved. Check the mission list for dispatch status.");
        else if (reopen) showSaveStatus(section, "binding.reopen", "The account or page changed. Close and reopen the COR3 Relay panel.");
        else showSaveStatus(section, "popup.expeditionPreferenceSaveFailed", "Save unconfirmed. Check the current settings before trying again.");
      }
      read();
    });
  }
  function validateRepairPair(show) {
    const start = Number(drone.repairDurabilityThreshold.value), target = Number(drone.repairTarget.value);
    const valid = Number.isInteger(start) && Number.isInteger(target) && start >= 1 && target > start && target <= 100;
    const warning = byId("dronePriorityTargetWarning");
    warning.hidden = valid || !show;
    for (const field of [drone.repairDurabilityThreshold, drone.repairTarget]) field.setAttribute?.("aria-invalid", String(!warning.hidden));
    return valid;
  }
  function saveNumbers(section) {
    if (section.saveNumbers.disabled) return;
    const draft = new Map(section.drafts), patch = {};
    for (const [key, value] of draft) {
      const element = section.form[key];
      const number = value === "" ? NaN : Number(value);
      if (!Number.isFinite(number)) {
        showSaveStatus(section, "popup.expeditionInvalidNumber", "Enter a valid number in each edited field.");
        return;
      }
      patch[key] = Math.min(Number(element.max), Math.max(Number(element.min), Math.round(number)));
    }
    if (section.key === "autoDrone" && (draft.has("repairTarget") || draft.has("repairDurabilityThreshold")) && !validateRepairPair(true)) return;
    section.savingNumbers = true;
    updateNumberButton(section);
    savePreference(section, () => Cor3CenterStore.update(section.key, patch), saved => {
      if (saved) for (const [key, value] of draft) if (section.drafts.get(key) === value) section.drafts.delete(key);
      section.savingNumbers = false;
      updateNumberButton(section);
    });
  }
  for (const section of priorityForms) {
    const { key: storageKey, form } = section;
    section.saveNumbers.addEventListener("click", () => saveNumbers(section));
    for (const [key, element] of Object.entries(form)) {
      if (element.type === "number") {
        const repairPair = storageKey === "autoDrone" && ["repairDurabilityThreshold", "repairTarget"].includes(key);
        if (repairPair) element.addEventListener("blur", () => validateRepairPair(true));
        element.addEventListener("input", () => {
          if (repairPair) validateRepairPair(false);
          if (!loaded) return;
          section.drafts.set(key, element.value);
          ++section.feedbackRevision;
          updateNumberButton(section);
          showSaveStatus(section, "popup.expeditionNumberDraft", "Numbers have changed. Save them before closing this panel.");
        });
        element.addEventListener("keydown", event => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          saveNumbers(section);
        });
        continue;
      }
      element.addEventListener("change", () => {
        if (!loaded) return;
        const value = element.type === "checkbox" ? element.checked : element.value;
        if(key==="goal"&&!Object.hasOwn(goalLabels,value)&&value!=="sprint")return;
        const choosesMission = storageKey === "autoDrone" && key === "missionId";
        const location = choosesMission ? drone.locationConfigId.value || null : null;
        if (storageKey === "autoDrone" && (key === "locationConfigId" || choosesMission)) missionNotice.hidden = true;
        if (storageKey === "autoDrone" && key === "locationConfigId") {
          const missions = array(array(cache.droneData?.locations).find(row => row?.id === value)?.missions);
          setOptions(drone.missionId, missions, null);
        }
        savePreference(section, async () => {
          const patch = { [key]: value };
          if (storageKey === "autoDrone" && key === "locationConfigId") patch.missionId = "";
          if (choosesMission) {
            const result = await Cor3CenterStore.updateDroneAtLocation({ missionId: value || null }, location);
            if (!closed && result?.updated !== true) missionNotice.hidden = false;
            return result?.updated === true;
          } else await Cor3CenterStore.update(storageKey,patch);
        });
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
  let logView = null;
  const wantsLog = () => canReadConfig() && toggle.checked;
  const logLanguage = globalThis.Cor3UiLanguage;
  function logCopy(key, fallback, values) {
    const text = logLanguage?.message?.(key, values);
    return typeof text === "string" && text !== key ? text : fallback;
  }
  function renderLog() {
    if (!wantsLog() || !logView) return;
    const entries = logView.entries;
    let text = logView.unavailable
      ? logCopy("popup.expeditionEventsUnavailable", "The expedition log for this page is unavailable.")
      : logCopy("popup.noExpeditionEvents", "No expedition events on this page yet.");
    if (entries?.length) {
      const tag = logLanguage?.locale?.()?.formatTag || "en-US";
      text = entries.map(entry => {
        const event = entry.code === "game-lock" && Number.isSafeInteger(entry.unlockAt) && Math.abs(entry.unlockAt)<=8.64e15
          ? logCopy("c3.job.gameLockEvent",entry.text,{time:new Date(entry.unlockAt).toLocaleTimeString(tag,{hour12:false})})
          : logCopy("c3.status.event." + entry.code, entry.text);
        const reason = entry.reason && logCopy("c3.status.reason." + entry.reason, "");
        const content = reason && event !== entry.text
          ? logCopy("c3.status.event-with-reason", event + ": " + reason, { event, reason }) : event;
        return new Date(entry.at).toLocaleTimeString(tag, { hour12: false }) + " " + content;
      }).join("\n");
    }
    body.style.whiteSpace = "pre-wrap";
    if (body.textContent !== text) body.textContent = text;
  }
  const releaseLogLanguage = logLanguage?.onChanged?.(renderLog);
  function cancelLog() {
    ++logGeneration;
    logView = null;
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
    let result;
    try {
      const binding = await Cor3CenterUi.pinnedBinding();
      if (generation !== logGeneration || !wantsLog()) return;
      const response = await Cor3CenterUi.send(binding.tabId, { action: "cor3ExpeditionReadLog" });
      if (response?.documentId !== binding.documentId || !Array.isArray(response.entries)) throw Error("STALE_DOCUMENT");
      result = { entries: response.entries.filter(entry => Number.isFinite(entry?.at) &&
        Math.abs(entry.at) <= 8.64e15 && typeof entry.text === "string") };
    } catch {
      result = { unavailable: true };
    } finally {
      readingLog = false;
      if (generation === logGeneration && wantsLog() && result) {
        logView = result;
        renderLog();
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
    releaseLogLanguage?.();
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
