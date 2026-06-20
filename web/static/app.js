/* ============================================================================
   HP Victus Bulanık Sugeno - Frontend Logic
   - Tüm bulanık çıkarım Python'da (fuzzy_logic.py)
   - JS sadece görselleştirme + drag etkileşimi + HTTP istekleri
   ============================================================================ */

// ----- STATE -----
const state = {
  cpu: 56,
  gpu: 59,
  load: 23,
  mode: "Balanced",
  mf_params: null,           // /api/defaults'tan yüklenecek
  default_mf_params: null,   // Reset için saklanan kopya
  universe: null,
  scenarios: null,
};

// ----- LABEL META (renkler + sıralama) -----
const LABEL_META = {
  cpu: {
    Serin:  { color: "#4f9cff", letters: ["a", "b", "c", "d"] },
    Normal: { color: "#4ade80", letters: ["a", "b", "c"] },
    Sicak:  { color: "#ffa94d", letters: ["a", "b", "c", "d"] },
    Kritik: { color: "#ff5c5c", letters: ["a", "b", "c", "d"] },
  },
  gpu: {
    Serin:  { color: "#4f9cff", letters: ["a", "b", "c", "d"] },
    Normal: { color: "#4ade80", letters: ["a", "b", "c"] },
    Sicak:  { color: "#ffa94d", letters: ["a", "b", "c", "d"] },
    Kritik: { color: "#ff5c5c", letters: ["a", "b", "c", "d"] },
  },
  load: {
    Bosta: { color: "#4f9cff", letters: ["a", "b", "c", "d"] },
    Orta:  { color: "#4ade80", letters: ["a", "b", "c"] },
    Agir:  { color: "#ff5c5c", letters: ["a", "b", "c", "d"] },
  },
};

const LABEL_DISPLAY = {
  Sicak: "Sıcak",
  Bosta: "Boşta",
  Agir: "Ağır",
};
const display = (label) => LABEL_DISPLAY[label] || label;

const VAR_META = {
  cpu:  { title: "CPU Sıcaklığı (°C)",   currentKey: "cpu",  unit: "°C" },
  gpu:  { title: "GPU Sıcaklığı (°C)",   currentKey: "gpu",  unit: "°C" },
  load: { title: "CPU Kullanımı (%)",    currentKey: "load", unit: "%"  },
};

// ----- JS-PORT TRIMF/TRAPMF (sadece drag sırasında yumuşak çizgi yenilemesi için) -----
function trimf(x, a, b, c) {
  if (x <= a || x >= c) return 0;
  if (x <= b) return b === a ? 1 : (x - a) / (b - a);
  return (c - x) / (c - b);
}
function trapmf(x, a, b, c, d) {
  if (x < a || x > d) return 0;
  if (x < b) return a === b ? 1 : (x - a) / (b - a);
  if (x <= c) return 1;
  return c === d ? 1 : (d - x) / (d - c);
}
function evalMF(x, params) {
  if (params.length === 3) return trimf(x, params[0], params[1], params[2]);
  return trapmf(x, params[0], params[1], params[2], params[3]);
}

// ----- HTTP YARDIMCILARI -----
async function api(endpoint, body = null) {
  const opts = body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : { method: "GET" };
  const res = await fetch(endpoint, opts);
  return res.json();
}

// ============================================================================
// MEMBERSHIP FUNCTION CHARTS (drag-edit destekli)
// ============================================================================
const PLOTLY_LAYOUT_BASE = {
  paper_bgcolor: "rgba(0,0,0,0)",
  plot_bgcolor: "rgba(0,0,0,0)",
  font: { family: "system-ui, -apple-system, sans-serif", color: "#a0a8bd", size: 11 },
  margin: { l: 40, r: 16, t: 30, b: 36 },
  xaxis: { gridcolor: "#252d40", zerolinecolor: "#2d3650", color: "#6b7388" },
  yaxis: { gridcolor: "#252d40", zerolinecolor: "#2d3650", color: "#6b7388", range: [-0.05, 1.15] },
  showlegend: true,
  legend: { orientation: "h", x: 0, y: 1.18, font: { size: 10 } },
  hovermode: "closest",
  shapes: [],
};

const PLOTLY_CONFIG = {
  displayModeBar: false,
  responsive: true,
};

function buildMFTraces(varName) {
  const xRange = state.universe[varName];
  const xs = [];
  for (let x = xRange[0]; x <= xRange[1]; x += 0.5) xs.push(x);

  const traces = [];
  const labelMeta = LABEL_META[varName];

  // Eğri çizgileri (her dilsel etiket için bir trace)
  for (const [label, meta] of Object.entries(labelMeta)) {
    const params = state.mf_params[varName][label];
    const ys = xs.map((x) => evalMF(x, params));
    traces.push({
      x: xs,
      y: ys,
      mode: "lines",
      type: "scatter",
      name: display(label),
      line: { color: meta.color, width: 2.5 },
      hoverinfo: "name",
      legendgroup: label,
    });
  }

  // Sürüklenebilir köşe noktaları (tek bir scatter trace, hepsi aynı yerde)
  const markerX = [];
  const markerY = [];
  const markerColors = [];
  const markerText = [];
  const markerMeta = []; // {label, idx}

  for (const [label, meta] of Object.entries(labelMeta)) {
    const params = state.mf_params[varName][label];
    params.forEach((val, idx) => {
      markerX.push(val);
      markerY.push(1.0);
      markerColors.push(meta.color);
      markerText.push(`${display(label)}·${meta.letters[idx]} = ${val}`);
      markerMeta.push({ label, idx });
    });
  }

  traces.push({
    x: markerX,
    y: markerY,
    mode: "markers",
    type: "scatter",
    name: "Köşeler (sürüklenebilir)",
    marker: {
      size: 12,
      color: markerColors,
      line: { color: "#ffffff", width: 2 },
      symbol: "circle",
    },
    text: markerText,
    hoverinfo: "text",
    showlegend: false,
    customdata: markerMeta,
  });

  return traces;
}

function buildMFLayout(varName, currentValue) {
  const meta = VAR_META[varName];
  const layout = JSON.parse(JSON.stringify(PLOTLY_LAYOUT_BASE));
  layout.xaxis.title = { text: meta.title, font: { size: 11 } };
  layout.yaxis.title = { text: "μ(x)", font: { size: 11 } };
  layout.xaxis.range = state.universe[varName];

  // Anlık giriş değeri için dikey gösterge çizgisi
  layout.shapes = [{
    type: "line",
    x0: currentValue, x1: currentValue,
    y0: 0, y1: 1.05,
    line: { color: "#ffffff", width: 1.5, dash: "dash" },
    layer: "above",
  }];
  layout.annotations = [{
    x: currentValue, y: 1.10,
    text: `▼ ${currentValue}${meta.unit}`,
    showarrow: false,
    font: { color: "#ffffff", size: 11 },
    bgcolor: "rgba(20, 25, 38, 0.85)",
    bordercolor: "#4f9cff",
    borderwidth: 1,
    borderpad: 3,
  }];

  return layout;
}

function drawMFChart(divId, varName) {
  const traces = buildMFTraces(varName);
  const layout = buildMFLayout(varName, state[VAR_META[varName].currentKey]);
  Plotly.newPlot(divId, traces, layout, PLOTLY_CONFIG).then(() => {
    setupDragHandlers(divId, varName);
  });
}

function updateMFChart(divId, varName) {
  const traces = buildMFTraces(varName);
  const layout = buildMFLayout(varName, state[VAR_META[varName].currentKey]);
  // react ile sadece değişenleri güncelle, drag listener kalsın
  Plotly.react(divId, traces, layout, PLOTLY_CONFIG);
}

// ============================================================================
// DRAG HANDLERS (Plotly noktalarını fareyle sürükleme)
// ============================================================================
function setupDragHandlers(divId, varName) {
  const gd = document.getElementById(divId);
  let drag = null;

  function pixelToDataX(clientX) {
    const rect = gd.getBoundingClientRect();
    const xaxis = gd._fullLayout.xaxis;
    return xaxis.p2c(clientX - rect.left - xaxis._offset);
  }

  function pixelToDataY(clientY) {
    const rect = gd.getBoundingClientRect();
    const yaxis = gd._fullLayout.yaxis;
    return yaxis.p2c(clientY - rect.top - yaxis._offset);
  }

  function findNearestMarker(clientX, clientY) {
    // Marker trace = en son trace
    const markerTrace = gd.data[gd.data.length - 1];
    const xData = pixelToDataX(clientX);
    const yData = pixelToDataY(clientY);
    if (yData < 0.7 || yData > 1.3) return null; // y ekseninde uzaksa hit yok

    const xRange = state.universe[varName];
    const hitRadiusData = (xRange[1] - xRange[0]) * 0.025; // %2.5 evrensel küme genişliği

    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < markerTrace.x.length; i++) {
      const d = Math.abs(markerTrace.x[i] - xData);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestDist < hitRadiusData) {
      return { idx: bestIdx, meta: markerTrace.customdata[bestIdx] };
    }
    return null;
  }

  function onMouseDown(e) {
    const hit = findNearestMarker(e.clientX, e.clientY);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    drag = { ...hit, varName };
    gd.style.cursor = "grabbing";
  }

  function onMouseMove(e) {
    // Hover cursor güncellemesi (sürüklemiyorsak)
    if (!drag) {
      const hit = findNearestMarker(e.clientX, e.clientY);
      gd.style.cursor = hit ? "grab" : "default";
      return;
    }

    // Aktif sürükleme
    let newX = pixelToDataX(e.clientX);
    newX = Math.round(newX); // tam sayıya snap
    const xRange = state.universe[drag.varName];
    newX = Math.max(xRange[0], Math.min(xRange[1], newX));

    const params = state.mf_params[drag.varName][drag.meta.label];
    if (params[drag.meta.idx] === newX) return; // değişiklik yok

    params[drag.meta.idx] = newX;
    updateMFChart(divId, drag.varName);
  }

  function onMouseUp() {
    if (!drag) return;
    drag = null;
    gd.style.cursor = "default";
    // Drag bittikten sonra her şeyi yeniden hesapla
    recomputeAll();
  }

  gd.addEventListener("mousedown", onMouseDown);
  document.addEventListener("mousemove", onMouseMove);
  document.addEventListener("mouseup", onMouseUp);
}

// ============================================================================
// AKTİF KURALLAR (SUGENO ÇIKIŞ DİYAGRAMI)
// ============================================================================
function drawRulesChart(activeRules, raw, final, clamped) {
  const div = document.getElementById("rules-plot");

  if (!activeRules || activeRules.length === 0) {
    Plotly.newPlot(div, [{
      x: ["—"], y: [0], type: "bar",
    }], {
      ...PLOTLY_LAYOUT_BASE,
      title: { text: "Aktif kural yok (sistem varsayılanı: 2300 RPM)", font: { size: 12, color: "#ff9248" } },
      xaxis: { ...PLOTLY_LAYOUT_BASE.xaxis, visible: false },
      yaxis: { ...PLOTLY_LAYOUT_BASE.yaxis, range: [0, 6000], title: { text: "RPM" } },
    }, PLOTLY_CONFIG);
    return;
  }

  const labels = activeRules.map((_, i) => `K${i + 1}`);
  const z = activeRules.map((r) => r.z_rpm);
  const w = activeRules.map((r) => r.w);
  const text = activeRules.map((r) => `${r.kosullar}<br>z=${r.z_rpm} RPM, w=${r.w.toFixed(2)}`);

  const traces = [{
    x: labels,
    y: z,
    type: "bar",
    marker: {
      color: w.map((wv) => `rgba(79, 156, 255, ${0.3 + wv * 0.7})`),
      line: { color: "#4f9cff", width: 1 },
    },
    text: w.map((wv) => `w=${wv.toFixed(2)}`),
    textposition: "outside",
    textfont: { color: "#ff9248", size: 11 },
    hovertext: text,
    hoverinfo: "text",
    showlegend: false,
  }];

  const layout = {
    ...PLOTLY_LAYOUT_BASE,
    margin: { l: 50, r: 16, t: 40, b: 50 },
    xaxis: { ...PLOTLY_LAYOUT_BASE.xaxis, title: { text: "Aktif Kurallar" } },
    yaxis: {
      ...PLOTLY_LAYOUT_BASE.yaxis,
      title: { text: "Fan Hızı (RPM)" },
      range: [2000, Math.max(6000, Math.max(...z) + 600)],
    },
    showlegend: true,
    legend: { orientation: "h", x: 0, y: 1.15, font: { size: 10 } },
    shapes: [
      {
        type: "line", xref: "paper", x0: 0, x1: 1,
        y0: raw, y1: raw,
        line: { color: "#ff5c5c", width: 2, dash: "dash" },
      },
      {
        type: "line", xref: "paper", x0: 0, x1: 1,
        y0: final, y1: final,
        line: { color: clamped ? "#ff9248" : "#4ade80", width: 2.5 },
      },
    ],
    annotations: [
      {
        xref: "paper", yref: "y", x: 1, y: raw,
        text: `Saf: ${raw.toFixed(0)}`,
        showarrow: false, xanchor: "right",
        font: { color: "#ff5c5c", size: 10 },
        bgcolor: "rgba(20, 25, 38, 0.85)",
      },
      {
        xref: "paper", yref: "y", x: 0, y: final,
        text: `Nihai: ${final}${clamped ? " ⚠" : ""}`,
        showarrow: false, xanchor: "left",
        font: { color: clamped ? "#ff9248" : "#4ade80", size: 11 },
        bgcolor: "rgba(20, 25, 38, 0.85)",
      },
    ],
  };

  Plotly.react(div, traces, layout, PLOTLY_CONFIG);
}

// ============================================================================
// 3B KARAR YÜZEYİ
// ============================================================================
async function redrawSurface() {
  const data = await api("/api/surface", {
    load: state.load,
    mode: state.mode,
    mf_params: state.mf_params,
    step: 5,
  });

  const traces = [{
    type: "surface",
    x: data.cpu_grid,
    y: data.gpu_grid,
    z: data.rpm_matrix,
    colorscale: "Viridis",
    colorbar: {
      title: { text: "RPM" },
      tickfont: { color: "#a0a8bd" },
      titlefont: { color: "#a0a8bd" },
      thickness: 12,
    },
    contours: {
      z: { show: true, usecolormap: true, highlightcolor: "#ffffff", project: { z: true } },
    },
  }];

  const layout = {
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { color: "#a0a8bd", size: 11 },
    margin: { l: 0, r: 0, t: 10, b: 0 },
    scene: {
      xaxis: { title: "CPU °C", color: "#a0a8bd", gridcolor: "#252d40", backgroundcolor: "#0a0e1a", showbackground: true },
      yaxis: { title: "GPU °C", color: "#a0a8bd", gridcolor: "#252d40", backgroundcolor: "#0a0e1a", showbackground: true },
      zaxis: { title: "RPM",    color: "#a0a8bd", gridcolor: "#252d40", backgroundcolor: "#0a0e1a", showbackground: true, range: [2000, 6000] },
      camera: { eye: { x: -1.5, y: -1.5, z: 0.8 } },
      aspectratio: { x: 1, y: 1, z: 0.7 },
    },
  };

  Plotly.react("surface-plot", traces, layout, PLOTLY_CONFIG);

  document.getElementById("surface-load-label").textContent = state.load;
  document.getElementById("surface-mode-label").textContent = state.mode;
}

// ============================================================================
// TEST SENARYOLARI KARŞILAŞTIRMA (5 senaryo aynı eksende)
// ============================================================================
async function drawScenariosCompareChart() {
  const data = await api("/api/scenarios", { mf_params: state.mf_params });

  // Mod renk haritalama
  const MODE_COLOR = { Eco: "#ff9248", Balanced: "#4f9cff", Performance: "#ff5c5c" };

  const labels = data.map((s) => `${s.id}. ${s.name.split("(")[0].trim()}`);
  const finals = data.map((s) => s.final_rpm);
  const raws = data.map((s) => Math.round(s.raw_rpm));
  const colors = data.map((s) => MODE_COLOR[s.mode] || "#a0a8bd");
  const hover = data.map((s) =>
    `${s.name}<br>` +
    `CPU=${s.cpu}°C, GPU=${s.gpu}°C, Yük=%${s.load}, Mod=${s.mode}<br>` +
    `Saf: ${s.raw_rpm.toFixed(0)} RPM<br>` +
    `Nihai: ${s.final_rpm} RPM` +
    (s.clamped ? `<br>⚠ ${s.clamp_msg}` : "")
  );

  const traces = [
    {
      x: labels,
      y: raws,
      type: "bar",
      name: "Saf RPM (clamp öncesi)",
      marker: { color: "rgba(160, 168, 189, 0.35)", line: { color: "#6b7388", width: 1 } },
      hoverinfo: "skip",
    },
    {
      x: labels,
      y: finals,
      type: "bar",
      name: "Nihai RPM (donanıma giden)",
      marker: { color: colors, line: { color: "#ffffff", width: 1 } },
      text: finals.map((v, i) => `${v}${data[i].clamped ? " ⚠" : ""}`),
      textposition: "outside",
      textfont: { color: "#e8ecf5", size: 11 },
      hovertext: hover,
      hoverinfo: "text",
    },
  ];

  const layout = {
    ...PLOTLY_LAYOUT_BASE,
    barmode: "group",
    margin: { l: 50, r: 16, t: 10, b: 80 },
    xaxis: { ...PLOTLY_LAYOUT_BASE.xaxis, tickangle: -20, tickfont: { size: 10 } },
    yaxis: {
      ...PLOTLY_LAYOUT_BASE.yaxis,
      range: [0, Math.max(...raws, ...finals) + 800],
      title: { text: "Fan Hızı (RPM)" },
    },
    legend: { orientation: "h", x: 0, y: 1.12, font: { size: 10 } },
    shapes: [
      // 4000 RPM clamp referans çizgisi
      {
        type: "line", xref: "paper", x0: 0, x1: 1,
        y0: 4000, y1: 4000,
        line: { color: "#ffa94d", width: 1, dash: "dot" },
      },
    ],
    annotations: [
      {
        xref: "paper", yref: "y", x: 1, y: 4000,
        text: "4000 RPM (clamp eşiği)",
        showarrow: false, xanchor: "right", yanchor: "bottom",
        font: { color: "#ffa94d", size: 9 },
      },
    ],
  };

  Plotly.react("scenarios-compare-plot", traces, layout, PLOTLY_CONFIG);
}

// ============================================================================
// PARAMETRE ANALİZİ (Hassasiyet — bir MF köşesini süpür, RPM ölç)
// ============================================================================
function buildParamSelect() {
  const sel = document.getElementById("param-select");
  sel.innerHTML = "";
  const VAR_DISPLAY = { cpu: "CPU", gpu: "GPU", load: "Yük" };
  for (const varName of ["cpu", "gpu", "load"]) {
    const labels = state.mf_params[varName];
    const meta = LABEL_META[varName];
    for (const [label, params] of Object.entries(labels)) {
      const letters = meta[label].letters;
      params.forEach((val, idx) => {
        const opt = document.createElement("option");
        opt.value = `${varName}::${label}::${idx}`;
        opt.textContent = `${VAR_DISPLAY[varName]} · ${display(label)} · ${letters[idx]} (şu an: ${val})`;
        sel.appendChild(opt);
      });
    }
  }
  // Default seçim: CPU·Kritik·a — en pedagojik örnek
  sel.value = "cpu::Kritik::0";
}

function refreshParamSelectLabels() {
  // Her parametre değiştiğinde "şu an: X" değerini güncelle
  const sel = document.getElementById("param-select");
  const VAR_DISPLAY = { cpu: "CPU", gpu: "GPU", load: "Yük" };
  for (const opt of sel.options) {
    const [v, lab, idxStr] = opt.value.split("::");
    const val = state.mf_params[v][lab][parseInt(idxStr)];
    const letters = LABEL_META[v][lab].letters;
    opt.textContent = `${VAR_DISPLAY[v]} · ${display(lab)} · ${letters[parseInt(idxStr)]} (şu an: ${val})`;
  }
}

async function drawParamAnalysisChart() {
  const sel = document.getElementById("param-select");
  if (!sel.value) return;
  const [varName, label, idxStr] = sel.value.split("::");
  const idx = parseInt(idxStr);

  const universe = state.universe[varName];

  const data = await api("/api/parameter_sweep", {
    cpu: state.cpu, gpu: state.gpu, load: state.load, mode: state.mode,
    mf_params: state.mf_params,
    var: varName, label: label, idx: idx,
    sweep_min: universe[0],
    sweep_max: universe[1],
    step: 1,
  });

  const VAR_DISPLAY = { cpu: "CPU °C", gpu: "GPU °C", load: "Yük %" };
  const letters = LABEL_META[varName][label].letters;
  const paramName = `${VAR_DISPLAY[varName].split(" ")[0]}·${display(label)}·${letters[idx]}`;

  const traces = [
    {
      x: data.param_values, y: data.raw_rpms,
      type: "scatter", mode: "lines",
      name: "Saf RPM",
      line: { color: "#a0a8bd", width: 1.5, dash: "dot" },
    },
    {
      x: data.param_values, y: data.final_rpms,
      type: "scatter", mode: "lines+markers",
      name: "Nihai RPM",
      line: { color: LABEL_META[varName][label].color, width: 2.5 },
      marker: { size: 4 },
    },
  ];

  const layout = {
    ...PLOTLY_LAYOUT_BASE,
    margin: { l: 50, r: 16, t: 10, b: 50 },
    xaxis: {
      ...PLOTLY_LAYOUT_BASE.xaxis,
      title: { text: `${paramName} parametre değeri` },
    },
    yaxis: {
      ...PLOTLY_LAYOUT_BASE.yaxis,
      range: [2000, 6000],
      title: { text: "Fan Hızı (RPM)" },
    },
    legend: { orientation: "h", x: 0, y: 1.12, font: { size: 10 } },
    shapes: [
      // Mevcut parametre değeri için dikey gösterge
      {
        type: "line", xref: "x", yref: "paper",
        x0: data.current_value, x1: data.current_value,
        y0: 0, y1: 1,
        line: { color: "#ffffff", width: 1.5, dash: "dash" },
      },
      // 4000 RPM clamp referans
      {
        type: "line", xref: "paper", yref: "y",
        x0: 0, x1: 1, y0: 4000, y1: 4000,
        line: { color: "#ffa94d", width: 1, dash: "dot" },
      },
    ],
    annotations: [
      {
        xref: "x", yref: "paper",
        x: data.current_value, y: 1.02,
        text: `▼ Şu an: ${data.current_value}`,
        showarrow: false, xanchor: "center",
        font: { color: "#ffffff", size: 10 },
        bgcolor: "rgba(20, 25, 38, 0.85)",
        bordercolor: "#4f9cff", borderwidth: 1, borderpad: 2,
      },
      {
        xref: "paper", yref: "y", x: 1, y: 4000,
        text: "4000",
        showarrow: false, xanchor: "right", yanchor: "bottom",
        font: { color: "#ffa94d", size: 9 },
      },
    ],
  };

  Plotly.react("param-analysis-plot", traces, layout, PLOTLY_CONFIG);
}

function bindParamSelect() {
  document.getElementById("param-select").addEventListener("change", drawParamAnalysisChart);
}

// ============================================================================
// HESAP/UI GÜNCELLEME DÖNGÜSÜ
// ============================================================================
let pendingRedraw = null;

async function recomputeInference() {
  const r = await api("/api/inference", {
    cpu: state.cpu,
    gpu: state.gpu,
    load: state.load,
    mode: state.mode,
    mf_params: state.mf_params,
  });

  // RPM göstergesi
  const rpmEl = document.getElementById("rpm-final");
  const oldVal = parseInt(rpmEl.textContent) || 0;
  rpmEl.textContent = r.final_rpm;
  if (oldVal !== r.final_rpm) {
    rpmEl.classList.add("changing");
    setTimeout(() => rpmEl.classList.remove("changing"), 200);
  }

  document.getElementById("rpm-raw").textContent = r.raw_rpm.toFixed(1) + " RPM";
  document.getElementById("rpm-rounded").textContent = r.rounded_rpm + " RPM";
  document.getElementById("rule-count").textContent = r.active_rules.length + " adet";

  const clampEl = document.getElementById("clamp-msg");
  if (r.clamped) {
    clampEl.textContent = "⚠ " + r.clamp_msg;
    clampEl.classList.add("visible");
  } else {
    clampEl.classList.remove("visible");
  }

  drawRulesChart(r.active_rules, r.raw_rpm, r.final_rpm, r.clamped);
}

async function recomputeAll() {
  // Önce hızlı olanlar (sliderlar için anlık)
  await recomputeInference();
  // MF grafikleri (sadece "anlık değer" göstergesi için, parametreler aynıysa Plotly diff)
  for (const v of ["cpu", "gpu", "load"]) {
    updateMFChart(`mf-${v}`, v);
  }
  // Parametre seçenek etiketlerindeki "şu an: X" değerini güncelle
  refreshParamSelectLabels();
  // 3B yüzey + senaryo karşılaştırma + parametre analizi ağırdır - debounce
  if (pendingRedraw) clearTimeout(pendingRedraw);
  pendingRedraw = setTimeout(() => {
    redrawSurface();
    drawScenariosCompareChart();
    drawParamAnalysisChart();
    pendingRedraw = null;
  }, 150);
}

// Yalnızca hafif yüzey güncellemesi gerektiren değişikliklerde
async function recomputeFast() {
  await recomputeInference();
  // Sliderlar değiştiğinde MF chart'larındaki dikey gösterge çizgisi güncellensin
  for (const v of ["cpu", "gpu", "load"]) {
    updateMFChart(`mf-${v}`, v);
  }
  // surface + parametre analizi (anlık girdi değiştiği için)
  if (pendingRedraw) clearTimeout(pendingRedraw);
  pendingRedraw = setTimeout(() => {
    redrawSurface();
    drawParamAnalysisChart();
    pendingRedraw = null;
  }, 200);
}

// ============================================================================
// KONTROL BAĞLAMA
// ============================================================================
function bindSliders() {
  const pairs = [
    ["cpu-slider", "cpu-num", "cpu"],
    ["gpu-slider", "gpu-num", "gpu"],
    ["load-slider", "load-num", "load"],
  ];
  pairs.forEach(([sliderId, numId, key]) => {
    const slider = document.getElementById(sliderId);
    const num = document.getElementById(numId);
    slider.value = state[key];
    num.value = state[key];

    const onChange = (val) => {
      const v = Math.max(parseInt(slider.min), Math.min(parseInt(slider.max), parseInt(val) || 0));
      state[key] = v;
      slider.value = v;
      num.value = v;
      recomputeFast();
    };

    slider.addEventListener("input", (e) => onChange(e.target.value));
    num.addEventListener("change", (e) => onChange(e.target.value));
  });
}

function bindModeButtons() {
  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".mode-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.mode = btn.dataset.mode;
      recomputeFast();
    });
  });
}

function bindResetButton() {
  document.getElementById("btn-reset").addEventListener("click", () => {
    state.mf_params = JSON.parse(JSON.stringify(state.default_mf_params));
    drawMFChart("mf-cpu", "cpu");
    drawMFChart("mf-gpu", "gpu");
    drawMFChart("mf-load", "load");
    recomputeAll();
  });
}

function bindInfoModal() {
  const modal = document.getElementById("info-modal");
  document.getElementById("btn-info").addEventListener("click", () => modal.classList.remove("hidden"));
  document.getElementById("modal-close").addEventListener("click", () => modal.classList.add("hidden"));
  modal.addEventListener("click", (e) => { if (e.target === modal) modal.classList.add("hidden"); });
}

function bindKeyboard() {
  document.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT") return;
    if (e.key.toLowerCase() === "r") {
      document.getElementById("btn-reset").click();
    } else if (e.key === "Escape") {
      document.getElementById("info-modal").classList.add("hidden");
    } else if (/^[1-5]$/.test(e.key)) {
      const idx = parseInt(e.key) - 1;
      if (state.scenarios && state.scenarios[idx]) {
        applyScenario(state.scenarios[idx]);
      }
    }
  });
}

function buildScenarioButtons() {
  const container = document.getElementById("scenario-buttons");
  container.innerHTML = "";
  state.scenarios.forEach((s, i) => {
    const btn = document.createElement("button");
    btn.className = "scenario-btn";
    btn.innerHTML = `
      <span>${s.name}</span>
      <span class="scenario-key">${i + 1}</span>
    `;
    btn.addEventListener("click", () => applyScenario(s));
    container.appendChild(btn);
  });
}

function applyScenario(s) {
  state.cpu = s.cpu;
  state.gpu = s.gpu;
  state.load = s.load;
  state.mode = s.mode;
  document.getElementById("cpu-slider").value = s.cpu;
  document.getElementById("cpu-num").value = s.cpu;
  document.getElementById("gpu-slider").value = s.gpu;
  document.getElementById("gpu-num").value = s.gpu;
  document.getElementById("load-slider").value = s.load;
  document.getElementById("load-num").value = s.load;
  document.querySelectorAll(".mode-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === s.mode);
  });
  recomputeFast();
}

// ============================================================================
// INIT
// ============================================================================
async function init() {
  const defaults = await api("/api/defaults");
  state.mf_params = defaults.mf_params;
  state.default_mf_params = JSON.parse(JSON.stringify(defaults.mf_params));
  state.universe = defaults.universe;
  state.scenarios = defaults.scenarios;

  buildScenarioButtons();
  buildParamSelect();
  bindSliders();
  bindModeButtons();
  bindResetButton();
  bindInfoModal();
  bindKeyboard();
  bindParamSelect();

  drawMFChart("mf-cpu", "cpu");
  drawMFChart("mf-gpu", "gpu");
  drawMFChart("mf-load", "load");

  await recomputeInference();
  await redrawSurface();
  await drawScenariosCompareChart();
  await drawParamAnalysisChart();
}

init().catch((err) => {
  console.error(err);
  document.body.innerHTML = `<pre style="color:#ff5c5c; padding:24px;">Yükleme hatası: ${err.message}\n\nBackend (python app.py) çalışıyor mu kontrol et.</pre>`;
});
