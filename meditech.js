/* ============================================================
   meditech.js — Complete JavaScript for MediTECH AI
   Sections:
     1. Shared State
     2. Tab Switching & Quick Tags
     3. Form Reset & Helpers
     4. Voice Recording (Web Speech API)
     5. Image Upload & Drag-and-Drop
     6. Symptom Analysis (Gemini 1.5 Pro API)
     7. Render Results
     8. Map — Find Nearest Health Centre
   ============================================================ */


/* ══════════════════════════════════════════════════════════════
   1. SHARED STATE
   ══════════════════════════════════════════════════════════════ */

let tab       = 'text';   // active input tab: 'text' | 'voice' | 'image'
let recording = false;    // is voice recording active?
let recog     = null;     // SpeechRecognition instance

let imgB64  = null;       // base64 image payload for Gemini
let imgMime = null;       // image MIME type

let userLat = null;       // user geolocation latitude
let userLng = null;       // user geolocation longitude


/* ══════════════════════════════════════════════════════════════
   2. TAB SWITCHING & QUICK TAGS
   ══════════════════════════════════════════════════════════════ */

function switchTab(t, btn) {
  tab = t;
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.input-panel').forEach(p => p.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('panel-' + t).classList.add('active');
}

function addTag(tag) {
  const el = document.getElementById('textInput');
  el.value = el.value.trim() ? el.value.trim() + ', ' + tag : tag;
  switchTab('text', document.querySelectorAll('.tab-btn')[0]);
  el.focus();
}


/* ══════════════════════════════════════════════════════════════
   3. FORM RESET & HELPERS
   ══════════════════════════════════════════════════════════════ */

function reset() {
  document.getElementById('textInput').value = '';

  const vt = document.getElementById('voiceTranscript');
  vt.textContent   = '';
  vt.style.display = 'none';
  document.getElementById('voiceStatus').textContent = 'Click the microphone to start speaking';

  document.getElementById('bodyArea').value = '';
  document.getElementById('imgCtx').value   = '';

  removeImage();

  document.getElementById('resultsCard').classList.remove('on');
  document.getElementById('errorCard').classList.remove('on');

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function showErr(msg) {
  document.getElementById('loadingCard').classList.remove('on');
  document.getElementById('analyzeBtn').disabled = false;
  document.getElementById('errorMsg').textContent = msg;
  document.getElementById('errorCard').classList.add('on');
}

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}


/* ══════════════════════════════════════════════════════════════
   4. VOICE RECORDING (Web Speech API)
   ══════════════════════════════════════════════════════════════ */

function toggleRecording() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    document.getElementById('voiceStatus').textContent =
      '❌ Speech recognition not supported in this browser. Try Chrome.';
    return;
  }
  recording ? stopRec() : startRec(SR);
}

function startRec(SR) {
  recog                = new SR();
  recog.continuous     = true;
  recog.interimResults = true;
  recog.lang           = 'en-US';

  recog.onstart = () => {
    recording = true;
    document.getElementById('micBtn').classList.add('recording');
    document.getElementById('micBtn').textContent      = '⏹️';
    document.getElementById('voiceStatus').textContent = '🔴 Recording… speak your symptoms';
  };

  recog.onresult = e => {
    let transcript = '';
    for (let i = 0; i < e.results.length; i++) {
      transcript += e.results[i][0].transcript;
    }
    const el         = document.getElementById('voiceTranscript');
    el.textContent   = transcript;
    el.style.display = 'block';
  };

  recog.onend = () => {
    recording = false;
    document.getElementById('micBtn').classList.remove('recording');
    document.getElementById('micBtn').textContent      = '🎙️';
    document.getElementById('voiceStatus').textContent = '✅ Done. Click Analyse to continue.';
  };

  recog.onerror = e => {
    document.getElementById('voiceStatus').textContent = '❌ ' + e.error;
    stopRec();
  };

  recog.start();
}

function stopRec() {
  if (recog) recog.stop();
  recording = false;
}


/* ══════════════════════════════════════════════════════════════
   5. IMAGE UPLOAD & DRAG-AND-DROP
   ══════════════════════════════════════════════════════════════ */

function handleImage(e) {
  const file = e.target.files[0];
  if (!file) return;
  readImageFile(file);
}

function readImageFile(file) {
  const reader = new FileReader();
  reader.onload = ev => {
    const dataUrl = ev.target.result;
    imgB64  = dataUrl.split(',')[1];
    imgMime = file.type;
    document.getElementById('previewImg').src          = dataUrl;
    document.getElementById('imgPreview').style.display = 'block';
  };
  reader.readAsDataURL(file);
}

function removeImage() {
  imgB64  = null;
  imgMime = null;
  document.getElementById('imgPreview').style.display = 'none';
  document.getElementById('imageInput').value         = '';
}

// Wire up drag-and-drop once DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  const dz = document.getElementById('dropZone');

  dz.addEventListener('dragover', e => {
    e.preventDefault();
    dz.classList.add('dragover');
  });
  dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
  dz.addEventListener('drop', e => {
    e.preventDefault();
    dz.classList.remove('dragover');
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) readImageFile(file);
  });
});


/* ══════════════════════════════════════════════════════════════
   6. SYMPTOM ANALYSIS — Gemini 1.5 Pro API
   ══════════════════════════════════════════════════════════════ */

async function stepAnim() {
  for (const id of ['s1', 's2', 's3']) {
    await new Promise(r => setTimeout(r, 700));
    document.getElementById(id).classList.add('done');
  }
}

async function analyzeSymptoms() {
  const apiKey = document.getElementById('apiKey').value.trim();
  if (!apiKey) { showErr('Please enter your Gemini API key.'); return; }

  let symptoms = '';
  if      (tab === 'text')  symptoms = document.getElementById('textInput').value.trim();
  else if (tab === 'voice') symptoms = document.getElementById('voiceTranscript').textContent.trim();
  else if (tab === 'image') symptoms = document.getElementById('imgCtx').value.trim();

  if (!symptoms && !imgB64) { showErr('Please describe your symptoms or upload an image.'); return; }

  // Show loading state
  document.getElementById('errorCard').classList.remove('on');
  document.getElementById('resultsCard').classList.remove('on');
  document.getElementById('loadingCard').classList.add('on');
  document.getElementById('analyzeBtn').disabled = true;
  ['s1', 's2', 's3'].forEach(s => document.getElementById(s).classList.remove('done'));
  stepAnim();

  const area   = document.getElementById('bodyArea').value;
  const prompt = buildPrompt(symptoms, area);

  try {
    const result = await callGemini(apiKey, prompt);
    renderResults(result);
  } catch (err) {
    showErr('Error: ' + err.message);
  } finally {
    document.getElementById('loadingCard').classList.remove('on');
    document.getElementById('analyzeBtn').disabled = false;
  }
}

function buildPrompt(symptoms, area) {
  return `You are a knowledgeable medical AI. Analyse the patient symptoms and respond ONLY with valid JSON, no markdown, no extra text, using exactly this schema:
{
  "severity": "low"|"medium"|"high",
  "conditions": [{"name":"","likelihood":"high"|"medium"|"low","description":""}],
  "actions": [{"type":"urgent"|"soon"|"self","text":""}]
}
severity: high=ER immediately, medium=see doctor soon, low=manageable at home.
List 2-4 conditions ranked by likelihood.
List 3-5 actions. urgent=ER/911, soon=doctor within 1-3 days, self=home care.
Always end actions with one "self" type reminding to consult a real doctor.

Patient input: ${symptoms || '(see attached image)'}${area ? '\nAffected area: ' + area : ''}`;
}

async function callGemini(apiKey, prompt) {
  const parts = [{ text: prompt }];
  if (imgB64) parts.push({ inline_data: { mime_type: imgMime, data: imgB64 } });

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-pro:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0.25, maxOutputTokens: 1200 }
      })
    }
  );

  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || 'API error ' + res.status);

  const raw = (data.candidates?.[0]?.content?.parts?.[0]?.text || '')
    .replace(/```json|```/g, '').trim();

  return JSON.parse(raw);
}


/* ══════════════════════════════════════════════════════════════
   7. RENDER RESULTS
   ══════════════════════════════════════════════════════════════ */

function renderResults(d) {
  // Severity badge
  const sevMap = {
    low:    ['Low Severity',     'sev-low'],
    medium: ['Moderate',         'sev-medium'],
    high:   ['⚠️ High Severity', 'sev-high']
  };
  const [label, cls]  = sevMap[d.severity] || sevMap.medium;
  const badge         = document.getElementById('sevBadge');
  badge.textContent   = label;
  badge.className     = 'sev-badge ' + cls;

  // Conditions list
  const cl = document.getElementById('condList');
  cl.innerHTML = '';
  (d.conditions || []).forEach((c, i) => {
    const lc = { high: 'like-high', medium: 'like-medium', low: 'like-low' }[c.likelihood] || 'like-medium';
    cl.innerHTML += `
      <div class="cond-item">
        <div class="cond-rank">${i + 1}</div>
        <div class="cond-info">
          <div class="cond-name">${esc(c.name)}</div>
          <div class="cond-desc">${esc(c.description)}</div>
        </div>
        <div class="cond-like ${lc}">${c.likelihood}</div>
      </div>`;
  });

  // Actions list
  const al = document.getElementById('actList');
  al.innerHTML = '';
  const am = { urgent: ['act-urgent', '🚨'], soon: ['act-soon', '📅'], self: ['act-self', '🏠'] };
  (d.actions || []).forEach(a => {
    const [ac, ic] = am[a.type] || am.self;
    al.innerHTML += `
      <div class="act-item ${ac}">
        <span class="act-icon">${ic}</span>
        <span>${esc(a.text)}</span>
      </div>`;
  });

  document.getElementById('resultsCard').classList.add('on');
  document.getElementById('resultsCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}


/* ══════════════════════════════════════════════════════════════
   8. MAP — FIND NEAREST HEALTH CENTRE
   ══════════════════════════════════════════════════════════════ */

function findNearest() {
  const btn     = document.getElementById('locateBtn');
  const spinner = document.getElementById('mapSpinner');
  const icon    = document.getElementById('mapIcon');
  const txt     = document.getElementById('mapPlaceholderText');

  if (!navigator.geolocation) {
    txt.textContent = '❌ Geolocation is not supported by your browser.';
    return;
  }

  btn.disabled          = true;
  btn.textContent       = '⏳ Locating…';
  spinner.style.display = 'block';
  icon.style.display    = 'none';
  txt.textContent       = 'Getting your location…';

  navigator.geolocation.getCurrentPosition(
    pos => {
      userLat = pos.coords.latitude;
      userLng = pos.coords.longitude;
      loadMap(userLat, userLng);
      btn.disabled    = false;
      btn.textContent = '🔄 Refresh';
    },
    _err => {
      spinner.style.display = 'none';
      icon.style.display    = 'block';
      icon.textContent      = '❌';
      txt.innerHTML =
        'Location access denied.<br>' +
        '<small>Please allow location access and try again, or use the Google Maps links below.</small>';
      btn.disabled    = false;
      btn.textContent = '🗺️ Use My Location';
      showMapLinks(null, null);
    }
  );
}

function loadMap(lat, lng) {
  const iframe      = document.getElementById('mapIframe');
  const placeholder = document.getElementById('mapPlaceholder');
  const locLabel    = document.getElementById('mapLocLabel');

  iframe.src                = `https://maps.google.com/maps?q=hospital+clinic+health+center&ll=${lat},${lng}&z=14&output=embed&hl=en`;
  iframe.style.display      = 'block';
  placeholder.style.display = 'none';
  locLabel.textContent      = `📍 ${lat.toFixed(4)}, ${lng.toFixed(4)}`;

  showMapLinks(lat, lng);
}

function showMapLinks(lat, lng) {
  const base = lat ? `${lat},${lng}` : 'my+location';

  const dirBtn    = document.getElementById('directionsBtn');
  dirBtn.href     = lat
    ? `https://www.google.com/maps/dir/${lat},${lng}/hospital+near+me`
    : `https://www.google.com/maps/search/hospital+near+me`;
  dirBtn.style.display = 'flex';

  const links = {
    hospitalBtn: `https://www.google.com/maps/search/hospital+near+${base}`,
    pharmacyBtn: `https://www.google.com/maps/search/pharmacy+near+${base}`,
    clinicBtn:   `https://www.google.com/maps/search/clinic+near+${base}`
  };

  Object.entries(links).forEach(([id, href]) => {
    const el         = document.getElementById(id);
    el.href          = href;
    el.style.display = 'flex';
  });
}