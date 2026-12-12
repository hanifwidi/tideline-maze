// TIDELINE tide gates: each canal shortcut opens and closes on a 24000 ms
// cycle (12000 open, 12000 shut) staggered per gate. A chalk seal holds
// one gate open for 24000 ms. All times are active run time in
// milliseconds, so pausing the run never shifts a gate's phase. Waiting
// costs no ink, and gates never trap the player because the land network
// always stays whole.
(function (root) {
  'use strict';

  var PERIOD_MS = 24000;
  var OPEN_MS = 12000;
  var CLOSED_MS = 12000;
  var SEAL_MS = 24000;
  var WARNING_MS = 3000;

  function phaseMs(gate, activeTimeMs) {
    var t = (activeTimeMs + (gate.offsetMs || 0)) % PERIOD_MS;
    if (t < 0) t += PERIOD_MS;
    return t;
  }

  function isGateSealed(gate, activeTimeMs) {
    return !gate.bridged && activeTimeMs < gate.sealedUntilMs;
  }

  // passable = hasPermanentBridge || activeTimeMs < sealedUntilMs ||
  // phase < 12000, with phase = (activeTimeMs + offsetMs) % 24000.
  function getGateState(gate, activeTimeMs) {
    var phase = phaseMs(gate, activeTimeMs);
    var naturallyOpen = phase < OPEN_MS;
    var sealed = isGateSealed(gate, activeTimeMs);
    var passable = gate.bridged === true || sealed || naturallyOpen;
    return {
      passable: passable,
      naturallyOpen: naturallyOpen,
      bridged: gate.bridged === true,
      sealed: sealed,
      phaseMs: phase,
      msUntilToggle: msUntilToggle(gate, activeTimeMs),
      warning: passable && !gate.bridged && !sealed && naturallyOpen &&
        (OPEN_MS - phase) <= WARNING_MS
    };
  }

  function isGateOpen(gate, activeTimeMs) {
    return getGateState(gate, activeTimeMs).passable;
  }

  function msUntilToggle(gate, activeTimeMs) {
    if (gate.bridged) return Infinity;
    if (isGateSealed(gate, activeTimeMs)) {
      var sealLeft = gate.sealedUntilMs - activeTimeMs;
      var afterSeal = phaseMs(gate, gate.sealedUntilMs);
      var extra = afterSeal < OPEN_MS ? (OPEN_MS - afterSeal) : 0;
      return sealLeft + extra;
    }
    var phase = phaseMs(gate, activeTimeMs);
    return phase < OPEN_MS ? (OPEN_MS - phase) : (PERIOD_MS - phase);
  }

  function secondsUntilToggle(gate, activeTimeMs) {
    var ms = msUntilToggle(gate, activeTimeMs);
    return ms === Infinity ? Infinity : Math.ceil(ms / 1000);
  }

  function sealGateWithChalk(gate, activeTimeMs) {
    gate.sealedUntilMs = activeTimeMs + SEAL_MS;
    return gate.sealedUntilMs;
  }

  function nearestGateCountdown(gates, activeTimeMs) {
    var best = null;
    for (var i = 0; i < gates.length; i++) {
      var gate = gates[i];
      if (gate.bridged) continue;
      var ms = msUntilToggle(gate, activeTimeMs);
      if (best === null || ms < best.ms) {
        best = {
          gate: gate,
          ms: ms,
          seconds: Math.ceil(ms / 1000),
          open: isGateOpen(gate, activeTimeMs)
        };
      }
    }
    return best;
  }

  function describeGate(gate, activeTimeMs) {
    if (gate.bridged) return 'rope bridge';
    var left = secondsUntilToggle(gate, activeTimeMs);
    if (isGateSealed(gate, activeTimeMs)) return 'chalk-sealed open ' + left + 's';
    return isGateOpen(gate, activeTimeMs)
      ? ('open, closes in ' + left + 's')
      : ('closed, opens in ' + left + 's');
  }

  var api = {
    PERIOD_MS: PERIOD_MS,
    OPEN_MS: OPEN_MS,
    CLOSED_MS: CLOSED_MS,
    SEAL_MS: SEAL_MS,
    WARNING_MS: WARNING_MS,
    phaseMs: phaseMs,
    getGateState: getGateState,
    isGateOpen: isGateOpen,
    msUntilToggle: msUntilToggle,
    secondsUntilToggle: secondsUntilToggle,
    sealGateWithChalk: sealGateWithChalk,
    isGateSealed: isGateSealed,
    nearestGateCountdown: nearestGateCountdown,
    describeGate: describeGate
  };

  root.TL = root.TL || {};
  root.TL.tideGates = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
