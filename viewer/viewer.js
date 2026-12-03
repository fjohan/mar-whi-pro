"use strict";

const byId = (id) => document.getElementById(id);
const data = window.talkData;
const timeline = byId("timeline");
const scatter = byId("scatter");
const audio = byId("audio");
const phraseSelect = byId("phrase");
const colors = { ink: "#17243b", muted: "#43536c", grid: "#d8e1ee", speech: "#324a72", jaw: "#007b73", prominence: "#6740ab" };
const format = (value, digits = 3) => value === null ? "—" : value.toFixed(digits);
const clock = (seconds) => {
  const ms = Math.round(seconds * 1000);
  return Math.floor(ms / 60000) + ":" + ((ms % 60000) / 1000).toFixed(3).padStart(6, "0");
};
let active = 0;
let selectedWord = null;
let plot = null;
let animation = null;

function setupCanvas(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  const pixelWidth = Math.round(width * scale);
  const pixelHeight = Math.round(height * scale);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.textBaseline = "middle";
  return { ctx, width, height };
}

function line(ctx, x1, y1, x2, y2, color) {
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function label(ctx, text, x, y, color = colors.muted, align = "left", weight = 450) {
  ctx.fillStyle = color;
  ctx.font = weight + " 13px system-ui, sans-serif";
  ctx.textAlign = align;
  ctx.fillText(text, x, y);
}

function drawTimeline() {
  const phrase = data.phrases[active];
  const { ctx, width } = setupCanvas(timeline);
  const left = 127;
  const right = width - 19;
  const x = (seconds) => left + (seconds - phrase.start) / (phrase.end - phrase.start) * (right - left);
  plot = { left, right };
  const tracks = [
    { name: "Waveform", unit: "PCM counts", top: 24, bottom: 105, min: -data.speech_limit, max: data.speech_limit, color: colors.speech },
    { name: "Word intervals", unit: "", top: 111, bottom: 145, color: colors.ink },
    { name: "Jaw trace", unit: "PCM counts", top: 151, bottom: 262, min: data.jaw_limits[0], max: data.jaw_limits[1], color: colors.jaw },
    { name: "Prominence", unit: "Model score", top: 268, bottom: 379, min: 0, max: data.prominence_limit, color: colors.prominence },
  ];
  const [speech, , jaw, prominence] = tracks;
  const y = (track, value) => track.bottom - (value - track.min) / (track.max - track.min) * (track.bottom - track.top);
  for (const track of tracks) {
    ctx.fillStyle = "#f4f7fb";
    ctx.fillRect(left, track.top, right - left, track.bottom - track.top);
    label(ctx, track.name, 9, track.top + 13, track.color, "left", 650);
    label(ctx, track.unit, 9, track.top + 31);
    if (track.min !== undefined) {
      const precision = track === prominence ? 1 : 0;
      label(ctx, format(track.max, precision), left - 6, track.top + 4, colors.muted, "right");
      label(ctx, format(track.min, 0), left - 6, track.bottom - 4, colors.muted, "right");
      if (track.min < 0 && track.max > 0) line(ctx, left, y(track, 0), right, y(track, 0), "#b0bfd5");
    }
  }

  const tickCount = Math.max(4, Math.floor((right - left) / 110));
  for (let i = 0; i <= tickCount; i++) {
    const t = phrase.start + (phrase.end - phrase.start) * i / tickCount;
    line(ctx, x(t), 24, x(t), 385, colors.grid);
    label(ctx, t.toFixed(2), x(t), 399, colors.muted, i === 0 ? "left" : i === tickCount ? "right" : "center");
  }
  label(ctx, "Recording time (s)", (left + right) / 2, 419, colors.muted, "center");

  const highlight = phrase.words[selectedWord];
  if (highlight && highlight.start !== null) {
    ctx.fillStyle = "#6740ab17";
    ctx.fillRect(x(highlight.start), 24, x(highlight.end) - x(highlight.start), 355);
  }

  ctx.strokeStyle = speech.color;
  ctx.beginPath();
  phrase.speech.forEach(([low, high], i) => {
    const px = x(Math.min(phrase.start + (i + 0.5) * 0.005, phrase.end));
    const top = y(speech, high);
    const bottom = y(speech, low);
    ctx.moveTo(px, top);
    ctx.lineTo(px, Math.max(bottom, top + .45));
  });
  ctx.stroke();
  // Draw only one point per display bin, keeping the jaw scale fixed across phrases.
  ctx.strokeStyle = jaw.color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  phrase.jaw.forEach((value, i) => {
    const px = x(Math.min(phrase.start + (i + 0.5) * 0.005, phrase.end));
    if (i === 0) ctx.moveTo(px, y(jaw, value));
    else ctx.lineTo(px, y(jaw, value));
  });
  ctx.stroke();
  ctx.lineWidth = 1;

  phrase.words.forEach((word, i) => {
    if (word.start === null) return;
    const start = x(word.start);
    const end = x(word.end);
    line(ctx, start, 24, start, 379, "#8d9fbd88");
    line(ctx, end, 24, end, 379, "#8d9fbd88");
    ctx.fillStyle = i === selectedWord ? "#d9c8f5" : "#e4eaf5";
    ctx.fillRect(start, 113, end - start, 30);
    ctx.font = "450 13px system-ui, sans-serif";
    if (ctx.measureText(word.word).width + 4 <= end - start) {
      label(ctx, word.word, (start + end) / 2, 128, colors.ink, "center");
    }
    if (word.prominence === null) return;
    const scoreY = y(prominence, word.prominence);
    ctx.fillStyle = i === selectedWord ? "#6740ab88" : "#6740ab37";
    ctx.fillRect(start, scoreY, end - start, prominence.bottom - scoreY);
    line(ctx, start, scoreY, end, scoreY, prominence.color);
  });

  if (phrase.audio && audio.currentTime > 0) {
    const cursor = x(Math.min(phrase.end, phrase.start + audio.currentTime));
    ctx.lineWidth = 2;
    line(ctx, cursor, 22, cursor, 382, "#bb4a24");
  }
}

function drawScatter() {
  const { ctx, width, height } = setupCanvas(scatter);
  const left = 69;
  const right = width - 22;
  const top = 23;
  const bottom = height - 51;
  const x = (value) => left + value / data.excursion_limit * (right - left);
  const y = (value) => bottom - value / data.prominence_limit * (bottom - top);
  ctx.fillStyle = "#f4f7fb";
  ctx.fillRect(left, top, right - left, bottom - top);
  for (let i = 0; i <= 4; i++) {
    const excursion = data.excursion_limit * i / 4;
    const score = data.prominence_limit * i / 4;
    line(ctx, x(excursion), top, x(excursion), bottom, colors.grid);
    line(ctx, left, y(score), right, y(score), colors.grid);
    label(ctx, excursion.toFixed(0), x(excursion), bottom + 13, colors.muted, "center");
    label(ctx, score.toFixed(2), left - 6, y(score), colors.muted, "right");
  }
  label(ctx, "Jaw excursion (PCM counts)", (left + right) / 2, height - 11, colors.muted, "center");
  ctx.save();
  ctx.translate(11, (top + bottom) / 2);
  ctx.rotate(-Math.PI / 2);
  label(ctx, "Predicted prominence", 0, 0, colors.muted, "center");
  ctx.restore();

  function drawPoints(words, color, radius) {
    ctx.fillStyle = color;
    for (const word of words) {
      if (word.prominence === null) continue;
      ctx.beginPath();
      ctx.arc(x(word.jaw_excursion), y(word.prominence), radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  data.phrases.forEach((phrase, index) => {
    if (index !== active) drawPoints(phrase.words, "#526d956e", 2.8);
  });
  const words = data.phrases[active].words;
  drawPoints(words, colors.prominence, 4);
  if (words[selectedWord]) drawPoints([words[selectedWord]], "#bb4a24", 6);
}

function seek(t) {
  const phrase = data.phrases[active];
  if (phrase.audio) audio.currentTime = Math.max(0, Math.min(phrase.end - phrase.start, t - phrase.start));
}

function selectWord(index) {
  selectedWord = index;
  for (const row of byId("words").rows) {
    row.classList.toggle("selected", Number(row.dataset.index) === index);
  }
  drawTimeline();
  drawScatter();
}

function showPhrase(index) {
  active = index;
  selectedWord = null;
  const phrase = data.phrases[index];
  byId("prev").disabled = index === 0;
  byId("next").disabled = index === data.phrases.length - 1;
  phraseSelect.value = index;
  byId("transcript").textContent = phrase.text;
  byId("phrase-time").textContent = clock(phrase.start) + " – " + clock(phrase.end);
  const r = phrase.stats.jaw_excursion.pearson;
  byId("phrase-stat").textContent = "Phrase Pearson r " + format(r) + " · " + phrase.stats.n + " paired words";
  audio.pause();
  audio.hidden = !phrase.audio;
  if (phrase.audio) audio.src = phrase.audio;
  else {
    audio.removeAttribute("src");
    audio.load();
  }

  const body = byId("words");
  body.replaceChildren();
  phrase.words.forEach((word, i) => {
    const row = body.insertRow();
    row.dataset.index = i;
    const name = row.insertCell();
    if (word.start !== null) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "word";
      button.textContent = word.word;
      button.addEventListener("click", () => {
        seek(word.start);
        selectWord(i);
      });
      name.append(button);
    } else {
      name.textContent = word.word;
    }
    const cells = [format(word.start), format(word.end), format(word.prominence), format(word.jaw_excursion, 1), format(word.jaw_mean, 1)];
    for (const value of cells) row.insertCell().textContent = value;
  });
  drawTimeline();
  drawScatter();
}

function initialize() {
  if (!data?.phrases.length) {
    byId("error").hidden = false;
    byId("error").textContent = "The analysis data could not be loaded.";
    return;
  }
  byId("coverage").textContent = clock(data.offset) + " – " + clock(data.end);
  byId("paired").textContent = data.stats.n.toLocaleString() + " / " + data.stats.total.toLocaleString();
  byId("overall-r").textContent = format(data.stats.jaw_excursion.pearson);
  byId("overall-rho").textContent = format(data.stats.jaw_excursion.spearman);
  data.phrases.forEach((phrase, index) => {
    const excerpt = phrase.text.length > 58 ? phrase.text.slice(0, 55) + "…" : phrase.text;
    phraseSelect.add(new Option(phrase.id + " · " + clock(phrase.start) + " · " + excerpt, index));
  });
  byId("prev").addEventListener("click", () => showPhrase(active - 1));
  byId("next").addEventListener("click", () => showPhrase(active + 1));
  phraseSelect.addEventListener("change", () => showPhrase(Number(phraseSelect.value)));
  timeline.addEventListener("click", (event) => {
    const x = event.clientX - timeline.getBoundingClientRect().left;
    if (x < plot.left || x > plot.right) return;
    const phrase = data.phrases[active];
    const t = phrase.start + (x - plot.left) / (plot.right - plot.left) * (phrase.end - phrase.start);
    const index = phrase.words.findIndex((word) => word.start !== null && word.start <= t && word.end >= t);
    seek(t);
    selectWord(index < 0 ? null : index);
  });
  audio.addEventListener("error", () => {
    if (!audio.getAttribute("src")) return;
    byId("error").textContent = "The phrase audio could not be loaded.";
    byId("error").hidden = false;
  });
  audio.addEventListener("loadstart", () => { byId("error").hidden = true; });
  audio.addEventListener("seeked", drawTimeline);
  audio.addEventListener("play", () => {
    if (animation !== null) return;
    function frame() {
      drawTimeline();
      animation = audio.paused ? null : requestAnimationFrame(frame);
    }
    frame();
  });
  showPhrase(0);
  const resize = new ResizeObserver(() => {
    drawTimeline();
    drawScatter();
  });
  resize.observe(timeline);
  resize.observe(scatter);
}

initialize();
