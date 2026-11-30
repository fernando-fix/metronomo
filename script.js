(function () {
  "use strict";

  const STORAGE_KEY = "metronomo.config";
  const PRESETS_KEY = "metronomo.presets";

  const els = {
    bpmDisplay: document.getElementById("bpmDisplay"),
    currentBpm: document.getElementById("currentBpm"),
    bpmSlider: document.getElementById("bpmSlider"),
    bpmMinus: document.getElementById("bpmMinus"),
    bpmPlus: document.getElementById("bpmPlus"),
    timeSig: document.getElementById("timeSig"),
    beats: document.getElementById("beats"),
    accelToggle: document.getElementById("accelToggle"),
    accelOptions: document.getElementById("accelOptions"),
    targetBpm: document.getElementById("targetBpm"),
    stepBpm: document.getElementById("stepBpm"),
    everyBars: document.getElementById("everyBars"),
    volume: document.getElementById("volume"),
    muteBtn: document.getElementById("muteBtn"),
    timerDisplay: document.getElementById("timerDisplay"),
    timerResetBtn: document.getElementById("timerResetBtn"),
    presetBtns: document.querySelectorAll(".preset-btn"),
    playBtn: document.getElementById("playBtn"),
  };

  const state = {
    bpm: 120,
    beatsPerBar: 4,
    volume: 80,
    muted: false,
    accel: false,
    targetBpm: 160,
    stepBpm: 2,
    everyBars: 4,
    playing: false,
    currentBpm: 120,
    beat: 0,
    barCount: 0,
    activePresetIndex: null,
    timerElapsed: 0,
    timerStartedAt: 0,
  };

  const defaultPresets = [
    { bpm: 80, beatsPerBar: 4, volume: 80, muted: false, accel: false, targetBpm: 120, stepBpm: 2, everyBars: 4 },
    { bpm: 90, beatsPerBar: 4, volume: 80, muted: false, accel: false, targetBpm: 130, stepBpm: 2, everyBars: 4 },
    { bpm: 95, beatsPerBar: 4, volume: 80, muted: false, accel: false, targetBpm: 135, stepBpm: 2, everyBars: 4 },
    { bpm: 100, beatsPerBar: 4, volume: 80, muted: false, accel: false, targetBpm: 140, stepBpm: 2, everyBars: 4 },
    { bpm: 105, beatsPerBar: 4, volume: 80, muted: false, accel: false, targetBpm: 145, stepBpm: 2, everyBars: 4 },
    { bpm: 110, beatsPerBar: 4, volume: 80, muted: false, accel: false, targetBpm: 150, stepBpm: 2, everyBars: 4 },
    { bpm: 115, beatsPerBar: 4, volume: 80, muted: false, accel: false, targetBpm: 155, stepBpm: 2, everyBars: 4 },
    { bpm: 120, beatsPerBar: 4, volume: 80, muted: false, accel: false, targetBpm: 160, stepBpm: 2, everyBars: 4 },
  ];
  let presets = JSON.parse(JSON.stringify(defaultPresets));

  let audioCtx = null;
  let lookaheadTimer = null;
  let nextNoteTime = 0;
  const scheduleAheadTime = 0.12;
  const lookaheadMs = 25;
  let visualQueue = [];
  let timerFrame = null;

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function getVolumeGain() {
    return state.muted ? 0 : state.volume / 100;
  }

  function buildBeatDots() {
    els.beats.innerHTML = "";
    for (let i = 0; i < state.beatsPerBar; i++) {
      const dot = document.createElement("span");
      dot.className = "beat-dot";
      els.beats.appendChild(dot);
    }
  }

  function updateBeatDots(activeIndex) {
    const dots = els.beats.children;
    for (let i = 0; i < dots.length; i++) {
      dots[i].classList.toggle("active", i === activeIndex);
      dots[i].classList.toggle("accent", i === 0);
    }
  }

  function clearBeatDots() {
    const dots = els.beats.children;
    for (let i = 0; i < dots.length; i++) {
      dots[i].classList.remove("active");
    }
  }

  function updateRangeFill(input) {
    const min = Number(input.min);
    const max = Number(input.max);
    const val = Number(input.value);
    const pct = ((val - min) / (max - min)) * 100;
    input.style.setProperty("--fill", pct + "%");
  }

  function updateBpmUI() {
    els.bpmSlider.value = state.bpm;
    els.bpmDisplay.textContent = state.bpm;
    updateRangeFill(els.bpmSlider);

    if (state.playing && state.accel) {
      els.bpmDisplay.classList.add("accelerating");
      els.currentBpm.textContent =
        "Atual: " + state.currentBpm + " \u2192 alvo " + state.targetBpm + " BPM";
    } else {
      els.bpmDisplay.classList.remove("accelerating");
      els.currentBpm.textContent = "";
    }
  }

  function formatTime(ms) {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0");
  }

  function getTimerMs() {
    let total = state.timerElapsed;
    if (state.playing && state.timerStartedAt) {
      total += performance.now() - state.timerStartedAt;
    }
    return total;
  }

  function updateTimerDisplay() {
    els.timerDisplay.textContent = formatTime(getTimerMs());
  }

  function resetTimer() {
    state.timerElapsed = 0;
    state.timerStartedAt = state.playing ? performance.now() : 0;
    updateTimerDisplay();
  }

  function tickTimer() {
    if (!state.playing) return;
    updateTimerDisplay();
    timerFrame = requestAnimationFrame(tickTimer);
  }

  function startTimer() {
    state.timerStartedAt = performance.now();
    tickTimer();
  }

  function stopTimer() {
    if (timerFrame) {
      cancelAnimationFrame(timerFrame);
      timerFrame = null;
    }
    if (state.timerStartedAt) {
      state.timerElapsed += performance.now() - state.timerStartedAt;
      state.timerStartedAt = 0;
    }
    updateTimerDisplay();
  }

  function getCurrentPresetSnapshot() {
    return {
      bpm: state.bpm,
      beatsPerBar: state.beatsPerBar,
      volume: state.volume,
      muted: state.muted,
      accel: state.accel,
      targetBpm: state.targetBpm,
      stepBpm: state.stepBpm,
      everyBars: state.everyBars,
    };
  }

  function applyPreset(index) {
    if (index < 0 || index >= presets.length) return;
    const p = presets[index];
    state.bpm = clamp(p.bpm, 30, 300);
    state.beatsPerBar = p.beatsPerBar;
    state.volume = clamp(p.volume, 0, 100);
    state.muted = Boolean(p.muted);
    state.accel = Boolean(p.accel);
    state.targetBpm = clamp(p.targetBpm, 30, 300);
    state.stepBpm = clamp(p.stepBpm, 1, 50);
    state.everyBars = clamp(p.everyBars, 1, 64);
    if (!state.playing || !state.accel) {
      state.currentBpm = state.bpm;
    }
    state.beat = 0;
    state.activePresetIndex = index;
    applyConfigToUI();
    saveConfig();
  }

  function saveActivePreset() {
    if (state.activePresetIndex === null) return;
    presets[state.activePresetIndex] = getCurrentPresetSnapshot();
    savePresets();
  }

  function persist() {
    saveConfig();
    saveActivePreset();
  }

  function updatePresetButtonsUI() {
    els.presetBtns.forEach((btn, i) => {
      btn.classList.toggle("active", i === state.activePresetIndex);
    });
  }

  function savePresets() {
    try {
      localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
    } catch (e) {
      /* localStorage indisponível */
    }
  }

  function loadPresets() {
    try {
      const raw = localStorage.getItem(PRESETS_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (Array.isArray(saved) && saved.length === defaultPresets.length) {
        presets = saved.map((p, i) => ({
          bpm: typeof p.bpm === "number" ? clamp(p.bpm, 30, 300) : defaultPresets[i].bpm,
          beatsPerBar: typeof p.beatsPerBar === "number" ? p.beatsPerBar : defaultPresets[i].beatsPerBar,
          volume: typeof p.volume === "number" ? clamp(p.volume, 0, 100) : defaultPresets[i].volume,
          muted: typeof p.muted === "boolean" ? p.muted : defaultPresets[i].muted,
          accel: typeof p.accel === "boolean" ? p.accel : defaultPresets[i].accel,
          targetBpm: typeof p.targetBpm === "number" ? clamp(p.targetBpm, 30, 300) : defaultPresets[i].targetBpm,
          stepBpm: typeof p.stepBpm === "number" ? clamp(p.stepBpm, 1, 50) : defaultPresets[i].stepBpm,
          everyBars: typeof p.everyBars === "number" ? clamp(p.everyBars, 1, 64) : defaultPresets[i].everyBars,
        }));
      }
    } catch (e) {
      /* presets inválidos, usa padrões */
    }
  }

  function initAudio() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
  }

  function scheduleClick(time, accent) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const freq = accent ? 1500 : 950;

    osc.type = "square";
    osc.frequency.setValueAtTime(freq, time);

    const peak = 0.9 * getVolumeGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak || 0.0001, time + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(time);
    osc.stop(time + 0.06);

    visualQueue.push({ time: time, beat: state.beat });
  }

  function nextNote() {
    const secondsPerBeat = 60.0 / state.currentBpm;
    nextNoteTime += secondsPerBeat;
    state.beat = (state.beat + 1) % state.beatsPerBar;

    if (state.beat === 0) {
      onBarComplete();
    }
  }

  function onBarComplete() {
    if (!state.accel) return;
    state.barCount++;
    if (state.barCount >= state.everyBars) {
      state.barCount = 0;
      if (state.currentBpm < state.targetBpm) {
        state.currentBpm = Math.min(
          state.targetBpm,
          state.currentBpm + state.stepBpm
        );
        if (state.currentBpm >= state.targetBpm) {
          state.accel = false;
          els.accelToggle.checked = false;
          els.accelOptions.classList.remove("open");
        }
      }
    }
  }

  function scheduler() {
    while (nextNoteTime < audioCtx.currentTime + scheduleAheadTime) {
      const accent = state.beat === 0;
      scheduleClick(nextNoteTime, accent);
      nextNote();
    }
    lookaheadTimer = setTimeout(scheduler, lookaheadMs);
  }

  function drawVisuals() {
    const now = audioCtx ? audioCtx.currentTime : 0;
    while (visualQueue.length && visualQueue[0].time <= now) {
      const item = visualQueue.shift();
      updateBeatDots(item.beat);
      els.bpmDisplay.textContent = state.currentBpm;
    }
    if (state.playing) {
      requestAnimationFrame(drawVisuals);
    }
  }

  function start() {
    initAudio();
    state.playing = true;
    state.currentBpm = state.bpm;
    state.beat = 0;
    state.barCount = 0;
    visualQueue = [];
    nextNoteTime = audioCtx.currentTime + 0.06;

    els.playBtn.textContent = "Parar";
    els.playBtn.classList.add("playing");
    updateBpmUI();

    scheduler();
    requestAnimationFrame(drawVisuals);
    startTimer();
  }

  function stop() {
    state.playing = false;
    clearTimeout(lookaheadTimer);
    lookaheadTimer = null;
    visualQueue = [];
    clearBeatDots();
    els.playBtn.textContent = "Iniciar";
    els.playBtn.classList.remove("playing");
    els.bpmDisplay.textContent = state.bpm;
    els.bpmDisplay.classList.remove("accelerating");
    els.currentBpm.textContent = "";
    stopTimer();
  }

  function togglePlay() {
    if (state.playing) {
      stop();
    } else {
      start();
    }
  }

  function saveConfig() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          bpm: state.bpm,
          beatsPerBar: state.beatsPerBar,
          volume: state.volume,
          muted: state.muted,
          accel: state.accel,
          targetBpm: state.targetBpm,
          stepBpm: state.stepBpm,
          everyBars: state.everyBars,
        })
      );
    } catch (e) {
      /* localStorage indisponível */
    }
  }

  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const cfg = JSON.parse(raw);
      if (typeof cfg.bpm === "number") state.bpm = clamp(cfg.bpm, 30, 300);
      if (typeof cfg.beatsPerBar === "number") state.beatsPerBar = cfg.beatsPerBar;
      if (typeof cfg.volume === "number") state.volume = clamp(cfg.volume, 0, 100);
      if (typeof cfg.muted === "boolean") state.muted = cfg.muted;
      if (typeof cfg.accel === "boolean") state.accel = cfg.accel;
      if (typeof cfg.targetBpm === "number")
        state.targetBpm = clamp(cfg.targetBpm, 30, 300);
      if (typeof cfg.stepBpm === "number") state.stepBpm = clamp(cfg.stepBpm, 1, 50);
      if (typeof cfg.everyBars === "number")
        state.everyBars = clamp(cfg.everyBars, 1, 64);
    } catch (e) {
      /* config inválida, usa padrões */
    }
  }

  function applyConfigToUI() {
    els.timeSig.value = state.beatsPerBar;
    els.accelToggle.checked = state.accel;
    els.accelOptions.classList.toggle("open", state.accel);
    els.targetBpm.value = state.targetBpm;
    els.stepBpm.value = state.stepBpm;
    els.everyBars.value = state.everyBars;
    els.volume.value = state.volume;
    els.muteBtn.classList.toggle("muted", state.muted);
    els.muteBtn.textContent = state.muted ? "\uD83D\uDD07" : "\uD83D\uDD0A";
    els.muteBtn.setAttribute("aria-pressed", String(state.muted));
    buildBeatDots();
    updateBpmUI();
    updateRangeFill(els.volume);
    updateTimerDisplay();
    updatePresetButtonsUI();
  }

  function setBpm(value) {
    state.bpm = clamp(Math.round(value), 30, 300);
    if (!state.playing || !state.accel) {
      state.currentBpm = state.bpm;
    }
    updateBpmUI();
    persist();
  }

  function bindPresetEvents() {
    els.presetBtns.forEach((btn) => {
      btn.addEventListener("click", function () {
        const index = Number(this.dataset.index);
        applyPreset(index);
      });
    });
  }

  els.bpmSlider.addEventListener("input", function () {
    setBpm(Number(this.value));
  });

  els.bpmMinus.addEventListener("click", function () {
    setBpm(state.bpm - 1);
  });

  els.bpmPlus.addEventListener("click", function () {
    setBpm(state.bpm + 1);
  });

  els.timeSig.addEventListener("change", function () {
    state.beatsPerBar = Number(this.value);
    state.beat = 0;
    buildBeatDots();
    persist();
  });

  els.accelToggle.addEventListener("change", function () {
    state.accel = this.checked;
    els.accelOptions.classList.toggle("open", state.accel);
    persist();
  });

  els.targetBpm.addEventListener("change", function () {
    state.targetBpm = clamp(Number(this.value) || 30, 30, 300);
    this.value = state.targetBpm;
    persist();
  });

  els.stepBpm.addEventListener("change", function () {
    state.stepBpm = clamp(Number(this.value) || 1, 1, 50);
    this.value = state.stepBpm;
    persist();
  });

  els.everyBars.addEventListener("change", function () {
    state.everyBars = clamp(Number(this.value) || 1, 1, 64);
    this.value = state.everyBars;
    persist();
  });

  els.volume.addEventListener("input", function () {
    state.volume = Number(this.value);
    if (state.volume > 0 && state.muted) {
      state.muted = false;
      els.muteBtn.classList.remove("muted");
      els.muteBtn.textContent = "\uD83D\uDD0A";
      els.muteBtn.setAttribute("aria-pressed", "false");
    }
    updateRangeFill(this);
    persist();
  });

  els.muteBtn.addEventListener("click", function () {
    state.muted = !state.muted;
    this.classList.toggle("muted", state.muted);
    this.textContent = state.muted ? "\uD83D\uDD07" : "\uD83D\uDD0A";
    this.setAttribute("aria-pressed", String(state.muted));
    persist();
  });

  els.timerResetBtn.addEventListener("click", function () {
    resetTimer();
  });

  els.playBtn.addEventListener("click", togglePlay);

  document.addEventListener("keydown", function (e) {
    const tag = document.activeElement && document.activeElement.tagName;
    const typing = tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA";

    if (e.code === "Space" && !typing) {
      e.preventDefault();
      togglePlay();
      return;
    }

    if (typing) return;

    switch (e.key) {
      case "m":
      case "M":
        state.muted = !state.muted;
        els.muteBtn.classList.toggle("muted", state.muted);
        els.muteBtn.textContent = state.muted ? "\uD83D\uDD07" : "\uD83D\uDD0A";
        els.muteBtn.setAttribute("aria-pressed", String(state.muted));
        persist();
        break;
      case "ArrowUp":
      case "ArrowRight":
        e.preventDefault();
        setBpm(state.bpm + 1);
        break;
      case "ArrowDown":
      case "ArrowLeft":
        e.preventDefault();
        setBpm(state.bpm - 1);
        break;
    }
  });

  loadConfig();
  loadPresets();
  bindPresetEvents();
  applyConfigToUI();
})();
