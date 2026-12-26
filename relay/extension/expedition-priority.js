/* Expedition selection from 1.10.5n, with cost and destination constraints. */
(() => {
  "use strict";
  const DEFAULT_MAX_MERC_COST = 15000, DEFAULT_REPAIR_DURABILITY = 60, DEFAULT_LOW_BATTERY = 30;
  const DEFAULT_LOOT_WEIGHT = 1, DEFAULT_RISK_WEIGHT = -5;
  const MANUAL_FALLBACK_WARNING = "Pinned mercenary unavailable under current rules; using automatic selection.";
  const goals = globalThis.Cor3ExpeditionGoals;
  function own(record, key) {
    return record && Object.hasOwn(record, key) ? record[key] : null;
  }
  function bool(value, fallback) {
    return typeof value === "boolean" ? value : fallback;
  }
  function intInRange(value, fallback, min, max) {
    if (value === void 0 || value === null || value === "") return fallback;
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  }
  function idOrNull(value) {
    const s = String(value == null ? "" : value).trim();
    return s || null;
  }
  function normalizeMercPriority(raw) {
    const s = raw || {};
    return {
      goal: s.goal === "market-highest" || s.goal === "value" ? s.goal : goals?.normalize(s.goal) ?? "default",
      autoChooseMerc: bool(s.autoChooseMerc, false),
      // false = existing 4-tier policy
      autoChooseUsolFirst: bool(s.autoChooseUsolFirst, true),
      // true = existing USOL preference
      ignoreEliteMerc: bool(s.ignoreEliteMerc, false),
      smartBudgetEnabled: bool(s.smartBudgetEnabled, false),
      ...(s.autoInsurance===true?{autoInsurance:true}:{}),
      applyMercCostLimiter: bool(s.applyMercCostLimiter, false),
      maxMercCost: intInRange(s.maxMercCost, DEFAULT_MAX_MERC_COST, 0, 999999),
      mercenaryId: idOrNull(s.mercenaryId),
      mercenaryName: String(s.mercenaryName == null ? "" : s.mercenaryName).slice(0, 80),
      autoClaim: bool(s.autoClaim, true),
      autoDecide: bool(s.autoDecide, true),
      decideWhenManual: s.decideWhenManual === true,
      locationConfigId: idOrNull(s.locationConfigId),
      pauseBelowCredits: bool(s.pauseBelowCredits, false),
      // off by default (progressive)
      minCredits: intInRange(s.minCredits, 0, 0, Number.MAX_SAFE_INTEGER)
    };
  }
  function selectExpeditionLocation(config, rawPriority, defaultNames) {
    const p = normalizeMercPriority(rawPriority);
    if (!config || !Array.isArray(config.locations) || config.locations.length === 0) return null;
    const names = Array.isArray(defaultNames) ? defaultNames : [];
    let loc = p.locationConfigId ? config.locations.find((l) => l && l.id === p.locationConfigId) : null;
    if (p.locationConfigId) return loc || null;
    if (!loc) loc = config.locations.find((l) => l && names.includes(l.name));
    if (!loc) loc = config.locations[0];
    return loc || null;
  }
  function normalizeDronePriority(raw) {
    const s = raw || {};
    const threshold = intInRange(s.repairDurabilityThreshold, DEFAULT_REPAIR_DURABILITY, 1, 99);
    return {
      goal: goals?.normalize(s.goal) ?? "default",
      // These two gates are read by the content side as `=== false`, so a
      // missing value MUST normalize to true — otherwise the popup renders
      // them unchecked and writes back false on the next settings change.
      autoClaim: bool(s.autoClaim, true),
      autoDecide: bool(s.autoDecide, true),
      decideWhenManual: s.decideWhenManual === true,
      autoChooseLocation: bool(s.autoChooseLocation, true),
      locationConfigId: idOrNull(s.locationConfigId),
      missionId: idOrNull(s.missionId),
      fullChargeOnly: bool(s.fullChargeOnly, false),
      repairDurabilityThreshold: threshold,
      repairTarget: Math.max(threshold + 1, intInRange(s.repairTarget, 100, 2, 100)),
      lowBatteryThreshold: intInRange(s.lowBatteryThreshold, DEFAULT_LOW_BATTERY, 1, 99),
      repairOnLowBattery: bool(s.repairOnLowBattery, true),
      pauseOnRepairFail: bool(s.pauseOnRepairFail, true)
    };
  }
  function normalizeDecisionPriority(raw) {
    const s = raw || {};
    return {
      decisionWeightsEnabled: bool(s.decisionWeightsEnabled, false),
      lootWeight: intInRange(s.lootWeight, DEFAULT_LOOT_WEIGHT, -99, 99),
      riskWeight: intInRange(s.riskWeight, DEFAULT_RISK_WEIGHT, -99, 99),
      getRidOfVeterans: bool(s.getRidOfVeterans, false)
    };
  }
  function finiteOr(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  function nameOf(merc) {
    return String(merc.callsign || merc.name || "");
  }
  function compareMerc(a, b, policy, quote) {
    const left = a.merc, right = b.merc;
    if (!policy.autoChooseMerc) {
      const elite = Number(!!right._isElite) - Number(!!left._isElite);
      if (elite) return elite;
    }
    if (policy.autoChooseUsolFirst) {
      const market = Number(right._market === "usol") - Number(left._market === "usol");
      if (market) return market;
    }
    const costA = quote(a).total ?? Infinity;
    const costB = quote(b).total ?? Infinity;
    if (costA !== costB) return costA - costB;
    const riskA = finiteOr(own(a.config, "riskScore"), 0);
    const riskB = finiteOr(own(b.config, "riskScore"), 0);
    if (riskA !== riskB) return riskA - riskB;
    return nameOf(left).localeCompare(nameOf(right));
  }
  function bestBy(candidates, compare) {
    let best = null;
    for (const candidate of candidates) {
      if (best === null || compare(candidate, best) < 0) best = candidate;
    }
    return best;
  }
  function balanceBudget(policy, credits) {
    const reserve = policy.pauseBelowCredits ? policy.minCredits : 0;
    if (!policy.smartBudgetEnabled && reserve === 0) return null;
    if (!Number.isSafeInteger(credits) || credits < 0) return {reason:'credit-unknown'};
    if (credits < reserve) return {reason:'credit-floor'};
    const spendable = credits - reserve;
    const cap = policy.smartBudgetEnabled ? globalThis.Cor3ExpeditionCost?.smartSpendableLimit?.(spendable) : spendable;
    if (!Number.isSafeInteger(cap)) return {reason:'credit-unknown'};
    return {reserve,maxTotalCost:policy.applyMercCostLimiter ? Math.min(cap,policy.maxMercCost) : cap};
  }
  function mercLaunchBudget(rawPriority, credits) {
    return balanceBudget(normalizeMercPriority(rawPriority), credits);
  }
  function selectMercenary(allMercs, configs, rawPriority, credits) {
    const p = normalizeMercPriority(rawPriority);
    const budget = balanceBudget(p,credits);
    if (budget?.reason) return {id:null,merc:null,reason:budget.reason,warning:''};
    const maxTotalCost = budget?.maxTotalCost ?? (p.applyMercCostLimiter?p.maxMercCost:null);
    const quotes = configs || {};
    const list = Array.isArray(allMercs) ? allMercs : [];
    const quoteMemo = new Map();
    const quoteKey = merc => merc._quoteKey || merc.id;
    function quote({ config, merc }) {
      const key = quoteKey(merc);
      if (!quoteMemo.has(key)) {
        const cost = globalThis.Cor3ExpeditionCost?.totalCostInfo(config);
        if (cost) {
          quoteMemo.set(key, cost);
        } else {
          const raw = own(config, "totalCost");
          const total = typeof raw === "number" || typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
          const explicit = Number.isFinite(total) && total >= 0;
          quoteMemo.set(key, { total: explicit ? total : null, explicit });
        }
      }
      return quoteMemo.get(key);
    }
    const highest = p.goal === "market-highest";
    const available = [];
    for (const merc of list) {
      if (!merc || merc.status !== "AVAILABLE" || typeof merc.id !== "string" || !merc.id || !Object.hasOwn(quotes, quoteKey(merc))) continue;
      if (((highest || p.ignoreEliteMerc) && merc._isElite) || (p.locationConfigId && merc._locationUnavailable)) continue;
      const config = quotes[quoteKey(merc)];
      if (!config || typeof config !== "object") continue;
      const candidate = { merc, config };
      if(p.autoInsurance){
        const base=globalThis.Cor3MercenaryValue?.baseline(config);
        if(!base||Number.isSafeInteger(credits)&&base.total>credits)continue;
      }
      if(p.goal==='value'){
        const metric=globalThis.Cor3MercenaryValue?.metrics(config);
        if(!metric||metric.failure===100||Number.isSafeInteger(credits)&&metric.total>credits)continue;
      }
      if (maxTotalCost !== null || highest || p.goal === "sprint") {
        const cost = quote(candidate);
        if (!cost.explicit || (maxTotalCost !== null && cost.total > maxTotalCost)) continue;
      }
      if (merc.id === p.mercenaryId) return { id: merc.id, merc, reason: "manual", warning: "",
        ...(highest || p.goal === "sprint" || p.goal==='value' ? {quotedTotal: quote(candidate).total} : {}) };
      available.push(candidate);
    }
    const warning = p.mercenaryId ? MANUAL_FALLBACK_WARNING : "";
    if (available.length === 0) return { id: null, merc: null, reason: "no-candidate", warning };
    const compare = (a, b) => compareMerc(a, b, p, quote);
    if (p.goal==='value'){
      const selected=globalThis.Cor3MercenaryValue.bestValue(available,compare);
      if(!selected)return {id:null,merc:null,reason:'no-candidate',warning};
      const winner=selected.item;
      return {id:winner.merc.id,merc:winner.merc,reason:'goal-value',method:selected.method,
        durationCompared:selected.duration,quotedTotal:quote(winner).total,warning};
    }
    if (highest) {
      const first = p.autoChooseUsolFirst ? "usol" : "home";
      const rank = candidate => (candidate.merc._market === "usol" ? "usol" : "home") === first ? 0 : 1;
      const winner = bestBy(available, (a,b) => rank(a)-rank(b) || quote(b).total-quote(a).total || compare(a,b));
      return {id:winner.merc.id,merc:winner.merc,reason:"market-highest",quotedTotal:quote(winner).total,warning};
    }
    const preferred = goals?.select(p.goal, available, candidate => {
      if (p.goal === "sprint") {
        const duration = own(candidate.config, "durationSeconds");
        return { risk: own(candidate.config, "riskScore"), duration, cycle: duration, cost: quote(candidate).total };
      }
      if (p.goal === "fast" || p.goal === "low-risk") return {
        duration: own(candidate.config, "durationSeconds"), risk: own(candidate.config, "riskScore")
      };
      const cost = quote(candidate);
      return { cost: cost.explicit ? cost.total : null };
    }, compare);
    const winner = preferred ?? bestBy(available, compare);
    return {
      id: winner.merc.id,
      merc: winner.merc,
      reason: preferred ? "goal-" + p.goal : p.autoChooseMerc ? "cheapest" : "default",
      ...(p.goal === "sprint" ? {quotedTotal: quote(winner).total} : {}),
      warning
    };
  }
  function buildDroneCandidate(mission, loc) {
    return Object.assign({}, mission, {
      locationConfigId: loc.id,
      _risk: loc.baseRisk || 0
    });
  }
  function comparePayableDrone(left, right) {
    return left.cost - right.cost ||
      (left.risk ?? 0) - (right.risk ?? 0) ||
      (left.duration ?? 0) - (right.duration ?? 0);
  }
  function pickDroneMission(options, rawPriority) {
    const p = normalizeDronePriority(rawPriority);
    if (!options || !Array.isArray(options.locations) || options.locations.length === 0) return null;
    if (!p.autoChooseLocation && p.locationConfigId) {
      const loc = options.locations.find(l => l?.id === p.locationConfigId);
      if (!loc || !Array.isArray(loc.missions) || loc.missions.length === 0) return null;
      const mission = p.missionId ? loc.missions.find(m => m?.id === p.missionId) : loc.missions.find(m => typeof m?.id === "string" && m.id);
      return mission ? buildDroneCandidate(mission, loc) : null;
    }
    const rawBattery = own(options.battery, "current");
    const battery = p.goal === "default" ? null : goals.amount(rawBattery);
    const maxBattery = p.goal === "sprint" ? goals.amount(own(options.battery, "max")) : null;
    const restoreSeconds = p.goal === "sprint" ? goals.amount(own(options.battery, "restoreSeconds")) : null;
    if (p.goal === "sprint" && (battery === null || (maxBattery !== null && battery > maxBattery))) return null;
    const secondsPerUnit = restoreSeconds > 0 && maxBattery !== null && maxBattery > battery
      ? restoreSeconds / (maxBattery - battery) : null;
    let best = null, lowestVerifiedCost = null;
    const payable = [];
    for (const loc of options.locations) {
      if (typeof loc?.id !== "string" || !loc.id || !Array.isArray(loc.missions)) continue;
      for (const mission of loc.missions) {
        if (typeof mission?.id !== "string" || !mission.id) continue;
        if (battery !== null) {
          const cost = goals.amount(own(mission, "batteryCost"));
          if (cost === null) continue;
          const duration = goals.amount(own(mission, "durationSeconds"));
          const row = { mission, loc, cost, risk: goals.amount(own(loc, "baseRisk")), duration,
            cycle: secondsPerUnit !== null && duration > 0 ? duration + cost * secondsPerUnit : null };
          if (cost <= battery) payable.push(row);
          else if (!lowestVerifiedCost || comparePayableDrone(row, lowestVerifiedCost) < 0) lowestVerifiedCost = row;
          continue;
        }
        if (!best) {
          best = { mission, loc };
          continue;
        }
        const cost = mission.batteryCost || 0, bestCost = best.mission.batteryCost || 0;
        const risk = loc.baseRisk || 0, bestRisk = best.loc.baseRisk || 0;
        if (cost !== bestCost ? cost < bestCost : risk !== bestRisk ? risk < bestRisk :
          (mission.durationSeconds || 0) < (best.mission.durationSeconds || 0)) best = { mission, loc };
      }
    }
    if (battery === null) return best ? buildDroneCandidate(best.mission, best.loc) : null;
    if (payable.length === 0) {
      if (p.goal === "sprint") return null;
      // The existing recharge check uses numeric battery readings. Unknown costs cannot prove a payable option.
      return lowestVerifiedCost && typeof rawBattery === "number" ? buildDroneCandidate(lowestVerifiedCost.mission, lowestVerifiedCost.loc) : null;
    }
    const preferred = goals.select(p.goal, payable, row => row, comparePayableDrone);
    const chosen = preferred ?? bestBy(payable, comparePayableDrone);
    const candidate = buildDroneCandidate(chosen.mission, chosen.loc);
    return preferred ? { ...candidate, selectionGoal: p.goal } : candidate;
  }
  function droneChargeTarget(options, rawPriority) {
    const p = normalizeDronePriority(rawPriority);
    const current = goals.amount(options?.battery?.current), max = goals.amount(options?.battery?.max);
    if (current === null || max === null || current >= max || !Array.isArray(options?.locations)) return null;
    const pinned = !p.autoChooseLocation && p.locationConfigId;
    let minimum = Infinity;
    for (const loc of options.locations) {
      if (typeof loc?.id !== "string" || !loc.id || (pinned && loc.id !== pinned) || !Array.isArray(loc.missions)) continue;
      for (const m of loc.missions) {
        if (typeof m?.id !== "string" || !m.id || (pinned && p.missionId && m.id !== p.missionId)) continue;
        const cost = goals.amount(m.batteryCost);
        if (pinned) return cost !== null && cost > current && cost <= max ? cost : null;
        if (cost !== null) minimum = Math.min(minimum, cost);
        if (minimum <= current) return null;
      }
    }
    return minimum <= max ? minimum : null;
  }
  function shouldWaitForFullCharge(battery, rawPriority) {
    const p = normalizeDronePriority(rawPriority);
    if (!p.fullChargeOnly) return false;
    if (!Number.isFinite(battery?.current) || !Number.isFinite(battery?.max)) return true;
    return battery.current < battery.max;
  }
  function droneRepairTarget(drone, rawPriority) {
    const cap = Number(drone?.maxDurability);
    const configured = normalizeDronePriority(rawPriority).repairTarget;
    return Number.isFinite(cap) && cap > 0 ? Math.min(Math.floor(cap), configured) : configured;
  }
  function droneNeedsRepair(drone, battery, rawPriority) {
    const p = normalizeDronePriority(rawPriority);
    const battCur = Number.isFinite(battery?.current) ? battery.current : 100;
    const durability = Number(drone.durability), maximum = Number(drone.maxDurability);
    if (drone.durability == null || !Number.isFinite(durability) || durability < 0 || durability >= droneRepairTarget(drone, p) ||
        (Number.isFinite(maximum) && maximum > 0 && durability >= maximum)) return false;
    const needsDurabilityRepair = durability <= p.repairDurabilityThreshold;
    const needsLowBatteryRepair = p.repairOnLowBattery && battCur < p.lowBatteryThreshold && durability < maximum;
    return !!(needsDurabilityRepair || needsLowBatteryRepair);
  }
  function resolveDecisionOverrides(rawPriority, expeditionRiskScore, isVeteranExpedition) {
    const p = normalizeDecisionPriority(rawPriority);
    if (p.getRidOfVeterans && isVeteranExpedition) {
      return { enabled: true, lootWeight: 1, riskWeight: 10, expeditionRiskScore };
    }
    if (!p.decisionWeightsEnabled) return null;
    return {
      enabled: true,
      lootWeight: p.lootWeight,
      riskWeight: p.riskWeight,
      expeditionRiskScore
    };
  }
  function shouldPauseForCredits(merc, credits) {
    const p = normalizeMercPriority(merc);
    if (!p.pauseBelowCredits) return false;
    const minC = Number(p.minCredits) || 0;
    if (minC <= 0) return false;
    if (!Number.isFinite(credits)) return true;
    return credits < minC;
  }
  function hasDispatchConstraints(raw) {
    const p = normalizeMercPriority(raw);
    return !!(p.locationConfigId || p.mercenaryId || p.ignoreEliteMerc || p.smartBudgetEnabled || p.autoInsurance || p.applyMercCostLimiter || p.pauseBelowCredits || p.goal !== "default");
  }
  globalThis.Cor3ExpeditionPriority = Object.freeze({normalizeMercPriority, normalizeDronePriority, normalizeDecisionPriority, selectExpeditionLocation, selectMercenary, pickDroneMission, droneChargeTarget, shouldWaitForFullCharge, droneRepairTarget, droneNeedsRepair, resolveDecisionOverrides, shouldPauseForCredits, mercLaunchBudget, hasDispatchConstraints});
})();
