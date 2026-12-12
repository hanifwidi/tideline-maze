// TIDELINE sound: tiny procedural WebAudio cues for steps, splashes, chalk,
// rope and the lighthouse bell. No audio files, no network.
(function (root) {
  'use strict';

  var audioContext = null;
  var muted = false;

  function ensureContext() {
    if (audioContext === null) {
      var Factory = window.AudioContext || window.webkitAudioContext;
      if (!Factory) return null;
      audioContext = new Factory();
    }
    if (audioContext.state === 'suspended') audioContext.resume();
    return audioContext;
  }

  function tone(freq, duration, type, gainValue, slideTo) {
    if (muted) return;
    var ctx = ensureContext();
    if (!ctx) return;
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    var now = ctx.currentTime;
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    gain.gain.setValueAtTime(gainValue || 0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function playStep() { tone(220, 0.07, 'triangle', 0.04, 180); }
  function playBump() { tone(110, 0.09, 'square', 0.03, 80); }
  function playSplash() { tone(520, 0.16, 'sine', 0.05, 240); }
  function playRope() { tone(160, 0.2, 'sawtooth', 0.035, 260); }
  function playChalk() { tone(880, 0.1, 'triangle', 0.04, 660); }
  function playBell() {
    tone(784, 0.5, 'sine', 0.07);
    setTimeout(function () { tone(1046, 0.6, 'sine', 0.06); }, 140);
  }
  function playEmpty() { tone(300, 0.25, 'sine', 0.05, 150); }

  function toggleMute() {
    muted = !muted;
    return muted;
  }

  var api = {
    playStep: playStep,
    playBump: playBump,
    playSplash: playSplash,
    playRope: playRope,
    playChalk: playChalk,
    playBell: playBell,
    playEmpty: playEmpty,
    toggleMute: toggleMute
  };

  root.TL = root.TL || {};
  root.TL.sound = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
