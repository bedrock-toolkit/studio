// Display belongs to Studio. A brick supplies a typed artifact, never executable UI.
import { namespace } from "./engine.js";
import { createProposalSummary } from "./agent-coding-ui.js";

const key = (artifact) => artifact.provenance?.["@id"] || artifact.id;
const term = (artifact) =>
  artifact.type?.startsWith(namespace) ? artifact.type.slice(namespace.length) : "";
const timed = (t) => Number.isFinite(t) && t >= 0;
const clockText = (t) => {
  const tenths = Math.round(t * 10);
  return Math.floor(tenths / 600) + ":" + ((tenths % 600) / 10).toFixed(1).padStart(4, "0");
};
const titles = {
  InterviewVideo: "Recording",
  AudioRecording: "Recording",
  InterviewTranscript: "Transcript",
  SpeakerTurns: "Speaker turns",
  SpeakerAttributions: "Speaker labels",
  PitchTrack: "Voice pitch",
  VideoFrames: "Still frames",
  PoseTrack: "Body landmarks",
  AudioSamples: "Sound samples",
  CodedPassages: "Coded passages",
  CodeSuggestions: "Suggested codes",
  QuestionNotes: "Question notes",
  QuoteCollection: "Kept quotes",
  CsvFile: "CSV file",
  JsonLdFile: "JSON-LD file",
};
function make(tag, className = "", text = "") {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}
function button(label, click, className = "rv-button") {
  const b = make("button", className, label);
  b.type = "button";
  b.addEventListener("click", click);
  return b;
}
function svg(tag, attrs) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}
function hint(text) {
  return make("p", "rv-hint", text);
}
function localUrl(url, image = false) {
  if (typeof url !== "string" || !url) return "";
  try {
    const parsed = new URL(url, location.href);
    if (image && /^data:image\/(png|jpeg|webp);base64,/i.test(url)) return url;
    return parsed.origin === location.origin && ["http:", "https:", "blob:"].includes(parsed.protocol)
      ? parsed.href
      : "";
  } catch {
    return "";
  }
}

class StudioArtifactView extends HTMLElement {
  connectedCallback() {
    this.reopen?.();
  }
  disconnectedCallback() {
    this.querySelectorAll("audio,video").forEach((media) => media.pause());
    this.release?.();
  }
}
if (!customElements.get("studio-artifact-view"))
  customElements.define("studio-artifact-view", StudioArtifactView);

// Only an unambiguous chain of prov:wasDerivedFrom links may join two results on a clock.
// Source slots and filenames can be reused after a recording is replaced.
export function groupForReview(artifacts) {
  const byKey = new Map(),
    groups = new Map();
  for (const artifact of artifacts) {
    const id = key(artifact);
    if (id) byKey.set(id, byKey.has(id) ? null : artifact);
  }
  for (const artifact of artifacts) {
    const seen = new Set();
    let root = artifact;
    while (root) {
      if (seen.has(root)) {
        root = null;
        break;
      }
      seen.add(root);
      const parent = root.provenance?.["prov:wasDerivedFrom"];
      if (!parent) break;
      root = byKey.get(parent["@id"]);
    }
    const source = root || artifact;
    if (!groups.has(source)) groups.set(source, { source, artifacts: [] });
    groups.get(source).artifacts.push(artifact);
  }
  return [...groups.values()];
}

function createClock(duration) {
  const listeners = new Set();
  return {
    duration,
    time: 0,
    player: null,
    pending: null,
    watch(fn) {
      listeners.add(fn);
      fn(this.time);
    },
    update(t) {
      if (!timed(t)) return;
      this.time = t;
      for (const notify of listeners) notify(t);
    },
    seek(t) {
      if (!timed(t) || !this.player) return;
      const at = Math.min(t, this.duration);
      if (this.player.readyState < 1) this.pending = at;
      else this.player.currentTime = at;
      this.update(at);
    },
  };
}

function recording(host, a, { clock }) {
  const v = a.value,
    isVideo = term(a) === "InterviewVideo",
    src = localUrl(v.url);
  const blob = v.blob instanceof Blob && v.blob.size ? v.blob : null;
  if (!src && !blob) {
    host.append(hint("The recording is unavailable. Open the source file to listen again."));
    return;
  }
  const media = make(isVideo ? "video" : "audio", "rv-player");
  media.controls = true;
  media.playsInline = true;
  media.preload = "metadata";
  media.setAttribute("aria-label", a.label || "Interview recording");
  if (isVideo && localUrl(v.poster, true)) media.poster = localUrl(v.poster, true);
  if (localUrl(v.captions)) {
    const track = make("track");
    track.kind = "captions";
    track.label = "English";
    track.srclang = "en";
    track.src = localUrl(v.captions);
    media.append(track);
  }
  if (clock) {
    clock.player = media;
    for (const name of ["timeupdate", "seeked", "seeking"])
      media.addEventListener(name, () => clock.update(media.currentTime));
    media.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(media.duration)) clock.duration = media.duration;
      if (clock.pending !== null) {
        clock.seek(clock.pending);
        clock.pending = null;
      }
    });
  }
  const problem = hint("");
  problem.setAttribute("role", "status");
  problem.hidden = true;
  media.addEventListener("error", () => {
    problem.hidden = false;
    problem.textContent = "This browser couldn’t play the recording. You can still read its results.";
  });
  if (blob) {
    // The sample is already loaded locally. A blob URL also supports accurate seeking on
    // static hosts without byte-range responses. The viewer owns only the URL it creates.
    let objectURL = "";
    host.reopen = () => {
      if (!objectURL) {
        objectURL = URL.createObjectURL(blob);
        media.src = objectURL;
      }
    };
    host.release = () => {
      if (!objectURL) return;
      media.removeAttribute("src");
      media.load();
      URL.revokeObjectURL(objectURL);
      objectURL = "";
    };
  } else media.src = src;
  host.append(media, problem);
}

function textRows(host, a, { clock, onKeepQuote, onOpenSource }, rows, empty) {
  if (!rows.length) {
    host.append(hint(empty));
    return;
  }
  if (!rows.some((r) => timed(r.start))) host.append(hint("This text has no timestamps."));
  const list = make("ol", "rv-rows");
  const controls = make("div", "rv-pages");
  const pageSize = 25;
  let page = 0,
    visible = [],
    follow = true;
  const followButton = button("Follow playback", () => {
    follow = true;
    followButton.hidden = true;
    sync(clock.time);
  });
  followButton.hidden = true;
  function browse(p) {
    follow = false;
    followButton.hidden = !clock;
    show(p);
  }
  const previous = button("Previous", () => browse(page - 1));
  const next = button("Next", () => browse(page + 1));
  const count = make("span");
  count.setAttribute("aria-live", "polite");
  function mark(t) {
    for (const [row, item] of visible) {
      const active = timed(item.start) && timed(item.end) && t >= item.start && t < item.end;
      if (active) row.setAttribute("aria-current", "time");
      else row.removeAttribute("aria-current");
    }
  }
  function show(p) {
    page = p;
    const first = page * pageSize;
    visible = [];
    list.replaceChildren();
    list.start = first + 1;
    rows.slice(first, first + pageSize).forEach((item, index) => {
      const row = make("li", "rv-row");
      const canSeek = (clock || onOpenSource) && timed(item.start);
      const line = canSeek
        ? button("", () => (clock ? clock.seek(item.start) : onOpenSource(a, item.start)), "rv-turn")
        : make("div", "rv-turn");
      const info = [timed(item.start) && clockText(item.start), item.speaker]
        .filter(Boolean)
        .join(" · ");
      if (info) line.append(make("small", "", info));
      line.append(make("span", "", item.text));
      if (item.note) line.append(make("em", "rv-note", item.note));
      row.append(line);
      if (onKeepQuote && term(a) === "SpeakerTurns") {
        row.append(button("Keep quote", () => onKeepQuote(a, first + index), "rv-row-action"));
      }
      list.append(row);
      visible.push([row, item]);
    });
    if (clock) mark(clock.time);
    count.textContent = first + 1 + "–" + Math.min(rows.length, first + pageSize) + " of " + rows.length;
    previous.disabled = page === 0;
    next.disabled = first + pageSize >= rows.length;
  }
  host.append(list);
  if (rows.length > pageSize) {
    controls.append(previous, count, next, followButton);
    host.append(controls);
  }
  show(0);
  const timedRows =
    clock && rows.length > pageSize
      ? rows
          .map((item, index) => ({ ...item, index }))
          .filter((item) => timed(item.start) && timed(item.end))
          .sort((a, b) => a.start - b.start)
      : [];
  function sync(t) {
    if (follow && timedRows.length && !list.contains(document.activeElement)) {
      let left = 0,
        right = timedRows.length;
      while (left < right) {
        const mid = Math.floor((left + right) / 2);
        if (timedRows[mid].start <= t) left = mid + 1;
        else right = mid;
      }
      const active = timedRows[left - 1];
      if (active && t < active.end && Math.floor(active.index / pageSize) !== page)
        show(Math.floor(active.index / pageSize));
    }
    mark(t);
  }
  clock?.watch(sync);
}

function speakerLabels(host, artifact, options) {
  const { sourceId, attributions } = artifact.value;
  const parentId = artifact.provenance?.["prov:wasDerivedFrom"]?.["@id"];
  const source = options.artifacts?.find((a) => key(a) === sourceId && term(a) === "SpeakerTurns");
  const rows = attributions.map((row) => {
    const linked = sourceId === parentId && row.target?.source === sourceId;
    const turn = linked ? source?.value.turns[row.turnIndex] : null;
    return {
      start: linked ? row.start : null,
      end: linked ? row.end : null,
      speaker: row.speaker,
      text: "Turn " + (row.turnIndex + 1) + (turn ? " · " + turn.text : ""),
    };
  });
  textRows(host, artifact, options, rows, "No speaker labels were assigned.");
}

function transcript(host, a, opts) {
  const v = a.value;
  if (v.segments?.length) {
    textRows(host, a, opts, v.segments, "No segments.");
    return;
  }
  const text = v.text?.trim();
  if (text) host.append(hint("This text has no timestamps."), make("p", "rv-prose", text));
  else host.append(hint("No words were recognised. Listen to the recording to check for speech."));
}

function pitch(host, a, { clock, pitchRange }) {
  const { points } = a.value;
  let min = Infinity,
    max = 0,
    end = 0;
  for (const p of points) {
    end = Math.max(end, p.time);
    if (p.hz > 0) {
      min = Math.min(min, p.hz);
      max = Math.max(max, p.hz);
    }
  }
  if (!max) {
    host.append(hint("No pitch was detected. Listen for a section with a single voice."));
    return;
  }
  end = Math.max(0.01, pitchRange?.end || clock?.duration || 0, end);
  const low = pitchRange ? 0 : Math.floor(min / 50) * 50;
  const high = Math.max(low + 50, pitchRange?.top || Math.ceil(max / 50) * 50);
  let d = "",
    pen = false,
    prevX = -1;
  for (const p of points) {
    if (!(p.hz > 0)) {
      pen = false;
      continue;
    }
    const x = Math.round((1000 * p.time) / end),
      y = (95 - (90 * (p.hz - low)) / (high - low)).toFixed(1);
    if (pen && prevX === x) continue;
    // A round zero-length line makes even a lone voiced sample visible.
    d += (pen ? "L" : "M") + x + " " + y + (pen ? "" : "l0 0");
    pen = true;
    prevX = x;
  }
  const plot = make("div", "rv-plot"),
    axis = make("div", "rv-axis"),
    graph = make("div", "rv-graph");
  axis.append(make("span", "", high + " Hz"), make("span", "", low + " Hz"));
  const chart = svg("svg", {
    class: "plot rv-chart",
    viewBox: "0 0 1000 100",
    preserveAspectRatio: "none",
    role: "img",
    "aria-label": "Voice pitch from " + Math.round(min) + " to " + Math.round(max) + " hertz",
  });
  chart.append(
    svg("path", { class: "rv-gridline", d: "M0 5H1000 M0 50H1000 M0 95H1000" }),
    svg("path", { class: "rv-curve", d }),
  );
  graph.append(chart);
  plot.append(axis, graph);
  const ruler = make("div", "rv-ruler");
  ruler.append(
    make("span", "", "0 s"),
    make("span", "", (end / 2).toFixed(1) + " s"),
    make("span", "", end.toFixed(1) + " s"),
  );
  const readout = make("output", "rv-readout");
  readout.setAttribute("aria-live", "off");
  // Select a real analysis frame, including unvoiced frames. A gap stays a gap.
  const scrub = make("input", "rv-scrub");
  scrub.type = "range";
  scrub.min = "0";
  scrub.max = end;
  scrub.step = "any";
  scrub.value = "0";
  scrub.setAttribute(
    "aria-label",
    clock ? "Seek in the recording using voice pitch" : "Inspect a pitch measurement",
  );
  const cursor = svg("line", { class: "rv-cursor", x1: 0, x2: 0, y1: 0, y2: 100 });
  chart.append(cursor);
  graph.append(scrub);
  const update = (t) => {
    const x = (t * 1000) / end;
    cursor.setAttribute("x1", x);
    cursor.setAttribute("x2", x);
    scrub.value = t;
    let left = 0,
      right = points.length - 1;
    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      if (points[mid].time < t) left = mid + 1;
      else right = mid;
    }
    const before = points[Math.max(0, left - 1)],
      after = points[left];
    const nearest = Math.abs(before.time - t) < Math.abs(after.time - t) ? before : after;
    const label =
      clockText(t) +
      " · " +
      (t >= points[0].time && t <= points.at(-1).time && nearest.hz > 0
        ? nearest.hz.toFixed(1) + " Hz"
        : "No estimate");
    scrub.setAttribute("aria-valuetext", label);
    readout.textContent = label;
  };
  const seek = (t) => (clock ? clock.seek(t) : update(t));
  scrub.addEventListener("input", () => seek(Number(scrub.value)));
  scrub.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const step = a.value.stepSeconds || 0.02;
    seek(
      Math.max(
        0,
        Math.min(
          end,
          Number(scrub.value) + (["ArrowLeft", "ArrowDown"].includes(event.key) ? -step : step),
        ),
      ),
    );
  });
  if (clock) clock.watch(update);
  else update(0);
  host.append(plot, ruler, readout, hint("Gaps mark moments without a pitch estimate."));
}

function frames(host, a, { clock, onOpenSource }) {
  const grid = make("div", "rv-frames");
  for (const frame of a.value.frames) {
    const url = localUrl(frame.url, true);
    if (!url) continue;
    const tile =
      clock || onOpenSource
        ? button("", () => (clock ? clock.seek(frame.time) : onOpenSource(a, frame.time)), "rv-frame")
        : make("figure", "rv-frame");
    const img = make("img");
    img.loading = "lazy";
    img.alt = "Still frame at " + clockText(frame.time);
    img.src = url;
    tile.append(img, make(clock || onOpenSource ? "span" : "figcaption", "", clockText(frame.time)));
    grid.append(tile);
  }
  host.append(grid.children.length ? grid : hint("No still pictures were returned. Try another video."));
}

function pose(host, a, { clock }) {
  const frames = a.value.frames.filter((frame) => frame.landmarks.length);
  host.append(hint(a.value.summary || frames.length + " frames with estimated landmarks."));
  if (!frames.length) return;
  const chart = svg("svg", {
    class: "plot rv-pose",
    viewBox: "0 0 320 180",
    role: "img",
    "aria-label": "Estimated body landmarks at the selected time",
  });
  const pick = make("select"),
    label = make("label", "rv-picker", "View a frame ");
  for (const [i, f] of frames.entries()) {
    const op = make("option", "", clockText(f.time));
    op.value = i;
    pick.append(op);
  }
  function draw() {
    const frame = frames[Number(pick.value)];
    const set = Array.isArray(frame.landmarks[0]) ? frame.landmarks[0] : frame.landmarks;
    const good = (p) =>
      p && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.visibility == null || p.visibility > 0.45);
    chart.replaceChildren();
    for (const [i, j] of [
      [11, 12],
      [11, 13],
      [13, 15],
      [12, 14],
      [14, 16],
      [11, 23],
      [12, 24],
      [23, 24],
      [23, 25],
      [25, 27],
      [24, 26],
      [26, 28],
    ]) {
      const l = set[i],
        r = set[j];
      if (good(l) && good(r))
        chart.append(svg("line", { x1: l.x * 320, y1: l.y * 180, x2: r.x * 320, y2: r.y * 180 }));
    }
    for (const p of set)
      if (good(p)) chart.append(svg("circle", { cx: p.x * 320, cy: p.y * 180, r: 2.5 }));
  }
  pick.addEventListener("change", () => {
    draw();
    clock?.seek(frames[Number(pick.value)].time);
  });
  draw();
  label.append(pick);
  host.append(label, chart);
}

function samples(host, a) {
  const { samples, sampleRate } = a.value;
  host.append(
    hint((samples.length / sampleRate).toFixed(1) + " seconds of mono sound · " + sampleRate + " Hz"),
  );
  const listen = button("Listen to sound", async () => {
    listen.disabled = true;
    let context;
    try {
      context = new AudioContext();
    } catch {
      listen.textContent = "Playback unavailable";
      return;
    }
    const release = () => {
      if (context.state !== "closed") context.close().catch(() => {});
    };
    host.release = release;
    try {
      await context.resume();
      if (!host.isConnected || context.state === "closed") return;
      const buffer = context.createBuffer(1, samples.length, sampleRate);
      buffer.copyToChannel(samples, 0);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      const stop = button("Stop sound", () => source.stop());
      source.onended = () => {
        release();
        stop.replaceWith(listen);
        listen.disabled = false;
      };
      source.start();
      listen.replaceWith(stop);
    } catch {
      release();
      listen.textContent = "Playback unavailable";
    }
  });
  host.append(listen);
}

async function coded(host, a, opts) {
  try {
    const { codingRows } = await import("./skills/code-passages/skill.js");
    const parent = a.provenance?.["prov:wasDerivedFrom"]?.["@id"];
    const rows = codingRows(a.value).map((r) => {
      // The positions select characters. Only the source turn has recording times.
      const linked = r.sourceId === parent;
      return {
        start: linked ? r.turnStart : null,
        end: linked ? r.turnEnd : null,
        speaker: r.speaker,
        text: r.exact,
        note: [r.label, r.memo].filter(Boolean).join(" · "),
      };
    });
    textRows(host, a, opts, rows, "No passages have been coded yet.");
  } catch {
    host.append(hint("The passage viewer couldn’t open these annotations."));
  }
}

function fileResult(host, a) {
  const { filename, text, mediaType } = a.value;
  host.append(
    hint(filename),
    button("Download " + filename, () => {
      const url = URL.createObjectURL(new Blob([text], { type: mediaType }));
      const link = make("a");
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }),
  );
}

function interviewReview(host, a, options) {
  const available = options.artifacts || [];
  const group = groupForReview(available).find((g) => key(g.source) === a.value.sourceId);
  const indexed = new Set(a.value.layers.map((layer) => layer.id));
  if (group) {
    // Resolve lineage before filtering: intermediate processing artifacts may be omitted from the index.
    const layers = group.artifacts.filter(
      (item) => indexed.has(key(item)) && !["InterviewReview", "SupportingFile"].includes(term(item)),
    );
    host.append(buildReview([{ source: group.source, artifacts: layers }], options));
    const present = new Set(layers.map(key));
    const missing = a.value.layers.filter((layer) => !present.has(layer.id));
    if (missing.length)
      host.append(hint("This study is missing " + missing.map((layer) => layer.label).join(", ") + "."));
    return;
  }
  host.append(hint("The source for this saved review is unavailable."));
  const list = make("ul", "rv-index");
  for (const layer of a.value.layers) list.append(make("li", "", layer.label));
  host.append(list);
}

function previewValue(value, depth = 0) {
  if (value === null || typeof value !== "object") return String(value ?? "").slice(0, 1000);
  if (value instanceof Blob) return value.size + " bytes · " + (value.type || "File");
  if (ArrayBuffer.isView(value)) return value.constructor.name + " (" + value.length + " values)";
  if (Array.isArray(value))
    return (
      "[" +
      value
        .slice(0, 3)
        .map((v) => (depth < 1 ? previewValue(v, depth + 1) : "…"))
        .join(", ") +
      (value.length > 3 ? ", …" : "") +
      "]"
    );
  return Object.keys(value)
    .slice(0, 12)
    .map((k) => k + ": " + (depth > 1 ? "…" : previewValue(value[k], depth + 1)))
    .join("\n");
}

const renderers = new Map(
  Object.entries({
    InterviewVideo: recording,
    AudioRecording: recording,
    InterviewTranscript: transcript,
    SpeakerTurns: (h, a, o) => textRows(h, a, o, a.value.turns, "No speaker turns were found."),
    QuestionNotes: (h, a, o) =>
      textRows(
        h,
        a,
        o,
        a.value.questions,
        "No questions matched these rules. Read the turns to check for other questions.",
      ),
    QuoteCollection: (h, a, o) =>
      textRows(h, a, o, a.value.quotes, "Keep a passage from the speaker turns."),
    PitchTrack: pitch,
    VideoFrames: frames,
    PoseTrack: pose,
    AudioSamples: samples,
    SpeakerAttributions: speakerLabels,
    InterviewReview: interviewReview,
    CodedPassages: coded,
    CodeSuggestions: (host, a) => host.append(createProposalSummary(a)),
    CsvFile: fileResult,
    JsonLdFile: fileResult,
  }),
);

export function renderArtifact(artifact, { hideHeading = false, ...options } = {}) {
  const type = term(artifact);
  const host = make("studio-artifact-view", "rv-card");
  host.dataset.type = type || "other";
  const bar = make("div", "rv-bar");
  if (!hideHeading) {
    bar.append(make("h3", "", options.title || titles[type] || artifact.label || "Result"));
  }
  const detail = artifact.value?.engine;
  if (typeof detail === "string") bar.append(make("span", "", detail));
  if (options.clock && ["InterviewVideo", "AudioRecording"].includes(type)) {
    const now = make("span");
    options.clock.watch((t) => (now.textContent = clockText(t)));
    bar.append(now);
  }
  if (bar.childElementCount) host.append(bar);
  const render = renderers.get(type);
  if (render && artifact.value) render(host, artifact, options);
  else {
    host.append(
      hint("Studio has no viewer for this kind of result."),
      make("code", "rv-type", artifact.type || "Unspecified type"),
    );
    const preview = artifact.value;
    if (preview != null) host.append(make("pre", "rv-prose", previewValue(preview).slice(0, 4000)));
  }
  return host;
}

function observationPanel(source, clock, { observations = [], onObserve }) {
  const section = make("section", "rv-card rv-observations");
  const bar = make("div", "rv-bar");
  bar.append(make("h3", "", "Your notes"));
  section.append(bar);
  const list = make("ul", "rv-saved");
  const show = (observation) => {
    const item = make("li");
    if (timed(observation.start))
      item.append(
        clock
          ? button(clockText(observation.start), () => clock.seek(observation.start))
          : make("span", "", clockText(observation.start)),
      );
    item.append(make("span", "", observation.text));
    list.append(item);
  };
  const sourceId = key(source);
  observations.filter((o) => o.sourceId === sourceId).forEach(show);
  if (onObserve && sourceId) {
    const form = make("form", "rv-form"),
      label = make("label", "", "What did you notice?");
    const input = make("textarea");
    input.rows = 2;
    input.required = true;
    label.append(input);
    let at = null;
    const save = make("button", "rv-button");
    save.type = "submit";
    const feedback = make("p", "");
    feedback.setAttribute("role", "status");
    function refresh() {
      save.textContent = clock ? "Keep note at " + clockText(at ?? clock.time) : "Keep note";
    }
    clock?.watch(refresh);
    refresh();
    input.addEventListener("input", () => {
      at = input.value.trim() ? (at ?? clock?.time ?? null) : null;
      feedback.textContent = "";
      refresh();
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      const text = input.value.trim();
      if (!text) {
        feedback.textContent = "Write a note first.";
        input.focus();
        return;
      }
      const note = { sourceId, start: at ?? clock?.time ?? null, text };
      save.disabled = true;
      try {
        const kept = await onObserve(note);
        show(kept?.sourceId === sourceId && typeof kept.text === "string" ? kept : note);
        input.value = "";
        at = null;
        refresh();
        feedback.textContent = "Note kept.";
      } catch {
        feedback.textContent = "Your note couldn’t be kept. Your words are still here to try again.";
      } finally {
        save.disabled = false;
      }
    });
    form.append(label, save, feedback);
    section.append(form);
  }
  section.append(list);
  return section;
}

// A coding sheet has one fixed transcript revision. Only follow its PROV ancestry;
// a matching name, slot, study or timestamp cannot place another item on this clock.
export function createEvidenceLayers(input, { artifacts = [], titleFor } = {}) {
  const available = [...artifacts];
  if (!available.some((a) => key(a) === key(input))) available.push(input);
  const matches = available.filter((a) => key(a) === key(input));
  const group =
    matches.length === 1
      ? groupForReview(available).find((g) => g.artifacts.includes(matches[0]))
      : null;
  const roots = ["InterviewVideo", "AudioRecording", "InterviewTranscript", "SpeakerTurns"];
  const relevant = new Set([
    "InterviewVideo",
    "AudioRecording",
    "PitchTrack",
    "VideoFrames",
    "PoseTrack",
    "CodedPassages",
    "SpeakerAttributions",
    "QuestionNotes",
    "QuoteCollection",
  ]);
  const layers =
    group && roots.includes(term(group.source))
      ? group.artifacts.filter((a) => a !== input && relevant.has(term(a)))
      : [];
  const recording = layers.find(
    (a) => a === group.source && ["AudioRecording", "InterviewVideo"].includes(term(a)),
  );
  const clock =
    recording && timed(recording.value.duration) && recording.value.duration > 0
      ? createClock(recording.value.duration)
      : null;
  if (!layers.length) return { element: null, timed: false, seek() {} };
  const panel = make("aside", "rv-evidence");
  panel.setAttribute("aria-label", "Related evidence");
  const picker = make("fieldset", "rv-layers");
  picker.append(make("legend", "", "Show beside the transcript"));
  const grid = make("div", "rv-evidence-stack");
  const groups = new Map();
  for (const layer of layers) {
    const base = (layer === recording ? "Recording" : titleFor?.(layer)) || titles[term(layer)];
    groups.set(base, (groups.get(base) || 0) + 1);
  }
  const numbers = new Map();
  const updates = [];
  const empty = hint("Choose what you want to see beside the transcript.");
  function showEmpty() {
    empty.hidden = updates.some((toggle) => toggle.checked);
  }
  for (const layer of layers) {
    const base = (layer === recording ? "Recording" : titleFor?.(layer)) || titles[term(layer)];
    const number = (numbers.get(base) || 0) + 1;
    numbers.set(base, number);
    const title = groups.get(base) > 1 ? base + " " + number : base;
    const view = renderArtifact(layer, { clock, title, artifacts: available });
    const label = make("label"),
      toggle = make("input");
    toggle.type = "checkbox";
    toggle.checked = layer === recording || (!recording && !updates.length);
    view.hidden = !toggle.checked;
    // Keep the master player mounted so a hidden recording can still follow explicit seeks.
    toggle.addEventListener("change", () => {
      view.hidden = !toggle.checked;
      if (view.hidden) view.querySelectorAll("audio,video").forEach((player) => player.pause());
      showEmpty();
    });
    updates.push(toggle);
    label.append(toggle, document.createTextNode(title));
    picker.append(label);
    grid.append(view);
  }
  panel.append(picker, grid, empty);
  showEmpty();
  return {
    element: panel,
    timed: !!clock,
    seek(time) {
      if (timed(time)) clock?.seek(time);
    },
  };
}

// On a narrow screen the evidence follows the form. Keep a direct, keyboard-accessible
// route in either direction without rebuilding controls or losing text selection.
export function attachEvidence(sheet, form, evidence, returnLabel) {
  function goTo(section) {
    const focus = section.querySelector("select, input, textarea, button:not(.coding-mobile-jump)");
    focus?.focus({ preventScroll: true });
    section.scrollIntoView({ block: "start" });
  }
  form.prepend(button("Go to supporting material", () => goTo(evidence), "link-button coding-mobile-jump"));
  evidence.prepend(button(returnLabel, () => goTo(form), "link-button coding-mobile-jump"));
  sheet.classList.add("with-evidence");
  sheet.append(form, evidence);
}

export function renderReview(artifacts, options = {}) {
  const available = [...artifacts];
  // Resolve ancestry using all artifacts before selecting the requested display panels.
  const groups = groupForReview(available).filter(
    (g) => !["SupportingFile", "InterviewReview"].includes(term(g.source)),
  );
  return buildReview(groups, { ...options, artifacts: available });
}

function buildReview(groups, options) {
  const host = make("section", "rv-review");
  if (!groups.length) {
    host.append(hint("Choose a recording or transcript to start a review."));
    return host;
  }
  const body = make("div");
  function draw(group) {
    const { source } = group,
      type = term(source);
    const order = Array.isArray(options.panels) ? [...new Set(options.panels)] : null;
    const all = [
      source,
      ...group.artifacts.filter(
        (a) => a !== source && !["SupportingFile", "InterviewReview"].includes(term(a)),
      ),
    ];
    const sorted = order
      ? [
          ...new Set(
            order.flatMap((panel) =>
              all.filter(
                (a) =>
                  term(a) === panel ||
                  (panel === "InterviewRecording" &&
                    ["InterviewVideo", "AudioRecording"].includes(term(a))),
              ),
            ),
          ),
        ]
      : all;
    const media =
      sorted.includes(source) &&
      ["AudioRecording", "InterviewVideo"].includes(type) &&
      (source.value?.blob instanceof Blob || localUrl(source.value?.url));
    const clock =
      media && timed(source.value.duration) && source.value.duration > 0
        ? createClock(source.value.duration)
        : null;
    const tools = make("fieldset", "rv-layers"),
      legend = make("legend", "", "Show in this review");
    tools.append(legend);
    const grid = make("div", "rv-layout");
    const intro = make("div", "rv-heading");
    intro.append(make("h3", "", source.label || titles[type] || "Source"));
    const emptySelection = hint("Choose an item above to show it here.");
    function showSelection() {
      emptySelection.hidden = !!grid.querySelector(":scope > :not([hidden])");
    }
    let seenWords = false;
    for (const a of sorted) {
      const name =
        (a === source ? titles[term(a)] : options.titleFor?.(a)) ||
        titles[term(a)] ||
        a.label ||
        "Result";
      const layer = renderArtifact(a, { ...options, clock, title: name, onOpenSource: undefined });
      if (a !== source) {
        const label = make("label");
        const toggle = make("input");
        toggle.type = "checkbox";
        const isWords = ["SpeakerTurns", "InterviewTranscript"].includes(term(a));
        const firstWordLayer = isWords && !seenWords;
        toggle.checked = !!order || firstWordLayer || ["PitchTrack", "VideoFrames"].includes(term(a));
        if (isWords) seenWords = true;
        layer.hidden = !toggle.checked;
        toggle.addEventListener("change", () => {
          layer.hidden = !toggle.checked;
          showSelection();
          if (!toggle.checked) {
            layer.querySelectorAll("audio,video").forEach((player) => player.pause());
            layer.release?.();
          }
        });
        label.append(toggle, document.createTextNode(name));
        tools.append(label);
      } else if (term(a) === "InterviewTranscript") seenWords = true;
      grid.append(layer);
    }
    body.replaceChildren(intro);
    if (tools.querySelector("label")) {
      const display = make("details", "rv-display");
      const summary = make("summary", "", "View options");
      display.append(summary, tools);
      intro.append(display);
    }
    if (sorted.length) {
      body.append(grid, emptySelection);
      showSelection();
    } else {
      body.append(hint("No material matches this view yet. Edit the view or run a brick to add a result."));
    }
    if (key(source) === options.startAt?.sourceId && timed(options.startAt?.time))
      clock?.seek(options.startAt.time);
    if (
      options.notes !== false &&
      (options.onObserve || options.observations?.some((o) => o.sourceId === key(source)))
    )
      body.append(observationPanel(source, clock, options));
  }
  if (groups.length > 1) {
    const label = make("label", "rv-picker", "Review source ");
    const select = make("select");
    groups.forEach(({ source }, i) => {
      const op = make("option", "", source.label || "Source " + (i + 1));
      op.value = i;
      select.append(op);
    });
    select.addEventListener("change", () => draw(groups[Number(select.value)]));
    label.append(select);
    host.append(label);
  }
  const initial = options.startAt?.sourceId;
  const index = Math.max(
    0,
    groups.findIndex((g) => key(g.source) === initial),
  );
  const select = host.querySelector("select");
  if (select) select.value = String(index);
  host.append(body);
  draw(groups[index]);
  return host;
}
