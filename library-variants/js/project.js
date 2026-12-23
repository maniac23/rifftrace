(() => {
  "use strict";

  /* ------------------------------------------------------------------------
     Constants + tiny helpers
     ------------------------------------------------------------------------ */

  const VARIANT_NAMES = { 1: "Field Desk", 2: "Night Tape", 3: "Patchbay", 4: "Rack Teal", 5: "Gig Poster" };
  const DEFAULT_THEMES = { 1: "light", 2: "dark", 3: "light", 4: "dark", 5: "light" };
  const DEFAULT_PARAMS = {
    1: { lead: 1, density: "regular" },
    2: { glow: 0.55, density: "regular" },
    3: { sag: 0.55, detail: "on" },
    4: { tint: 0.6, density: "regular" },
    5: { heat: 0.65, rules: "on" },
  };
  const PARAM_DEFS = {
    1: [
      { id: "lead", label: "Lead size", kind: "range", min: 0.86, max: 1.18, step: 0.02 },
      { id: "density", label: "Density", kind: "steps", options: [{ value: "regular", label: "Regular" }, { value: "compact", label: "Compact" }] },
    ],
    2: [
      { id: "glow", label: "Lamp glow", kind: "range", min: 0, max: 1, step: 0.05 },
      { id: "density", label: "Take density", kind: "steps", options: [{ value: "regular", label: "Regular" }, { value: "compact", label: "Compact" }] },
    ],
    3: [
      { id: "sag", label: "Cable sag", kind: "range", min: 0.15, max: 1, step: 0.05 },
      { id: "detail", label: "Hardware detail", kind: "steps", options: [{ value: "on", label: "Detailed" }, { value: "off", label: "Clean" }] },
    ],
    4: [
      { id: "tint", label: "Teal glow", kind: "range", min: 0, max: 1, step: 0.05 },
      { id: "density", label: "Rack density", kind: "steps", options: [{ value: "regular", label: "Regular" }, { value: "compact", label: "Compact" }] },
    ],
    5: [
      { id: "heat", label: "Lime wash", kind: "range", min: 0, max: 1, step: 0.05 },
      { id: "rules", label: "Rule weight", kind: "steps", options: [{ value: "on", label: "Bold" }, { value: "off", label: "Hairline" }] },
    ],
  };

  const TITLE_MAX = 80;
  const DURATION = 15.84;
  const BEATS_PER_MEASURE = 4;
  const MEASURE_COUNT = 8;
  const TOTAL_BEATS = BEATS_PER_MEASURE * MEASURE_COUNT;
  const SEC_PER_BEAT = DURATION / TOTAL_BEATS;
  const SPEED_OPTIONS = [
    { value: 0.5, label: "50%" },
    { value: 0.65, label: "65%" },
    { value: 0.8, label: "80%" },
    { value: 1, label: "100%" },
  ];
  const TUNINGS = ["Standard E", "Drop D", "Half-step down", "DADGAD", "Open G"];
  const EQ_DEFAULT = { lowCutHz: 90, midGainDb: 2.5, highCutHz: 6500, isBypassed: false };
  const OFFSET_NUDGES = [
    { label: "−100 ms", aria: "Nudge anchor 100 milliseconds earlier", delta: -0.1 },
    { label: "−10 ms", aria: "Nudge anchor 10 milliseconds earlier", delta: -0.01 },
    { label: "+10 ms", aria: "Nudge anchor 10 milliseconds later", delta: 0.01 },
    { label: "+100 ms", aria: "Nudge anchor 100 milliseconds later", delta: 0.1 },
  ];
  const SCALE_NUDGES = [
    { label: "−1%", aria: "Decrease Tempo Scale by 1 percent", factor: 0.99 },
    { label: "−0.1%", aria: "Decrease Tempo Scale by 0.1 percent", factor: 0.999 },
    { label: "+0.1%", aria: "Increase Tempo Scale by 0.1 percent", factor: 1.001 },
    { label: "+1%", aria: "Increase Tempo Scale by 1 percent", factor: 1.01 },
  ];

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const icon = (name, cls = "") => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const round = (value, places = 2) => Number(value.toFixed(places));
  const fmtNum = (value) => {
    const rounded = Math.round(value * 1000) / 1000;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(/0+$/, "").replace(/\.$/, "");
  };
  const fmtClock = (seconds) => {
    const clamped = clamp(Number.isFinite(seconds) ? seconds : 0, 0, 999);
    const minutes = Math.floor(clamped / 60);
    const rest = clamped - minutes * 60;
    return `${minutes}:${rest.toFixed(2).padStart(5, "0")}`;
  };
  const fmtClockLong = (seconds) => {
    const clamped = clamp(Number.isFinite(seconds) ? seconds : 0, 0, 999);
    const minutes = Math.floor(clamped / 60);
    const rest = clamped - minutes * 60;
    return `${String(minutes).padStart(2, "0")}:${rest.toFixed(2).padStart(5, "0")}`;
  };
  const fmtTime = (seconds) => `${seconds.toFixed(2)}s`;
  const fmtHz = (hz) => `${Math.round(hz)} Hz`;
  const fmtDb = (db) => `${db > 0 ? "+" : ""}${fmtNum(db)} dB`;
  const fmtKhz = (hz) => `${fmtNum(hz / 1000)} kHz`;

  /* ------------------------------------------------------------------------
     State
     ------------------------------------------------------------------------ */

  function freshProject() {
    return {
      id: "p-midnight-riff",
      name: "Midnight Riff — Take 04",
      tabTitle: "Midnight Riff",
      tabFormat: "GP8",
      activeTrack: "Rhythm Guitar",
      tuningName: "Drop D",
      tuningLabels: ["E", "B", "G", "D", "A", "D"],
      audioOriginalFilename: "midnight-riff-take-04.wav",
      audioDurationSec: DURATION,
      measureCount: MEASURE_COUNT,
      noteCount: 38,
      writtenBpm: 128,
      meter: "4/4",
    };
  }

  function freshSync() {
    return {
      anchors: [{ id: "a1", beat: 4, source: 1.98 }],
      revision: 3,
      tempoScale: 1,
      syncMode: false,
      dirty: false,
    };
  }

  const state = {
    active: 1,
    themes: { ...DEFAULT_THEMES },
    previewState: "ready",
    motion: true,
    params: JSON.parse(JSON.stringify(DEFAULT_PARAMS)),
    project: freshProject(),
    sync: freshSync(),
    selection: { sourceSeconds: 0, scoreBeat: 0, measureIndex: 0, beatInMeasure: 1 },
    transport: { status: "stopped", speed: 1, sourceSeconds: 0 },
    loop: {
      region: null,
      enabled: false,
      preRoll: false,
      pickMode: null,
    },
    eq: { ...EQ_DEFAULT },
    openPopover: null,
    inspectorOpen: true,
    dialog: null,
    lastFocused: null,
    modalFocusKey: null,
    toastTimer: null,
  };

  let rafId = 0;
  let lastFrame = 0;
  let narrowQuery = window.matchMedia("(max-width: 1279px)");
  let drawerOpen = false;

  function isNarrow() {
    return narrowQuery.matches;
  }

  function isInspectorVisible() {
    return isNarrow() ? drawerOpen : state.inspectorOpen;
  }

  /* ------------------------------------------------------------------------
     Timeline math
     ------------------------------------------------------------------------ */

  function anchor() {
    return state.sync.anchors[0] || null;
  }

  function sourceForBeat(beat) {
    const clampedBeat = clamp(beat, 0, TOTAL_BEATS);
    const a = anchor();
    if (!a) return clamp(clampedBeat * SEC_PER_BEAT, 0, DURATION);
    return clamp(a.source + state.sync.tempoScale * (clampedBeat - a.beat) * SEC_PER_BEAT, 0, DURATION);
  }

  function beatForSource(seconds) {
    const clamped = clamp(seconds, 0, DURATION);
    const a = anchor();
    if (!a) return clamp(clamped / SEC_PER_BEAT, 0, TOTAL_BEATS);
    return clamp(a.beat + (clamped - a.source) / (state.sync.tempoScale * SEC_PER_BEAT), 0, TOTAL_BEATS);
  }

  function selectionFromBeat(beat, origin = "score") {
    const clampedBeat = clamp(beat, 0, TOTAL_BEATS);
    let measureIndex = clamp(Math.floor(clampedBeat / BEATS_PER_MEASURE), 0, MEASURE_COUNT - 1);
    if (clampedBeat >= TOTAL_BEATS) measureIndex = MEASURE_COUNT - 1;
    const within = clamp(clampedBeat - measureIndex * BEATS_PER_MEASURE, 0, BEATS_PER_MEASURE - 0.0001);
    const sourceSeconds = sourceForBeat(clampedBeat);
    state.selection = {
      sourceSeconds,
      scoreBeat: clampedBeat,
      measureIndex,
      beatInMeasure: Math.floor(within) + 1,
      origin,
    };
    state.transport.sourceSeconds = sourceSeconds;
  }

  function selectionFromSource(seconds, origin = "waveform") {
    const clamped = clamp(seconds, 0, DURATION);
    selectionFromBeat(beatForSource(clamped), origin);
    state.selection.sourceSeconds = clamped;
  }

  function selectionText() {
    return `Measure ${state.selection.measureIndex + 1} · Beat ${state.selection.beatInMeasure}`;
  }

  function beatText() {
    return `Beat ${fmtNum(state.selection.scoreBeat)}`;
  }

  function performedBpm() {
    const bpm = state.project.writtenBpm / state.sync.tempoScale;
    return Number.isFinite(bpm) ? Math.round(bpm * 100) / 100 : state.project.writtenBpm;
  }

  function syncStatus() {
    const pinned = state.sync.anchors.length > 0;
    return {
      state: pinned ? "Pinned" : "Provisional",
      saved: state.sync.dirty ? "Unsaved" : "Saved",
      pinned,
      anchorSummary: `${state.sync.anchors.length} ${state.sync.anchors.length === 1 ? "anchor" : "anchors"}`,
      mapSummary: `r${state.sync.revision} · ${pinned ? `${state.sync.anchors.length} ${state.sync.anchors.length === 1 ? "anchor" : "anchors"}` : "provisional Beat 0 → 0:00.00"}`,
    };
  }

  function loopBounds() {
    const region = state.loop.region;
    if (!region) return null;
    let startBeat;
    let endBeat;
    if (region.mode === "measure") {
      startBeat = region.startMeasureIndex * BEATS_PER_MEASURE;
      endBeat = (region.endMeasureIndex + 1) * BEATS_PER_MEASURE;
    } else {
      startBeat = region.startBeat;
      endBeat = region.endBeat;
    }
    startBeat = clamp(startBeat, 0, TOTAL_BEATS);
    endBeat = clamp(endBeat, 0, TOTAL_BEATS);
    if (endBeat <= startBeat) return null;
    return {
      startBeat,
      endBeat,
      startSource: sourceForBeat(startBeat),
      endSource: sourceForBeat(endBeat),
      mode: region.mode,
    };
  }

  function loopNotice() {
    const region = state.loop.region;
    if (!region) return "";
    const bounds = loopBounds();
    if (!bounds) return "Loop Region is invalid. Set an end after the start.";
    if (region.mode === "measure" && state.loop.preRoll && region.startMeasureIndex === 0) {
      return "Entry Pre-roll omitted: no context before loop start.";
    }
    return "";
  }

  function speedLabel() {
    const option = SPEED_OPTIONS.find((candidate) => candidate.value === state.transport.speed);
    return option ? option.label : `${Math.round(state.transport.speed * 100)}%`;
  }

  /* ------------------------------------------------------------------------
     Artwork helpers
     ------------------------------------------------------------------------ */

  function seededBars(count, seed) {
    let value = seed;
    const heights = [];
    for (let i = 0; i < count; i += 1) {
      value = (value * 9301 + 49297) % 233280;
      const rand = value / 233280;
      const envelope =
        0.34 +
        0.34 * Math.sin((i / count) * Math.PI * 3.2 + 0.6) ** 2 +
        0.24 * Math.sin((i / count) * Math.PI * 7.4 + 1.4) ** 2;
      const height = clamp(envelope * (0.52 + rand * 0.72), 0.16, 1);
      heights.push(Math.round(height * 100) / 100);
    }
    return heights;
  }

  const WAVE_HEIGHTS = seededBars(104, 23);
  const WAVE_BARS = WAVE_HEIGHTS.map((h) => `<span style="--h:${h}"></span>`).join("");

  const TAB_NOTES = [
    [[0, 5, 0], [0.75, 5, 0], [1.5, 4, 2], [2, 3, 2], [2.5, 4, 2], [3, 5, 0]],
    [[0, 5, 0], [0.5, 5, 0], [1, 4, 2], [1.5, 3, 2], [2, 4, 2], [2.5, 3, 2], [3, 5, 0]],
    [[0, 5, 0], [0.5, 3, 0], [1, 4, 2], [1.5, 3, 2], [2, 4, 2], [2.5, 3, 2], [3, 5, 0]],
    [[0, 5, 0], [1, 4, 2], [1.5, 3, 2], [2, 4, 2], [2.5, 3, 2], [3, 5, 0]],
    [[0, 5, 0], [0.5, 5, 0], [1, 4, 2], [1.5, 4, 2], [2, 3, 2], [2.5, 4, 2], [3, 5, 0]],
    [[0, 5, 0], [0.5, 3, 0], [1, 4, 2], [1.5, 3, 2], [2, 5, 0], [3, 4, 2]],
    [[0, 5, 0], [0.5, 5, 0], [1, 4, 2], [1.5, 3, 2], [2, 4, 3], [2.5, 3, 3], [3, 4, 2]],
    [[0, 5, 0], [1, 4, 2], [2, 3, 2], [3, 5, 0]],
  ];
  const TAB_STRING_LABELS = ["E", "B", "G", "D", "A", "D"];
  const TAB_METRICS = {
    minSurfaceWidth: 680,
    minMeasureWidth: 150,
    maxColumns: 4,
    leftGutter: 50,
    rightGutter: 20,
    headroom: 28,
    footroom: 34,
    minGap: 15,
  };

  let tabLayout = null;
  let tabLayoutSignature = "";
  let tabLayoutFrame = 0;
  let tabResizeObserver = null;
  let lastTabMeasure = -1;
  let lastTabScrollSignature = "";

  function tabRowInfo(layout, system) {
    const rowStart = system * layout.columns;
    const count = Math.max(1, Math.min(layout.columns, MEASURE_COUNT - rowStart));
    const top = layout.headroom + system * layout.rowHeight;
    const bottom = top + 5 * layout.gap;
    return {
      system,
      rowStart,
      count,
      top,
      bottom,
      width: (layout.endX - layout.startX) / count,
    };
  }

  function measureCell(index) {
    if (!tabLayout) return { system: 0, col: 0, x: 0, top: 0, bottom: 0, width: 0 };
    const safe = clamp(index, 0, MEASURE_COUNT - 1);
    const system = Math.floor(safe / tabLayout.columns);
    const row = tabRowInfo(tabLayout, system);
    const col = safe - row.rowStart;
    return {
      system,
      col,
      x: tabLayout.startX + col * row.width,
      top: row.top,
      bottom: row.bottom,
      width: row.width,
      row,
    };
  }

  function tabOverlayMarkup() {
    return `<g data-tab-loop-group></g><g data-tab-measure-hl></g>`;
  }

  function tabCursorMarkup() {
    return (
      `<g data-tab-cursor-group>` +
        `<line data-tab-cursor x1="0" y1="0" x2="0" y2="0"/>` +
        `<rect data-tab-cursor-dot x="0" y="0" width="8" height="8"/>` +
      `</g>`
    );
  }

  function tabSvgMarkup() {
    return `<svg class="tab-svg" viewBox="0 0 1000 396" aria-hidden="true" focusable="false">${tabOverlayMarkup()}${tabCursorMarkup()}</svg>`;
  }

  function tabScoreMarkup(layout) {
    const parts = [];
    for (let system = 0; system < layout.rows; system += 1) {
      const row = tabRowInfo(layout, system);
      const { top, bottom, width: measureWidth } = row;
      const startX = layout.startX;
      const endX = layout.endX;
      parts.push(`<g class="tab-system tab-system--${system + 1}">`);
      for (let s = 0; s < 6; s += 1) {
        const y = top + s * layout.gap;
        parts.push(`<line class="tab-string" x1="${startX}" y1="${y}" x2="${endX}" y2="${y}"/>`);
      }
      parts.push(`<line class="tab-edge" x1="${startX}" y1="${top - 8}" x2="${startX}" y2="${bottom + 12}"/>`);
      for (let s = 0; s < 6; s += 1) {
        parts.push(`<text class="tab-string-name" x="${startX - 26}" y="${top + s * layout.gap + 4}">${TAB_STRING_LABELS[s]}</text>`);
      }
      for (let c = 0; c < row.count; c += 1) {
        const index = row.rowStart + c;
        const x = startX + c * measureWidth;
        const xEnd = x + measureWidth;
        parts.push(`<line class="tab-bar" x1="${xEnd}" y1="${top - 8}" x2="${xEnd}" y2="${bottom + 12}"/>`);
        parts.push(`<text class="tab-measure-no" x="${x + 5}" y="${top - 14}">${index + 1}</text>`);
        const notes = TAB_NOTES[index % TAB_NOTES.length] || [];
        notes.forEach(([beat, string, fret], noteIndex) => {
          const nx = x + 18 + (beat / BEATS_PER_MEASURE) * (measureWidth - 32);
          const ny = top + string * layout.gap;
          const stemX = nx + 2;
          const isLast = noteIndex === notes.length - 1;
          parts.push(
            `<g class="tab-note">` +
              `<line class="tab-stem" x1="${stemX}" y1="${bottom + 4}" x2="${stemX}" y2="${bottom + (isLast ? 23 : 20)}"/>` +
              (isLast ? `<line class="tab-flag" x1="${stemX}" y1="${bottom + 23}" x2="${stemX + 6}" y2="${bottom + 18}"/>` : "") +
              `<text class="tab-fret" x="${nx}" y="${ny}">${fret}</text>` +
              `</g>`,
          );
        });
        parts.push(
          `<g class="tab-hit" role="button" tabindex="0" data-action="select-measure" data-measure="${index}" aria-label="Select measure ${index + 1}">` +
            `<rect x="${x}" y="${top - 24}" width="${measureWidth}" height="${bottom - top + 50}" fill="transparent"/>` +
            `</g>`,
        );
      }
      parts.push(`</g>`);
    }
    return parts.join("");
  }

  function measureTabInner(svg) {
    const style = getComputedStyle(svg);
    return {
      padX: (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0),
      padY: (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0),
    };
  }

  function ensureTabLayout() {
    if (state.previewState !== "ready") return;
    const scroller = $(".tab-scroll");
    const surface = $("[data-tab-surface]");
    const svg = $(".tab-svg");
    if (!scroller || !surface || !svg) {
      tabLayout = null;
      tabLayoutSignature = "";
      return;
    }
    const scrollStyle = getComputedStyle(scroller);
    const availW = Math.max(1, Math.floor(scroller.clientWidth - (parseFloat(scrollStyle.paddingLeft) || 0) - (parseFloat(scrollStyle.paddingRight) || 0)));

    surface.style.width = `${availW}px`;
    let inner = measureTabInner(svg);
    let innerW = Math.max(1, svg.clientWidth - inner.padX);

    if (innerW < TAB_METRICS.minSurfaceWidth) {
      surface.style.width = `${availW + (TAB_METRICS.minSurfaceWidth - innerW)}px`;
      inner = measureTabInner(svg);
      innerW = Math.max(1, svg.clientWidth - inner.padX);
    }

    const usableW = Math.max(1, innerW - TAB_METRICS.leftGutter - TAB_METRICS.rightGutter);
    const columns = clamp(Math.floor(usableW / TAB_METRICS.minMeasureWidth), 1, TAB_METRICS.maxColumns);
    const rows = Math.ceil(MEASURE_COUNT / columns);
    const gap = TAB_METRICS.minGap;
    const rowHeight = TAB_METRICS.headroom + 5 * gap + TAB_METRICS.footroom;
    const desiredH = rows * rowHeight;

    surface.style.height = `${desiredH}px`;
    let innerH = Math.max(1, svg.clientHeight - measureTabInner(svg).padY);
    if (innerH !== desiredH) {
      surface.style.height = `${desiredH + (desiredH - innerH)}px`;
      innerH = Math.max(1, svg.clientHeight - measureTabInner(svg).padY);
    }

    const layout = {
      width: innerW,
      height: innerH,
      columns,
      rows,
      rowHeight,
      gap,
      startX: TAB_METRICS.leftGutter,
      endX: innerW - TAB_METRICS.rightGutter,
      headroom: TAB_METRICS.headroom,
      footroom: TAB_METRICS.footroom,
    };
    tabLayout = layout;
    const signature = [innerW, innerH, columns, rows].map((n) => Math.round(n * 100) / 100).join("|");
    if (signature !== tabLayoutSignature) {
      tabLayoutSignature = signature;
      const scale = clamp(gap / 18, 0.82, 1.35);
      const labelScale = clamp(gap / 18, 0.85, 1.25);
      svg.setAttribute("viewBox", `0 0 ${innerW} ${innerH}`);
      svg.style.setProperty("--tab-scale", scale.toFixed(3));
      svg.style.setProperty("--tab-label-scale", labelScale.toFixed(3));
      svg.innerHTML = `${tabOverlayMarkup()}${tabScoreMarkup(layout)}${tabCursorMarkup()}`;
    }
  }

  function scrollTabMeasureIntoView(index) {
    const scroller = $(".tab-scroll");
    const svg = $(".tab-svg");
    if (!scroller || !svg || !tabLayout) return;
    const cell = measureCell(index);
    const scRect = scroller.getBoundingClientRect();
    const svgRect = svg.getBoundingClientRect();
    const style = getComputedStyle(svg);
    const scStyle = getComputedStyle(scroller);
    const contentW = Math.max(1, svg.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
    const contentH = Math.max(1, svg.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0));
    const scaleX = contentW / tabLayout.width;
    const scaleY = contentH / tabLayout.height;
    const originX = svgRect.left + svg.clientLeft + (parseFloat(style.paddingLeft) || 0);
    const originY = svgRect.top + svg.clientTop + (parseFloat(style.paddingTop) || 0);
    const left = originX + cell.x * scaleX;
    const right = originX + (cell.x + cell.width) * scaleX;
    const top = originY + cell.row.system * tabLayout.rowHeight * scaleY;
    const bottom = originY + (cell.row.system + 1) * tabLayout.rowHeight * scaleY;
    const safeLeft = scRect.left + 10;
    const safeRight = scRect.right - 10 - Math.max(0, scroller.offsetWidth - scroller.clientWidth);
    const safeTop = scRect.top + 8;
    const safeBottom = scRect.bottom - (parseFloat(scStyle.paddingBottom) || 0) - 8;
    let dx = 0;
    let dy = 0;
    if (left < safeLeft) dx = left - safeLeft;
    else if (right > safeRight) dx = right - safeRight;
    if (top < safeTop) dy = top - safeTop;
    else if (bottom > safeBottom) dy = bottom - safeBottom;
    if (dx || dy) scroller.scrollBy({ left: dx, top: dy, behavior: "auto" });
  }

  function watchTabResize() {
    if (tabResizeObserver) tabResizeObserver.disconnect();
    tabResizeObserver = null;
    const scroller = $(".tab-scroll");
    if (!scroller || !("ResizeObserver" in window)) return;
    tabResizeObserver = new ResizeObserver(() => {
      if (tabLayoutFrame) return;
      tabLayoutFrame = requestAnimationFrame(() => {
        tabLayoutFrame = 0;
        if (state.previewState !== "ready" || !$(".tab-scroll")) return;
        const before = tabLayoutSignature;
        ensureTabLayout();
        if (tabLayoutSignature !== before) {
          refreshTab();
          if (state.active === 3) drawCables(false);
        }
      });
    });
    tabResizeObserver.observe(scroller);
  }

  function reelsMarkup(cls = "v2s-reels") {
    return `
      <div class="${cls}" aria-hidden="true">
        <svg viewBox="0 0 180 92" focusable="false">
          <line x1="42" y1="82" x2="138" y2="82" class="reel-line"/>
          <g class="reel reel--a" transform="translate(38 46)">
            <circle r="32" class="reel-rim"/>
            <circle r="22" class="reel-tape"/>
            <circle r="8" class="reel-hub"/>
            <path d="M0-20V-8 M17-10 8-4 M17 10 8 4 M0 20V8 M-17 10-8 4 M-17-10-8-4" class="reel-spokes"/>
          </g>
          <g class="reel reel--b" transform="translate(142 46)">
            <circle r="38" class="reel-rim"/>
            <circle r="30" class="reel-tape reel-tape--big"/>
            <circle r="8" class="reel-hub"/>
            <path d="M0-20V-8 M17-10 8-4 M17 10 8 4 M0 20V8 M-17 10-8 4 M-17-10-8-4" class="reel-spokes"/>
          </g>
        </svg>
      </div>`;
  }

  function vuMarkup(cls = "v4s-vu") {
    const bars = [0.32, 0.55, 0.72, 0.9, 0.68, 0.46, 0.84, 0.58, 0.36, 0.64, 0.48, 0.28];
    return `<span class="${cls}" aria-hidden="true">${bars.map((h, i) => `<i style="--h:${h};--n:${i}"></i>`).join("")}</span>`;
  }

  /* ------------------------------------------------------------------------
     Shared functional markup
     ------------------------------------------------------------------------ */

  function commandBar(variant) {
    const theme = state.themes[variant];
    const themeLabel = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
    return `
      <header class="studio-bar">
        <div class="studio-bar__left">
          <a class="studio-brand" href="index.html" aria-label="RiffTrace — back to library">
            <span class="studio-brand__tile" aria-hidden="true">${icon("audio-waveform", "i--16")}</span>
            <span class="studio-brand__word">RiffTrace</span>
          </a>
          <span class="studio-bar__divider" aria-hidden="true"></span>
          <a class="studio-back" href="index.html" aria-label="Back to library">${icon("chevron-left", "i--14")}<span>Library</span></a>
          <span class="studio-bar__slash" aria-hidden="true">/</span>
          <span class="studio-bar__name" data-project-name>${esc(state.project.name)}</span>
          <span class="studio-bar__deco" aria-hidden="true"></span>
        </div>
        <div class="studio-bar__actions">
          <button class="studio-action" type="button" data-action="open-rename" aria-label="Rename project" title="Rename project">
            ${icon("pencil", "i--14")}<span>Rename</span>
          </button>
          <button class="studio-action studio-action--quiet" type="button" data-action="open-delete" aria-label="Delete project" title="Delete project">
            ${icon("trash", "i--14")}<span>Delete</span>
          </button>
        </div>
      </header>`;
  }

  function waveformMarkup() {
    return `
      <div class="wave-wrap">
        <div class="wave__ticks" aria-hidden="true">
          <span style="left:0%">0:00</span>
          <span style="left:31.57%">0:05</span>
          <span style="left:63.13%">0:10</span>
          <span style="left:100%">0:15</span>
        </div>
        <div class="wave" data-waveform role="slider" tabindex="0" aria-label="Source Time waveform" aria-valuemin="0" aria-valuemax="${DURATION}" aria-valuenow="0" aria-valuetext="0:00.00 Source Time · Measure 1 · Beat 1">
          <div class="wave__bars wave__bars--idle" aria-hidden="true">${WAVE_BARS}</div>
          <div class="wave__bars wave__bars--played" aria-hidden="true">${WAVE_BARS}</div>
          <div class="wave__anchors" data-wave-anchors></div>
          <div class="wave__loop" data-loop-band hidden>
            <button class="wave__handle wave__handle--start" type="button" data-action="loop-handle-start" aria-label="Loop region start" title="Drag or use Left and Right to adjust loop start"></button>
            <button class="wave__handle wave__handle--end" type="button" data-action="loop-handle-end" aria-label="Loop region end" title="Drag or use Left and Right to adjust loop end"></button>
          </div>
          <span class="wave__playhead" data-playhead style="left:0%"></span>
        </div>
      </div>`;
  }

  function sourceBlock(variant) {
    const extraBefore =
      variant === 2 ? reelsMarkup("v2s-reels source__deco") : variant === 4 ? vuMarkup("v4s-vu source__deco") : "";
    const extraAfter =
      variant === 3
        ? `<span class="v3s-jack v3s-jack--src" data-jack="src-a" aria-hidden="true"></span>`
        : variant === 4
          ? `<span class="v4s-rail" aria-hidden="true"></span>`
          : "";
    return `
      <section class="studio-source src--v${variant}" aria-labelledby="source-heading">
        ${extraAfter}
        <div class="source__head">
          ${extraBefore}
          <div class="source__identity">
            <h2 id="source-heading">Source Audio</h2>
            <p class="source__file"><span data-audio-filename>${esc(state.project.audioOriginalFilename)}</span><span class="source__dot" aria-hidden="true">·</span><span data-audio-duration>${fmtTime(state.project.audioDurationSec)}</span></p>
          </div>
          <div class="source__tools">
            <button class="source__tool source__sync-trigger" type="button" data-action="toggle-pop" data-pop-target="sync" aria-haspopup="dialog" aria-expanded="false">
              ${icon("link", "i--14")}<span>Sync Map</span><strong data-sync-summary>${esc(syncStatus().mapSummary)}</strong>${icon("chevron-down", "i--12")}
            </button>
            <button class="source__tool" type="button" data-action="open-replace-audio">
              ${icon("upload", "i--14")}<span>Replace audio</span>
            </button>
            <button class="source__tool source__inspector-trigger" type="button" data-action="toggle-inspector" aria-expanded="${isInspectorVisible()}">
              ${icon("panel-right", "i--14")}<span data-inspector-label>${isInspectorVisible() ? "Hide Inspector" : "Show Inspector"}</span>
            </button>
          </div>
        </div>
        <div class="source__timeline">
          <div class="source__clock">
            <span class="source__clock-label">Source Time</span>
            <output class="source__clock-value" data-source-clock>0:00.00</output>
          </div>
          ${waveformMarkup()}
        </div>
        <div class="source__foot">
          <span data-wave-hint>Click the waveform or use Left/Right to seek the shared selection.</span>
          <span class="source__selected" data-selected-beat>Selected beat: Measure 1 · Beat 1</span>
        </div>
        <div class="popover source__sync-pop" data-pop="sync" role="dialog" aria-label="Sync controls" hidden></div>
      </section>`;
  }

  function scoreBlock(variant) {
    const navButtons = Array.from({ length: MEASURE_COUNT }, (_, i) => `<button class="measure-btn" type="button" data-action="select-measure" data-measure="${i}" aria-label="Select measure ${i + 1}" aria-pressed="${i === state.selection.measureIndex}">M${i + 1}</button>`).join("");
    const extra = variant === 4 ? `<div class="v4s-ruler" aria-hidden="true"><span class="v4s-ruler__cursor"></span></div>` : variant === 3 ? `<span class="v3s-jack v3s-jack--score" data-jack="score-a" aria-hidden="true"></span>` : "";
    return `
      <section class="studio-score score--v${variant}" aria-labelledby="score-heading">
        ${extra}
        <div class="score__head">
          <div class="score__identity">
            <div class="score__badge-row">
              <h2 id="score-heading">Imported Tab</h2>
              <span class="auth-badge">${icon("shield-check", "i--12")}<span>Authoritative</span></span>
            </div>
            <div class="score__title-row">
              <h3 class="score__title" data-tab-title>${esc(state.project.tabTitle)}</h3>
              <span class="score__track">Active track: <strong data-track-name>${esc(state.project.activeTrack)}</strong></span>
            </div>
            <dl class="score__meta">
              <div><dt>Tuning</dt><dd data-tuning-meta>${esc(state.project.tuningName)} · ${esc(state.project.tuningLabels.join(" "))}</dd></div>
              <div><dt>Written tempo</dt><dd data-written-tempo>${state.project.writtenBpm} BPM</dd></div>
              <div><dt>Meter</dt><dd data-meter-meta>${esc(state.project.meter)}</dd></div>
              <div><dt>Measures</dt><dd data-measures-meta>${state.project.measureCount} unrolled</dd></div>
            </dl>
          </div>
          <div class="score__tools">
            <span class="score__pill" data-selected-pill>Measure 1 · Beat 1</span>
            <button class="studio-action" type="button" data-action="open-replace-tab">
              ${icon("file-music", "i--14")}<span>Replace tab</span>
            </button>
          </div>
        </div>
        <div class="score__navrow">
          <div class="measure-nav" role="group" aria-label="Unrolled measures">${navButtons}</div>
          <span class="score__keyhint" aria-hidden="true">←/→ beat · Shift+←/→ measure</span>
        </div>
        <div class="tab-scroll">
          <div class="tab-surface" data-tab-surface tabindex="0" role="group" aria-label="Read-only score. Selected Measure 1 · Beat 1. Press Left or Right to move by beat. Press Shift plus Left or Right, or Up and Down, to move by measure. Home and End select the first and last measure.">
            ${tabSvgMarkup()}
          </div>
        </div>
      </section>`;
  }

  function syncControls(context) {
    const s = state.sync;
    const status = syncStatus();
    const a = anchor();
    const selectedSource = state.selection.sourceSeconds;
    const anchorsMarkup = s.anchors.length
      ? s.anchors
          .map(
            (candidate) =>
              `<div class="sync__anchor-row"><span class="sync__anchor-dot" aria-hidden="true"></span><span>Beat ${fmtNum(candidate.beat)}</span><span class="sync__anchor-arrow" aria-hidden="true">↔</span><span>${fmtClock(candidate.source)}</span></div>`,
          )
          .join("")
      : `<p class="sync__anchor-empty">Provisional · Beat 0 ↔ 00:00.00. No manual anchor recorded.</p>`;

    return `
      <div class="sync" data-sync-root data-sync-context="${context}">
        <header class="sync__head">
          <div>
            <h3>Sync</h3>
            <p class="sync__desc">${
              status.pinned
                ? "Pinned alignment maps the score through one manual anchor and the Tempo Scale."
                : "Provisional map starts Beat 0 at Source Time 0:00.00 without a manual anchor."
            }</p>
          </div>
          <div class="sync__badges">
            <span class="badge badge--sync">${status.state}</span>
            <span class="badge badge--save${s.dirty ? " is-dirty" : ""}">${status.saved}</span>
          </div>
        </header>

        <button class="sync__mode" type="button" data-action="toggle-sync-mode" aria-pressed="${s.syncMode}">
          <span class="switch${s.syncMode ? " is-on" : ""}" aria-hidden="true"><i></i></span>
          <span class="sync__mode-copy">
            <strong>Sync mode: ${s.syncMode ? "on" : "off"}</strong>
            <small>${s.syncMode ? "Click the waveform or choose a beat to pin a manual anchor." : "Turn on Sync mode to place or move a manual anchor."}</small>
          </span>
        </button>

        <dl class="sync__readout">
          <div><dt>Shared selection</dt><dd data-sync-field="selection">${selectionText()}</dd></div>
          <div><dt>Source Time</dt><dd data-sync-field="source">${fmtClock(state.selection.sourceSeconds)} (${state.selection.sourceSeconds.toFixed(2)}s)</dd></div>
          <div><dt>Score position</dt><dd data-sync-field="beat">${beatText()}</dd></div>
          <div><dt>Alignment model</dt><dd>Single-anchor affine</dd></div>
          <div><dt>Sync Map</dt><dd data-sync-field="map">Revision ${s.revision} · ${status.anchorSummary}</dd></div>
          <div><dt>Tempo Scale</dt><dd data-sync-field="scale">${fmtNum(s.tempoScale)}</dd></div>
        </dl>

        <div class="sync__tempo">
          <span class="sync__tempo-label">Derived local performed tempo</span>
          <strong data-performed-bpm>${fmtNum(performedBpm())} BPM</strong>
          <span class="sync__tempo-formula">Written ${state.project.writtenBpm} BPM ÷ ${fmtNum(s.tempoScale)} Tempo Scale</span>
        </div>

        <div class="sync__pin-row">
          <button class="sync__btn" type="button" data-action="pin-measure-one"${s.syncMode ? "" : " disabled"}>Pin Measure 1</button>
          <button class="sync__btn" type="button" data-action="pin-selected-beat"${s.syncMode ? "" : " disabled"}>Pin selected beat</button>
        </div>
        <p class="sync__note">Pins at the current Source Time ${fmtClock(selectedSource)}.</p>

        <section class="sync__section" aria-label="Anchor offset">
          <h4>Anchor offset</h4>
          <div class="sync__nudge-grid">
            ${OFFSET_NUDGES.map((nudge, i) => `<button class="sync__btn sync__btn--mono" type="button" data-action="nudge-offset" data-index="${i}" aria-label="${esc(nudge.aria)}"${a ? "" : " disabled"}>${nudge.label}</button>`).join("")}
          </div>
        </section>

        <section class="sync__section" aria-label="Tempo Scale">
          <h4>Tempo Scale</h4>
          <div class="sync__nudge-grid">
            ${SCALE_NUDGES.map((nudge, i) => `<button class="sync__btn sync__btn--mono" type="button" data-action="nudge-scale" data-index="${i}" aria-label="${esc(nudge.aria)}"${a ? "" : " disabled"}>${nudge.label}</button>`).join("")}
          </div>
        </section>

        <section class="sync__section sync__section--anchors" aria-label="Anchors">
          <h4>Anchors</h4>
          <div class="sync__anchors">${anchorsMarkup}</div>
        </section>

        <div class="sync__actions">
          <button class="sync__btn sync__btn--primary" type="button" data-action="save-sync"${s.dirty ? "" : " disabled"}>${icon("save", "i--14")}<span>Save Sync Map</span></button>
          <button class="sync__btn" type="button" data-action="reset-sync">Reset</button>
        </div>
      </div>`;
  }

  function inspectorBlock(variant) {
    const theme = state.themes[variant];
    const themeLabel = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
    return `
      <aside class="studio-inspector inspector--v${variant}" id="studio-inspector" aria-label="Inspector">
        <header class="inspector__head">
          <h2>${icon("sliders", "i--16")}<span>Inspector</span></h2>
          <div class="inspector__head-tools">
            <button class="icon-btn" type="button" data-action="toggle-theme" aria-label="${esc(themeLabel)}" title="${esc(themeLabel)}">
              ${icon(theme === "dark" ? "sun" : "moon", "i--16")}
            </button>
            <button class="icon-btn" type="button" data-action="close-inspector" aria-label="Close inspector" title="Close inspector">
              ${icon("x", "i--16")}
            </button>
          </div>
        </header>
        ${variant === 3 ? `<span class="v3s-jack v3s-jack--insp-a" data-jack="insp-a" aria-hidden="true"></span><span class="v3s-jack v3s-jack--insp-b" data-jack="insp-b" aria-hidden="true"></span>` : ""}
        <div class="inspector__body" data-inspector-body>
          ${syncControls("inspector")}
        </div>
      </aside>`;
  }

  function transportMarkup(variant) {
    const deco =
      variant === 2
        ? `<span class="v2s-transport-reel" aria-hidden="true"><i></i></span>`
        : variant === 4
          ? `<span class="v4s-transport-meter" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>`
          : variant === 3
            ? `<span class="v3s-jack v3s-jack--transport" data-jack="transport-a" aria-hidden="true"></span>`
            : "";
    const playIcon = state.transport.status === "playing" ? "pause" : "play";
    const playLabel = state.transport.status === "playing" ? "Pause" : state.transport.status === "paused" ? "Resume" : "Play";
    return `
      <div class="studio-transport tr--v${variant}" data-transport>
        ${deco}
        <div class="transport" role="region" aria-label="Practice Transport">
          <div class="transport__play-group">
            <button class="transport__play" type="button" data-action="toggle-play" aria-label="${playLabel}" title="${playLabel} (Space)">
              ${icon(playIcon, "i--18")}<span data-play-label>${playLabel}</span>
            </button>
            <button class="transport__stop" type="button" data-action="stop" aria-label="Stop" title="Stop">
              ${icon("square", "i--14")}
            </button>
          </div>
          <div class="transport__readouts">
            <div class="transport__readout transport__readout--time">
              <span class="transport__label">Source Time</span>
              <span class="transport__value"><strong data-source-clock>0:00.00</strong><small>/ ${fmtTime(DURATION)}</small></span>
            </div>
            <div class="transport__readout transport__readout--score">
              <span class="transport__label">Score position</span>
              <strong class="transport__value" data-score-position>Measure 1 · Beat 1</strong>
            </div>
          </div>
          <div class="transport__controls">
            <button class="transport__btn" type="button" data-action="toggle-pop" data-pop-target="eq" aria-haspopup="dialog" aria-expanded="false">
              ${icon("sliders", "i--14")}<span>EQ</span>
            </button>
            <button class="transport__btn" type="button" data-action="toggle-pop" data-pop-target="loop" aria-haspopup="dialog" aria-expanded="false">
              ${icon("repeat", "i--14")}<span>Loop</span><i class="transport__status-dot" data-loop-dot hidden></i>
            </button>
            <button class="transport__btn transport__btn--speed" type="button" data-action="toggle-pop" data-pop-target="speed" aria-haspopup="dialog" aria-expanded="false">
              ${icon("gauge", "i--14")}<span>Speed</span><strong data-speed-label>${speedLabel()}</strong>
            </button>
            <span class="transport__space" aria-hidden="true">Space</span>
          </div>
        </div>
        <div class="popover pop--speed" data-pop="speed" role="dialog" aria-label="Playback Speed" hidden></div>
        <div class="popover pop--loop" data-pop="loop" role="dialog" aria-label="Loop Region" hidden></div>
        <div class="popover pop--eq" data-pop="eq" role="dialog" aria-label="Pocket EQ" hidden></div>
      </div>`;
  }

  function loadingMarkup(variant) {
    return `
      <section class="scene scene--studio scene--v${variant} studio studio--v${variant} studio--state" data-variant="${variant}" data-theme="${state.themes[variant]}">
        ${commandBar(variant)}
        <main class="studio-state">
          <div class="state-visual state-visual--loading" aria-hidden="true">
            <span class="state-reel"></span>
            <div class="state-wave">${WAVE_HEIGHTS.slice(12, 48).map((h) => `<i style="--h:${h}"></i>`).join("")}</div>
            <div class="state-rule"></div>
          </div>
          <p class="state-title" role="status">Loading Studio Desk…</p>
          <div class="state-skeleton" aria-hidden="true"><span></span><span></span><span></span></div>
        </main>
        <div data-modal-root></div>
      </section>`;
  }

  function errorMarkup(variant) {
    const theme = state.themes[variant];
    return `
      <section class="scene scene--studio scene--v${variant} studio studio--v${variant} studio--state" data-variant="${variant}" data-theme="${theme}">
        ${commandBar(variant)}
        <main class="studio-state studio-state--error">
          <div class="state-card" role="alert">
            <span class="state-icon" aria-hidden="true">${icon("circle-alert", "i--20")}</span>
            <h1>Project could not be opened</h1>
            <p>The project could not be opened. Check that the local project bundle is still available, then try again.</p>
            <div class="state-actions">
              <button class="state-btn state-btn--primary" type="button" data-action="retry-project">${icon("refresh", "i--14")}<span>Retry project load</span></button>
              <a class="state-btn" href="index.html">Back to library</a>
            </div>
          </div>
        </main>
        <div data-modal-root></div>
      </section>`;
  }

  /* ------------------------------------------------------------------------
     Popovers
     ------------------------------------------------------------------------ */

  function speedPopoverMarkup() {
    return `
      <h3 class="pop__title">Playback Speed</h3>
      <div class="radio-list" role="radiogroup" aria-label="Playback Speed options">
        ${SPEED_OPTIONS.map(
          (option) => `
          <button class="radio-row" type="button" role="radio" aria-checked="${state.transport.speed === option.value}" data-action="set-speed" data-speed="${option.value}">
            <span class="radio-dot" aria-hidden="true"></span>
            <span>${option.label}</span>
            ${state.transport.speed === option.value ? icon("check", "i--14") : ""}
          </button>`,
        ).join("")}
      </div>`;
  }

  function loopPopoverMarkup() {
    const region = state.loop.region;
    const mode = region ? region.mode : "measure";
    const bounds = loopBounds();
    const measureStart = region && region.mode === "measure" ? region.startMeasureIndex + 1 : state.selection.measureIndex + 1;
    const measureEnd = region && region.mode === "measure" ? region.endMeasureIndex + 1 : state.selection.measureIndex + 1;
    const freeStart = region && region.mode === "free" ? region.startBeat : bounds ? bounds.startBeat : state.selection.scoreBeat;
    const freeEnd = region && region.mode === "free" ? region.endBeat : bounds ? bounds.endBeat : Math.min(TOTAL_BEATS, state.selection.scoreBeat + BEATS_PER_MEASURE);
    const notice = loopNotice();
    const options = Array.from({ length: MEASURE_COUNT }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join("");
    const measureFields =
      mode === "measure"
        ? `
          <div class="pop__grid">
            <label class="pop__field"><span class="ui-label">Start Measure</span><select class="ui-select" data-loop-field="startMeasure">${options}</select></label>
            <label class="pop__field"><span class="ui-label">End Measure</span><select class="ui-select" data-loop-field="endMeasure">${options}</select></label>
          </div>
          <button class="pop__btn pop__btn--wide" type="button" data-action="loop-selected-measure">${icon("music", "i--14")}<span>Loop selected Measure (Measure ${state.selection.measureIndex + 1})</span></button>`
        : `
          <div class="pop__grid">
            <label class="pop__field"><span class="ui-label">Start Beat</span><input class="ui-input" type="number" inputmode="decimal" step="0.25" min="0" max="${TOTAL_BEATS}" data-loop-field="startBeat" value="${fmtNum(freeStart)}"></label>
            <label class="pop__field"><span class="ui-label">End Beat</span><input class="ui-input" type="number" inputmode="decimal" step="0.25" min="0" max="${TOTAL_BEATS}" data-loop-field="endBeat" value="${fmtNum(freeEnd)}"></label>
          </div>
          <div class="pop__btn-row">
            <button class="pop__btn" type="button" data-action="loop-start-here">Start at playhead</button>
            <button class="pop__btn" type="button" data-action="loop-end-here">End at playhead</button>
          </div>
          <div class="pop__btn-row">
            <button class="pop__btn" type="button" data-action="pick-loop-start">Pick Start on score</button>
            <button class="pop__btn" type="button" data-action="pick-loop-end">Pick End on score</button>
          </div>
          <p class="pop__hint">Exact Beats · quarter-beat steps</p>`;

    return `
      <div class="pop__head">
        <h3 class="pop__title">Loop Region</h3>
        <button class="switch-btn" type="button" role="switch" aria-checked="${state.loop.enabled}" aria-label="Enable looping" data-action="toggle-loop">
          <span class="switch${state.loop.enabled ? " is-on" : ""}" aria-hidden="true"><i></i></span>
          <span>${state.loop.enabled ? "On" : "Off"}</span>
        </button>
      </div>
      <div class="segmented" role="radiogroup" aria-label="Loop region mode">
        <button type="button" role="radio" aria-checked="${mode === "measure"}" data-action="set-loop-mode" data-mode="measure" class="${mode === "measure" ? "is-active" : ""}">Measure</button>
        <button type="button" role="radio" aria-checked="${mode === "free"}" data-action="set-loop-mode" data-mode="free" class="${mode === "free" ? "is-active" : ""}">Free</button>
      </div>
      ${measureFields}
      <div class="loop-bounds">
        <strong>${bounds ? `Beat ${fmtNum(bounds.startBeat)} → ${fmtNum(bounds.endBeat)}` : "No Loop Region set"}</strong>
        <span>${bounds ? `${fmtClock(bounds.startSource)} → ${fmtClock(bounds.endSource)}` : "Choose a range to enable looping."}</span>
      </div>
      ${notice ? `<p class="loop-notice">${esc(notice)}</p>` : ""}
      <div class="loop-preroll">
        <div>
          <strong>Pre-roll</strong>
          <p>Plays one Measure before the loop once on entry, then loops without replaying it.</p>
        </div>
        <button class="switch-btn" type="button" role="switch" aria-checked="${state.loop.preRoll}" aria-label="Pre-roll" data-action="toggle-preroll">
          <span class="switch${state.loop.preRoll ? " is-on" : ""}" aria-hidden="true"><i></i></span>
          <span>${state.loop.preRoll ? "On" : "Off"}</span>
        </button>
      </div>
      <button class="pop__btn pop__btn--quiet pop__btn--wide" type="button" data-action="clear-loop"${region ? "" : " disabled"}>${icon("x", "i--14")}<span>Clear Loop Region</span></button>`;
  }

  function eqPopoverMarkup() {
    const eq = state.eq;
    const rangePct = (value, min, max) => `${((value - min) / (max - min)) * 100}%`;
    return `
      <div class="pop__head">
        <h3 class="pop__title">Pocket EQ</h3>
        <button class="switch-btn" type="button" role="switch" aria-checked="${!eq.isBypassed}" data-action="toggle-eq-bypass" aria-label="Active">
          <span class="switch${!eq.isBypassed ? " is-on" : ""}" aria-hidden="true"><i></i></span>
          <span>${eq.isBypassed ? "Bypassed" : "Active"}</span>
        </button>
      </div>
      <div class="eq__sliders">
        <label class="eq__slider">
          <span class="eq__label"><span>Low-cut</span><output data-eq-output="lowCutHz">${fmtHz(eq.lowCutHz)}</output></span>
          <input type="range" data-eq="lowCutHz" min="0" max="200" step="5" value="${eq.lowCutHz}" style="--fill:${rangePct(eq.lowCutHz, 0, 200)}" aria-label="Low-cut">
        </label>
        <label class="eq__slider">
          <span class="eq__label"><span>Mid focus</span><output data-eq-output="midGainDb">${fmtDb(eq.midGainDb)}</output></span>
          <input type="range" data-eq="midGainDb" min="-6" max="6" step="0.5" value="${eq.midGainDb}" style="--fill:${rangePct(eq.midGainDb, -6, 6)}" aria-label="Mid focus">
        </label>
        <label class="eq__slider">
          <span class="eq__label"><span>High-cut</span><output data-eq-output="highCutHz">${fmtKhz(eq.highCutHz)}</output></span>
          <input type="range" data-eq="highCutHz" min="2500" max="12000" step="250" value="${eq.highCutHz}" style="--fill:${rangePct(eq.highCutHz, 2500, 12000)}" aria-label="High-cut">
        </label>
      </div>
      <p class="pop__note">Session-only listening curve. Does not change stored audio or timeline data.</p>
      <button class="pop__btn pop__btn--quiet" type="button" data-action="reset-eq">${icon("rotate-ccw", "i--14")}<span>Reset</span></button>`;
  }

  /* ------------------------------------------------------------------------
     Scene rendering
     ------------------------------------------------------------------------ */

  function applySceneParams(scene) {
    if (!scene) return;
    const variant = Number(scene.dataset.variant);
    const params = state.params[variant];
    const defs = PARAM_DEFS[variant] || [];
    defs.forEach((def) => {
      if (def.kind === "range") scene.style.setProperty(`--p-${def.id}`, String(params[def.id]));
      else scene.dataset[def.id] = String(params[def.id]);
    });
  }

  function paramAttrs(variant) {
    const params = state.params[variant];
    const defs = PARAM_DEFS[variant] || [];
    let attrs = "";
    let style = "";
    defs.forEach((def) => {
      if (def.kind === "range") style += `--p-${def.id}:${params[def.id]};`;
      else attrs += ` data-${def.id}="${esc(params[def.id])}"`;
    });
    return { attrs, style };
  }

  function readyMarkup(variant) {
    const theme = state.themes[variant];
    const attrs = paramAttrs(variant);
    const cables = variant === 3 ? `<svg class="v3s-cables" data-cables aria-hidden="true"></svg>` : "";
    const studioClasses = ["studio", `studio--v${variant}`];
    if (!isNarrow() && !state.inspectorOpen) studioClasses.push("is-inspector-collapsed");
    if (isNarrow() && drawerOpen) studioClasses.push("is-drawer-open");
    return `
      <section class="scene scene--studio scene--v${variant} ${studioClasses.join(" ")}" data-variant="${variant}" data-theme="${theme}"${attrs.attrs} style="${attrs.style}">
        ${commandBar(variant)}
        <div class="studio__body">
          ${cables}
          <div class="studio-main">
            ${sourceBlock(variant)}
            ${scoreBlock(variant)}
            ${transportMarkup(variant)}
          </div>
          ${inspectorBlock(variant)}
          <div class="studio__backdrop" data-action="close-inspector" aria-hidden="true"></div>
          <p class="sr-only" role="status" data-live-status></p>
        </div>
        <div data-modal-root></div>
      </section>`;
  }

  function renderScene() {
    const stage = $("#stage");
    if (!stage) return;
    stopPlayback(false);
    state.openPopover = null;
    tabLayout = null;
    tabLayoutSignature = "";
    lastTabMeasure = -1;
    lastTabScrollSignature = "";
    if (state.previewState === "loading") {
      if (tabResizeObserver) tabResizeObserver.disconnect();
      tabResizeObserver = null;
      stage.innerHTML = loadingMarkup(state.active);
      updateDock();
      return;
    }
    if (state.previewState === "error") {
      if (tabResizeObserver) tabResizeObserver.disconnect();
      tabResizeObserver = null;
      stage.innerHTML = errorMarkup(state.active);
      updateDock();
      return;
    }
    stage.innerHTML = readyMarkup(state.active);
    const scene = $(".scene", stage);
    applySceneParams(scene);
    renderDialog();
    refreshAll();
    watchTabResize();
    updateDock();
    if (state.active === 3) requestAnimationFrame(drawCables);
  }

  function refreshAll() {
    refreshDynamic();
    refreshSyncTrees();
    refreshPopovers();
    refreshInspectorState();
    refreshWaveMarkers();
    refreshLoopUI();
    refreshTab();
  }

  function refreshDynamic() {
    const sel = selectionText();
    const clock = fmtClock(state.selection.sourceSeconds);
    $$("[data-source-clock]").forEach((node) => (node.textContent = clock));
    $$("[data-score-position]").forEach((node) => (node.textContent = sel));
    $$("[data-selected-pill]").forEach((node) => (node.textContent = sel));
    $$("[data-selected-beat]").forEach((node) => (node.textContent = `Selected beat: ${sel}`));
    $$("[data-sync-summary]").forEach((node) => (node.textContent = syncStatus().mapSummary));
    $$("[data-audio-filename]").forEach((node) => (node.textContent = state.project.audioOriginalFilename));
    $$("[data-audio-duration]").forEach((node) => (node.textContent = fmtTime(state.project.audioDurationSec)));
    $$("[data-project-name]").forEach((node) => (node.textContent = state.project.name));
    $$("[data-tab-title]").forEach((node) => (node.textContent = state.project.tabTitle));
    $$("[data-track-name]").forEach((node) => (node.textContent = state.project.activeTrack));
    $$("[data-tuning-meta]").forEach((node) => (node.textContent = `${state.project.tuningName} · ${state.project.tuningLabels.join(" ")}`));
    $$("[data-written-tempo]").forEach((node) => (node.textContent = `${state.project.writtenBpm} BPM`));
    $$("[data-meter-meta]").forEach((node) => (node.textContent = state.project.meter));
    $$("[data-measures-meta]").forEach((node) => (node.textContent = `${state.project.measureCount} unrolled`));

    const progress = clamp(state.selection.sourceSeconds / DURATION, 0, 1);
    $$("[data-waveform]").forEach((wave) => {
      wave.style.setProperty("--progress", progress.toFixed(4));
      wave.setAttribute("aria-valuenow", state.selection.sourceSeconds.toFixed(2));
      wave.setAttribute("aria-valuetext", `${clock} Source Time · ${sel}`);
      const playhead = $("[data-playhead]", wave);
      if (playhead) playhead.style.left = `${(progress * 100).toFixed(2)}%`;
    });

    const playLabel = state.transport.status === "playing" ? "Pause" : state.transport.status === "paused" ? "Resume" : "Play";
    const playIconName = state.transport.status === "playing" ? "pause" : "play";
    $$("[data-action='toggle-play']").forEach((button) => {
      button.setAttribute("aria-label", playLabel);
      button.setAttribute("title", `${playLabel} (Space)`);
      const use = $("use", button);
      if (use) use.setAttribute("href", `#i-${playIconName}`);
      const label = $("[data-play-label]", button);
      if (label) label.textContent = playLabel;
    });
    $$("[data-speed-label]").forEach((node) => (node.textContent = speedLabel()));
    $$("[data-loop-dot]").forEach((node) => (node.hidden = !(state.loop.enabled && loopBounds())));
  }

  function refreshSyncTrees() {
    const focused = document.activeElement;
    const focusAction = focused && focused.dataset ? focused.dataset.action : null;
    const focusIndex = focused && focused.dataset ? focused.dataset.index : null;
    const focusContext = focused && focused.closest ? focused.closest("[data-sync-context]")?.dataset.syncContext : null;
    $$("[data-pop='sync']").forEach((pop) => {
      pop.innerHTML = syncControls("popover");
    });
    $$("[data-inspector-body]").forEach((body) => {
      body.innerHTML = syncControls("inspector");
    });
    if (focusAction && focusContext) {
      const root = $(`[data-sync-context="${focusContext}"]`);
      if (root) {
        const candidates = $$(`[data-action="${focusAction}"]`, root);
        const match = focusIndex != null ? candidates.find((node) => node.dataset.index === focusIndex) : candidates[0];
        if (match) match.focus({ preventScroll: true });
      }
    }
  }

  function refreshInspectorState() {
    const studio = $(".studio");
    if (!studio) return;
    const narrow = isNarrow();
    studio.classList.toggle("is-drawer-open", narrow && drawerOpen);
    studio.classList.toggle("is-inspector-collapsed", !narrow && !state.inspectorOpen);
    const visible = isInspectorVisible();
    $$("[data-inspector-label]").forEach((node) => (node.textContent = visible ? "Hide Inspector" : "Show Inspector"));
    $$("[data-action='toggle-inspector']").forEach((button) => button.setAttribute("aria-expanded", String(visible)));
    const aside = $(".studio-inspector");
    if (aside) aside.setAttribute("aria-hidden", narrow && !drawerOpen ? "true" : "false");
  }

  function refreshWaveMarkers() {
    $$("[data-wave-anchors]").forEach((container) => {
      const wave = container.closest("[data-waveform]");
      if (!wave) return;
      container.innerHTML = state.sync.anchors
        .map((a) => {
          const pct = clamp(sourceForBeat(a.beat) / DURATION, 0, 1) * 100;
          return `<button class="wave__anchor" type="button" data-action="select-anchor" data-anchor-id="${esc(a.id)}" style="left:${pct.toFixed(2)}%" aria-label="Anchor at Beat ${fmtNum(a.beat)}, Source Time ${fmtClock(a.source)}" title="Beat ${fmtNum(a.beat)} ↔ ${fmtClock(a.source)}"><span class="wave__anchor-pin" aria-hidden="true"></span><span class="wave__anchor-tag">Beat ${fmtNum(a.beat)} ↔ ${fmtClock(a.source)}</span></button>`;
        })
        .join("");
    });
  }

  function refreshLoopUI() {
    const bounds = loopBounds();
    $$("[data-loop-band]").forEach((band) => {
      if (!bounds) {
        band.hidden = true;
        return;
      }
      band.hidden = false;
      band.style.left = `${clamp(bounds.startSource / DURATION, 0, 1) * 100}%`;
      band.style.width = `${clamp((bounds.endSource - bounds.startSource) / DURATION, 0, 1) * 100}%`;
      band.classList.toggle("is-weak", !state.loop.enabled);
      const startBtn = $(".wave__handle--start", band);
      const endBtn = $(".wave__handle--end", band);
      if (startBtn) startBtn.setAttribute("aria-label", `Loop region start: ${loopEdgeLabel(bounds, "start")}`);
      if (endBtn) endBtn.setAttribute("aria-label", `Loop region end: ${loopEdgeLabel(bounds, "end")}`);
    });
    $$("[data-loop-dot]").forEach((node) => (node.hidden = !(state.loop.enabled && bounds)));
    $$("[data-action='toggle-pop'][data-pop-target='loop']").forEach((btn) => btn.classList.toggle("is-engaged", state.loop.enabled && !!bounds));
    $$("[data-action='toggle-pop'][data-pop-target='eq']").forEach((btn) => btn.classList.toggle("is-engaged", !state.eq.isBypassed));
  }

  function loopEdgeLabel(bounds, edge) {
    const region = state.loop.region;
    if (!region) return "";
    if (region.mode === "measure") {
      const value = edge === "start" ? region.startMeasureIndex + 1 : region.endMeasureIndex + 1;
      return `Measure ${value}`;
    }
    return `Beat ${fmtNum(edge === "start" ? bounds.startBeat : bounds.endBeat)}`;
  }

  function refreshTab() {
    if (state.previewState !== "ready") return;
    ensureTabLayout();
    const layout = tabLayout;
    if (!layout) return;
    const index = state.selection.measureIndex;
    const cell = measureCell(index);
    const x = cell.x;
    const top = cell.top;
    const bottom = cell.bottom;
    const measureWidth = cell.width;
    const hl = $("[data-tab-measure-hl]");
    if (hl) {
      hl.innerHTML = `<rect class="tab-measure-hl" x="${x + 5}" y="${top - 12}" width="${Math.max(2, measureWidth - 10)}" height="${bottom - top + 42}" rx="8"/>`;
    }
    const loopGroup = $("[data-tab-loop-group]");
    if (loopGroup) {
      const bounds = loopBounds();
      let markup = "";
      if (bounds) {
        for (let m = 0; m < MEASURE_COUNT; m += 1) {
          const mStart = m * BEATS_PER_MEASURE;
          const mEnd = mStart + BEATS_PER_MEASURE;
          const s = Math.max(bounds.startBeat, mStart);
          const e = Math.min(bounds.endBeat, mEnd);
          if (e - s <= 0.0001) continue;
          const cell = measureCell(m);
          const localStart = (s - mStart) / BEATS_PER_MEASURE;
          const localEnd = (e - mStart) / BEATS_PER_MEASURE;
          const rx = cell.x + localStart * cell.width + 2;
          const rw = Math.max(2, (localEnd - localStart) * cell.width - 4);
          markup += `<rect class="tab-loop-hl${state.loop.enabled ? "" : " is-weak"}" x="${rx}" y="${cell.top - 10}" width="${rw}" height="${cell.bottom - cell.top + 38}" rx="5"/>`;
        }
      }
      loopGroup.innerHTML = markup;
    }
    const cursorGroup = $("[data-tab-cursor-group]");
    if (cursorGroup) {
      const beat = state.selection.scoreBeat;
      const frac = clamp((beat - index * BEATS_PER_MEASURE) / BEATS_PER_MEASURE, 0, 1);
      const cx = x + 8 + frac * (measureWidth - 16);
      const cursor = $("[data-tab-cursor]", cursorGroup);
      const dot = $("[data-tab-cursor-dot]", cursorGroup);
      if (cursor) {
        cursor.setAttribute("x1", cx);
        cursor.setAttribute("x2", cx);
        cursor.setAttribute("y1", top - 20);
        cursor.setAttribute("y2", bottom + 34);
      }
      if (dot) {
        dot.setAttribute("x", cx - 4);
        dot.setAttribute("y", top - 24);
      }
    }
    $$(".measure-btn").forEach((button) => {
      const selected = Number(button.dataset.measure) === index;
      button.setAttribute("aria-pressed", String(selected));
      button.classList.toggle("is-selected", selected);
    });
    const surface = $("[data-tab-surface]");
    if (surface) {
      surface.setAttribute("aria-label", `Read-only score. Selected ${selectionText()}. Press Left or Right to move by beat. Press Shift plus Left or Right, or Up and Down, to move by measure. Home and End select the first and last measure.`);
    }
    if (lastTabMeasure !== index || lastTabScrollSignature !== tabLayoutSignature) {
      lastTabMeasure = index;
      lastTabScrollSignature = tabLayoutSignature;
      scrollTabMeasureIntoView(index);
    }
  }

  function refreshPopovers() {
    const open = state.openPopover;
    $$("[data-pop]").forEach((pop) => {
      const type = pop.dataset.pop;
      pop.hidden = open !== type;
      if (type !== "sync" && pop.innerHTML !== undefined) {
        if (type === "speed") pop.innerHTML = speedPopoverMarkup();
        else if (type === "loop") pop.innerHTML = loopPopoverMarkup();
        else if (type === "eq") pop.innerHTML = eqPopoverMarkup();
      }
      pop.classList.toggle("is-open", open === type);
    });
    $$("[data-action='toggle-pop']").forEach((button) => {
      const target = button.dataset.popTarget;
      button.setAttribute("aria-expanded", String(open === target));
      button.classList.toggle("is-active", open === target);
    });
    const syncWrap = $(".source__sync-trigger");
    if (syncWrap) syncWrap.classList.toggle("is-active", open === "sync");
  }

  /* ------------------------------------------------------------------------
     Patch cables (variant 3)
     ------------------------------------------------------------------------ */

  function jackPoint(selector, bodyRect) {
    const node = $(selector);
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return { x: rect.left + rect.width / 2 - bodyRect.left, y: rect.top + rect.height / 2 - bodyRect.top };
  }

  function drawCables(animate = false) {
    if (state.active !== 3 || state.previewState !== "ready") return;
    const svg = $("[data-cables]");
    const body = $(".studio__body");
    if (!svg || !body) return;
    const bodyRect = body.getBoundingClientRect();
    if (bodyRect.width < 900) {
      svg.innerHTML = "";
      return;
    }
    svg.setAttribute("viewBox", `0 0 ${bodyRect.width} ${bodyRect.height}`);
    svg.setAttribute("width", bodyRect.width);
    svg.setAttribute("height", bodyRect.height);
    const startA = jackPoint("[data-jack='src-a']", bodyRect);
    const endA = jackPoint("[data-jack='insp-a']", bodyRect);
    const startB = jackPoint("[data-jack='transport-a']", bodyRect);
    const endB = jackPoint("[data-jack='insp-b']", bodyRect);
    if (!startA || !endA || !startB || !endB) {
      svg.innerHTML = "";
      return;
    }
    const sag = Number(state.params[3].sag || 0.55);
    const gapA = endA.x - startA.x;
    const sagA = Math.max(26, gapA * 0.55 * sag + 26);
    const dA = `M ${startA.x} ${startA.y} C ${startA.x + gapA * 0.18} ${startA.y + sagA}, ${endA.x - gapA * 0.18} ${endA.y + sagA}, ${endA.x} ${endA.y}`;
    const dx = endB.x - startB.x;
    const dy = endB.y - startB.y;
    const bend = (Math.abs(dx) + Math.abs(dy)) * 0.34 * sag + 60;
    const dB = `M ${startB.x} ${startB.y} C ${startB.x + bend * 0.7} ${startB.y - bend * 0.15}, ${endB.x + bend * 0.55} ${endB.y + bend * 0.2}, ${endB.x} ${endB.y}`;
    const reveal = animate && state.motion;
    svg.innerHTML = `
      <path class="v3s-cable v3s-cable--yellow${reveal ? " is-drawing" : ""}" d="${dA}" pathLength="1"/>
      <path class="v3s-cable v3s-cable--blue${reveal ? " is-drawing" : ""}" d="${dB}" pathLength="1"/>
      <circle class="v3s-cable-dot v3s-cable-dot--yellow" r="5"><animateMotion dur="4.8s" repeatCount="indefinite" path="${dA}"/></circle>
      <circle class="v3s-cable-dot v3s-cable-dot--blue" r="5"><animateMotion dur="5.8s" begin="1.2s" repeatCount="indefinite" path="${dB}"/></circle>`;
  }

  /* ------------------------------------------------------------------------
     Dock
     ------------------------------------------------------------------------ */

  function updateDock() {
    const tabs = $("#pdock-tabs");
    if (tabs) {
      tabs.innerHTML = Object.keys(VARIANT_NAMES)
        .map(
          (key) =>
            `<button class="pdock__tab" type="button" data-action="set-variant" data-variant="${key}" aria-pressed="${Number(key) === state.active}"><b>0${key}</b><span>${VARIANT_NAMES[key]}</span></button>`,
        )
        .join("");
    }
    const themeButton = $("#pdock-theme");
    const theme = state.themes[state.active];
    if (themeButton) {
      themeButton.setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
      themeButton.title = "Toggle theme (T)";
      const label = $("#pdock-theme-label", themeButton);
      const iconUse = $("#pdock-theme-icon", themeButton);
      if (label) label.textContent = theme === "dark" ? "Dark" : "Light";
      if (iconUse) iconUse.setAttribute("href", theme === "dark" ? "#i-moon" : "#i-sun");
    }
    const stateSelect = $("#pdock-state");
    if (stateSelect) stateSelect.value = state.previewState;
    const motionButton = $("#pdock-motion");
    if (motionButton) {
      motionButton.setAttribute("aria-pressed", String(state.motion));
      const label = $("#pdock-motion-label", motionButton);
      if (label) label.textContent = state.motion ? "Motion on" : "Motion off";
    }
    const paramsHost = $("#pdock-params");
    if (paramsHost) {
      const defs = PARAM_DEFS[state.active];
      const params = state.params[state.active];
      paramsHost.innerHTML = defs
        .map((def) => {
          if (def.kind === "range") {
            const value = Number(params[def.id]);
            return `
              <div class="pdock__param">
                <label for="pdock-param-${def.id}">${esc(def.label)}</label>
                <input class="pdock__range" id="pdock-param-${def.id}" type="range" data-param="${def.id}" min="${def.min}" max="${def.max}" step="${def.step}" value="${value}" aria-label="${esc(def.label)}">
                <output data-param-output="${def.id}">${Math.round(value * 100)}%</output>
              </div>`;
          }
          const index = def.options.findIndex((option) => option.value === params[def.id]);
          const current = def.options[Math.max(0, index)] || def.options[0];
          return `
            <div class="pdock__param">
              <span class="pdock__param-label">${esc(def.label)}</span>
              <div class="pdock__seg" role="group" aria-label="${esc(def.label)}">
                ${def.options
                  .map(
                    (option) =>
                      `<button type="button" data-action="set-param-step" data-param="${def.id}" data-value="${esc(option.value)}" aria-pressed="${option.value === current.value}">${esc(option.label)}</button>`,
                  )
                  .join("")}
              </div>
            </div>`;
        })
        .join("");
    }
  }

  /* ------------------------------------------------------------------------
     Dialog rendering
     ------------------------------------------------------------------------ */

  function titleError(value) {
    const trimmed = value.trim();
    if (!trimmed) return "Enter a project title.";
    if (trimmed.length > TITLE_MAX) return "Title must be 80 characters or fewer.";
    return "";
  }

  function renameDialogMarkup() {
    const dialog = state.dialog;
    const error = dialog.touched ? titleError(dialog.value) : "";
    return `
      <div class="modal-backdrop" data-action="close-dialog" data-backdrop></div>
      <div class="modal modal--sm" role="dialog" aria-modal="true" aria-labelledby="rename-title" aria-describedby="rename-desc" tabindex="-1">
        <div class="modal__head">
          <div>
            <h2 class="modal__title" id="rename-title">Rename project</h2>
            <p class="modal__desc" id="rename-desc">Update the name shown in the Library.</p>
          </div>
          <button class="ui-iconbtn" type="button" data-action="close-dialog" aria-label="Close dialog">${icon("x", "i--16")}</button>
        </div>
        <div class="modal__body">
          <div class="ui-field">
            <label class="ui-label" for="rename-input">Project name</label>
            <input class="ui-input" id="rename-input" type="text" data-rename-input data-autofocus maxlength="${TITLE_MAX}" placeholder="Project name" value="${esc(dialog.value)}" autocomplete="off" aria-describedby="rename-error" aria-invalid="${error ? "true" : "false"}">
            <p class="ui-validation" id="rename-error" data-rename-error>${esc(error)}</p>
          </div>
        </div>
        <div class="modal__foot">
          <div class="modal__actions">
            <button class="ui-btn" type="button" data-action="close-dialog">Cancel</button>
            <button class="ui-btn ui-btn--primary" type="button" data-action="confirm-rename" data-rename-submit>Save name</button>
          </div>
        </div>
      </div>`;
  }

  function deleteDialogMarkup() {
    return `
      <div class="modal-backdrop" data-action="close-dialog" data-backdrop></div>
      <div class="modal modal--sm" role="alertdialog" aria-modal="true" aria-labelledby="delete-title" aria-describedby="delete-desc" tabindex="-1">
        <div class="modal__head">
          <div><h2 class="modal__title" id="delete-title">Delete this project?</h2></div>
          <button class="ui-iconbtn" type="button" data-action="close-dialog" aria-label="Close dialog">${icon("x", "i--16")}</button>
        </div>
        <div class="modal__body">
          <p class="delete-copy" id="delete-desc">“<strong>${esc(state.project.name)}</strong>” and its audio, tab snapshot, and project document will be permanently deleted. This can't be undone.</p>
        </div>
        <div class="modal__foot">
          <div class="modal__actions">
            <button class="ui-btn" type="button" data-action="close-dialog" data-autofocus>Cancel</button>
            <button class="ui-btn ui-btn--danger" type="button" data-action="confirm-delete">Delete project</button>
          </div>
        </div>
      </div>`;
  }

  function replaceAudioDialogMarkup() {
    const dialog = state.dialog;
    const hasFile = !!dialog.fileName;
    return `
      <div class="modal-backdrop" data-action="close-dialog" data-backdrop></div>
      <div class="modal modal--import" role="dialog" aria-modal="true" aria-labelledby="replace-audio-title" aria-describedby="replace-audio-desc" tabindex="-1">
        <div class="modal__head">
          <div>
            <h2 class="modal__title" id="replace-audio-title">Replace Source Audio</h2>
            <p class="modal__desc" id="replace-audio-desc">Upload new Source Audio and review the replacement. The Imported Tab and project metadata stay unchanged.</p>
          </div>
          <button class="ui-iconbtn" type="button" data-action="close-dialog" aria-label="Close replacement dialog">${icon("x", "i--16")}</button>
        </div>
        <div class="modal__body">
          <div class="import-files">
            <div class="import-file${hasFile ? " has-file" : ""}">
              <span class="import-file__title">${icon("file-audio", "i--16")}<span>New Source Audio</span></span>
              <span class="import-file__hint">WAV, MP3, M4A, OGG, FLAC · up to 60 seconds and 20 MB. Normalized to mono 44.1 kHz 16-bit WAV.</span>
              <label class="import-file__pick">
                <input class="import-file__input" type="file" data-replace-audio-file accept=".wav,.mp3,.m4a,.ogg,.flac,audio/wav,audio/mpeg,audio/mp4,audio/ogg,audio/flac">
                <span class="import-file__btn">${hasFile ? "Replace file" : "Choose file"}</span>
                <span class="import-file__status">${hasFile ? esc(dialog.fileName) : "No file chosen"}</span>
              </label>
            </div>
          </div>
          <section class="import-preview replace-review" aria-label="Replacement review">
            <div class="import-preview__head">
              <div><h3 class="import-preview__title">Replacement review</h3><p class="import-preview__sub">The existing Source Audio will be replaced on commit.</p></div>
            </div>
            <dl class="replace-review__rows">
              <div><dt>Current</dt><dd>${esc(state.project.audioOriginalFilename)}</dd></div>
              <div><dt>New</dt><dd>${hasFile ? esc(dialog.fileName) : "Choose a file to review"}</dd></div>
            </dl>
          </section>
        </div>
        <div class="modal__foot">
          <p class="modal__note">The existing Imported Tab and project metadata stay unchanged.</p>
          <div class="modal__actions">
            <button class="ui-btn" type="button" data-action="close-dialog">Cancel</button>
            <button class="ui-btn ui-btn--primary" type="button" data-action="confirm-replace-audio"${hasFile ? "" : " disabled"}>Replace Source Audio</button>
          </div>
        </div>
      </div>`;
  }

  function replaceTabDialogMarkup() {
    const dialog = state.dialog;
    const tab = dialog.tab;
    const isGp = tab ? tab.isGp : true;
    const isBusy = dialog.previewing || dialog.committing;
    const previewReady = !!dialog.preview;
    const confirmLabel = isGp
      ? "I confirm this Guitar Pro import report. The normalized tab is authoritative and the original GP file is retained as provenance."
      : "I confirm this MIDI mapping preview. Derived positions stay unlocked and editable later.";
    const previewTitle = isGp ? "Guitar Pro import report" : "MIDI mapping preview";
    const previewAllowed = !!tab && (isGp || !!dialog.tuning);
    const previewButton = isGp ? "Parse & review tab" : "Preview MIDI mapping";
    const report = dialog.preview
      ? `
        <section class="import-preview replace-review" aria-label="${previewTitle}">
          <div class="import-preview__head">
            <div>
              <h3 class="import-preview__title">${previewTitle}</h3>
              <p class="import-preview__sub">${esc(tab.name)} · ${isGp ? "Normalized tab is authoritative" : "Pitch-only preview"}</p>
            </div>
            <span class="import-badge">${icon("shield-check", "i--12")}Derived · unlocked</span>
          </div>
          <dl class="replace-review__rows">
            <div><dt>Format</dt><dd>${isGp ? esc(tab.format) : "Standard MIDI"}</dd></div>
            <div><dt>Tuning</dt><dd>${isGp ? "Drop D" : esc(dialog.tuning)}</dd></div>
            <div><dt>Measures</dt><dd>8</dd></div>
            <div><dt>Notes</dt><dd>38</dd></div>
            <div><dt>Alignment</dt><dd>${state.sync.anchors.length ? "Alignment will reset to Provisional" : "Alignment will be preserved"}</dd></div>
          </dl>
          ${dialog.warnings ? `<p class="loop-notice">${esc(dialog.warnings)}</p>` : ""}
          <label class="import-confirm" for="replace-tab-confirm">
            <input id="replace-tab-confirm" type="checkbox" data-replace-tab-confirm${dialog.confirmed ? " checked" : ""}${isBusy ? " disabled" : ""}>
            <span>${confirmLabel}</span>
          </label>
        </section>`
      : "";

    return `
      <div class="modal-backdrop" data-action="close-dialog" data-backdrop></div>
      <div class="modal modal--import" role="dialog" aria-modal="true" aria-labelledby="replace-tab-title" aria-describedby="replace-tab-desc" tabindex="-1">
        <div class="modal__head">
          <div>
            <h2 class="modal__title" id="replace-tab-title">Replace Imported Tab</h2>
            <p class="modal__desc" id="replace-tab-desc">Upload a Standard MIDI or Guitar Pro file, review its mapping or import report, and confirm the replacement.</p>
          </div>
          <button class="ui-iconbtn" type="button" data-action="close-dialog" aria-label="Close replacement dialog">${icon("x", "i--16")}</button>
        </div>
        <div class="modal__body">
          <div class="import-fields${tab && tab.isGp ? " is-single" : ""}">
            ${tab && !tab.isGp ? `<div class="ui-field"><label class="ui-label" for="replace-tab-tuning">Tuning</label><select class="ui-select" id="replace-tab-tuning" data-replace-tab-tuning><option value="">Choose a six-string tuning</option>${TUNINGS.map((tuning) => `<option value="${tuning}"${dialog.tuning === tuning ? " selected" : ""}>${tuning}</option>`).join("")}</select></div>` : ""}
          </div>
          <div class="import-files">
            <div class="import-file${tab ? " has-file" : ""}">
              <span class="import-file__title">${icon("file-music", "i--16")}<span>New MIDI or Guitar Pro tab</span></span>
              <span class="import-file__hint">Standard MIDI (.mid / .midi) or Guitar Pro 3–8 (.gp3–.gp5, .gpx, .gp).</span>
              <label class="import-file__pick">
                <input class="import-file__input" type="file" data-replace-tab-file accept=".mid,.midi,.gp3,.gp4,.gp5,.gpx,.gp,.gp7,.gp8">
                <span class="import-file__btn">${tab ? "Replace file" : "Choose file"}</span>
                <span class="import-file__status">${tab ? `${esc(tab.name)} · ${esc(tab.format)}` : "No file chosen"}</span>
              </label>
            </div>
          </div>
          <p class="ui-hint">${isGp ? "GP3–GP8 files are parsed in your browser before the review report is required." : "Choose a tuning and preview before confirming the replacement."}</p>
          ${dialog.error ? `<div class="ui-error" role="alert">${icon("alert-triangle", "i--16")}<div><strong>Couldn't read that file.</strong> ${esc(dialog.error)}</div></div>` : ""}
          <div class="import-actions">
            <button class="ui-btn" type="button" data-action="preview-replace-tab"${previewAllowed && !isBusy ? "" : " disabled"}>
              ${dialog.previewing ? `<span class="import-spinner" aria-hidden="true"></span>${isGp ? "Parsing…" : "Previewing…"}` : previewButton}
            </button>
          </div>
          ${report}
        </div>
        <div class="modal__foot">
          <p class="modal__note">${dialog.preview ? "Commit writes an atomic local project bundle." : "Review the tab before replacing the Imported Tab."}</p>
          <div class="modal__actions">
            <button class="ui-btn" type="button" data-action="close-dialog">Cancel</button>
            <button class="ui-btn ui-btn--primary" type="button" data-action="confirm-replace-tab"${previewReady && dialog.confirmed && !isBusy ? "" : " disabled"}>${dialog.committing ? "Replacing…" : "Replace Imported Tab"}</button>
          </div>
        </div>
      </div>`;
  }

  function confirmSyncDialogMarkup() {
    const dialog = state.dialog;
    const resetOnly = dialog.mode === "reset-sync";
    const title = resetOnly ? "Reset Sync Map?" : dialog.mode === "replace-audio" ? "Reset Sync Map and replace Source Audio?" : "Reset Sync Map and replace Imported Tab?";
    const desc = resetOnly
      ? "Resetting removes the manual anchor and Tempo Scale changes, returning alignment to Provisional."
      : `Replacing the ${dialog.mode === "replace-audio" ? "Source Audio" : "Imported Tab"} changes the timeline. The current manual anchor will be removed and alignment will return to Provisional.`;
    const action = resetOnly ? "Reset Sync Map" : dialog.mode === "replace-audio" ? "Reset and replace" : "Reset Sync Map and replace";
    return `
      <div class="modal-backdrop" data-action="close-dialog" data-backdrop></div>
      <div class="modal modal--sm" role="alertdialog" aria-modal="true" aria-labelledby="confirm-sync-title" aria-describedby="confirm-sync-desc" tabindex="-1">
        <div class="modal__head">
          <div><h2 class="modal__title" id="confirm-sync-title">${esc(title)}</h2></div>
          <button class="ui-iconbtn" type="button" data-action="close-dialog" aria-label="Close dialog">${icon("x", "i--16")}</button>
        </div>
        <div class="modal__body">
          <p class="delete-copy" id="confirm-sync-desc">${esc(desc)}</p>
        </div>
        <div class="modal__foot">
          <div class="modal__actions">
            <button class="ui-btn" type="button" data-action="close-dialog" data-autofocus>Cancel</button>
            <button class="ui-btn ui-btn--danger" type="button" data-action="confirm-sync-dialog">${esc(action)}</button>
          </div>
        </div>
      </div>`;
  }

  function dialogMarkup() {
    if (!state.dialog) return "";
    switch (state.dialog.type) {
      case "rename":
        return renameDialogMarkup();
      case "delete":
        return deleteDialogMarkup();
      case "replace-audio":
        return replaceAudioDialogMarkup();
      case "replace-tab":
        return replaceTabDialogMarkup();
      case "confirm-sync":
        return confirmSyncDialogMarkup();
      default:
        return "";
    }
  }

  function renderDialog(focusSelector) {
    const host = $("[data-modal-root]");
    if (!host) return;
    const scene = $(".scene");
    if (!state.dialog) {
      host.innerHTML = "";
      if (scene) scene.classList.remove("has-modal");
      return;
    }
    if (scene) scene.classList.add("has-modal");
    host.innerHTML = `<div class="modal-layer">${dialogMarkup()}</div>`;
    const modal = $(".modal", host);
    if (!modal) return;
    if (focusSelector) {
      const target = $(focusSelector, host);
      if (target) {
        target.focus({ preventScroll: true });
        return;
      }
    }
    if (!host.contains(document.activeElement) || !document.activeElement) {
      const target = $("[data-autofocus]", host) || $("input:not([type=file]):not(:disabled), select:not(:disabled)", host) || modal;
      if (target) target.focus({ preventScroll: true });
    }
  }

  function openDialog(dialog) {
    state.lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    state.dialog = dialog;
    closePopovers();
    renderDialog();
  }

  function closeDialog() {
    if (!state.dialog) return;
    state.dialog = null;
    renderDialog();
    if (state.lastFocused && document.contains(state.lastFocused)) state.lastFocused.focus({ preventScroll: true });
    state.lastFocused = null;
  }

  /* ------------------------------------------------------------------------
     Popover + sync actions
     ------------------------------------------------------------------------ */

  function closePopovers() {
    state.openPopover = null;
    refreshPopovers();
  }

  function togglePopover(target) {
    state.openPopover = state.openPopover === target ? null : target;
    refreshPopovers();
  }

  let dialogTimer = 0;
  function scheduleDialog(fn, delay) {
    window.clearTimeout(dialogTimer);
    dialogTimer = window.setTimeout(fn, delay);
  }

  function saveSyncMap() {
    state.sync.dirty = false;
    state.sync.revision += 1;
    refreshAll();
    showToast(`Sync Map r${state.sync.revision} saved · preview only`);
  }

  function resetSyncState() {
    state.sync = { anchors: [], revision: state.sync.revision + 1, tempoScale: 1, syncMode: false, dirty: false };
    selectionFromSource(state.selection.sourceSeconds);
    refreshAll();
    showToast("Sync Map reset to Provisional · preview only");
  }

  function pinAnchor(beat) {
    if (!state.sync.syncMode) return;
    const clampedBeat = clamp(beat, 0, TOTAL_BEATS);
    const source = sourceForBeat(clampedBeat);
    const existing = anchor();
    state.sync.anchors = [{ id: existing ? existing.id : "a1", beat: clampedBeat, source: round(source, 3) }];
    state.sync.syncMode = false;
    state.sync.dirty = true;
    selectionFromSource(state.selection.sourceSeconds);
    refreshAll();
    showToast(`Pinned Beat ${fmtNum(clampedBeat)} ↔ ${fmtClock(source)} · preview only`);
  }

  /* ------------------------------------------------------------------------
     Playback
     ------------------------------------------------------------------------ */

  function startPlayback() {
    if (state.previewState !== "ready" || state.dialog) return;
    if (state.transport.status === "stopped" || state.transport.status === "paused") {
      if (state.selection.sourceSeconds >= DURATION - 0.001) selectionFromSource(0);
      state.transport.status = "playing";
      lastFrame = 0;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(tickPlayback);
      refreshDynamic();
    }
  }

  function pausePlayback() {
    if (state.transport.status !== "playing") return;
    state.transport.status = "paused";
    cancelAnimationFrame(rafId);
    refreshDynamic();
  }

  function togglePlayback() {
    if (state.transport.status === "playing") pausePlayback();
    else startPlayback();
  }

  function stopPlayback(render = true) {
    cancelAnimationFrame(rafId);
    state.transport.status = "stopped";
    state.transport.sourceSeconds = 0;
    selectionFromSource(0);
    if (render) refreshDynamic(), refreshTab(), refreshSyncTrees();
  }

  function tickPlayback(timestamp) {
    if (state.transport.status !== "playing" || state.dialog) return;
    if (!lastFrame) lastFrame = timestamp;
    const dt = Math.min(0.08, (timestamp - lastFrame) / 1000);
    lastFrame = timestamp;
    let next = state.selection.sourceSeconds + dt * state.transport.speed;
    const bounds = loopBounds();
    if (state.loop.enabled && bounds && next >= bounds.endSource - 0.015) {
      if (state.loop.preRoll && state.loop.region?.mode === "measure" && state.loop.region.startMeasureIndex > 0) {
        const preRollStart = bounds.startSource - BEATS_PER_MEASURE * SEC_PER_BEAT * state.sync.tempoScale;
        if (state.selection.sourceSeconds < bounds.startSource - 0.05) {
          /* entering for the first time already passed through; next pass loops cleanly */
        }
        next = state.selection.sourceSeconds < bounds.startSource ? next : bounds.startSource;
      } else {
        next = bounds.startSource;
      }
    }
    if (next >= DURATION) {
      selectionFromSource(DURATION);
      state.transport.status = "stopped";
      refreshDynamic();
      refreshTab();
      refreshSyncFieldsOnly();
      return;
    }
    selectionFromSource(next);
    refreshDynamic();
    refreshTab();
    refreshSyncFieldsOnly();
    rafId = requestAnimationFrame(tickPlayback);
  }

  function refreshSyncFieldsOnly() {
    const sel = selectionText();
    const clock = fmtClock(state.selection.sourceSeconds);
    $$("[data-sync-field='selection']").forEach((n) => (n.textContent = sel));
    $$("[data-sync-field='source']").forEach((n) => (n.textContent = `${clock} (${state.selection.sourceSeconds.toFixed(2)}s)`));
    $$("[data-sync-field='beat']").forEach((n) => (n.textContent = beatText()));
    $$(".sync__note").forEach((n) => (n.textContent = `Pins at the current Source Time ${clock}.`));
    $$("[data-sync-field='map']").forEach((n) => (n.textContent = `Revision ${state.sync.revision} · ${syncStatus().anchorSummary}`));
    $$("[data-wave-hint]").forEach((n) => {
      n.textContent = state.sync.syncMode
        ? "Sync mode: click the waveform or use Left/Right to place a manual anchor."
        : "Click the waveform or use Left/Right to seek the shared selection.";
    });
  }

  /* ------------------------------------------------------------------------
     Actions
     ------------------------------------------------------------------------ */

  function openRename() {
    openDialog({ type: "rename", value: state.project.name, touched: false });
  }

  function openDelete() {
    openDialog({ type: "delete" });
  }

  function confirmRename() {
    const input = $("[data-rename-input]");
    if (!input) return;
    const value = input.value.trim();
    const error = titleError(value);
    if (error) {
      state.dialog.touched = true;
      state.dialog.value = input.value;
      const errorNode = $("[data-rename-error]");
      if (errorNode) errorNode.textContent = error;
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    if (value === state.project.name) {
      closeDialog();
      return;
    }
    state.project.name = value;
    closeDialog();
    refreshAll();
    showToast("Project renamed · preview only");
  }

  function confirmDelete() {
    const name = state.project.name;
    state.dialog = null;
    renderDialog();
    state.lastFocused = null;
    showToast(`“${name}” deleted · preview only`);
  }

  function openReplaceAudio() {
    openDialog({ type: "replace-audio", fileName: "" });
  }

  function openReplaceTab() {
    openDialog({ type: "replace-tab", tab: null, tuning: "", preview: null, confirmed: false, previewing: false, committing: false, error: "" });
  }

  function requestSyncReset() {
    if (state.sync.anchors.length === 0 && Math.abs(state.sync.tempoScale - 1) < 0.0001) {
      showToast("Sync Map is already Provisional · preview only");
      return;
    }
    openDialog({ type: "confirm-sync", mode: "reset-sync" });
  }

  function requestReplaceAudio() {
    if (!state.dialog || !state.dialog.fileName) return;
    if (state.sync.anchors.length > 0) {
      const pendingName = state.dialog.fileName;
      openDialog({ type: "confirm-sync", mode: "replace-audio", pendingFileName: pendingName });
      return;
    }
    applyAudioReplacement(state.dialog.fileName);
  }

  function applyAudioReplacement(fileName) {
    state.project.audioOriginalFilename = fileName;
    state.project.audioDurationSec = DURATION;
    state.sync = { anchors: [], revision: state.sync.revision + 1, tempoScale: 1, syncMode: false, dirty: false };
    state.dialog = null;
    renderDialog();
    selectionFromSource(0);
    refreshAll();
    showToast("Source Audio replaced · preview only");
  }

  function previewReplaceTab() {
    const dialog = state.dialog;
    if (!dialog || !dialog.tab) return;
    dialog.previewing = true;
    dialog.error = "";
    renderDialog("[data-action='preview-replace-tab']");
    scheduleDialog(() => {
      if (!state.dialog || state.dialog.type !== "replace-tab") return;
      state.dialog.previewing = false;
      state.dialog.preview = { ready: true };
      state.dialog.confirmed = false;
      state.dialog.warnings = state.dialog.tab.isGp ? "" : "";
      renderDialog("[data-replace-tab-confirm]");
    }, 420);
  }

  function startReplaceTabCommit() {
    const dialog = state.dialog;
    if (!dialog || !dialog.preview || !dialog.confirmed) return;
    dialog.committing = true;
    renderDialog("[data-action='confirm-replace-tab']");
    scheduleDialog(() => {
      if (!state.dialog || state.dialog.type !== "replace-tab") return;
      state.dialog.committing = false;
      const tab = state.dialog.tab;
      const tuningName = tab.isGp ? state.project.tuningName : state.dialog.tuning;
      if (state.sync.anchors.length > 0) {
        state.dialog = { type: "confirm-sync", mode: "replace-tab", pendingTab: tab, pendingTuning: tuningName };
        renderDialog();
        return;
      }
      applyTabReplacement(tab, tuningName);
    }, 360);
  }

  function applyTabReplacement(tab, tuningName) {
    state.project.tabTitle = tab.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    state.project.tabFormat = tab.isGp ? tab.format : "MIDI";
    if (tuningName) state.project.tuningName = tuningName;
    state.project.tuningLabels = tuningName === "Drop D" || !tuningName ? ["E", "B", "G", "D", "A", "D"] : state.project.tuningLabels;
    state.sync = { anchors: [], revision: state.sync.revision + 1, tempoScale: 1, syncMode: false, dirty: false };
    state.dialog = null;
    renderDialog();
    refreshAll();
    showToast("Imported Tab replaced · preview only");
  }

  function confirmSyncDialogAction() {
    const dialog = state.dialog;
    if (!dialog) return;
    if (dialog.mode === "reset-sync") {
      state.dialog = null;
      renderDialog();
      resetSyncState();
    } else if (dialog.mode === "replace-audio") {
      const name = dialog.pendingFileName;
      state.dialog = null;
      renderDialog();
      applyAudioReplacement(name);
    } else if (dialog.mode === "replace-tab") {
      const { pendingTab, pendingTuning } = dialog;
      state.dialog = null;
      renderDialog();
      applyTabReplacement(pendingTab, pendingTuning);
    }
  }

  function updateRenameFromInput(input) {
    if (!state.dialog || state.dialog.type !== "rename") return;
    state.dialog.value = input.value;
    const error = titleError(input.value);
    const errorNode = $("[data-rename-error]");
    const show = input.dataset.touched === "true";
    if (errorNode) errorNode.textContent = show ? error : "";
    input.setAttribute("aria-invalid", show && error ? "true" : "false");
  }

  /* ------------------------------------------------------------------------
     Toast
     ------------------------------------------------------------------------ */

  function showToast(message) {
    const toast = $("#ptoast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2600);
  }

  /* ------------------------------------------------------------------------
     Event handlers
     ------------------------------------------------------------------------ */

  function handleAction(action, target) {
    switch (action) {
      case "set-variant":
        setVariant(Number(target.dataset.variant));
        break;
      case "prev-variant":
        stepVariant(-1);
        break;
      case "next-variant":
        stepVariant(1);
        break;
      case "toggle-theme":
        toggleTheme();
        break;
      case "toggle-motion":
        toggleMotion();
        break;
      case "set-param-step":
        stepParam(target.dataset.param, target.dataset.value);
        break;
      case "open-rename":
        openRename();
        break;
      case "open-delete":
        openDelete();
        break;
      case "confirm-rename":
        confirmRename();
        break;
      case "confirm-delete":
        confirmDelete();
        break;
      case "close-dialog":
        if (target.closest("[data-backdrop]") && state.dialog && state.dialog.type === "rename") {
          /* backdrop closes like cancel */
        }
        closeDialog();
        break;
      case "toggle-pop":
        togglePopover(target.dataset.popTarget);
        break;
      case "toggle-inspector":
        toggleInspector();
        break;
      case "close-inspector":
        closeInspector();
        break;
      case "open-replace-audio":
        openReplaceAudio();
        break;
      case "open-replace-tab":
        openReplaceTab();
        break;
      case "confirm-replace-audio":
        requestReplaceAudio();
        break;
      case "preview-replace-tab":
        previewReplaceTab();
        break;
      case "confirm-replace-tab":
        startReplaceTabCommit();
        break;
      case "confirm-sync-dialog":
        confirmSyncDialogAction();
        break;
      case "toggle-sync-mode":
        state.sync.syncMode = !state.sync.syncMode;
        refreshAll();
        break;
      case "pin-measure-one":
        pinAnchor(0);
        break;
      case "pin-selected-beat":
        pinAnchor(state.selection.scoreBeat);
        break;
      case "nudge-offset": {
        const nudge = OFFSET_NUDGES[Number(target.dataset.index)];
        const a = anchor();
        if (nudge && a) {
          a.source = round(a.source + nudge.delta, 3);
          state.sync.dirty = true;
          selectionFromSource(state.selection.sourceSeconds);
          refreshAll();
        }
        break;
      }
      case "nudge-scale": {
        const nudge = SCALE_NUDGES[Number(target.dataset.index)];
        if (nudge && anchor()) {
          state.sync.tempoScale = round(clamp(state.sync.tempoScale * nudge.factor, 0.25, 4), 5);
          state.sync.dirty = true;
          selectionFromSource(state.selection.sourceSeconds);
          refreshAll();
        }
        break;
      }
      case "save-sync":
        if (state.sync.dirty) saveSyncMap();
        break;
      case "reset-sync":
        requestSyncReset();
        break;
      case "toggle-play":
        togglePlayback();
        break;
      case "stop":
        stopPlayback(true);
        refreshSyncFieldsOnly();
        break;
      case "select-measure": {
        const index = clamp(Number(target.dataset.measure), 0, MEASURE_COUNT - 1);
        if (state.loop.pickMode === "start" || state.loop.pickMode === "end") {
          const which = state.loop.pickMode;
          const beat = index * BEATS_PER_MEASURE;
          setFreeLoopEdge(which, beat);
          state.loop.pickMode = null;
          break;
        }
        if (state.sync.syncMode) {
          if (!state.loop.region) {
            state.transport.status = state.transport.status === "playing" ? "playing" : state.transport.status;
            selectionFromBeat(index * BEATS_PER_MEASURE, "score");
            refreshDynamic();
            refreshTab();
            refreshSyncTrees();
            refreshWaveMarkers();
            refreshLoopUI();
          } else {
            selectionFromBeat(index * BEATS_PER_MEASURE, "score");
            refreshDynamic();
            refreshTab();
            refreshSyncFieldsOnly();
          }
        } else {
          selectionFromBeat(index * BEATS_PER_MEASURE, "score");
          refreshDynamic();
          refreshTab();
          refreshSyncFieldsOnly();
        }
        break;
      }
      case "set-speed": {
        const value = Number(target.dataset.speed);
        if (SPEED_OPTIONS.some((o) => o.value === value)) {
          state.transport.speed = value;
          state.openPopover = null;
          refreshPopovers();
          refreshDynamic();
        }
        break;
      }
      case "toggle-loop":
        state.loop.enabled = !state.loop.enabled;
        if (state.loop.enabled && !state.loop.region) {
          state.loop.region = { mode: "measure", startMeasureIndex: state.selection.measureIndex, endMeasureIndex: state.selection.measureIndex, startBeat: state.selection.scoreBeat, endBeat: state.selection.scoreBeat + BEATS_PER_MEASURE };
        }
        refreshLoopUI();
        refreshTab();
        refreshDynamic();
        refreshPopovers();
        break;
      case "set-loop-mode": {
        const mode = target.dataset.mode;
        if (mode === "measure") {
          const start = state.loop.region?.mode === "measure" ? state.loop.region.startMeasureIndex : state.selection.measureIndex;
          const end = state.loop.region?.mode === "measure" ? state.loop.region.endMeasureIndex : start;
          state.loop.region = { mode: "measure", startMeasureIndex: start, endMeasureIndex: end, startBeat: start * BEATS_PER_MEASURE, endBeat: (end + 1) * BEATS_PER_MEASURE };
        } else {
          const bounds = loopBounds();
          const startBeat = bounds ? bounds.startBeat : state.selection.scoreBeat;
          const endBeat = bounds ? bounds.endBeat : Math.min(TOTAL_BEATS, startBeat + BEATS_PER_MEASURE);
          state.loop.region = { mode: "free", startMeasureIndex: 0, endMeasureIndex: 0, startBeat, endBeat };
          state.loop.pickMode = null;
        }
        refreshLoopUI();
        refreshTab();
        refreshPopovers();
        break;
      }
      case "loop-selected-measure": {
        const m = state.selection.measureIndex;
        state.loop.region = { mode: "measure", startMeasureIndex: m, endMeasureIndex: m, startBeat: m * BEATS_PER_MEASURE, endBeat: (m + 1) * BEATS_PER_MEASURE };
        if (!state.loop.enabled) state.loop.enabled = true;
        refreshLoopUI();
        refreshTab();
        refreshDynamic();
        refreshPopovers();
        break;
      }
      case "loop-start-here":
      case "pick-loop-start":
        setFreeLoopEdge("start", state.selection.scoreBeat);
        break;
      case "loop-end-here":
      case "pick-loop-end":
        setFreeLoopEdge("end", state.selection.scoreBeat);
        break;
      case "toggle-preroll":
        state.loop.preRoll = !state.loop.preRoll;
        refreshLoopUI();
        refreshTab();
        refreshPopovers();
        break;
      case "clear-loop":
        state.loop.region = null;
        state.loop.enabled = false;
        state.loop.preRoll = false;
        state.loop.pickMode = null;
        refreshLoopUI();
        refreshTab();
        refreshDynamic();
        refreshPopovers();
        break;
      case "toggle-eq-bypass":
        state.eq.isBypassed = !state.eq.isBypassed;
        refreshLoopUI();
        refreshPopovers();
        break;
      case "reset-eq":
        state.eq = { ...EQ_DEFAULT };
        refreshLoopUI();
        refreshPopovers();
        break;
      case "select-anchor": {
        const candidate = state.sync.anchors.find((a) => a.id === target.dataset.anchorId);
        if (candidate) {
          selectionFromSource(candidate.source);
          refreshDynamic();
          refreshTab();
          refreshSyncTrees();
          refreshLoopUI();
        }
        break;
      }
      case "retry-project":
        state.previewState = "ready";
        renderScene();
        showToast("Project loaded · preview only");
        break;
      case "loop-handle-start":
      case "loop-handle-end":
        break;
      default:
        break;
    }
  }

  function setFreeLoopEdge(edge, beat) {
    if (!state.loop.region || state.loop.region.mode !== "free") {
      const start = state.loop.region ? loopBounds()?.startBeat ?? beat : beat;
      const end = start + BEATS_PER_MEASURE;
      state.loop.region = { mode: "free", startMeasureIndex: 0, endMeasureIndex: 0, startBeat: start, endBeat: Math.min(TOTAL_BEATS, end) };
    }
    const clamped = clamp(beat, 0, TOTAL_BEATS);
    if (edge === "start") {
      state.loop.region.startBeat = Math.min(clamped, state.loop.region.endBeat - 0.25);
    } else {
      state.loop.region.endBeat = Math.max(clamped, state.loop.region.startBeat + 0.25);
    }
    state.loop.region.startBeat = clamp(state.loop.region.startBeat, 0, TOTAL_BEATS - 0.25);
    state.loop.region.endBeat = clamp(state.loop.region.endBeat, 0.25, TOTAL_BEATS);
    refreshLoopUI();
    refreshTab();
    refreshPopovers();
  }

  function adjustLoopHandle(which, deltaMeasures) {
    const region = state.loop.region;
    if (!region) return;
    if (region.mode === "measure") {
      if (which === "start") {
        region.startMeasureIndex = clamp(region.startMeasureIndex + deltaMeasures, 0, region.endMeasureIndex);
      } else {
        region.endMeasureIndex = clamp(region.endMeasureIndex + deltaMeasures, region.startMeasureIndex, MEASURE_COUNT - 1);
      }
    } else {
      const delta = deltaMeasures * BEATS_PER_MEASURE;
      if (which === "start") region.startBeat = clamp(round(region.startBeat + delta, 2), 0, region.endBeat - 0.25);
      else region.endBeat = clamp(round(region.endBeat + delta, 2), region.startBeat + 0.25, TOTAL_BEATS);
    }
    refreshLoopUI();
    refreshTab();
    refreshDynamic();
    if (state.openPopover === "loop") refreshPopovers();
  }

  function toggleInspector() {
    if (isNarrow()) {
      drawerOpen = !drawerOpen;
      refreshInspectorState();
      if (drawerOpen) {
        const aside = $(".studio-inspector");
        const focusable = aside ? $("button:not(:disabled), [href], input, select", aside) : null;
        if (focusable) focusable.focus({ preventScroll: true });
      }
    } else {
      state.inspectorOpen = !state.inspectorOpen;
      refreshInspectorState();
      requestAnimationFrame(() => {
        if (state.active === 3) drawCables();
      });
    }
  }

  function closeInspector() {
    if (isNarrow()) {
      drawerOpen = false;
      refreshInspectorState();
      const trigger = $(".source__inspector-trigger");
      if (trigger) trigger.focus({ preventScroll: true });
    } else {
      state.inspectorOpen = false;
      refreshInspectorState();
      requestAnimationFrame(() => {
        if (state.active === 3) drawCables();
      });
    }
  }

  function setVariant(variant) {
    if (!VARIANT_NAMES[variant]) return;
    const prev = state.active;
    void prev;
    state.active = variant;
    drawerOpen = false;
    state.openPopover = null;
    state.dialog = null;
    state.lastFocused = null;
    if (isNarrow()) state.inspectorOpen = false;
    renderScene();
  }

  function stepVariant(delta) {
    const next = ((state.active - 1 + delta + 5) % 5) + 1;
    setVariant(next);
  }

  function toggleTheme() {
    const variant = state.active;
    state.themes[variant] = state.themes[variant] === "dark" ? "light" : "dark";
    state.dialog = null;
    state.lastFocused = null;
    renderScene();
  }

  function toggleMotion() {
    state.motion = !state.motion;
    document.documentElement.dataset.motion = state.motion ? "on" : "off";
    updateDock();
  }

  function stepParam(paramId, explicitValue) {
    const variant = state.active;
    const def = (PARAM_DEFS[variant] || []).find((candidate) => candidate.id === paramId);
    if (!def || def.kind !== "steps") return;
    const current = state.params[variant][paramId];
    const index = Math.max(0, def.options.findIndex((option) => option.value === current));
    const next =
      def.options.find((option) => option.value === explicitValue) ||
      def.options[(index + 1) % def.options.length];
    state.params[variant][paramId] = next.value;
    const scene = $(".scene");
    if (scene) applySceneParams(scene);
    if (variant === 3 && paramId === "sag") drawCables(false);
    updateDock();
  }

  function updateParamRange(paramId, value) {
    const variant = state.active;
    state.params[variant][paramId] = value;
    const scene = $(".scene");
    if (scene) {
      applySceneParams(scene);
      if (variant === 3 && paramId === "sag") drawCables(false);
    }
    const output = $(`#pdock-params input[data-param="${paramId}"]`)?.closest(".pdock__param")?.querySelector("output");
    if (output) output.textContent = `${Math.round(Number(value) * 100)}%`;
  }

  /* ------------------------------------------------------------------------
     Listeners
     ------------------------------------------------------------------------ */

  document.addEventListener("click", (event) => {
    if (event.target.closest("#pdock")) return;
    const actionNode = event.target.closest("[data-action]");
    if (actionNode) {
      const action = actionNode.dataset.action;
      if (action === "select-measure") {
        event.preventDefault();
      }
      const insidePopover = !!actionNode.closest("[data-pop]");
      handleAction(action, actionNode);
      if (insidePopover) return;
      if (action === "toggle-pop" || action === "close-inspector") return;
      if (state.openPopover) closePopovers();
      return;
    }
    if (state.openPopover && !event.target.closest("[data-pop]")) closePopovers();
  });

  document.addEventListener("keydown", (event) => {
    const active = document.activeElement;
    const tag = active && active.tagName ? active.tagName.toLowerCase() : "";
    const isTyping = tag === "input" && active.type !== "range" && active.type !== "checkbox" && active.type !== "file" || tag === "textarea" || tag === "select";

    if (event.key === "Escape") {
      if (state.dialog) {
        event.preventDefault();
        closeDialog();
        return;
      }
      if (state.openPopover) {
        event.preventDefault();
        closePopovers();
        return;
      }
      if (isNarrow() && drawerOpen) {
        event.preventDefault();
        closeInspector();
        return;
      }
    }

    if (state.dialog) {
      const modal = $(".modal");
      if (!modal) return;
      if (event.key === "Tab") {
        const focusable = $$('a[href], button:not(:disabled), input:not(:disabled):not([type=file]), select:not(:disabled), [tabindex="0"]', modal).filter((node) => node.offsetParent !== null);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
      if (event.key === "Enter" && state.dialog.type === "rename" && active && active.matches("[data-rename-input]")) {
        event.preventDefault();
        confirmRename();
      }
      return;
    }

    if (event.key === " " && !isTyping && !event.target.closest("button, a, input, select, textarea, [role='button']")) {
      event.preventDefault();
      togglePlayback();
      return;
    }

    if (!isTyping && !event.metaKey && !event.ctrlKey && !event.altKey) {
      if (event.key >= "1" && event.key <= "5") {
        event.preventDefault();
        setVariant(Number(event.key));
        return;
      }
      if (event.key === "t" || event.key === "T") {
        event.preventDefault();
        toggleTheme();
        return;
      }
    }
  });

  document.addEventListener("keydown", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (state.dialog) return;

    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const step = event.key === "ArrowLeft" ? -1 : 1;
      if (target.matches("[data-waveform]")) {
        event.preventDefault();
        const delta = event.shiftKey ? 1 : 0.25;
        selectionFromSource(state.selection.sourceSeconds + step * delta);
        if (state.sync.syncMode && state.selection.origin === "waveform") {
          /* sync mode live selection updates; pin happens with button */
        }
        refreshDynamic();
        refreshTab();
        refreshSyncFieldsOnly();
        refreshWaveMarkers();
        return;
      }
      if (target.closest("[data-tab-surface]") && !target.closest(".tab-hit")) {
        event.preventDefault();
        const surface = target.closest("[data-tab-surface]");
        moveTabSelection(step, event.shiftKey);
        surface.focus({ preventScroll: true });
        return;
      }
      if (target.matches(".wave__handle--start, .wave__handle--end")) {
        event.preventDefault();
        const which = target.classList.contains("wave__handle--start") ? "start" : "end";
        adjustLoopHandle(which, step);
        return;
      }
    }

    if (target.closest("[data-tab-surface]") && !target.closest(".tab-hit")) {
      const surface = target.closest("[data-tab-surface]");
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        const currentBeat = state.selection.scoreBeat;
        const measureIndex = state.selection.measureIndex;
        const within = currentBeat - measureIndex * BEATS_PER_MEASURE;
        const nextIndex = clamp(measureIndex + (event.key === "ArrowUp" ? -1 : 1), 0, MEASURE_COUNT - 1);
        selectBeatKeepingFraction(nextIndex * BEATS_PER_MEASURE + within);
        return;
      }
      if (event.key === "Home") {
        event.preventDefault();
        selectBeatKeepingFraction(0);
        return;
      }
      if (event.key === "End") {
        event.preventDefault();
        selectBeatKeepingFraction(TOTAL_BEATS - 0.5);
        return;
      }
    }

    if (target.matches(".tab-hit") && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      handleAction("select-measure", target);
    }
  });

  function moveTabSelection(step, measureJump) {
    if (measureJump) {
      const current = state.selection.measureIndex;
      const within = state.selection.scoreBeat - current * BEATS_PER_MEASURE;
      const next = clamp(current + step, 0, MEASURE_COUNT - 1);
      selectBeatKeepingFraction(next * BEATS_PER_MEASURE + within);
      return;
    }
    const beat = clamp(state.selection.scoreBeat + step, 0, TOTAL_BEATS - 0.25);
    selectBeatKeepingFraction(beat);
  }

  function selectBeatKeepingFraction(beat) {
    selectionFromBeat(beat, "score");
    refreshDynamic();
    refreshTab();
    refreshSyncFieldsOnly();
  }

  document.addEventListener("input", (event) => {
    const target = event.target;
    if (target.matches("[data-rename-input]")) {
      updateRenameFromInput(target);
      return;
    }
    if (target.matches("[data-eq]")) {
      const key = target.dataset.eq;
      const value = Number(target.value);
      state.eq[key] = value;
      const output = $(`[data-eq-output="${key}"]`);
      if (output) output.textContent = key === "lowCutHz" ? fmtHz(value) : key === "midGainDb" ? fmtDb(value) : fmtKhz(value);
      const min = Number(target.min);
      const max = Number(target.max);
      target.style.setProperty("--fill", `${((value - min) / (max - min)) * 100}%`);
      return;
    }
    if (target.id === "pdock-state") return;
  });

  document.addEventListener("change", (event) => {
    const target = event.target;
    if (target.matches("[data-replace-audio-file]")) {
      const file = target.files && target.files[0];
      if (file && state.dialog && state.dialog.type === "replace-audio") {
        state.dialog.fileName = file.name;
        renderDialog("[data-action='confirm-replace-audio']");
      }
      return;
    }
    if (target.matches("[data-replace-tab-file]")) {
      const file = target.files && target.files[0];
      if (file && state.dialog && state.dialog.type === "replace-tab") {
        const lower = file.name.toLowerCase();
        const isMidi = lower.endsWith(".mid") || lower.endsWith(".midi");
        let format = "Guitar Pro";
        if (isMidi) format = "MIDI";
        else if (/\.gp[345]$/.test(lower)) format = lower.slice(-3).toUpperCase();
        else if (lower.endsWith(".gpx")) format = "GPX";
        else if (lower.endsWith(".gp7") || lower.endsWith(".gp8")) format = lower.slice(-3).toUpperCase();
        state.dialog.tab = { name: file.name, isGp: !isMidi, format };
        state.dialog.preview = null;
        state.dialog.confirmed = false;
        state.dialog.tuning = isMidi ? state.dialog.tuning : "";
        state.dialog.error = "";
        renderDialog("[data-action='preview-replace-tab']");
      }
      return;
    }
    if (target.matches("[data-replace-tab-tuning]")) {
      if (state.dialog && state.dialog.type === "replace-tab") {
        state.dialog.tuning = target.value;
        state.dialog.preview = null;
        state.dialog.confirmed = false;
        renderDialog("[data-action='preview-replace-tab']");
      }
      return;
    }
    if (target.matches("[data-replace-tab-confirm]")) {
      if (state.dialog && state.dialog.type === "replace-tab") {
        state.dialog.confirmed = target.checked;
        const button = $("[data-action='confirm-replace-tab']");
        if (button) button.disabled = !(state.dialog.preview && state.dialog.confirmed && !state.dialog.committing);
      }
      return;
    }
    if (target.matches("[data-loop-field]")) {
      if (!state.loop.region) {
        state.loop.region = { mode: "measure", startMeasureIndex: 0, endMeasureIndex: 0, startBeat: 0, endBeat: BEATS_PER_MEASURE };
      }
      const field = target.dataset.loopField;
      if (field === "startMeasure") {
        state.loop.region.startMeasureIndex = clamp(Number(target.value) - 1, 0, MEASURE_COUNT - 1);
        if (state.loop.region.endMeasureIndex < state.loop.region.startMeasureIndex) state.loop.region.endMeasureIndex = state.loop.region.startMeasureIndex;
      } else if (field === "endMeasure") {
        state.loop.region.endMeasureIndex = clamp(Number(target.value) - 1, 0, MEASURE_COUNT - 1);
        if (state.loop.region.startMeasureIndex > state.loop.region.endMeasureIndex) state.loop.region.startMeasureIndex = state.loop.region.endMeasureIndex;
      } else if (field === "startBeat") {
        const value = Number(target.value);
        state.loop.region.startBeat = clamp(Number.isFinite(value) ? round(value, 2) : 0, 0, (state.loop.region.endBeat || TOTAL_BEATS) - 0.25);
      } else if (field === "endBeat") {
        const value = Number(target.value);
        state.loop.region.endBeat = clamp(Number.isFinite(value) ? round(value, 2) : TOTAL_BEATS, (state.loop.region.startBeat || 0) + 0.25, TOTAL_BEATS);
      }
      if (!state.loop.enabled) state.loop.enabled = true;
      refreshLoopUI();
      refreshTab();
      refreshDynamic();
      refreshPopovers();
      return;
    }
    if (target.matches("[data-autofocus]") && target.matches("input")) {
      target.dataset.touched = "true";
      updateRenameFromInput(target);
      return;
    }
    if (target.matches("[data-rename-input]")) {
      target.dataset.touched = "true";
      updateRenameFromInput(target);
    }
  });

  document.addEventListener("blur", (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.matches("[data-rename-input]")) {
      target.dataset.touched = "true";
      updateRenameFromInput(target);
    }
  }, true);

  /* Waveform click */
  document.addEventListener("click", (event) => {
    const wave = event.target.closest("[data-waveform]");
    if (!wave) return;
    if (event.target.closest(".wave__anchor, .wave__handle")) return;
    const rect = wave.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    selectionFromSource(ratio * DURATION);
    refreshDynamic();
    refreshTab();
    refreshSyncFieldsOnly();
    refreshWaveMarkers();
    if (state.loop.pickMode) {
      /* not used in measure pick */
    }
  });

  /* Loop handle pointer drag */
  let dragHandle = null;
  document.addEventListener("pointerdown", (event) => {
    const handle = event.target.closest(".wave__handle");
    if (!handle) return;
    event.preventDefault();
    dragHandle = handle.classList.contains("wave__handle--start") ? "start" : "end";
    handle.setPointerCapture?.(event.pointerId);
  });
  document.addEventListener("pointermove", (event) => {
    if (!dragHandle) return;
    const wave = $("[data-waveform]");
    const region = state.loop.region;
    if (!wave || !region) return;
    const rect = wave.getBoundingClientRect();
    const ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const beat = round(beatForSource(ratio * DURATION) / BEATS_PER_MEASURE, 2);
    const measureIndex = clamp(Math.round(beat), 0, MEASURE_COUNT - 1);
    if (region.mode === "measure") {
      if (dragHandle === "start") region.startMeasureIndex = clamp(measureIndex, 0, region.endMeasureIndex);
      else region.endMeasureIndex = clamp(measureIndex, region.startMeasureIndex, MEASURE_COUNT - 1);
    } else {
      const rawBeat = beatForSource(ratio * DURATION);
      if (dragHandle === "start") region.startBeat = clamp(round(rawBeat, 2), 0, region.endBeat - 0.25);
      else region.endBeat = clamp(round(rawBeat, 2), region.startBeat + 0.25, TOTAL_BEATS);
    }
    refreshLoopUI();
    refreshTab();
    if (state.openPopover === "loop") refreshPopovers();
  });
  document.addEventListener("pointerup", () => {
    dragHandle = null;
  });

  /* Dock listeners */
  $("#pdock")?.addEventListener("click", (event) => {
    const actionNode = event.target.closest("[data-action]");
    if (!actionNode) return;
    const action = actionNode.dataset.action;
    if (action === "set-variant") setVariant(Number(actionNode.dataset.variant));
    else if (action === "prev-variant") stepVariant(-1);
    else if (action === "next-variant") stepVariant(1);
    else if (action === "toggle-theme") toggleTheme();
    else if (action === "toggle-motion") toggleMotion();
    else if (action === "set-param-step") stepParam(actionNode.dataset.param, actionNode.dataset.value);
  });

  $("#pdock-params")?.addEventListener("input", (event) => {
    const target = event.target;
    if (target.matches("input[data-param]")) updateParamRange(target.dataset.param, Number(target.value));
  });

  $("#pdock-state")?.addEventListener("change", (event) => {
    state.previewState = event.target.value;
    state.dialog = null;
    drawerOpen = false;
    renderScene();
  });

  narrowQuery.addEventListener("change", () => {
    drawerOpen = false;
    if (isNarrow()) state.inspectorOpen = false;
    if (state.previewState === "ready") renderScene();
  });

  window.addEventListener("resize", () => {
    if (state.active === 3) drawCables(false);
  });

  /* Init */
  if (isNarrow()) {
    state.inspectorOpen = false;
    drawerOpen = false;
  }
  document.documentElement.dataset.motion = state.motion ? "on" : "off";
  const syncDockHeight = () => {
    const dock = $("#pdock");
    if (dock) document.documentElement.style.setProperty("--pdock-height", `${dock.offsetHeight}px`);
  };
  syncDockHeight();
  if ("ResizeObserver" in window && $("#pdock")) new ResizeObserver(syncDockHeight).observe($("#pdock"));
  renderScene();
  syncDockHeight();
  updateDock();
})();
