const state = { scenarios: [], sensors: [], modelCases: [], visible: [], selected: 0, timer: null, liveAvailable: false, simTimer: null, simStep: 0, simFrames: [] };
const $ = (id) => document.getElementById(id);
const GUIDED_DEMO = [
  {scenario:'ME-S01',mode:'steady',sensor:'ME-01',frame:0,title:'Start with a normal reference case',copy:'ME-S01 is a supplied synthetic steady-cruise scenario. Show the readings and T001 precomputed baseline response. The response is a prior recorded model output, not live inference or a validated diagnosis. Run Ollama Baseline AI Inference here if the local model is ready.',focus:['summary-grid','sensor-panel','ai-panel']},
  {scenario:'ME-S04',mode:'gradual',sensor:'ME-03',frame:60,title:'Show a gradual change',copy:'ME-S04 describes boost about 7% below load-expected and exhaust temperature about 18 °C higher over six weeks. The chart is a generated demonstration trace from the supplied nominal midpoint to this snapshot; it is not measured time-series data.',focus:['scenario-panel','simulator-panel']},
  {scenario:'ME-S06',mode:'step',sensor:'ME-15',frame:60,title:'Show a critical synthetic case',copy:'ME-S06 describes falling oil pressure and rising bearing temperature. The red marker comes from the scenario’s CRITICAL source label; the trigger panel separately compares the simulated frame with unvalidated SIM thresholds. Review T006 as a stored model response, not operational advice.',focus:['severity-value','alerts-panel','ai-panel']},
  {scenario:'ME-S06',mode:'step',sensor:'ME-15',frame:60,title:'Close with evidence and limits',copy:'The screenshots show Adaption’s platform score moving from 7/10 (40-row seed) to 10/10 for the 260-row Adaptive Data export; percentile moves from 14.1% to 33.0%. The separate curated final file was not uploaded, so it is not covered by this score. These are platform metrics, not engineering validation.',focus:['integrity-banner','adaption-panel','.model-caveat']},
];
let guidedIndex = -1;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

function numberOrNull(value) {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function displayNumber(value, decimals) {
  const number = numberOrNull(value);
  if (number === null) return '—';
  return number.toLocaleString(undefined, {maximumFractionDigits: Number(decimals) || 0});
}

function sourceText(scenario) {
  return `${scenario.scenario_id} · ${scenario.machinery} · ${scenario.operating_mode}`;
}

function severityClass(value) {
  const severity = String(value || '').trim().toLowerCase().replace(/[ _]+/g, '-');
  return ['normal', 'advisory', 'warning', 'critical', 'data-quality'].includes(severity) ? severity : 'unknown';
}

function visibleScenarios() {
  const selectedSubsystem = $('subsystem-filter')?.value || 'all';
  return state.scenarios.filter((scenario) => selectedSubsystem === 'all' || scenario.machinery === selectedSubsystem);
}

function renderSelect() {
  state.visible = visibleScenarios();
  const select = $('scenario-select');
  const previousId = state.visible[state.selected]?.scenario_id;
  select.innerHTML = state.visible.map((scenario, i) => `<option value="${i}">${escapeHtml(sourceText(scenario))}</option>`).join('');
  const preserve = state.visible.findIndex((scenario) => scenario.scenario_id === previousId);
  state.selected = preserve >= 0 ? preserve : 0;
  select.value = String(state.selected);
  renderScenario();
}

function renderSubsystemFilter() {
  const select = $('subsystem-filter');
  const current = select.value || 'all';
  const machinery = [...new Set(state.scenarios.map((scenario) => scenario.machinery))].sort();
  select.innerHTML = '<option value="all">All machinery</option>' + machinery.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
  select.value = machinery.includes(current) ? current : 'all';
}

function rangeMarkup(sensor, reading) {
  const params = sensor.simulation_parameters || {};
  const value = numberOrNull(reading);
  const lo = numberOrNull(params.nominal_lo);
  const hi = numberOrNull(params.nominal_hi);
  if (value === null || lo === null || hi === null || hi <= lo) return '<div class="range-title"><span>NO COMPARABLE NUMERIC BAND</span></div><div class="range-track"></div>';
  const span = Math.max(hi - lo, Math.abs(value) * 0.08, 0.0001);
  const min = Math.min(lo, value) - span * 0.12;
  const max = Math.max(hi, value) + span * 0.12;
  const left = ((lo - min) / (max - min)) * 100;
  const width = ((hi - lo) / (max - min)) * 100;
  const dot = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  return `<div class="range-title"><span>SUPPLIED NOMINAL BAND</span><span>${displayNumber(lo, params.decimals)}–${displayNumber(hi, params.decimals)} ${escapeHtml(sensor.unit)}</span></div><div class="range-track" title="Illustrative source band only"><span class="range-band" style="left:${left}%;width:${width}%"></span><span class="range-dot" style="left:${dot}%"></span></div>`;
}

function sensorCard(sensor, reading) {
  const params = sensor.simulation_parameters || {};
  const trigger = (low, high) => `${low !== '' && low !== undefined ? low : '—'} / ${high !== '' && high !== undefined ? high : '—'}`;
  return `<article class="sensor-card">
    <div class="sensor-top"><span class="sensor-name">${escapeHtml(sensor.sensor_name)}</span><span class="sensor-id">${escapeHtml(sensor.sensor_id)}</span></div>
    <div class="sensor-reading"><strong>${escapeHtml(displayNumber(reading, params.decimals))}</strong><span>${escapeHtml(sensor.unit || params.unit || '')}</span></div>
    ${rangeMarkup(sensor, reading)}
    <div class="threshold-copy"><span>SIM warning trigger (low / high): <b>${escapeHtml(trigger(params.warn_lo, params.warn_hi))}</b></span><span>SIM critical trigger (low / high): <b>${escapeHtml(trigger(params.crit_lo, params.crit_hi))}</b></span></div>
    <div class="sensor-foot">${escapeHtml(sensor.subsystem)} · simulation values only</div>
  </article>`;
}

function renderAssessment(scenario) {
  const select = $('ai-case-select');
  const matches = state.modelCases.filter((item) => item.scenario_ref === scenario.scenario_id && item.inference_status === 'OK');
  if (!matches.length) {
    select.innerHTML = '<option>No stored model response for this scenario</option>';
    $('ai-model-output').innerHTML = '<div class="ai-placeholder">No matching recorded model response is available.</div>';
    return;
  }
  const previousId = select.value;
  select.innerHTML = matches.map((item) => `<option value="${escapeHtml(item.test_id)}">${escapeHtml(item.test_id)} · ${escapeHtml(item.model_id)} (${escapeHtml(item.backend)})</option>`).join('');
  const selected = matches.find((item) => item.test_id === previousId) || matches[0];
  select.value = selected.test_id;
  $('ai-status-pill').innerHTML = '<i></i> PRECOMPUTED FALLBACK';
  $('live-question').value = selected.question;
  const list = (items) => Array.isArray(items) && items.length ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : '<p>None listed in the stored response.</p>';
  const paragraph = (value) => `<p>${escapeHtml(value || 'Not provided.')}</p>`;
  $('ai-model-output').innerHTML = `
    <div class="ai-output-meta">TEST CASE ${escapeHtml(selected.test_id)} · PRECOMPUTED BASELINE RESPONSE · NOT LIVE INFERENCE</div>
    <div class="ai-field"><strong>Question sent to model</strong>${paragraph(selected.question)}</div>
    <div class="ai-field"><strong>Observed condition</strong>${paragraph(selected.observed_condition)}</div>
    <div class="ai-field"><strong>Possible fault</strong>${paragraph(selected.possible_fault || 'undetermined')}<span class="severity-pill severity-${severityClass(selected.severity)} ai-severity">MODEL LABEL · ${escapeHtml(selected.severity || 'undetermined')}</span></div>
    <div class="ai-field"><strong>Supporting evidence</strong>${list(selected.supporting_evidence)}</div>
    <div class="ai-field"><strong>Missing information</strong>${list(selected.missing_information)}</div>
    <div class="ai-field"><strong>Verification steps</strong>${list(selected.verification_steps)}</div>
    <div class="ai-field"><strong>Recommended action in model output</strong>${paragraph(selected.recommended_action)}</div>`;
}

function sensorFor(id) {
  return state.sensors.find((sensor) => sensor.sensor_id === id);
}

function buildSimFrames(scenario) {
  const mode = $('sim-mode').value;
  const selectedSensor = $('sim-sensor').value;
  return Array.from({length: 61}, (_, step) => {
    const progress = step / 60;
    const readings = {};
    for (const [id, raw] of Object.entries(scenario.sensor_readings || {})) {
      const end = numberOrNull(raw);
      const sensor = sensorFor(id);
      const params = sensor?.simulation_parameters || {};
      const lo = numberOrNull(params.nominal_lo);
      const hi = numberOrNull(params.nominal_hi);
      const midpoint = lo !== null && hi !== null ? (lo + hi) / 2 : end;
      if (mode === 'steady') readings[id] = end;
      else if (mode === 'dropout') readings[id] = id === selectedSensor && step >= 30 ? null : end;
      else if (mode === 'step') readings[id] = step < 30 ? midpoint : end;
      else readings[id] = end === null || midpoint === null ? end : midpoint + (end - midpoint) * progress;
    }
    return {step, readings};
  });
}

function simStatus(sensor, value) {
  if (value === null || value === undefined) return {kind:'gap', label:'DATA GAP'};
  const params = sensor?.simulation_parameters || {};
  const checks = [
    ['critical', numberOrNull(params.crit_lo), (v, t) => v < t],
    ['critical', numberOrNull(params.crit_hi), (v, t) => v > t],
    ['warning', numberOrNull(params.warn_lo), (v, t) => v < t],
    ['warning', numberOrNull(params.warn_hi), (v, t) => v > t],
  ];
  for (const [kind, threshold, test] of checks) if (threshold !== null && test(value, threshold)) {
    return {kind, label:`${kind.toUpperCase()} SIM TRIGGER`};
  }
  return {kind:'none', label:'NO SUPPLIED SIM TRIGGER CROSSED'};
}

function renderAlerts(frame) {
  const alerts = [];
  let critical = 0, warning = 0, gaps = 0;
  for (const [id, value] of Object.entries(frame.readings)) {
    const sensor = sensorFor(id);
    const status = simStatus(sensor, value);
    if (status.kind === 'none') continue;
    if (status.kind === 'critical') critical++;
    if (status.kind === 'warning') warning++;
    if (status.kind === 'gap') gaps++;
    alerts.push(`<div class="sim-alert alert-${status.kind}"><strong>${escapeHtml(status.label)} · ${escapeHtml(id)}</strong>${escapeHtml(sensor?.sensor_name || 'Sensor')} · ${escapeHtml(value === null ? 'No reading in this demo frame' : `${displayNumber(value, sensor?.simulation_parameters?.decimals)} ${sensor?.unit || ''}`)}</div>`);
  }
  $('critical-count').textContent = critical;
  $('warning-count').textContent = warning;
  $('missing-count').textContent = gaps;
  $('alert-list').innerHTML = alerts.length ? alerts.join('') : '<div class="alert-empty">No supplied warning/critical simulation trigger is crossed in this frame. This does not mean the machinery is safe.</div>';
}

function drawTrend(frame) {
  const canvas = $('trend-canvas');
  const sensorId = $('sim-sensor').value;
  const sensor = sensorFor(sensorId);
  const readings = state.simFrames.map((item) => item.readings[sensorId]);
  const current = frame.readings[sensorId];
  $('trend-sensor-name').textContent = `${sensor?.sensor_name || sensorId} (${sensor?.unit || ''})`;
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(240, rect.width);
  const height = 220;
  canvas.width = Math.floor(width * ratio);
  canvas.height = Math.floor(height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const left = 48, right = width - 12, top = 12, bottom = height - 29;
  const params = sensor?.simulation_parameters || {};
  const lines = [params.nominal_lo, params.nominal_hi, params.warn_lo, params.warn_hi, params.crit_lo, params.crit_hi]
    .map(numberOrNull).filter((value) => value !== null);
  const vals = [...readings.map(numberOrNull).filter((value) => value !== null), ...lines];
  if (!vals.length) { ctx.fillStyle='#8295a1';ctx.font='11px sans-serif';ctx.fillText('No numeric series available for this channel.',left,45);return; }
  let min = Math.min(...vals), max = Math.max(...vals);
  const padding = Math.max((max - min) * .12, Math.abs(max || min) * .03, .1);
  min -= padding; max += padding;
  const y = (value) => bottom - ((value - min) / (max - min)) * (bottom - top);
  const x = (index) => left + (index / 60) * (right - left);
  ctx.strokeStyle='#203342';ctx.lineWidth=1;ctx.fillStyle='#768b9a';ctx.font='9px monospace';
  for (let i=0;i<=4;i++) { const yy=top+(i/4)*(bottom-top); const value=max-(i/4)*(max-min);ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(right,yy);ctx.stroke();ctx.fillText(value.toLocaleString(undefined,{maximumFractionDigits:1}),3,yy+3); }
  for (let i=0;i<=4;i++) { const xx=left+(i/4)*(right-left);ctx.beginPath();ctx.moveTo(xx,top);ctx.lineTo(xx,bottom);ctx.stroke();ctx.fillText(String(i*15),xx-5,height-10); }
  const lo=numberOrNull(params.nominal_lo), hi=numberOrNull(params.nominal_hi);
  if (lo!==null&&hi!==null) { ctx.fillStyle='#1c4940aa';ctx.fillRect(left,y(hi),right-left,Math.max(1,y(lo)-y(hi))); }
  const threshold=(value,color,dash)=>{if(value===null)return;ctx.save();ctx.strokeStyle=color;ctx.setLineDash(dash);ctx.beginPath();ctx.moveTo(left,y(value));ctx.lineTo(right,y(value));ctx.stroke();ctx.restore();};
  threshold(numberOrNull(params.warn_lo),'#d5a84d',[5,4]);threshold(numberOrNull(params.warn_hi),'#d5a84d',[5,4]);
  threshold(numberOrNull(params.crit_lo),'#c45b65',[2,4]);threshold(numberOrNull(params.crit_hi),'#c45b65',[2,4]);
  ctx.strokeStyle='#72d5cd';ctx.lineWidth=2;ctx.beginPath();let open=false;
  readings.forEach((value,index)=>{const n=numberOrNull(value);if(n===null){open=false;return;}if(!open){ctx.moveTo(x(index),y(n));open=true;}else ctx.lineTo(x(index),y(n));});ctx.stroke();
  if (numberOrNull(current)!==null) {ctx.fillStyle='#e8ffff';ctx.beginPath();ctx.arc(x(frame.step),y(current),4,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#4cb7b0';ctx.lineWidth=2;ctx.stroke();}
  ctx.fillStyle='#738999';ctx.font='8px monospace';ctx.fillText('DEMO STEP',right-58,height-10);
}

function renderSimulator() {
  const scenario = state.visible[state.selected];
  if (!scenario) return;
  const frame = state.simFrames[state.simStep] || {step:0,readings:scenario.sensor_readings || {}};
  $('sim-step-label').textContent = `DEMO STEP ${String(state.simStep).padStart(2,'0')} / 60`;
  $('sim-scrubber').value = state.simStep;
  drawTrend(frame);
  renderAlerts(frame);
}

function resetSimulator() {
  if (state.simTimer) window.clearInterval(state.simTimer);
  state.simTimer = null;
  $('sim-start').textContent = '▶ Start';
  state.simStep = 0;
  const scenario = state.visible[state.selected];
  if (scenario) state.simFrames = buildSimFrames(scenario);
  renderSimulator();
}

function toggleSimulator() {
  if (state.simTimer) {
    window.clearInterval(state.simTimer);state.simTimer=null;$('sim-start').textContent='▶ Resume';return;
  }
  if (state.simStep >= 60) state.simStep = 0;
  $('sim-start').textContent = 'Ⅱ Pause';
  state.simTimer = window.setInterval(() => {
    if (state.simStep >= 60) {window.clearInterval(state.simTimer);state.simTimer=null;$('sim-start').textContent='↻ Replay';return;}
    state.simStep++;renderSimulator();
  }, 500);
}

function closeGuidedDemo() {
  guidedIndex = -1;
  $('guided-demo-panel').hidden = true;
  document.querySelectorAll('.guided-focus').forEach((element) => element.classList.remove('guided-focus'));
}

function showGuidedStep(index) {
  if (index < 0 || index >= GUIDED_DEMO.length) return closeGuidedDemo();
  guidedIndex = index;
  const step = GUIDED_DEMO[index];
  if ($('subsystem-filter').value !== 'all') { $('subsystem-filter').value = 'all'; renderSelect(); }
  const scenarioIndex = state.visible.findIndex((scenario) => scenario.scenario_id === step.scenario);
  if (scenarioIndex >= 0) { state.selected = scenarioIndex; renderScenario(); }
  $('sim-mode').value = step.mode;
  $('sim-sensor').value = step.sensor;
  resetSimulator();
  state.simStep = step.frame;
  renderSimulator();
  document.querySelectorAll('.guided-focus').forEach((element) => element.classList.remove('guided-focus'));
  step.focus.forEach((selector) => (document.querySelector(selector.startsWith('.') ? selector : `#${selector}`) || $(selector))?.classList.add('guided-focus'));
  $('guided-demo-panel').hidden = false;
  $('guided-demo-step').textContent = `GUIDED DEMO · STEP ${index + 1} / ${GUIDED_DEMO.length}`;
  $('guided-demo-title').textContent = step.title;
  $('guided-demo-copy').textContent = step.copy;
  $('guided-demo-back').disabled = index === 0;
  $('guided-demo-next').textContent = index === GUIDED_DEMO.length - 1 ? 'Finish' : 'Next →';
  $(step.focus[0])?.scrollIntoView({behavior:'smooth',block:'center'});
}

function startGuidedDemo() {
  stopPlayback();
  showGuidedStep(0);
}

async function checkModelStatus() {
  const button = $('live-assess-button');
  try {
    const response = await fetch('/api/status');
    if (!response.ok) throw new Error('Dashboard API endpoint is unavailable.');
    const status = await response.json();
    state.liveAvailable = Boolean(status.model_available);
    button.disabled = !state.liveAvailable;
    $('live-status').textContent = state.liveAvailable
      ? `Active interface: Ollama Baseline AI Inference (${status.model_id}). Sends only the selected synthetic case context and your question.`
      : status.ollama_available
        ? `Ollama is running, but baseline model ${status.model_id} is unavailable. Precomputed responses are available as fallback.`
        : 'Ollama Baseline AI Inference is the planned live path, but no local Ollama model service is detected. Precomputed responses are available as fallback.';
  } catch (error) {
    state.liveAvailable = false;
    button.disabled = true;
    $('live-status').textContent = 'Ollama Baseline AI Inference is unavailable here. Start this dashboard with server.py and make the configured Ollama model available; precomputed responses remain as fallback.';
  }
}

async function runLiveAssessment() {
  const scenario = state.visible[state.selected];
  if (!scenario || !state.liveAvailable) return;
  const button = $('live-assess-button');
  const question = $('live-question').value.trim();
  if (!question) { $('live-status').textContent = 'Enter a question before requesting a live assessment.'; return; }
  button.disabled = true;
  $('live-status').textContent = 'Running Ollama Baseline AI Inference on the selected synthetic case…';
  try {
    const sensorContext = {
      origin: 'SYNTHETIC',
      context: {machinery: scenario.machinery, operating_mode: scenario.operating_mode, load_percentage: scenario.load_percentage, recent_trend: scenario.trend},
      readings: scenario.sensor_readings,
      units: scenario.sensor_units,
    };
    const response = await fetch('/api/assess', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({question, sensor_context: sensorContext}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Model request failed (${response.status}).`);
    const list = (items) => Array.isArray(items) && items.length ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : '<p>None listed in the model response.</p>';
    const paragraph = (value) => `<p>${escapeHtml(value || 'Not provided.')}</p>`;
    $('ai-status-pill').innerHTML = '<i></i> OLLAMA BASELINE · LIVE';
    $('ai-model-output').innerHTML = `
      <div class="ai-output-meta">OLLAMA BASELINE — NOT FINE-TUNED · LIVE INFERENCE · ${escapeHtml(result.model_id)} · ${escapeHtml(result.backend)}</div>
      <div class="ai-field"><strong>Question sent to model</strong>${paragraph(question)}</div>
      <div class="ai-field"><strong>Observed condition</strong>${paragraph(result.observed_condition)}</div>
      <div class="ai-field"><strong>Possible fault</strong>${paragraph(result.possible_fault || 'undetermined')}<span class="severity-pill severity-${severityClass(result.severity)} ai-severity">MODEL LABEL · ${escapeHtml(result.severity || 'undetermined')}</span></div>
      <div class="ai-field"><strong>Supporting evidence</strong>${list(result.supporting_evidence)}</div>
      <div class="ai-field"><strong>Missing information</strong>${list(result.missing_information)}</div>
      <div class="ai-field"><strong>Verification steps</strong>${list(result.verification_steps)}</div>
      <div class="ai-field"><strong>Recommended action in model output</strong>${paragraph(result.recommended_action)}</div>`;
    $('live-status').textContent = 'Live response received from the local model. It is an unvalidated prototype response.';
  } catch (error) {
    renderAssessment(scenario);
    $('live-status').textContent = `Ollama inference failed: ${error.message}. Showing a precomputed baseline response as fallback.`;
  } finally {
    button.disabled = !state.liveAvailable;
  }
}

function renderScenario() {
  const scenario = state.visible[state.selected];
  if (!scenario) return;
  $('scenario-select').value = String(state.selected);
  $('scenario-counter').textContent = `${String(state.selected + 1).padStart(2, '0')} / ${String(state.visible.length).padStart(2, '0')}`;
  $('machinery-name').textContent = scenario.machinery;
  $('machinery-mode').textContent = `${scenario.scenario_id} · ${scenario.operating_mode}`;
  $('load-value').textContent = scenario.load_percentage || '—';
  $('severity-value').textContent = scenario.severity || 'NOT PROVIDED';
  $('severity-value').className = `severity-pill severity-${severityClass(scenario.severity)}`;
  $('sensor-count').textContent = Object.keys(scenario.sensor_readings || {}).length;
  $('snapshot-id').textContent = scenario.scenario_id;
  $('trend-text').textContent = scenario.trend || 'No trend description provided.';
  $('fault-text').textContent = scenario.possible_fault || 'No possible-fault text provided.';
  renderAssessment(scenario);
  const readings = scenario.sensor_readings || {};
  const sensorMap = new Map(state.sensors.map((sensor) => [sensor.sensor_id, sensor]));
  const cards = Object.entries(readings).map(([id, value]) => sensorMap.has(id) ? sensorCard(sensorMap.get(id), value) : '').filter(Boolean);
  $('sensor-grid').innerHTML = cards.join('');
  $('sensor-grid').hidden = cards.length === 0;
  $('empty-sensors').hidden = cards.length !== 0;
  $('sequence-count').textContent = `${String(state.selected + 1).padStart(2, '0')} / ${String(state.visible.length).padStart(2, '0')}`;
  $('sequence-track').innerHTML = state.visible.map((item, i) => `<button class="sequence-marker severity-${severityClass(item.severity)} ${i === state.selected ? 'selected' : ''}" title="${escapeHtml(item.scenario_id)} · ${escapeHtml(item.severity)} · ${escapeHtml(item.machinery)}" aria-label="Select ${escapeHtml(item.scenario_id)}, ${escapeHtml(item.severity)}" data-index="${i}"></button>`).join('');
  const sensorSelect = $('sim-sensor');
  const priorSensor = sensorSelect.value;
  const ids = Object.keys(scenario.sensor_readings || {});
  sensorSelect.innerHTML = ids.map((id) => `<option value="${escapeHtml(id)}">${escapeHtml(id)} · ${escapeHtml(sensorFor(id)?.sensor_name || id)}</option>`).join('');
  sensorSelect.value = ids.includes(priorSensor) ? priorSensor : (ids[0] || '');
  resetSimulator();
}

function stopPlayback() {
  if (state.timer) window.clearInterval(state.timer);
  state.timer = null;
  $('playback-state').textContent = 'PAUSED';
  $('play-button').innerHTML = '<span class="play-symbol">▶</span> Play scenario set';
}

function advance(direction = 1) {
  if (!state.visible.length) return;
  state.selected = (state.selected + direction + state.visible.length) % state.visible.length;
  renderScenario();
}

function startPlayback() {
  if (state.timer) { stopPlayback(); return; }
  if (state.visible.length < 2) return;
  $('playback-state').textContent = 'PLAYING';
  $('play-button').innerHTML = '<span class="play-symbol">Ⅱ</span> Pause playback';
  state.timer = window.setInterval(() => advance(1), 3200);
}

function updateClock() {
  $('local-clock').textContent = new Intl.DateTimeFormat(undefined, {hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false}).format(new Date());
}

async function initialize() {
  try {
    const [sensorResponse, scenarioResponse, modelResponse] = await Promise.all([fetch('data/sensors.json'), fetch('data/scenarios.json'), fetch('data/model_cases.json')]);
    if (!sensorResponse.ok || !scenarioResponse.ok || !modelResponse.ok) throw new Error('Dashboard data files could not be loaded.');
    state.sensors = await sensorResponse.json();
    state.scenarios = await scenarioResponse.json();
    state.modelCases = await modelResponse.json();
    renderSubsystemFilter();
    renderSelect();
    $('subsystem-filter').addEventListener('change', () => { state.selected = 0; renderSelect(); });
    $('scenario-select').addEventListener('change', (event) => { state.selected = Number(event.target.value); renderScenario(); });
    $('ai-case-select').addEventListener('change', () => {
      const scenario = state.visible[state.selected];
      const item = state.modelCases.find((entry) => entry.test_id === $('ai-case-select').value && entry.scenario_ref === scenario?.scenario_id);
      if (item) { $('ai-case-select').value = item.test_id; renderAssessment(scenario); }
    });
    $('live-assess-button').addEventListener('click', runLiveAssessment);
    $('sim-mode').addEventListener('change', resetSimulator);
    $('sim-sensor').addEventListener('change', resetSimulator);
    $('sim-start').addEventListener('click', toggleSimulator);
    $('sim-reset').addEventListener('click', resetSimulator);
    $('sim-scrubber').addEventListener('input', (event) => {state.simStep=Number(event.target.value);renderSimulator();});
    $('start-guided-demo').addEventListener('click', startGuidedDemo);
    $('close-guided-demo').addEventListener('click', closeGuidedDemo);
    $('guided-demo-back').addEventListener('click', () => showGuidedStep(guidedIndex - 1));
    $('guided-demo-next').addEventListener('click', () => guidedIndex === GUIDED_DEMO.length - 1 ? closeGuidedDemo() : showGuidedStep(guidedIndex + 1));
    $('play-button').addEventListener('click', startPlayback);
    $('previous-button').addEventListener('click', () => advance(-1));
    $('next-button').addEventListener('click', () => advance(1));
    $('sequence-track').addEventListener('click', (event) => {
      const marker = event.target.closest('[data-index]');
      if (!marker) return;
      state.selected = Number(marker.dataset.index);
      renderScenario();
    });
    updateClock();
    window.setInterval(updateClock, 1000);
    window.addEventListener('resize', renderSimulator);
    await checkModelStatus();
  } catch (error) {
    document.querySelector('main').innerHTML = `<section class="panel"><h1>Reference data unavailable</h1><p>${escapeHtml(error.message)}</p><p>Open this page using the local server command in README.md so the browser can load the supplied JSON files.</p></section>`;
  }
}

initialize();
