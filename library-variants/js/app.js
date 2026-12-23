/* ==========================================================================
   RiffTrace Library studies — interactive preview
   Standalone prototype. Production code is untouched; all data below is mock
   data shaped like PracticeProjectSummary.
   ========================================================================== */

(() => {
  "use strict";

  /* ------------------------------------------------------------------------
     Small utilities
     ------------------------------------------------------------------------ */

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const ESCAPE_MAP = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ESCAPE_MAP[char]);

  const icon = (name, cls = "") =>
    `<svg class="i ${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;

  const pad2 = (value) => String(value).padStart(2, "0");

  const debounce = (fn, wait = 120) => {
    let timer = null;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    };
  };

  const cssEscape = (value) => {
    if (window.CSS && typeof window.CSS.escape === "function") return window.CSS.escape(String(value));
    return String(value).replace(/["\\]/g, "\\$&");
  };

  /* ------------------------------------------------------------------------
     Data, copy, state
     ------------------------------------------------------------------------ */

  const VARIANT_NAMES = {
    1: "Field Desk",
    2: "Night Tape",
    3: "Patchbay",
    4: "Rack Teal",
    5: "Gig Poster",
  };

  const DEFAULT_THEMES = { 1: "light", 2: "dark", 3: "light", 4: "dark", 5: "light" };

  const DEFAULT_PARAMS = {
    1: { lead: 1, density: "comfortable" },
    2: { glow: 0.55, density: "comfortable" },
    3: { sag: 0.5, detail: "on" },
    4: { tint: 0.6, density: "comfortable" },
    5: { heat: 0.65, rules: "on" },
  };

  const PARAM_DEFS = {
    1: [
      { id: "lead", kind: "range", min: 0.75, max: 1.25, step: 0.05, label: "Display scale" },
      {
        id: "density",
        kind: "steps",
        label: "Row density",
        options: ["comfortable", "compact"],
        optionLabels: ["Comfortable", "Compact"],
      },
    ],
    2: [
      { id: "glow", kind: "range", min: 0, max: 1, step: 0.05, label: "Lamp glow" },
      {
        id: "density",
        kind: "steps",
        label: "Take density",
        options: ["comfortable", "compact"],
        optionLabels: ["Comfortable", "Compact"],
      },
    ],
    3: [
      { id: "sag", kind: "range", min: 0, max: 1, step: 0.05, label: "Cable sag" },
      {
        id: "detail",
        kind: "steps",
        label: "Hardware detail",
        options: ["on", "off"],
        optionLabels: ["On", "Off"],
      },
    ],
    4: [
      { id: "tint", kind: "range", min: 0, max: 1, step: 0.05, label: "Teal tint" },
      {
        id: "density",
        kind: "steps",
        label: "Rack density",
        options: ["comfortable", "compact"],
        optionLabels: ["Comfortable", "Compact"],
      },
    ],
    5: [
      { id: "heat", kind: "range", min: 0, max: 1, step: 0.05, label: "Lime wash" },
      {
        id: "rules",
        kind: "steps",
        label: "Rule weight",
        options: ["on", "off"],
        optionLabels: ["Bold", "Hairline"],
      },
    ],
  };

  const TUNINGS = ["Standard E", "Drop D", "Half-step down", "DADGAD", "Open G"];
  const AUDIO_MAX_BYTES = 20 * 1024 * 1024;
  const TITLE_MAX = 80;
  const PROJECT_MEASURES = 8;
  const PROJECT_NOTES = 38;
  const PROJECT_AUDIO_SECONDS = 15.84;

  const SEED_PROJECTS = [
    {
      id: "prj_midnight_take_04",
      name: "Midnight Riff — Take 04",
      tabTitle: "Midnight Riff",
      tabFormat: "GP8",
      tuningName: "Drop D",
      audioDurationSec: 15.84,
      measureCount: 8,
      noteCount: 38,
      audioOriginalFilename: "midnight-riff-take-04.wav",
      createdAt: "2026-12-20T14:10:00",
      updatedAt: "2026-12-23T09:42:00",
    },
    {
      id: "prj_slow_burn_verse",
      name: "Slow Burn Verse",
      tabTitle: "Slow Burn",
      tabFormat: "GP7",
      tuningName: "Standard E",
      audioDurationSec: 42.5,
      measureCount: 16,
      noteCount: 84,
      audioOriginalFilename: "slow-burn-verse.wav",
      createdAt: "2026-12-18T19:25:00",
      updatedAt: "2026-12-22T18:10:00",
    },
    {
      id: "prj_clean_bridge_study",
      name: "Clean Bridge Study",
      tabTitle: "Clean Bridge",
      tabFormat: "MIDI",
      tuningName: "Half-step down",
      audioDurationSec: 22.18,
      measureCount: 8,
      noteCount: 41,
      audioOriginalFilename: "clean-bridge-study.wav",
      createdAt: "2026-12-17T10:05:00",
      updatedAt: "2026-12-21T11:26:00",
    },
    {
      id: "prj_dadgad_drone",
      name: "DADGAD Drone",
      tabTitle: "Drone Study",
      tabFormat: "GP5",
      tuningName: "DADGAD",
      audioDurationSec: 36.12,
      measureCount: 12,
      noteCount: 52,
      audioOriginalFilename: "dadgad-drone.wav",
      createdAt: "2026-12-12T09:30:00",
      updatedAt: "2026-12-19T16:05:00",
    },
    {
      id: "prj_open_g_slide",
      name: "Open G Slide",
      tabTitle: "Open G Slide",
      tabFormat: "GP8",
      tuningName: "Open G",
      audioDurationSec: 19.4,
      measureCount: 8,
      noteCount: 31,
      audioOriginalFilename: "open-g-slide.wav",
      createdAt: "2026-12-10T15:20:00",
      updatedAt: "2026-12-18T08:30:00",
    },
  ];

  const state = {
    active: 1,
    themes: { ...DEFAULT_THEMES },
    previewState: "ready", // ready | loading | empty | error
    projects: SEED_PROJECTS.map((project) => ({ ...project })),
    queries: { 1: "", 2: "", 3: "", 4: "", 5: "" },
    motion: true,
    params: JSON.parse(JSON.stringify(DEFAULT_PARAMS)),
    dialog: null,
  };

  let modalTrigger = null;
  let toastTimer = null;
  let importPreviewTimer = null;
  let importCommitTimer = null;

  const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

  /* ------------------------------------------------------------------------
     Derived text
     ------------------------------------------------------------------------ */

  const fmtDuration = (seconds) => {
    if (Number.isInteger(seconds)) return `${seconds} s`;
    return `${Number(Number(seconds).toFixed(2))} s`;
  };
  const fmtMeasures = (count) => `${count} ${count === 1 ? "measure" : "measures"}`;
  const fmtNotes = (count) => `${count} ${count === 1 ? "note" : "notes"}`;
  const fmtUpdated = (iso) => `Updated ${dateFormatter.format(new Date(iso))}`;
  const fmtMB = (bytes) => {
    const mb = bytes / (1024 * 1024);
    return `${mb < 0.1 ? mb.toFixed(2) : mb.toFixed(1)} MB`;
  };
  const savedText = (count) => `${count} saved ${count === 1 ? "project" : "projects"}`;
  const savedHeadline = (count) => (count === 1 ? "1 saved project" : `${count} saved projects`);

  const getTheme = () => state.themes[state.active] || "dark";
  const themeActionLabel = () => (getTheme() === "dark" ? "Switch to light theme" : "Switch to dark theme");
  const themeActionIcon = () => (getTheme() === "dark" ? "sun" : "moon");

  const countText = () => {
    if (state.previewState === "loading" || state.previewState === "error") {
      return "Saved audio + MIDI practice projects";
    }
    if (state.previewState === "empty") return "0 saved projects";
    return savedHeadline(state.projects.length);
  };

  const bigCountText = () => {
    if (state.previewState === "loading") return "--";
    if (state.previewState === "error") return "!!";
    if (state.previewState === "empty") return "00";
    return pad2(state.projects.length);
  };

  const showSearch = () => state.previewState === "ready" && state.projects.length > 0;

  const filteredProjects = () => {
    const query = state.queries[state.active].trim().toLowerCase();
    if (!query) return state.projects;
    return state.projects.filter((project) =>
      [project.name, project.audioOriginalFilename, project.tabTitle, project.tabFormat, project.tuningName]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  };

  const projectFields = (project) => ({
    id: project.id,
    name: project.name,
    tabMeta: `${project.tabTitle} · ${String(project.tabFormat).toUpperCase()}`,
    duration: fmtDuration(project.audioDurationSec),
    measures: fmtMeasures(project.measureCount),
    notes: fmtNotes(project.noteCount),
    tuning: project.tuningName,
    updated: fmtUpdated(project.updatedAt),
  });

  const projectById = (id) => state.projects.find((project) => project.id === id);

  const noMatchCopy = () => {
    const query = state.queries[state.active].trim();
    return {
      title: "No matching projects",
      desc: `Nothing matches “${query}”. Search checks project name, audio filename, tab title, tuning, and format.`,
    };
  };

  const EMPTY_COPY = {
    title: "No projects yet",
    desc: "Create your first practice project from an audio file and a MIDI tab.",
  };
  const ERROR_COPY = {
    title: "Couldn't load projects",
    desc: "The local library did not respond. Try loading it again.",
  };

  /* ------------------------------------------------------------------------
     Shared markup fragments
     ------------------------------------------------------------------------ */

  const SEARCH_CLASS = { 1: "v1-search", 2: "v2-search", 3: "v3-search", 4: "v4-search", 5: "v5-search" };

  const searchMarkup = (variant) => {
    const value = state.queries[variant];
    const hidden = showSearch() ? "" : " hidden";
    const cls = SEARCH_CLASS[variant];
    return `
      <div class="${cls}" data-search-wrap${hidden}>
        ${icon("search", "i--16")}
        <input type="search" data-search-input placeholder="Search projects…" aria-label="Search projects" autocomplete="off" spellcheck="false" value="${esc(value)}">
        <button class="${cls}__clear" type="button" data-action="clear-search" aria-label="Clear search" title="Clear search"${value ? "" : " hidden"}>${icon("x", "i--14")}</button>
      </div>`;
  };

  const toolButtons = (variant, project) => {
    const cls = `v${variant}-tool`;
    return `
      <button class="${cls}" type="button" data-action="rename-project" data-id="${esc(project.id)}" aria-label="Rename ${esc(project.name)}" title="Rename ${esc(project.name)}">${icon("pencil", "i--14")}</button>
      <button class="${cls}" type="button" data-action="delete-project" data-id="${esc(project.id)}" aria-label="Delete ${esc(project.name)}" title="Delete ${esc(project.name)}">${icon("trash", "i--14")}</button>`;
  };

  const IMPORT_STEPS = [
    "Choose an audio file (WAV, MP3, M4A, OGG, or FLAC up to 60 seconds and 20 MB).",
    "Choose a Standard MIDI type 0 or 1 file or a Guitar Pro 3–8 tab.",
    "Choose a six-string tuning and review the derived MIDI mapping.",
    "Confirm the preview and commit the atomic local bundle.",
  ];

  const IMPORT_NOTE =
    "MIDI preview is pitch-only. Unmapped notes block commit until you change tuning or explicitly exclude them into the loss report.";

  /* ------------------------------------------------------------------------
     Project areas — per variant state + list renderers
     ------------------------------------------------------------------------ */

  /* ---- V1 Field Desk ---- */

  const v1Meter = (cls, heights) => `
    <span class="${cls}" aria-hidden="true">
      ${heights.map((height, index) => `<i style="--h:${height}%;--d:${index}"></i>`).join("")}
    </span>`;

  function v1Loading() {
    return `
      <div role="status" aria-busy="true">
        <span class="sr-only">Loading projects…</span>
        ${[0, 1, 2]
          .map(
            () => `
          <div class="v1-skel" aria-hidden="true">
            <span class="v1-skel__idx"></span>
            <div class="v1-skel__main"><span></span><span></span></div>
            <div class="v1-skel__grid"><span></span><span></span><span></span><span></span></div>
          </div>`,
          )
          .join("")}
      </div>`;
  }

  function v1State(kind) {
    if (kind === "empty") {
      return `
        <div class="v1-state">
          <span class="v1-state__icon" aria-hidden="true">${icon("folder-open", "i--20")}</span>
          <h3 class="v1-state__title">${EMPTY_COPY.title}</h3>
          <p class="v1-state__desc">${EMPTY_COPY.desc}</p>
        </div>`;
    }
    if (kind === "error") {
      return `
        <div class="v1-state v1-state--error" role="alert">
          <span class="v1-state__icon" aria-hidden="true">${icon("circle-alert", "i--20")}</span>
          <h3 class="v1-state__title">${ERROR_COPY.title}</h3>
          <p class="v1-state__desc">${ERROR_COPY.desc}</p>
          <div class="v1-state__actions">
            <button class="v1-primary v1-primary--sm" type="button" data-action="retry-load">${icon("refresh", "i--14")}Retry</button>
          </div>
        </div>`;
    }
    const copy = noMatchCopy();
    return `
      <div class="v1-state">
        <span class="v1-state__icon" aria-hidden="true">${icon("search-x", "i--20")}</span>
        <h3 class="v1-state__title">${copy.title}</h3>
        <p class="v1-state__desc">${esc(copy.desc)}</p>
        <div class="v1-state__actions">
          <button class="v1-primary v1-primary--sm" type="button" data-action="clear-search">${icon("x", "i--14")}Clear search</button>
        </div>
      </div>`;
  }

  function v1List(list) {
    return list
      .map((project, index) => {
        const f = projectFields(project);
        return `
          <article class="v1-row" style="--i:${index}">
            <button class="v1-row__open" type="button" data-action="open-project" data-id="${esc(f.id)}" aria-label="Open ${esc(f.name)}">
              <span class="v1-row__idx" aria-hidden="true">${pad2(index + 1)}</span>
              <span class="v1-row__main">
                <span class="v1-row__title">${esc(f.name)}</span>
                <span class="v1-row__sub">${esc(f.tabMeta)}</span>
                <span class="v1-row__updated">${esc(f.updated)}</span>
              </span>
              <span class="v1-row__meta">
                <span><b>${esc(f.duration)}</b><small>LENGTH</small></span>
                <span><b>${esc(f.measures)}</b><small>MEASURES</small></span>
                <span><b>${esc(f.tuning)}</b><small>TUNING</small></span>
                <span><b>${esc(f.notes)}</b><small>NOTES</small></span>
              </span>
              <span class="v1-row__go" aria-hidden="true">${icon("arrow-right", "i--16")}</span>
            </button>
            <div class="v1-row__tools">${toolButtons(1, project)}</div>
          </article>`;
      })
      .join("");
  }

  function v1Area() {
    if (state.previewState === "loading") return v1Loading();
    if (state.previewState === "error") return v1State("error");
    if (state.previewState === "empty" || state.projects.length === 0) return v1State("empty");
    const list = filteredProjects();
    if (!list.length) return v1State("no-results");
    return v1List(list);
  }

  /* ---- V2 Night Tape ---- */

  const V2_WAVE = [0.34, 0.66, 0.48, 0.92, 0.6, 0.38, 0.8, 0.52, 0.88, 0.42, 0.7, 0.32, 0.58, 0.84, 0.46, 0.64, 0.4, 0.76, 0.36, 0.6];

  const v2WaveMarkup = (index) =>
    V2_WAVE.map((height, bar) => `<i style="--h:${Math.round(height * 100)}%;--j:${(bar + index) % 8}"></i>`).join("");

  function v2Loading() {
    return `
      <div class="v2-takes" role="status" aria-busy="true">
        <span class="sr-only">Loading projects…</span>
        ${[0, 1, 2]
          .map(
            () => `
          <div class="v2-skel" aria-hidden="true">
            <span class="v2-skel__no"></span>
            <div class="v2-skel__main"><span></span><span></span><span class="v2-skel__meta"></span></div>
            <span class="v2-skel__wave"></span>
          </div>`,
          )
          .join("")}
      </div>`;
  }

  function v2State(kind) {
    if (kind === "empty") {
      return `
        <div class="v2-state">
          <span class="v2-state__icon" aria-hidden="true">${icon("folder-open", "i--20")}</span>
          <h3 class="v2-state__title">${EMPTY_COPY.title}</h3>
          <p class="v2-state__desc">${EMPTY_COPY.desc}</p>
        </div>`;
    }
    if (kind === "error") {
      return `
        <div class="v2-state v2-state--error" role="alert">
          <span class="v2-state__icon" aria-hidden="true">${icon("circle-alert", "i--20")}</span>
          <h3 class="v2-state__title">${ERROR_COPY.title}</h3>
          <p class="v2-state__desc">${ERROR_COPY.desc}</p>
          <div class="v2-state__actions">
            <button class="v2-btn v2-btn--primary" type="button" data-action="retry-load">${icon("refresh", "i--14")}Retry</button>
          </div>
        </div>`;
    }
    const copy = noMatchCopy();
    return `
      <div class="v2-state">
        <span class="v2-state__icon" aria-hidden="true">${icon("search-x", "i--16")}</span>
        <h3 class="v2-state__title">${copy.title}</h3>
        <p class="v2-state__desc">${esc(copy.desc)}</p>
        <div class="v2-state__actions">
          <button class="v2-btn" type="button" data-action="clear-search">${icon("x", "i--14")}Clear search</button>
        </div>
      </div>`;
  }

  function v2List(list) {
    return `
      <div class="v2-takes">
        ${list
          .map((project, index) => {
            const f = projectFields(project);
            return `
            <article class="v2-take" style="--i:${index}">
              <button class="v2-take__open" type="button" data-action="open-project" data-id="${esc(f.id)}" aria-label="Open ${esc(f.name)}">
                <span class="v2-take__no" aria-hidden="true">${pad2(index + 1)}</span>
                <span class="v2-take__body">
                  <span class="v2-take__title">${esc(f.name)}</span>
                  <span class="v2-take__sub">${esc(f.tabMeta)}</span>
                  <span class="v2-take__meta">
                    <span><small>Length</small><b>${esc(f.duration)}</b></span>
                    <span><small>Measures</small><b>${esc(f.measures)}</b></span>
                    <span><small>Tuning</small><b>${esc(f.tuning)}</b></span>
                    <span><small>Notes</small><b>${esc(f.notes)}</b></span>
                  </span>
                  <span class="v2-take__updated">${esc(f.updated)}</span>
                </span>
                <span class="v2-take__wave" aria-hidden="true">${v2WaveMarkup(index)}</span>
                <span class="v2-take__go" aria-hidden="true">${icon("arrow-up-right", "i--16")}</span>
              </button>
              <div class="v2-take__tools">${toolButtons(2, project)}</div>
            </article>`;
          })
          .join("")}
      </div>`;
  }

  function v2Area() {
    if (state.previewState === "loading") return v2Loading();
    if (state.previewState === "error") return v2State("error");
    if (state.previewState === "empty" || state.projects.length === 0) return v2State("empty");
    const list = filteredProjects();
    if (!list.length) return v2State("no-results");
    return v2List(list);
  }

  /* ---- V3 Patchbay ---- */

  function v3Loading() {
    return `
      <div class="v3-cards" role="status" aria-busy="true">
        <span class="sr-only">Loading projects…</span>
        ${[0, 1, 2, 3]
          .map(
            () => `
          <div class="v3-skel-card" aria-hidden="true">
            <span></span><span></span><span></span><span></span><span></span>
          </div>`,
          )
          .join("")}
      </div>`;
  }

  function v3State(kind) {
    if (kind === "empty") {
      return `
        <div class="v3-state">
          <span class="v3-state__icon" aria-hidden="true">${icon("folder-open", "i--20")}</span>
          <h3 class="v3-state__title">${EMPTY_COPY.title}</h3>
          <p class="v3-state__desc">${EMPTY_COPY.desc}</p>
        </div>`;
    }
    if (kind === "error") {
      return `
        <div class="v3-state v3-state--error" role="alert">
          <span class="v3-state__icon" aria-hidden="true">${icon("circle-alert", "i--20")}</span>
          <h3 class="v3-state__title">${ERROR_COPY.title}</h3>
          <p class="v3-state__desc">${ERROR_COPY.desc}</p>
          <div class="v3-state__actions">
            <button class="v3-key v3-key--outline" type="button" data-action="retry-load">${icon("refresh", "i--14")}Retry</button>
          </div>
        </div>`;
    }
    const copy = noMatchCopy();
    return `
      <div class="v3-state">
        <span class="v3-state__icon" aria-hidden="true">${icon("search-x", "i--20")}</span>
        <h3 class="v3-state__title">${copy.title}</h3>
        <p class="v3-state__desc">${esc(copy.desc)}</p>
        <div class="v3-state__actions">
          <button class="v3-key v3-key--outline" type="button" data-action="clear-search">${icon("x", "i--14")}Clear search</button>
        </div>
      </div>`;
  }

  function v3List(list) {
    return `
      <div class="v3-cards">
        ${list
          .map((project, index) => {
            const f = projectFields(project);
            return `
            <article class="v3-card" style="--i:${index}">
              <button class="v3-card__open" type="button" data-action="open-project" data-id="${esc(f.id)}" aria-label="Open ${esc(f.name)}">
                <span class="v3-card__top">
                  <span class="v3-card__idx" aria-hidden="true">${pad2(index + 1)}</span>
                  <span class="v3-card__fmt">${esc(String(project.tabFormat).toUpperCase())}</span>
                  <span class="v3-knob" aria-hidden="true">${icon("chevron-right", "i--16")}</span>
                </span>
                <span class="v3-card__title">${esc(f.name)}</span>
                <span class="v3-card__sub">${esc(project.tabTitle)}</span>
                <span class="v3-card__meta">
                  <span><small>LENGTH</small><b>${esc(f.duration)}</b></span>
                  <span><small>MEASURES</small><b>${esc(f.measures)}</b></span>
                  <span><small>TUNING</small><b>${esc(f.tuning)}</b></span>
                  <span><small>NOTES</small><b>${esc(f.notes)}</b></span>
                </span>
              </button>
              <div class="v3-card__foot">
                <span class="v3-card__updated">${esc(f.updated)}</span>
                <div class="v3-card__tools">${toolButtons(3, project)}</div>
              </div>
            </article>`;
          })
          .join("")}
      </div>`;
  }

  function v3Area() {
    if (state.previewState === "loading") return v3Loading();
    if (state.previewState === "error") return v3State("error");
    if (state.previewState === "empty" || state.projects.length === 0) return v3State("empty");
    const list = filteredProjects();
    if (!list.length) return v3State("no-results");
    return v3List(list);
  }

  /* ---- V4 Rack Teal ---- */

  function v4Loading() {
    return `
      <div class="v4-racks" role="status" aria-busy="true">
        <span class="sr-only">Loading projects…</span>
        ${[0, 1, 2]
          .map(
            () => `
          <div class="v4-skel" aria-hidden="true">
            <span class="v4-skel__idx"></span>
            <div class="v4-skel__main"><span></span><span></span></div>
            <div class="v4-skel__meta"><span></span><span></span><span></span><span></span></div>
          </div>`,
          )
          .join("")}
      </div>`;
  }

  function v4State(kind) {
    if (kind === "empty") {
      return `
        <div class="v4-state">
          <span class="v4-state__icon" aria-hidden="true">${icon("folder-open", "i--20")}</span>
          <h3 class="v4-state__title">${EMPTY_COPY.title}</h3>
          <p class="v4-state__desc">${EMPTY_COPY.desc}</p>
        </div>`;
    }
    if (kind === "error") {
      return `
        <div class="v4-state v4-state--error" role="alert">
          <span class="v4-state__icon" aria-hidden="true">${icon("circle-alert", "i--20")}</span>
          <h3 class="v4-state__title">${ERROR_COPY.title}</h3>
          <p class="v4-state__desc">${ERROR_COPY.desc}</p>
          <div class="v4-state__actions">
            <button class="v4-btn v4-btn--primary" type="button" data-action="retry-load">${icon("refresh", "i--14")}Retry</button>
          </div>
        </div>`;
    }
    const copy = noMatchCopy();
    return `
      <div class="v4-state">
        <span class="v4-state__icon" aria-hidden="true">${icon("search-x", "i--20")}</span>
        <h3 class="v4-state__title">${copy.title}</h3>
        <p class="v4-state__desc">${esc(copy.desc)}</p>
        <div class="v4-state__actions">
          <button class="v4-btn" type="button" data-action="clear-search">${icon("x", "i--14")}Clear search</button>
        </div>
      </div>`;
  }

  function v4List(list) {
    return `
      <div class="v4-racks">
        ${list
          .map((project, index) => {
            const f = projectFields(project);
            return `
            <article class="v4-rack" style="--i:${index}">
              <button class="v4-rack__open" type="button" data-action="open-project" data-id="${esc(f.id)}" aria-label="Open ${esc(f.name)}">
                <span class="v4-rack__idx" aria-hidden="true">${pad2(index + 1)}</span>
                <span class="v4-rack__name">
                  <b>${esc(f.name)}</b>
                  <small>${esc(f.tabMeta)}</small>
                  <small class="v4-rack__updated">${esc(f.updated)}</small>
                </span>
                <span class="v4-rack__meta">
                  <span><small>Length</small><b>${esc(f.duration)}</b></span>
                  <span><small>Measures</small><b>${esc(f.measures)}</b></span>
                  <span><small>Tuning</small><b>${esc(f.tuning)}</b></span>
                  <span><small>Notes</small><b>${esc(f.notes)}</b></span>
                </span>
                <span class="v4-rack__openbtn" aria-hidden="true">Open ${icon("arrow-right", "i--14")}</span>
              </button>
              <div class="v4-rack__tools">${toolButtons(4, project)}</div>
            </article>`;
          })
          .join("")}
      </div>`;
  }

  function v4Area() {
    if (state.previewState === "loading") return v4Loading();
    if (state.previewState === "error") return v4State("error");
    if (state.previewState === "empty" || state.projects.length === 0) return v4State("empty");
    const list = filteredProjects();
    if (!list.length) return v4State("no-results");
    return v4List(list);
  }

  /* ---- V5 Gig Poster ---- */

  function v5Loading() {
    return `
      <div class="v5-bill" role="status" aria-busy="true">
        <span class="sr-only">Loading projects…</span>
        ${[0, 1, 2, 3]
          .map(
            () => `
          <div class="v5-skel-cut" aria-hidden="true">
            <span class="v5-skel-cut__idx"></span>
            <div class="v5-skel-cut__body"><span></span><span></span><span></span></div>
          </div>`,
          )
          .join("")}
      </div>`;
  }

  function v5State(kind) {
    if (kind === "empty") {
      return `
        <div class="v5-state">
          <span class="v5-state__icon" aria-hidden="true">${icon("folder-open", "i--20")}</span>
          <h3 class="v5-state__title">${EMPTY_COPY.title}</h3>
          <p class="v5-state__desc">${EMPTY_COPY.desc}</p>
        </div>`;
    }
    if (kind === "error") {
      return `
        <div class="v5-state v5-state--error" role="alert">
          <span class="v5-state__icon" aria-hidden="true">${icon("circle-alert", "i--20")}</span>
          <h3 class="v5-state__title">${ERROR_COPY.title}</h3>
          <p class="v5-state__desc">${ERROR_COPY.desc}</p>
          <div class="v5-state__actions">
            <button class="v5-btn v5-btn--primary" type="button" data-action="retry-load">${icon("refresh", "i--14")}Retry</button>
          </div>
        </div>`;
    }
    const copy = noMatchCopy();
    return `
      <div class="v5-state">
        <span class="v5-state__icon" aria-hidden="true">${icon("search-x", "i--20")}</span>
        <h3 class="v5-state__title">${copy.title}</h3>
        <p class="v5-state__desc">${esc(copy.desc)}</p>
        <div class="v5-state__actions">
          <button class="v5-btn" type="button" data-action="clear-search">${icon("x", "i--14")}Clear search</button>
        </div>
      </div>`;
  }

  function v5List(list) {
    return `
      <div class="v5-bill">
        ${list
          .map((project, index) => {
            const f = projectFields(project);
            return `
            <article class="v5-cut" style="--i:${index}">
              <button class="v5-cut__open" type="button" data-action="open-project" data-id="${esc(f.id)}" aria-label="Open ${esc(f.name)}">
                <span class="v5-cut__idx" aria-hidden="true">${pad2(index + 1)}</span>
                <span class="v5-cut__body">
                  <span class="v5-cut__title">${esc(f.name)}</span>
                  <span class="v5-cut__sub">${esc(f.tabMeta)}</span>
                  <span class="v5-cut__meta">
                    <span><small>Length</small><b>${esc(f.duration)}</b></span>
                    <span><small>Measures</small><b>${esc(f.measures)}</b></span>
                    <span><small>Tuning</small><b>${esc(f.tuning)}</b></span>
                    <span><small>Notes</small><b>${esc(f.notes)}</b></span>
                  </span>
                  <span class="v5-cut__updated">${esc(f.updated)}</span>
                </span>
                <span class="v5-cut__go" aria-hidden="true">${icon("arrow-up-right", "i--20")}</span>
              </button>
              <div class="v5-cut__tools">${toolButtons(5, project)}</div>
            </article>`;
          })
          .join("")}
      </div>`;
  }

  function v5Area() {
    if (state.previewState === "loading") return v5Loading();
    if (state.previewState === "error") return v5State("error");
    if (state.previewState === "empty" || state.projects.length === 0) return v5State("empty");
    const list = filteredProjects();
    if (!list.length) return v5State("no-results");
    return v5List(list);
  }

  const AREA_RENDERERS = { 1: v1Area, 2: v2Area, 3: v3Area, 4: v4Area, 5: v5Area };

  const stepListMarkup = (variant) =>
    `<ol class="${variant}-steps">${IMPORT_STEPS.map(
      (step, index) => `<li><span>${pad2(index + 1)}</span><p>${esc(step)}</p></li>`,
    ).join("")}</ol>`;

  /* ------------------------------------------------------------------------
     Scenes
     ------------------------------------------------------------------------ */

  /* ---- Variant 1 — Field Desk ---- */

  function sceneV1() {
    const theme = getTheme();
    const p = state.params[1];
    return `
      <section class="scene scene--v1" data-variant="1" data-theme="${theme}" data-density="${esc(p.density)}" style="--p-lead:${p.lead}">
        <header class="v1-bar">
          <div class="v1-bar__inner">
            <button class="v1-brand" type="button" data-action="brand-home" aria-label="RiffTrace — back to library">
              <span class="v1-brand__mark" aria-hidden="true">R/</span>
              <span class="v1-brand__word">RiffTrace</span>
            </button>
            <span class="v1-bar__rule" aria-hidden="true"></span>
            <span class="v1-crumb"><span aria-hidden="true">${icon("layout-grid", "i--14")}</span>Library</span>
            <div class="v1-bar__right">
              <span class="v1-bar__tag" aria-hidden="true">AUDIO + MIDI</span>
              <button class="v1-theme" type="button" data-action="toggle-theme" aria-label="${esc(themeActionLabel())}" title="${esc(themeActionLabel())}">
                ${icon(themeActionIcon(), "i--14")}
                <span>${theme === "dark" ? "Light" : "Dark"}</span>
              </button>
            </div>
          </div>
        </header>

        <main class="v1-main">
          <section class="v1-hero">
            <div class="v1-hero__copy">
              <h1>Library<span class="v1-dot" aria-hidden="true"></span></h1>
              <p>Create Practice Projects from normalized Source Audio and a MIDI tab, then reopen, rename, or delete them here.</p>
              <div class="v1-riff" aria-hidden="true">
                <span class="v1-riff__names"><i>E</i><i>B</i><i>G</i><i>D</i><i>A</i><i>E</i></span>
                <div class="v1-riff__track">
                  <svg class="v1-riff__svg" viewBox="0 0 240 46" preserveAspectRatio="none">
                    <g class="v1-riff__strings">
                      <line x1="0" y1="4" x2="240" y2="4"/>
                      <line x1="0" y1="12" x2="240" y2="12"/>
                      <line x1="0" y1="20" x2="240" y2="20"/>
                      <line x1="0" y1="28" x2="240" y2="28"/>
                      <line x1="0" y1="36" x2="240" y2="36"/>
                      <line x1="0" y1="44" x2="240" y2="44"/>
                    </g>
                    <g class="v1-riff__bars">
                      <line x1="60" y1="4" x2="60" y2="44"/>
                      <line x1="120" y1="4" x2="120" y2="44"/>
                      <line x1="180" y1="4" x2="180" y2="44"/>
                    </g>
                    <g class="v1-riff__notes">
                      <circle class="v1-riff__note" style="--n:0" cx="18" cy="28" r="2.8"/>
                      <circle class="v1-riff__note" style="--n:1" cx="32" cy="20" r="2.8"/>
                      <circle class="v1-riff__note" style="--n:2" cx="44" cy="20" r="2.8"/>
                      <circle class="v1-riff__note" style="--n:3" cx="76" cy="12" r="2.8"/>
                      <circle class="v1-riff__note v1-riff__note--hot" style="--n:4" cx="90" cy="36" r="3.2"/>
                      <circle class="v1-riff__note" style="--n:5" cx="136" cy="20" r="2.8"/>
                      <circle class="v1-riff__note" style="--n:6" cx="150" cy="28" r="2.8"/>
                      <circle class="v1-riff__note" style="--n:7" cx="164" cy="44" r="2.8"/>
                      <circle class="v1-riff__note" style="--n:8" cx="204" cy="12" r="2.8"/>
                      <circle class="v1-riff__note v1-riff__note--hot" style="--n:9" cx="220" cy="28" r="3.2"/>
                    </g>
                  </svg>
                  <span class="v1-riff__head"></span>
                </div>
              </div>
            </div>
            <div class="v1-hero__readout">
              <div>
                <div class="v1-readout__label">
                  <span class="v1-kicker">SAVED PROJECTS</span>
                  ${v1Meter("v1-eq", [42, 78, 54, 100, 66])}
                </div>
                <strong class="v1-bigcount" data-count-big>${esc(bigCountText())}</strong>
              </div>
              <button class="v1-primary" type="button" data-action="open-import">
                ${icon("plus", "i--16")}
                <span>New project</span>
                <span class="v1-primary__arrow" aria-hidden="true">${icon("arrow-right", "i--16")}</span>
              </button>
            </div>
          </section>

          <div class="v1-grid">
            <section class="v1-projects" aria-labelledby="v1-projects-heading">
              <div class="v1-projects__head">
                <div>
                  <h2 id="v1-projects-heading">Projects</h2>
                  <p><span data-count>${esc(countText())}</span></p>
                </div>
                ${searchMarkup(1)}
              </div>
              <div data-project-area>${v1Area()}</div>
            </section>

            <aside class="v1-import" aria-labelledby="v1-import-heading">
              <div class="v1-import__top">
                <span class="v1-import__idx">R/01</span>
                ${v1Meter("v1-import__meter", [34, 68, 46, 92, 58, 100, 72, 42, 84, 52, 76, 38])}
                <span class="v1-kicker">IMPORT MODULE</span>
              </div>
              <h2 id="v1-import-heading">Audio + MIDI import</h2>
              ${stepListMarkup("v1")}
              <p class="v1-import__note">${IMPORT_NOTE}</p>
              <button class="v1-secondary" type="button" data-action="open-import">${icon("plus", "i--16")}<span>Create Practice Project</span></button>
              <div class="v1-import__foot" aria-hidden="true">
                <span>WAV</span><span>MP3</span><span>M4A</span><span>OGG</span><span>FLAC</span><span>MIDI</span><span>GP</span>
              </div>
            </aside>
          </div>
        </main>
      </section>`;
  }

  /* ---- Variant 2 — Night Tape ---- */

  function sceneV2() {
    const theme = getTheme();
    const p = state.params[2];
    const reel = (cls) => `
      <g transform="translate(${cls === "a" ? 105 : 255} 72)">
        <g class="v2-reel v2-reel--${cls}">
          <circle class="v2-reel__rim" r="42"/>
          <circle class="v2-reel__face" r="33"/>
          <circle class="v2-reel__hub" r="11"/>
          <g class="v2-reel__spokes">
            <line x1="-30" y1="0" x2="30" y2="0"/>
            <line x1="-15" y1="-26" x2="15" y2="26"/>
            <line x1="-15" y1="26" x2="15" y2="-26"/>
          </g>
          <circle class="v2-reel__pin" r="3"/>
        </g>
      </g>`;
    return `
      <section class="scene scene--v2" data-variant="2" data-theme="${theme}" data-density="${esc(p.density)}" style="--p-glow:${p.glow}">
        <header class="v2-bar">
          <div class="v2-bar__inner">
            <div class="v2-bar__left">
              <button class="v2-brand" type="button" data-action="brand-home" aria-label="RiffTrace — back to library">
                <span class="v2-mark" aria-hidden="true">${icon("audio-waveform", "i--16")}</span>
                <span class="v2-word">RiffTrace</span>
              </button>
              <span class="v2-bar__dot" aria-hidden="true"></span>
              <span class="v2-crumb"><span aria-hidden="true">${icon("layout-grid", "i--14")}</span>Library</span>
            </div>
            <div class="v2-bar__right">
              <button class="v2-theme" type="button" data-action="toggle-theme" aria-label="${esc(themeActionLabel())}" title="${esc(themeActionLabel())}">
                ${icon(themeActionIcon(), "i--14")}
                <span>${theme === "dark" ? "Light" : "Dark"}</span>
              </button>
            </div>
          </div>
        </header>

        <main class="v2-main">
          <section class="v2-hero">
            <div class="v2-hero__copy">
              <h1>Library</h1>
              <p>Create Practice Projects from normalized Source Audio and a MIDI tab, then reopen, rename, or delete them here.</p>
            </div>
            <div class="v2-deck" aria-hidden="true">
              <svg class="v2-reels" viewBox="0 0 360 160">
                <circle class="v2-reels__halo" cx="180" cy="80" r="78"/>
                <rect class="v2-reels__case" x="5" y="5" width="350" height="150" rx="20"/>
                <path class="v2-tape" d="M105 114 C 132 139, 228 139, 255 114" pathLength="1"/>
                ${reel("a")}
                ${reel("b")}
                <circle class="v2-reels__roller" cx="180" cy="132" r="6"/>
                <circle class="v2-reels__lamp" cx="180" cy="26" r="3.5"/>
              </svg>
            </div>
          </section>

          <div class="v2-grid">
            <aside class="v2-rail" aria-label="Library summary and import">
              <div class="v2-count">
                <span class="v2-label">Saved projects</span>
                <strong class="v2-count__num" data-count-big>${esc(bigCountText())}</strong>
                <span class="v2-count__rule" aria-hidden="true"><i></i></span>
              </div>
              <div class="v2-import">
                <h2 id="v2-import-heading">Audio + MIDI import</h2>
                ${stepListMarkup("v2")}
                <p class="v2-import__note">${IMPORT_NOTE}</p>
                <button class="v2-btn v2-btn--primary v2-btn--block" type="button" data-action="open-import">${icon("plus", "i--14")}Create Practice Project</button>
              </div>
            </aside>

            <section class="v2-projects" aria-labelledby="v2-projects-heading">
              <header class="v2-projects__head">
                <div>
                  <h2 id="v2-projects-heading">Projects</h2>
                  <p><span data-count>${esc(countText())}</span></p>
                </div>
                <div class="v2-head__actions">
                  ${searchMarkup(2)}
                  <button class="v2-btn v2-btn--primary" type="button" data-action="open-import">${icon("plus", "i--14")}New project</button>
                </div>
              </header>
              <div data-project-area>${v2Area()}</div>
            </section>
          </div>
        </main>
      </section>`;
  }

  /* ---- Variant 3 — Patchbay ---- */

  function sceneV3() {
    const theme = getTheme();
    const p = state.params[3];
    return `
      <section class="scene scene--v3" data-variant="3" data-theme="${theme}" data-detail="${esc(p.detail)}" style="--p-sag:${p.sag}">
        <header class="v3-bar">
          <div class="v3-bar__inner">
            <button class="v3-brand" type="button" data-action="brand-home" aria-label="RiffTrace — back to library">
              <span class="v3-logo" aria-hidden="true">R/</span>
              <span>RiffTrace</span>
            </button>
            <span class="v3-bar__module"><span aria-hidden="true">${icon("layout-grid", "i--14")}</span>Library</span>
            <div class="v3-bar__right">
              <span class="v3-screw" aria-hidden="true"></span>
              <button class="v3-theme" type="button" data-action="toggle-theme" aria-label="${esc(themeActionLabel())}" title="${esc(themeActionLabel())}">
                ${icon(themeActionIcon(), "i--14")}
                <span>${theme === "dark" ? "Light" : "Dark"}</span>
              </button>
            </div>
          </div>
        </header>

        <main class="v3-main">
          <svg class="v3-cables" data-cables aria-hidden="true"></svg>

          <section class="v3-hero">
            <div class="v3-hero__control">
              <span class="v3-module__tag">PATCH / NEW PROJECT</span>
              <button class="v3-key" type="button" data-action="open-import">
                <span>New project</span>
                ${icon("plus", "i--16")}
              </button>
              <div class="v3-hero__count">
                <b data-count-big>${esc(bigCountText())}</b>
                <span>SAVED PROJECTS</span>
              </div>
              <span class="jack jack--new" data-jack="new" aria-hidden="true"></span>
            </div>
            <div class="v3-hero__copy">
              <span class="v3-eyebrow">RIFFTRACE / LIBRARY</span>
              <h1>Library</h1>
              <p>Create Practice Projects from normalized Source Audio and a MIDI tab, then reopen, rename, or delete them here.</p>
            </div>
          </section>

          <div class="v3-rig">
            <aside class="v3-module v3-import" aria-labelledby="v3-import-heading">
              <span class="v3-screw v3-screw--tl" aria-hidden="true"></span>
              <span class="v3-screw v3-screw--tr" aria-hidden="true"></span>
              <span class="v3-screw v3-screw--bl" aria-hidden="true"></span>
              <span class="v3-screw v3-screw--br" aria-hidden="true"></span>
              <span class="jack jack--in" data-jack="import" aria-hidden="true"></span>
              <span class="jack jack--out" data-jack="import-out" aria-hidden="true"></span>
              <header class="v3-module__head">
                <span class="v3-module__tag">MODULE A</span>
                <h2 id="v3-import-heading">Audio + MIDI import</h2>
                <span class="v3-module__led" aria-hidden="true"></span>
              </header>
              ${stepListMarkup("v3")}
              <p class="v3-import__note">${IMPORT_NOTE}</p>
              <button class="v3-key v3-key--outline" type="button" data-action="open-import">${icon("plus", "i--14")}<span>Create Practice Project</span></button>
            </aside>

            <section class="v3-module v3-projects" aria-labelledby="v3-projects-heading">
              <span class="v3-screw v3-screw--tr" aria-hidden="true"></span>
              <span class="v3-screw v3-screw--br" aria-hidden="true"></span>
              <span class="jack jack--proj" data-jack="projects" aria-hidden="true"></span>
              <header class="v3-module__head v3-projects__head">
                <div>
                  <span class="v3-module__tag">MODULE B</span>
                  <h2 id="v3-projects-heading">Projects</h2>
                  <p><span data-count>${esc(countText())}</span></p>
                </div>
                ${searchMarkup(3)}
              </header>
              <div data-project-area>${v3Area()}</div>
            </section>
          </div>
        </main>
      </section>`;
  }

  /* ---- Variant 4 — Rack Teal ---- */

  function sceneV4() {
    const theme = getTheme();
    const p = state.params[4];
    const bars = [8, 15, 10, 19, 12, 22, 16, 9, 20, 13, 17, 11, 15, 7];
    return `
      <section class="scene scene--v4" data-variant="4" data-theme="${theme}" data-density="${esc(p.density)}" style="--p-tint:${p.tint}">
        <header class="v4-bar">
          <div class="v4-bar__inner">
            <button class="v4-brand" type="button" data-action="brand-home" aria-label="RiffTrace — back to library">
              <span class="v4-brand__mark" aria-hidden="true">R/</span>
              <span>RiffTrace</span>
            </button>
            <span class="v4-crumb"><i aria-hidden="true"></i>Library</span>
            <div class="v4-bar__right">
              <span class="v4-bar__meta" aria-hidden="true">LOCAL / AUDIO + MIDI</span>
              <button class="v4-theme" type="button" data-action="toggle-theme" aria-label="${esc(themeActionLabel())}" title="${esc(themeActionLabel())}">
                ${icon(themeActionIcon(), "i--14")}
                <span>${theme === "dark" ? "LIGHT" : "DARK"}</span>
              </button>
            </div>
          </div>
        </header>

        <main class="v4-main">
          <section class="v4-control" aria-label="Library overview">
            <div class="v4-control__title">
              <span class="v4-tag">LIBRARY / OVERVIEW</span>
              <h1>Library</h1>
              <p>Create Practice Projects from normalized Source Audio and a MIDI tab, then reopen, rename, or delete them here.</p>
            </div>
            <div class="v4-control__count">
              <span class="v4-tag">SAVED PROJECTS</span>
              <strong data-count-big>${esc(bigCountText())}</strong>
            </div>
            <button class="v4-new" type="button" data-action="open-import">
              <span>New project</span>
              <span class="v4-new__plus" aria-hidden="true">${icon("plus", "i--20")}</span>
            </button>
          </section>

          <div class="v4-grid">
            <section class="v4-projects" aria-labelledby="v4-projects-heading">
              <div class="v4-ruler" aria-hidden="true"><span class="v4-ruler__cursor"></span></div>
              <header class="v4-projects__head">
                <div>
                  <h2 id="v4-projects-heading">Projects</h2>
                  <p><span data-count>${esc(countText())}</span></p>
                </div>
                ${searchMarkup(4)}
              </header>
              <div data-project-area>${v4Area()}</div>
            </section>

            <aside class="v4-import" aria-labelledby="v4-import-heading">
              <div class="v4-import__head">
                <span class="v4-tag">IMPORT MODULE</span>
                <span class="v4-bars" aria-hidden="true">${bars.map((h, i) => `<span style="--h:${h}px;--n:${i}"></span>`).join("")}</span>
              </div>
              <h2 id="v4-import-heading">Audio + MIDI import</h2>
              ${stepListMarkup("v4")}
              <p class="v4-import__note">${IMPORT_NOTE}</p>
              <button class="v4-import__btn" type="button" data-action="open-import">${icon("plus", "i--14")}Create Practice Project</button>
            </aside>
          </div>
        </main>
      </section>`;
  }

  /* ---- Variant 5 — Gig Poster ---- */

  function sceneV5() {
    const theme = getTheme();
    const p = state.params[5];
    return `
      <section class="scene scene--v5" data-variant="5" data-theme="${theme}" data-rules="${esc(p.rules)}" style="--p-heat:${p.heat}">
        <header class="v5-bar">
          <div class="v5-bar__inner">
            <button class="v5-brand" type="button" data-action="brand-home" aria-label="RiffTrace — back to library">
              <span class="v5-brand__tile" aria-hidden="true">${icon("audio-waveform", "i--16")}</span>
              <span>RiffTrace</span>
            </button>
            <span class="v5-bar__slash" aria-hidden="true">/</span>
            <span class="v5-crumb"><span aria-hidden="true">${icon("layout-grid", "i--14")}</span>Library</span>
            <div class="v5-bar__right">
              <button class="v5-theme" type="button" data-action="toggle-theme" aria-label="${esc(themeActionLabel())}" title="${esc(themeActionLabel())}">
                ${icon(themeActionIcon(), "i--14")}
                <span>${theme === "dark" ? "Light" : "Dark"}</span>
              </button>
            </div>
          </div>
        </header>

        <main class="v5-main">
          <section class="v5-hero">
            <div class="v5-hero__title-row">
              <h1>Library</h1>
              <div class="v5-count">
                <b data-count-big>${esc(bigCountText())}</b>
                <span>Saved projects</span>
              </div>
            </div>
            <div class="v5-hero__foot">
              <p>Create Practice Projects from normalized Source Audio and a MIDI tab, then reopen, rename, or delete them here.</p>
              <button class="v5-new" type="button" data-action="open-import">
                <span class="v5-new__ico" aria-hidden="true">${icon("plus", "i--16")}</span>
                <span>New project</span>
              </button>
            </div>
          </section>

          <section class="v5-projects" aria-labelledby="v5-projects-heading">
            <header class="v5-projects__head">
              <div>
                <h2 id="v5-projects-heading">Projects</h2>
                <p><span data-count>${esc(countText())}</span></p>
              </div>
              ${searchMarkup(5)}
            </header>
            <div data-project-area>${v5Area()}</div>
          </section>

          <section class="v5-import" aria-labelledby="v5-import-heading">
            <header class="v5-import__head">
              <h2 id="v5-import-heading">Audio + MIDI import</h2>
              <button class="v5-import__btn" type="button" data-action="open-import">${icon("plus", "i--14")}Create Practice Project</button>
            </header>
            ${stepListMarkup("v5")}
            <p class="v5-import__note">${IMPORT_NOTE}</p>
          </section>
        </main>
      </section>`;
  }

  const SCENE_RENDERERS = { 1: sceneV1, 2: sceneV2, 3: sceneV3, 4: sceneV4, 5: sceneV5 };

  /* ------------------------------------------------------------------------
     Dialogs — import / rename / delete
     ------------------------------------------------------------------------ */

  function blankImportDraft() {
    return {
      name: "",
      tuning: "",
      encoding: "windows-1252",
      audio: null,
      tab: null,
      confirmed: false,
      preview: null,
      previewing: false,
      committing: false,
      excluded: new Set(),
      error: null,
      touchedName: false,
    };
  }

  function blankRenameDialog(project) {
    return { type: "rename", projectId: project.id, value: project.name, touched: false };
  }

  function validateTitle(value) {
    const trimmed = String(value ?? "").trim();
    if (!trimmed) return "Enter a project title.";
    if (trimmed.length > TITLE_MAX) return "Title must be 80 characters or fewer.";
    return "";
  }

  const baseName = (filename) => String(filename ?? "").replace(/\.[^.]+$/, "").trim();

  const isGpFilename = (filename) => /\.(gp3|gp4|gp5|gpx|gp|gp7|gp8)$/i.test(filename);
  const isLegacyGpFilename = (filename) => /\.(gp3|gp4|gp5)$/i.test(filename);
  const isMidiFilename = (filename) => /\.(mid|midi)$/i.test(filename);

  const tabFormatFromName = (filename) => {
    const lower = filename.toLowerCase();
    if (lower.endsWith(".mid") || lower.endsWith(".midi")) return "MIDI";
    if (lower.endsWith(".gp3")) return "GP3";
    if (lower.endsWith(".gp4")) return "GP4";
    if (lower.endsWith(".gp5")) return "GP5";
    if (lower.endsWith(".gpx") || lower.endsWith(".gp7")) return "GP7";
    return "GP8";
  };

  const encodingLabel = (value) =>
    ({ "windows-1252": "Windows-1252", "utf-8": "UTF-8", "iso-8859-1": "ISO-8859-1" })[value] || value;

  function validateAudioFile(file) {
    const ext = String(file.name).split(".").pop().toLowerCase();
    const allowed = ["wav", "mp3", "m4a", "ogg", "flac"];
    if (!allowed.includes(ext) || file.size === 0) {
      return "The audio file is unsupported, empty, corrupted, or cannot be decoded.";
    }
    if (file.size > AUDIO_MAX_BYTES) return "Audio files must be 20 MB or smaller.";
    return "";
  }

  function validateTabFile(file) {
    const name = file.name;
    if (isMidiFilename(name)) {
      return file.size === 0 ? "The MIDI file is empty." : "";
    }
    if (isGpFilename(name)) {
      return file.size === 0 ? "Choose a valid Guitar Pro file." : "";
    }
    return "Choose a Standard MIDI File (.mid or .midi) or a Guitar Pro 3–8 file.";
  }

  function clearImportTimers() {
    if (importPreviewTimer) {
      clearTimeout(importPreviewTimer);
      importPreviewTimer = null;
    }
    if (importCommitTimer) {
      clearTimeout(importCommitTimer);
      importCommitTimer = null;
    }
  }

  function resetImportPreview(draft) {
    clearImportTimers();
    draft.preview = null;
    draft.previewing = false;
    draft.confirmed = false;
    draft.committing = false;
    draft.excluded = new Set();
  }

  function canPreviewImport(draft) {
    return !!(draft.tab && (draft.tab.isGp || draft.tuning) && !draft.previewing && !draft.committing);
  }

  function canCommitImport(draft) {
    return (
      !validateTitle(draft.name) &&
      !!draft.audio &&
      !!draft.tab &&
      (draft.tab.isGp || !!draft.tuning) &&
      !!draft.preview &&
      draft.confirmed &&
      !draft.previewing &&
      !draft.committing &&
      !draft.error
    );
  }

  function importHint(draft) {
    if (!draft.name.trim()) return "Enter a project title.";
    const nameError = validateTitle(draft.name);
    if (nameError) return nameError;
    if (!draft.audio) return "Choose a source audio file.";
    if (!draft.tab) return "Choose a MIDI or Guitar Pro tab.";
    if (!draft.tab.isGp && !draft.tuning) return "Choose a six-string tuning.";
    if (draft.previewing) return draft.tab.isGp ? "Parsing the tab…" : "Building the MIDI mapping preview…";
    if (!draft.preview) {
      return draft.tab.isGp
        ? "Parse and review the tab before creating the project."
        : "Preview the MIDI mapping before creating the project.";
    }
    if (!draft.confirmed) {
      return draft.tab.isGp ? "Confirm the import report to continue." : "Confirm the mapping preview to continue.";
    }
    return "Commit writes an atomic local project bundle.";
  }

  const SAMPLE_NOTES = [
    { pitch: "E3 (52)", beat: 0, duration: 1, velocity: 96, position: "String 4 · Fret 2" },
    { pitch: "B2 (47)", beat: 0, duration: 1, velocity: 98, position: "String 5 · Fret 2" },
    { pitch: "E3 (52)", beat: 1, duration: 1, velocity: 92, position: "String 4 · Fret 2" },
    { pitch: "B2 (47)", beat: 2, duration: 2, velocity: 95, position: "String 5 · Fret 2" },
    { pitch: "E2 (40)", beat: 4, duration: 1, velocity: 88, position: "String 6 · Fret 0" },
    { pitch: "B2 (47)", beat: 6, duration: 1, velocity: 94, position: "String 5 · Fret 2" },
  ];

  function buildPreview(draft) {
    const tabTitle = baseName(draft.tab.name) || "Untitled tab";
    const rows = SAMPLE_NOTES.map((note) => ({ ...note, status: "Derived · unlocked" }));

    if (draft.tab.isGp) {
      const encoding = encodingLabel(draft.encoding);
      return {
        kind: "gp",
        tabTitle,
        tuningName: "Drop D",
        sub: `${tabTitle} · ${draft.tab.format} · ${draft.tab.name}`,
        stats: [
          { label: "Format", value: draft.tab.format },
          { label: "Measures", value: "8 measures" },
          { label: "Tempo", value: "128 BPM" },
          { label: "Time signature", value: "4/4" },
          { label: "Tuning", value: "Drop D" },
          { label: "Encoding", value: encoding },
          { label: "Parser / version", value: "alphaTab 1.9.0" },
          { label: "Notes", value: `${PROJECT_NOTES} notes` },
        ],
        confirmText:
          "I confirm this Guitar Pro import report. The normalized tab is authoritative and the original GP file is retained as provenance.",
        rows,
      };
    }

    const tuningName = draft.tuning;
    return {
      kind: "midi",
      tabTitle,
      tuningName,
      sub: `${tabTitle} · MIDI · ${draft.tab.name}`,
      stats: [
        { label: "Format", value: "Standard MIDI" },
        { label: "Measures", value: "8 measures" },
        { label: "Tempo", value: "120 BPM" },
        { label: "Time signature", value: "4/4" },
        { label: "Tuning", value: tuningName },
        { label: "Tracks", value: "1 · Guitar" },
        { label: "Notes", value: `${PROJECT_NOTES} notes` },
        { label: "Mapping", value: "Pitch-only preview" },
      ],
      confirmText:
        "I confirm this MIDI mapping preview. Derived positions stay unlocked and editable later.",
      rows,
    };
  }

  function importPreviewMarkup(preview, draft) {
    const reportTitle = preview.kind === "gp" ? "Guitar Pro import report" : "MIDI mapping preview";
    return `
      <section class="import-preview" aria-label="${reportTitle}">
        <div class="import-preview__head">
          <div>
            <h3 class="import-preview__title">${reportTitle}</h3>
            <p class="import-preview__sub">${esc(preview.sub)}</p>
          </div>
          <span class="import-badge">${icon("check", "i--12")}Derived · unlocked</span>
        </div>
        <ul class="import-preview__stats">
          ${preview.stats.map((item) => `<li><small>${esc(item.label)}</small><b title="${esc(item.value)}">${esc(item.value)}</b></li>`).join("")}
        </ul>
        <div class="import-table-wrap">
          <table class="import-table">
            <thead>
              <tr><th class="import-table__exclude">Exclude</th><th>Pitch</th><th>Start beat</th><th>Duration</th><th>Velocity</th><th>Position</th><th>Status</th></tr>
            </thead>
            <tbody>
              ${preview.rows
                .map(
                  (row, index) => `
                <tr class="${draft.excluded.has(index) ? "is-excluded" : ""}">
                  <td class="import-table__exclude"><input type="checkbox" data-import-exclude="${index}" aria-label="Exclude ${esc(row.pitch)} at start beat ${row.beat}"${draft.excluded.has(index) ? " checked" : ""}></td>
                  <td>${esc(row.pitch)}</td>
                  <td>${row.beat}</td>
                  <td>${row.duration}</td>
                  <td>${row.velocity}</td>
                  <td>${esc(row.position)}</td>
                  <td>${esc(row.status)}</td>
                </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
        <label class="import-confirm" for="import-confirm">
          <input id="import-confirm" type="checkbox" data-import-confirm${draft.confirmed ? " checked" : ""}${draft.previewing || draft.committing ? " disabled" : ""}>
          <span>${esc(preview.confirmText)}</span>
        </label>
      </section>`;
  }

  function importDialogMarkup() {
    const draft = state.dialog.draft;
    const isGp = !!(draft.tab && draft.tab.isGp);
    const showTuning = !isGp;
    const showEncoding = !!(draft.tab && draft.tab.legacy);
    const nameError = draft.touchedName ? validateTitle(draft.name) : "";
    const previewAllowed = canPreviewImport(draft);
    const commitAllowed = canCommitImport(draft);
    const isPreviewing = draft.previewing;
    const isCommitting = draft.committing;

    const nameField = `
      <div class="ui-field">
        <label class="ui-label" for="import-name">Project name</label>
        <input class="ui-input" id="import-name" type="text" data-import-name data-autofocus maxlength="${TITLE_MAX}" placeholder="My riff" value="${esc(draft.name)}" autocomplete="off" aria-describedby="import-name-error" aria-invalid="${nameError ? "true" : "false"}">
        <p class="ui-validation" id="import-name-error" data-import-name-error>${esc(nameError)}</p>
      </div>`;

    const tuningField = showTuning
      ? `
      <div class="ui-field">
        <label class="ui-label" for="import-tuning">Tuning</label>
        <select class="ui-select" id="import-tuning" data-import-tuning>
          <option value="">Choose a six-string tuning</option>
          ${TUNINGS.map((tuning) => `<option value="${esc(tuning)}"${draft.tuning === tuning ? " selected" : ""}>${esc(tuning)}</option>`).join("")}
        </select>
      </div>`
      : "";

    const encodingField = showEncoding
      ? `
      <div class="ui-field">
        <label class="ui-label" for="import-encoding">Legacy text encoding</label>
        <select class="ui-select" id="import-encoding" data-import-encoding>
          <option value="windows-1252"${draft.encoding === "windows-1252" ? " selected" : ""}>Windows-1252</option>
          <option value="utf-8"${draft.encoding === "utf-8" ? " selected" : ""}>UTF-8</option>
          <option value="iso-8859-1"${draft.encoding === "iso-8859-1" ? " selected" : ""}>ISO-8859-1</option>
        </select>
      </div>`
      : "";

    const fieldCount = 1 + (tuningField ? 1 : 0) + (encodingField ? 1 : 0);

    const tabHint = draft.tab
      ? draft.tab.isGp
        ? "GP3–GP8 files are parsed in your browser before the review report is required."
        : "Choose a tuning and preview before confirming the import."
      : "Choose audio and a MIDI or Guitar Pro tab, then preview or review to see positions, timing, warnings, and losses.";

    const previewButtonLabel = isGp ? "Parse & review tab" : "Preview MIDI mapping";

    return `
      <div class="modal-backdrop" data-action="close-dialog" data-backdrop></div>
      <div class="modal modal--import" role="dialog" aria-modal="true" aria-labelledby="import-title" aria-describedby="import-desc" tabindex="-1">
        <div class="modal__head">
          <div>
            <h2 class="modal__title" id="import-title">Create Practice Project</h2>
            <p class="modal__desc" id="import-desc">Choose normalized audio and a Standard MIDI or Guitar Pro 3–8 tab, then review the mapping or import report.</p>
          </div>
          <button class="ui-iconbtn" type="button" data-action="close-dialog" aria-label="Close import dialog">${icon("x", "i--16")}</button>
        </div>

        <div class="modal__body">
          <div class="import-fields${fieldCount === 1 ? " is-single" : ""}">
            ${nameField}
            ${tuningField}
            ${encodingField}
          </div>

          <div class="import-files">
            <div class="import-file${draft.audio ? " has-file" : ""}">
              <span class="import-file__title">${icon("file-audio", "i--16")}<span>Source Audio</span></span>
              <span class="import-file__hint">WAV, MP3, M4A, OGG, FLAC · up to 60 seconds and 20 MB. Normalized to mono 44.1 kHz 16-bit WAV.</span>
              <label class="import-file__pick">
                <input class="import-file__input" type="file" data-import-audio accept=".wav,.mp3,.m4a,.ogg,.flac,audio/wav,audio/mpeg,audio/mp4,audio/ogg,audio/flac">
                <span class="import-file__btn">${draft.audio ? "Replace file" : "Choose file"}</span>
                <span class="import-file__status">${draft.audio ? `${esc(draft.audio.name)} · ${fmtMB(draft.audio.size)}` : "No file chosen"}</span>
              </label>
            </div>

            <div class="import-file${draft.tab ? " has-file" : ""}">
              <span class="import-file__title">${icon("file-music", "i--16")}<span>MIDI or Guitar Pro tab</span></span>
              <span class="import-file__hint">Standard MIDI (.mid / .midi) or Guitar Pro 3–8 (.gp3–.gp5, .gpx, .gp).</span>
              <label class="import-file__pick">
                <input class="import-file__input" type="file" data-import-tab accept=".mid,.midi,.gp3,.gp4,.gp5,.gpx,.gp,.gp7,.gp8">
                <span class="import-file__btn">${draft.tab ? "Replace file" : "Choose file"}</span>
                <span class="import-file__status">${draft.tab ? `${esc(draft.tab.name)} · ${esc(draft.tab.format)}` : "No file chosen"}</span>
              </label>
            </div>
          </div>

          <p class="ui-hint">${esc(tabHint)}</p>

          ${draft.error ? `<div class="ui-error" role="alert">${icon("alert-triangle", "i--16")}<div><strong>Couldn't read that file.</strong> ${esc(draft.error)}</div></div>` : ""}

          <div class="import-actions">
            <button class="ui-btn" type="button" data-action="preview-import" data-import-preview${previewAllowed ? "" : " disabled"}>
              ${
                isPreviewing
                  ? `<span class="import-spinner" aria-hidden="true"></span>${isGp ? "Parsing…" : "Previewing…"}`
                  : previewButtonLabel
              }
            </button>
            ${draft.preview ? `<span class="ui-hint">Preview ready. Review it and confirm below.</span>` : ""}
          </div>

          ${draft.preview ? importPreviewMarkup(draft.preview, draft) : ""}
        </div>

        <div class="modal__foot">
          <p class="modal__note" data-import-hint>${esc(importHint(draft))}</p>
          <div class="modal__actions">
            <button class="ui-btn" type="button" data-action="close-dialog">Cancel</button>
            <button class="ui-btn ui-btn--primary" type="button" data-action="confirm-import" data-import-create${commitAllowed ? "" : " disabled"}>
              ${isCommitting ? `<span class="import-spinner" aria-hidden="true"></span>Creating…` : "Create project"}
            </button>
          </div>
        </div>
      </div>`;
  }

  function renameDialogMarkup() {
    const dialog = state.dialog;
    const error = dialog.touched ? validateTitle(dialog.value) : "";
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
            <button class="ui-btn ui-btn--primary" type="button" data-action="confirm-rename">Save name</button>
          </div>
        </div>
      </div>`;
  }

  function deleteDialogMarkup() {
    const project = projectById(state.dialog.projectId);
    const name = project ? project.name : "";
    return `
      <div class="modal-backdrop" data-action="close-dialog" data-backdrop></div>
      <div class="modal modal--sm" role="alertdialog" aria-modal="true" aria-labelledby="delete-title" aria-describedby="delete-desc" tabindex="-1">
        <div class="modal__head">
          <div>
            <h2 class="modal__title" id="delete-title">Delete this project?</h2>
          </div>
          <button class="ui-iconbtn" type="button" data-action="close-dialog" aria-label="Close dialog">${icon("x", "i--16")}</button>
        </div>
        <div class="modal__body">
          <p class="delete-copy" id="delete-desc">“<strong>${esc(name)}</strong>” and its audio, tab snapshot, and project document will be permanently deleted. This can't be undone.</p>
        </div>
        <div class="modal__foot">
          <div class="modal__actions">
            <button class="ui-btn" type="button" data-action="close-dialog" data-autofocus>Cancel</button>
            <button class="ui-btn ui-btn--danger" type="button" data-action="confirm-delete">Delete project</button>
          </div>
        </div>
      </div>`;
  }

  function dialogMarkup() {
    if (!state.dialog) return "";
    if (state.dialog.type === "import") return importDialogMarkup();
    if (state.dialog.type === "rename") return renameDialogMarkup();
    if (state.dialog.type === "delete") return deleteDialogMarkup();
    return "";
  }

  /* ------------------------------------------------------------------------
     Rendering + dock
     ------------------------------------------------------------------------ */

  function applySceneParams(scene) {
    if (!scene) return;
    const variant = Number(scene.dataset.variant);
    const defs = PARAM_DEFS[variant] || [];
    const params = state.params[variant];
    defs.forEach((def) => {
      const value = params[def.id];
      if (def.kind === "range") {
        scene.style.setProperty(`--p-${def.id}`, String(value));
      } else {
        scene.dataset[def.id] = String(value);
      }
    });
  }

  function renderDockParams() {
    const container = $("#pdock-params");
    if (!container) return;
    const variant = state.active;
    const defs = PARAM_DEFS[variant];
    const params = state.params[variant];
    container.innerHTML = defs
      .map((def) => {
        if (def.kind === "range") {
          const output = Math.round(Number(params[def.id]) * 100);
          return `
            <div class="pdock__param">
              <label for="pdock-param-${def.id}">${esc(def.label)}</label>
              <input class="pdock__range" id="pdock-param-${def.id}" type="range" data-param-range="${def.id}" min="${def.min}" max="${def.max}" step="${def.step}" value="${params[def.id]}" aria-label="${esc(def.label)}">
              <output data-param-output="${def.id}">${output}%</output>
            </div>`;
        }
        return `
          <div class="pdock__param">
            <span class="pdock__param-label">${esc(def.label)}</span>
            <div class="pdock__seg" role="group" aria-label="${esc(def.label)}">
              ${def.options
                .map(
                  (option, index) =>
                    `<button type="button" data-action="set-param-step" data-param="${def.id}" data-value="${option}" aria-pressed="${params[def.id] === option}">${esc(def.optionLabels[index])}</button>`,
                )
                .join("")}
            </div>
          </div>`;
      })
      .join("");
  }

  function updateDock() {
    const variant = state.active;
    const theme = getTheme();

    const tabs = $("#pdock-tabs");
    if (tabs) {
      tabs.innerHTML = [1, 2, 3, 4, 5]
        .map(
          (index) =>
            `<button class="pdock__tab" type="button" data-action="set-variant" data-value="${index}" aria-pressed="${index === variant}" title="Variant ${pad2(index)} — ${esc(VARIANT_NAMES[index])}"><span>${pad2(index)}</span>${esc(VARIANT_NAMES[index])}</button>`,
        )
        .join("");
    }

    const themeBtn = $("#pdock-theme");
    if (themeBtn) {
      themeBtn.setAttribute("aria-label", `Toggle theme (currently ${theme})`);
      themeBtn.setAttribute("title", `Toggle theme (currently ${theme})`);
    }
    const themeIcon = $("#pdock-theme-icon");
    if (themeIcon) themeIcon.setAttribute("href", theme === "dark" ? "#i-moon" : "#i-sun");
    const themeLabel = $("#pdock-theme-label");
    if (themeLabel) themeLabel.textContent = theme === "dark" ? "Dark" : "Light";

    const stateSelect = $("#pdock-state");
    if (stateSelect) stateSelect.value = state.previewState;

    const motionBtn = $("#pdock-motion");
    if (motionBtn) motionBtn.setAttribute("aria-pressed", String(state.motion));
    const motionLabel = $("#pdock-motion-label");
    if (motionLabel) motionLabel.textContent = state.motion ? "Motion on" : "Motion off";

    document.documentElement.dataset.motion = state.motion ? "on" : "off";

    renderDockParams();
  }

  function renderScene(options = {}) {
    const stage = $("#stage");
    if (!stage) return;
    const variant = state.active;
    stage.innerHTML = SCENE_RENDERERS[variant]();
    const scene = $(".scene", stage);
    applySceneParams(scene);
    updateDock();

    requestAnimationFrame(() => {
      const activeScene = $(".scene", stage);
      if (!activeScene) return;
      if (variant === 3) drawCables({ animate: true });
      if (options.focus) {
        const target = activeScene.querySelector(options.focus);
        if (target && !target.disabled) target.focus({ preventScroll: true });
      }
    });
  }

  function updateCountsUI() {
    $$("[data-count]").forEach((node) => {
      node.textContent = countText();
    });
    $$("[data-count-big]").forEach((node) => {
      node.textContent = bigCountText();
    });
  }

  function refreshAreas() {
    const variant = state.active;
    const scene = $(".scene");
    if (!scene) return;
    const area = scene.querySelector("[data-project-area]");
    if (area) area.innerHTML = AREA_RENDERERS[variant]();

    updateCountsUI();

    const query = state.queries[variant];
    $$("[data-search-wrap]", scene).forEach((wrap) => {
      wrap.hidden = !showSearch();
    });
    $$("[data-search-input]", scene).forEach((input) => {
      if (input.value !== query) input.value = query;
    });
    $$("[data-action='clear-search']", scene).forEach((button) => {
      if (button.closest("[data-project-area]")) return;
      button.hidden = !query;
    });
  }

  /* ------------------------------------------------------------------------
     Modal focus + lifecycle
     ------------------------------------------------------------------------ */

  function focusModal(focusSelector) {
    requestAnimationFrame(() => {
      const root = $("[data-modal-root]");
      if (!root) return;
      let target = focusSelector ? root.querySelector(focusSelector) : null;
      if (target && target.disabled) target = null;
      if (!target && !focusSelector) target = root.querySelector("[data-autofocus]");
      if (!target) target = root.querySelector(".modal");
      if (target) target.focus({ preventScroll: true });
    });
  }

  function renderDialog(focusSelector) {
    if (!state.dialog) return;
    const scene = $(".scene");
    if (!scene) return;
    let root = scene.querySelector("[data-modal-root]");
    if (!root) {
      root = document.createElement("div");
      root.className = "modal-layer";
      root.setAttribute("data-modal-root", "");
      scene.appendChild(root);
    }
    scene.classList.add("has-modal");
    root.innerHTML = dialogMarkup();
    focusModal(focusSelector);
  }

  function destroyDialog() {
    clearImportTimers();
    const root = $("[data-modal-root]");
    if (root) root.remove();
    const scene = $(".scene");
    if (scene) scene.classList.remove("has-modal");
    state.dialog = null;
  }

  function closeDialog() {
    const trigger = modalTrigger;
    destroyDialog();
    modalTrigger = null;
    if (trigger && document.contains(trigger)) {
      requestAnimationFrame(() => trigger.focus({ preventScroll: true }));
    }
  }

  /* ------------------------------------------------------------------------
     Toasts
     ------------------------------------------------------------------------ */

  function showToast(message) {
    const toast = $("#ptoast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 3400);
  }

  /* ------------------------------------------------------------------------
     Focus helpers
     ------------------------------------------------------------------------ */

  function focusProject(id) {
    const scene = $(".scene");
    if (!scene) return;
    let target = null;
    if (id) {
      target = scene.querySelector(`[data-action="open-project"][data-id="${cssEscape(id)}"]`);
    }
    if (!target) target = scene.querySelector("[data-search-input]");
    if (!target) target = scene.querySelector("[data-action='open-import']");
    if (target) target.focus({ preventScroll: true });
  }

  /* ------------------------------------------------------------------------
     Variant / theme / motion / params actions
     ------------------------------------------------------------------------ */

  function setVariant(next) {
    if (next < 1 || next > 5 || next === state.active) return;
    const activeEl = document.activeElement;
    const fromTabs = !!(activeEl && activeEl.closest && activeEl.closest("#pdock-tabs"));
    destroyDialog();
    modalTrigger = null;
    state.active = next;
    renderScene();
    if (fromTabs) {
      requestAnimationFrame(() => {
        const tab = $(".pdock__tab[aria-pressed='true']");
        if (tab) tab.focus({ preventScroll: true });
      });
    }
  }

  function stepVariant(direction) {
    const next = ((state.active - 1 + direction + 5) % 5) + 1;
    setVariant(next);
  }

  function toggleTheme(fromEl) {
    const fromScene = !!(fromEl && fromEl.closest && fromEl.closest(".scene"));
    destroyDialog();
    modalTrigger = null;
    state.themes[state.active] = getTheme() === "dark" ? "light" : "dark";
    renderScene({ focus: fromScene ? "[data-action='toggle-theme']" : null });
  }

  function toggleMotion() {
    state.motion = !state.motion;
    updateDock();
    if (state.active === 3) drawCables({ animate: false });
  }

  function setParamStep(button) {
    const param = button.dataset.param;
    const value = button.dataset.value;
    if (!param || !value) return;
    state.params[state.active][param] = value;
    const scene = $(".scene");
    if (scene) scene.dataset[param] = value;
    const group = button.closest(".pdock__seg");
    if (group) {
      $$("button", group).forEach((candidate) => {
        candidate.setAttribute("aria-pressed", String(candidate === button));
      });
    }
  }

  /* ------------------------------------------------------------------------
     Import flow
     ------------------------------------------------------------------------ */

  function openImportDialog(trigger) {
    destroyDialog();
    modalTrigger = trigger || document.activeElement;
    state.dialog = { type: "import", draft: blankImportDraft() };
    renderDialog();
  }

  function previewImport() {
    if (!state.dialog || state.dialog.type !== "import") return;
    const draft = state.dialog.draft;
    if (!canPreviewImport(draft)) return;

    clearImportTimers();
    draft.previewing = true;
    draft.preview = null;
    draft.confirmed = false;
    draft.excluded = new Set();
    draft.error = null;
    renderDialog("[data-import-preview]");

    importPreviewTimer = setTimeout(() => {
      importPreviewTimer = null;
      if (!state.dialog || state.dialog.type !== "import") return;
      const current = state.dialog.draft;
      current.previewing = false;
      current.preview = buildPreview(current);
      renderDialog("[data-import-confirm]");
    }, 560);
  }

  function confirmImport() {
    if (!state.dialog || state.dialog.type !== "import") return;
    const draft = state.dialog.draft;
    if (!canCommitImport(draft)) return;

    draft.committing = true;
    draft.error = null;
    renderDialog("[data-action='close-dialog']");
    clearTimeout(importCommitTimer);
    importCommitTimer = setTimeout(() => {
      importCommitTimer = null;
      finishImport();
    }, 480);
  }

  function finishImport() {
    if (!state.dialog || state.dialog.type !== "import") return;
    const draft = state.dialog.draft;
    const preview = draft.preview;
    if (!preview || !draft.audio || !draft.tab) return;

    const id = `prj_${Date.now().toString(36)}_${Math.floor(Math.random() * 46656).toString(36)}`;
    const now = new Date().toISOString();
    const project = {
      id,
      name: draft.name.trim(),
      createdAt: now,
      updatedAt: now,
      audioDurationSec: PROJECT_AUDIO_SECONDS,
      audioOriginalFilename: draft.audio.name,
      tabFormat: draft.tab.format,
      tabTitle: preview.tabTitle,
      measureCount: PROJECT_MEASURES,
      noteCount: PROJECT_NOTES,
      tuningName: preview.tuningName,
    };

    state.projects.unshift(project);
    state.queries[state.active] = "";
    state.previewState = "ready";

    destroyDialog();
    modalTrigger = null;
    renderScene({ focus: `[data-action="open-project"][data-id="${id}"]` });
    showToast(`Preview only — “${project.name}” added to this browser list; nothing was written to disk.`);
  }

  function updateImportCommitUI() {
    if (!state.dialog || state.dialog.type !== "import") return;
    const draft = state.dialog.draft;
    const scene = $(".scene");
    if (!scene) return;

    const nameError = draft.touchedName ? validateTitle(draft.name) : "";
    const errorEl = scene.querySelector("[data-import-name-error]");
    if (errorEl) errorEl.textContent = nameError;
    const nameInput = scene.querySelector("[data-import-name]");
    if (nameInput) nameInput.setAttribute("aria-invalid", nameError ? "true" : "false");

    const previewButton = scene.querySelector("[data-import-preview]");
    if (previewButton) previewButton.disabled = !canPreviewImport(draft);

    const confirmCheckbox = scene.querySelector("[data-import-confirm]");
    if (confirmCheckbox) confirmCheckbox.disabled = !draft.preview || draft.previewing || draft.committing;

    const createButton = scene.querySelector("[data-import-create]");
    if (createButton) createButton.disabled = !canCommitImport(draft);

    const hint = scene.querySelector("[data-import-hint]");
    if (hint) hint.textContent = importHint(draft);
  }

  /* ------------------------------------------------------------------------
     Rename + delete flows
     ------------------------------------------------------------------------ */

  function openRenameDialog(id, trigger) {
    const project = projectById(id);
    if (!project) return;
    destroyDialog();
    modalTrigger = trigger || document.activeElement;
    state.dialog = blankRenameDialog(project);
    renderDialog();
  }

  function showRenameError(message) {
    const errorEl = $(".scene [data-rename-error]");
    if (errorEl) errorEl.textContent = message;
    const input = $(".scene [data-rename-input]");
    if (input) input.setAttribute("aria-invalid", message ? "true" : "false");
  }

  function confirmRename() {
    if (!state.dialog || state.dialog.type !== "rename") return;
    const dialog = state.dialog;
    const input = $(".scene [data-rename-input]");
    if (input) dialog.value = input.value;
    dialog.touched = true;

    const error = validateTitle(dialog.value);
    showRenameError(error);
    if (error) {
      if (input) {
        input.setAttribute("aria-invalid", "true");
        input.focus();
      }
      return;
    }

    const project = projectById(dialog.projectId);
    if (!project) {
      closeDialog();
      return;
    }

    const nextName = dialog.value.trim();
    if (nextName === project.name) {
      closeDialog();
      return;
    }

    project.name = nextName;
    project.updatedAt = new Date().toISOString();
    destroyDialog();
    modalTrigger = null;
    refreshAreas();
    focusProject(project.id);
    showToast(`Preview only — renamed to “${nextName}”.`);
  }

  function openDeleteDialog(id, trigger) {
    const project = projectById(id);
    if (!project) return;
    destroyDialog();
    modalTrigger = trigger || document.activeElement;
    state.dialog = { type: "delete", projectId: id };
    renderDialog();
  }

  function confirmDelete() {
    if (!state.dialog || state.dialog.type !== "delete") return;
    const index = state.projects.findIndex((project) => project.id === state.dialog.projectId);
    if (index < 0) {
      closeDialog();
      return;
    }

    const [removed] = state.projects.splice(index, 1);
    destroyDialog();
    modalTrigger = null;

    if (state.projects.length === 0) {
      state.previewState = "ready";
      renderScene({ focus: "[data-action='open-import']" });
    } else {
      refreshAreas();
      const list = filteredProjects();
      const next = list[Math.min(index, list.length - 1)];
      if (next) {
        focusProject(next.id);
      } else {
        const fallback =
          $(".scene [data-search-input]") || $(".scene [data-action='open-import']");
        if (fallback) fallback.focus({ preventScroll: true });
      }
    }
    showToast(`Preview only — deleted “${removed.name}”.`);
  }

  /* ------------------------------------------------------------------------
     Misc actions
     ------------------------------------------------------------------------ */

  function clearSearch(focusInput = true) {
    state.queries[state.active] = "";
    refreshAreas();
    const input = $(".scene [data-search-input]");
    if (input && focusInput) {
      input.value = "";
      input.focus({ preventScroll: true });
    }
  }

  function handleOpenProject(id) {
    const project = projectById(id);
    if (!project) return;
    showToast(`Preview only — opening “${project.name}” leads to Studio Desk, which is outside this Library study.`);
  }

  /* ------------------------------------------------------------------------
     Patchbay cables (Variant 3)
     ------------------------------------------------------------------------ */

  function drawCables({ animate = true } = {}) {
    const scene = $(".scene--v3");
    if (!scene) return;
    const svg = scene.querySelector("[data-cables]");
    const main = scene.querySelector(".v3-main");
    if (!svg || !main) return;

    if (window.matchMedia("(max-width: 900px)").matches) {
      svg.innerHTML = "";
      return;
    }

    const base = main.getBoundingClientRect();
    if (!base.width || !base.height) {
      svg.innerHTML = "";
      return;
    }

    const centerOf = (name) => {
      const el = scene.querySelector(`[data-jack="${name}"]`);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return {
        x: rect.left - base.left + rect.width / 2,
        y: rect.top - base.top + rect.height / 2,
      };
    };

    const jNew = centerOf("new");
    const jIn = centerOf("import");
    const jOut = centerOf("import-out");
    const jProj = centerOf("projects");
    if (!jNew || !jIn || !jOut || !jProj) return;

    const sag = Number(state.params[3].sag ?? 0.5);
    const loop = 54 + sag * 78;
    const bend = 26 + sag * 24;

    const loopPath = (a, b) =>
      `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${(a.x + loop).toFixed(1)} ${(a.y + loop * 0.36).toFixed(1)}, ${(b.x + loop * 0.86).toFixed(1)} ${(b.y + loop * 0.86).toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;

    const bridgePath = (a, b) => {
      const span = b.y - a.y;
      return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${(a.x + bend).toFixed(1)} ${(a.y - span * 0.02).toFixed(1)}, ${(b.x + bend * 0.92).toFixed(1)} ${(b.y + span * 0.58).toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    };

    const cables = [
      { id: "v3-cable-yellow", color: "var(--v3-cable-yellow)", d: loopPath(jNew, jIn), signal: "v3-signal--yellow", dur: "3.8s", begin: "0.9s" },
      { id: "v3-cable-blue", color: "var(--v3-cable-blue)", d: bridgePath(jOut, jProj), signal: "v3-signal--blue", dur: "4.4s", begin: "1.2s" },
    ];

    svg.setAttribute("viewBox", `0 0 ${base.width.toFixed(1)} ${base.height.toFixed(1)}`);
    svg.removeAttribute("class");
    svg.setAttribute("class", "v3-cables");

    svg.innerHTML = cables
      .map(
        (cable) =>
          `<path id="${cable.id}" class="v3-cable" d="${cable.d}" stroke="${cable.color}"/><path class="v3-cable--hl" d="${cable.d}"/>`,
      )
      .join("");

    const shouldAnimate = animate && state.motion;

    if (shouldAnimate) {
      cables.forEach((cable, index) => {
        const path = svg.querySelector(`#${cable.id}`);
        if (!path) return;
        const length = path.getTotalLength();
        path.style.strokeDasharray = String(length);
        path.style.strokeDashoffset = String(length);
        path.getBoundingClientRect();
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            path.style.transitionDelay = `${index * 140}ms`;
            path.style.strokeDashoffset = "0";
          });
        });
      });
      setTimeout(() => {
        if (svg.isConnected) svg.classList.add("is-drawn");
      }, 700);
    } else {
      svg.classList.add("is-drawn");
    }

    if (state.motion) {
      svg.insertAdjacentHTML(
        "beforeend",
        cables
          .map(
            (cable) =>
              `<circle class="v3-signal ${cable.signal}" r="3.8"><animateMotion dur="${cable.dur}" begin="${cable.begin}" repeatCount="indefinite"><mpath href="#${cable.id}"/></animateMotion></circle>`,
          )
          .join(""),
      );
    }
  }

  /* ------------------------------------------------------------------------
     Event wiring
     ------------------------------------------------------------------------ */

  document.addEventListener("click", (event) => {
    const el = event.target && event.target.closest ? event.target.closest("[data-action]") : null;
    if (!el) return;

    switch (el.dataset.action) {
      case "set-variant":
        setVariant(Number(el.dataset.value));
        break;
      case "prev-variant":
        stepVariant(-1);
        break;
      case "next-variant":
        stepVariant(1);
        break;
      case "toggle-theme":
        toggleTheme(el);
        break;
      case "toggle-motion":
        toggleMotion();
        break;
      case "set-param-step":
        setParamStep(el);
        break;
      case "brand-home":
        showToast("You're already in the Library.");
        break;
      case "open-import":
        openImportDialog(el);
        break;
      case "open-project":
        handleOpenProject(el.dataset.id);
        break;
      case "rename-project":
        openRenameDialog(el.dataset.id, el);
        break;
      case "delete-project":
        openDeleteDialog(el.dataset.id, el);
        break;
      case "close-dialog":
        closeDialog();
        break;
      case "retry-load": {
        state.previewState = "ready";
        renderScene();
        requestAnimationFrame(() => {
          const target =
            $(".scene [data-action='open-project']") ||
            $(".scene [data-search-input]") ||
            $(".scene [data-action='open-import']");
          if (target) target.focus({ preventScroll: true });
        });
        break;
      }
      case "clear-search":
        clearSearch(true);
        break;
      case "preview-import":
        previewImport();
        break;
      case "confirm-import":
        confirmImport();
        break;
      case "confirm-rename":
        confirmRename();
        break;
      case "confirm-delete":
        confirmDelete();
        break;
      default:
        break;
    }
  });

  document.addEventListener("input", (event) => {
    const target = event.target;
    if (!target || !target.matches) return;

    if (target.matches("[data-search-input]")) {
      state.queries[state.active] = target.value;
      refreshAreas();
      return;
    }

    if (target.matches("[data-param-range]")) {
      const id = target.dataset.paramRange;
      const def = PARAM_DEFS[state.active].find((item) => item.id === id);
      if (!def) return;
      const value = Number(target.value);
      state.params[state.active][id] = value;
      const scene = $(".scene");
      if (scene) scene.style.setProperty(`--p-${id}`, String(value));
      const output = target.closest(".pdock__param")?.querySelector("output");
      if (output) output.textContent = `${Math.round(value * 100)}%`;
      if (state.active === 3 && id === "sag") drawCables({ animate: false });
      return;
    }

    if (target.matches("[data-rename-input]") && state.dialog && state.dialog.type === "rename") {
      state.dialog.value = target.value;
      if (state.dialog.touched) {
        const error = validateTitle(target.value);
        showRenameError(error);
      }
      return;
    }

    if (target.matches("[data-import-name]") && state.dialog && state.dialog.type === "import") {
      state.dialog.draft.name = target.value;
      state.dialog.draft.touchedName = true;
      updateImportCommitUI();
    }
  });

  document.addEventListener("focusout", (event) => {
    const target = event.target;
    if (!target || !target.matches) return;

    if (target.matches("[data-rename-input]") && state.dialog && state.dialog.type === "rename") {
      state.dialog.touched = true;
      state.dialog.value = target.value;
      showRenameError(validateTitle(target.value));
      return;
    }

    if (target.matches("[data-import-name]") && state.dialog && state.dialog.type === "import") {
      state.dialog.draft.touchedName = true;
      updateImportCommitUI();
    }
  });

  document.addEventListener("change", (event) => {
    const target = event.target;
    if (!target || !target.matches) return;

    if (target.matches("#pdock-state")) {
      destroyDialog();
      modalTrigger = null;
      state.previewState = target.value;
      state.queries[state.active] = "";
      renderScene();
      return;
    }

    if (!state.dialog) return;

    if (state.dialog.type === "import") {
      const draft = state.dialog.draft;

      if (target.matches("[data-import-audio]")) {
        const file = target.files && target.files[0];
        if (!file) return;
        const error = validateAudioFile(file);
        if (error) {
          draft.audio = null;
          draft.error = error;
          resetImportPreview(draft);
          renderDialog("[data-import-audio]");
          return;
        }
        draft.audio = { name: file.name, size: file.size };
        draft.error = null;
        if (!draft.name.trim()) {
          const guessed = baseName(file.name);
          if (guessed) draft.name = guessed.slice(0, TITLE_MAX);
        }
        renderDialog("[data-import-tab]");
        return;
      }

      if (target.matches("[data-import-tab]")) {
        const file = target.files && target.files[0];
        if (!file) return;
        const error = validateTabFile(file);
        resetImportPreview(draft);
        if (error) {
          draft.tab = null;
          draft.error = error;
          renderDialog("[data-import-tab]");
          return;
        }
        const lower = file.name.toLowerCase();
        const isGp = isGpFilename(lower);
        draft.tab = {
          name: file.name,
          size: file.size,
          isGp,
          format: tabFormatFromName(lower),
          legacy: isLegacyGpFilename(lower),
        };
        draft.error = null;
        const focusTarget = canPreviewImport(draft)
          ? "[data-import-preview]"
          : isGp
            ? "[data-import-tab]"
            : "[data-import-tuning]";
        renderDialog(focusTarget);
        return;
      }

      if (target.matches("[data-import-tuning]")) {
        draft.tuning = target.value;
        resetImportPreview(draft);
        draft.error = null;
        renderDialog("[data-import-tuning]");
        return;
      }

      if (target.matches("[data-import-encoding]")) {
        draft.encoding = target.value;
        resetImportPreview(draft);
        draft.error = null;
        renderDialog("[data-import-encoding]");
        return;
      }

      if (target.matches("[data-import-confirm]")) {
        draft.confirmed = target.checked;
        updateImportCommitUI();
        return;
      }

      if (target.matches("[data-import-exclude]")) {
        const index = Number(target.dataset.importExclude);
        if (Number.isNaN(index)) return;
        if (target.checked) draft.excluded.add(index);
        else draft.excluded.delete(index);
        const row = target.closest("tr");
        if (row) row.classList.toggle("is-excluded", target.checked);
      }
      return;
    }
  });

  document.addEventListener("keydown", (event) => {
    const modalRoot = $("[data-modal-root]");

    if (modalRoot) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDialog();
        return;
      }
      if (event.key === "Tab") {
        const focusables = $$(
          "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex='-1'])",
          modalRoot,
        ).filter((element) => element.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || active === modalRoot.querySelector(".modal"))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
      return;
    }

    const target = event.target;
    if (
      target &&
      target.closest &&
      target.closest("input, textarea, select, [contenteditable='true']")
    ) {
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    if (event.key >= "1" && event.key <= "5") {
      event.preventDefault();
      setVariant(Number(event.key));
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      stepVariant(-1);
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      stepVariant(1);
      return;
    }
    if (event.key.toLowerCase() === "t") {
      event.preventDefault();
      toggleTheme();
    }
  });

  window.addEventListener(
    "resize",
    debounce(() => {
      if (state.active === 3) drawCables({ animate: false });
    }, 140),
  );

  /* ------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------ */

  function init() {
    document.documentElement.dataset.motion = state.motion ? "on" : "off";
    renderScene();
  }

  init();
})();
