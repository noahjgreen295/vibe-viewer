'use strict';
/* global vv, google */

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const state = {
  settings: null,
  key: '',
  scenes: [],
  order: [],        // indices into scenes, in play order
  pos: 0,           // position in order of the scene on screen
  playing: false,
  timer: null,
  preload: null,    // { pos, mode, promise } for the hidden slot
  gen: 0,           // bumps whenever order/source changes, voiding preloads
  mapsPromise: null,
  usage: { count: 0 },
  limitWarned: false,
};

// ---------------- Google Maps loading ----------------
function loadMaps() {
  if (state.mapsPromise) return state.mapsPromise;
  state.mapsPromise = new Promise((resolve, reject) => {
    window.__vvMapsReady = () => resolve(google.maps);
    window.gm_authFailure = () => reject(new Error('Google rejected the API key.'));
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(state.key)}&v=weekly&loading=async&callback=__vvMapsReady`;
    s.async = true;
    s.onerror = () => reject(new Error('Could not reach Google Maps.'));
    document.head.appendChild(s);
  }).catch((e) => { state.mapsPromise = null; throw e; });
  return state.mapsPromise;
}

// ---------------- Slots (two stacked layers we crossfade between) ----------------
class Slot {
  constructor(el) { this.el = el; this.iframe = null; this.pano = null; this.panoEl = null; this.mode = null; this.scene = null; }

  clearOther(mode) {
    if (mode !== 'embed' && this.iframe) { this.iframe.remove(); this.iframe = null; }
    if (this.panoEl) this.panoEl.style.display = mode === 'clean' ? '' : 'none';
  }

  async load(scene, mode) {
    this.mode = mode; this.scene = scene;
    this.clearOther(mode);
    return mode === 'clean' ? this.loadClean(scene) : this.loadEmbed(scene);
  }

  loadEmbed(scene) {
    const p = new URLSearchParams({ key: state.key });
    if (scene.pano) p.set('pano', scene.pano); else p.set('location', `${scene.lat},${scene.lng}`);
    p.set('heading', scene.heading.toFixed(1));
    p.set('pitch', scene.pitch.toFixed(1));
    p.set('fov', String(Math.min(100, Math.max(10, Math.round(scene.fov)))));
    const url = `https://www.google.com/maps/embed/v1/streetview?${p}`;
    if (!this.iframe) {
      this.iframe = document.createElement('iframe');
      this.iframe.allow = 'fullscreen';
      this.iframe.referrerPolicy = 'no-referrer-when-downgrade';
      this.el.appendChild(this.iframe);
    }
    return new Promise((resolve) => {
      const done = () => setTimeout(resolve, 1200); // let tiles paint after the page loads
      this.iframe.onload = done;
      setTimeout(resolve, 8000);
      this.iframe.src = url;
    });
  }

  async loadClean(scene) {
    const maps = await loadMaps();
    if (!this.pano) {
      this.panoEl = document.createElement('div');
      this.panoEl.className = 'pano';
      this.el.appendChild(this.panoEl);
      this.pano = new maps.StreetViewPanorama(this.panoEl, {
        disableDefaultUI: true, showRoadLabels: false, clickToGo: false, linksControl: false,
        panControl: false, zoomControl: false, addressControl: false, fullscreenControl: false,
        motionTracking: false, motionTrackingControl: false, enableCloseButton: false,
        imageDateControl: false, scrollwheel: false, disableDoubleClickZoom: true, keyboardShortcuts: false,
        visible: true,
      });
    }
    const zoom = Math.max(0, Math.log2(180 / scene.fov));
    const pov = { heading: scene.heading, pitch: scene.pitch };
    const ok = await new Promise((resolve) => {
      let triedLocation = false;
      const t = setTimeout(() => { l.remove(); resolve(false); }, 8000);
      const l = this.pano.addListener('status_changed', () => {
        if (this.pano.getStatus() === 'OK') { clearTimeout(t); l.remove(); resolve(true); }
        else if (!triedLocation) { triedLocation = true; this.pano.setPosition({ lat: scene.lat, lng: scene.lng }); }
        else { clearTimeout(t); l.remove(); resolve(false); }
      });
      if (scene.pano) this.pano.setPano(scene.pano);
      else { triedLocation = true; this.pano.setPosition({ lat: scene.lat, lng: scene.lng }); }
    });
    this.pano.setPov(pov);
    this.pano.setZoom(zoom);
    state.usage = await vv.addUsage(1);
    await sleep(700); // tiles
    return ok;
  }

  setShown(on) { this.el.classList.toggle('show', on); }
}

const slots = [new Slot($('slotA')), new Slot($('slotB'))];
let front = 0; // which slot is visible
const back = () => slots[1 - front];

// ---------------- Source choice ----------------
function wantedMode() {
  const s = state.settings;
  let mode = s.source === 'clean' ? 'clean' : s.source === 'embed' ? 'embed' : (s.pan ? 'clean' : 'embed');
  if (mode === 'clean' && state.usage.count >= s.cleanMonthlyLimit) {
    if (!state.limitWarned) {
      toast(`Free clean-view limit reached for this month (${state.usage.count}). Using the free embed.`, 6000);
      state.limitWarned = true;
    }
    mode = 'embed';
  }
  return mode;
}

// ---------------- Order and playback ----------------
function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function buildOrder(keepCurrent) {
  const all = state.scenes.map((_, i) => i);
  const current = state.order[state.pos];
  if (!state.settings.shuffle) {
    state.order = all;
    state.pos = keepCurrent && current != null ? current : 0;
  } else {
    let order = shuffled(all);
    if (keepCurrent && current != null) order = [current, ...order.filter((i) => i !== current)];
    state.order = order;
    state.pos = 0;
  }
  invalidatePreload();
}

function invalidatePreload() { state.gen++; state.preload = null; }

function nextPos(step) {
  const n = state.order.length;
  return ((state.pos + step) % n + n) % n;
}

function startPreload(pos) {
  const mode = wantedMode();
  const scene = state.scenes[state.order[pos]];
  const gen = state.gen;
  state.preload = { pos, mode, gen, promise: back().load(scene, mode).catch((e) => { toast(e.message, 5000); return false; }) };
}

let busy = false;
async function goTo(pos) {
  if (!state.scenes.length || busy) return;
  busy = true;
  try {
    clearTimeout(state.timer);
    const mode = wantedMode();
    const pre = state.preload;
    if (!pre || pre.pos !== pos || pre.mode !== mode || pre.gen !== state.gen) startPreload(pos);
    await state.preload.promise;
    state.preload = null;

    slots[front].setShown(false);
    front = 1 - front;
    slots[front].setShown(true);
    state.pos = pos;
    updateCaption();
    restartPan();

    // Warm up the following scene in the hidden layer.
    await sleep(1000); // wait for the fade before reusing the old layer
    if (state.order.length > 1) startPreload(nextPos(1));
  } finally {
    busy = false;
  }
  schedule();
}

function schedule() {
  clearTimeout(state.timer);
  animateProgress();
  if (!state.playing || state.order.length < 2) return;
  const ms = Math.max(1, Number(state.settings.interval) || 3) * 1000;
  state.timer = setTimeout(() => {
    if (state.pos === state.order.length - 1 && state.settings.shuffle) {
      // Finished a shuffled pass: reshuffle for the next one.
      buildOrder(false);
      goTo(0);
    } else {
      goTo(nextPos(1));
    }
  }, Math.max(0, ms - 1000)); // the 1s fade counts toward the interval
}

function animateProgress() {
  const bar = $('progressBar');
  bar.style.transition = 'none';
  bar.style.width = '0';
  if (!state.playing) return;
  const ms = Math.max(1, Number(state.settings.interval) || 3) * 1000;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    bar.style.transition = `width ${ms}ms linear`;
    bar.style.width = '100%';
  }));
}

function setPlaying(on) {
  state.playing = on;
  document.body.classList.toggle('playing', on);
  if (on) schedule(); else { clearTimeout(state.timer); animateProgress(); }
}

function restart() {
  buildOrder(false);
  goTo(0);
}

// ---------------- Panning ----------------
let panRaf = null;
function restartPan() {
  cancelAnimationFrame(panRaf);
  const slot = slots[front];
  if (!state.settings.pan || slot.mode !== 'clean' || !slot.pano) return;
  let last = performance.now();
  const tick = (now) => {
    const dt = (now - last) / 1000; last = now;
    const pov = slot.pano.getPov();
    slot.pano.setPov({ heading: (pov.heading + dt * 5) % 360, pitch: pov.pitch });
    panRaf = requestAnimationFrame(tick);
  };
  panRaf = requestAnimationFrame(tick);
}

// ---------------- UI ----------------
function updateCaption() {
  const scene = state.scenes[state.order[state.pos]];
  $('capTitle').textContent = scene ? scene.title : '';
  $('capFolder').textContent = scene ? scene.folder : '';
  $('counter').textContent = `${state.pos + 1} / ${state.order.length}`;
}

let toastTimer;
function toast(msg, ms = 2500) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}

function showEmpty(msg, actionLabel, action) {
  $('empty').classList.remove('hidden');
  $('emptyMsg').textContent = msg;
  const b = $('emptyAction');
  b.classList.toggle('hidden', !actionLabel);
  b.textContent = actionLabel || '';
  b.onclick = action || null;
}
const hideEmpty = () => $('empty').classList.add('hidden');

async function saveSettings(patch) {
  state.settings = await vv.setSettings(patch);
}

function syncControls() {
  $('btnShuffle').classList.toggle('on', !!state.settings.shuffle);
  $('interval').value = state.settings.interval;
  $('pan').checked = !!state.settings.pan;
  $('pan').closest('label').style.opacity = state.settings.source === 'embed' ? 0.4 : 1;
}

// Idle auto-hide for caption and controls.
let idleTimer;
function poke() {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!$('settings').open && !$('controls').matches(':hover') && document.activeElement !== $('interval')) {
      document.body.classList.add('idle');
    }
  }, 2500);
}
['mousemove', 'mousedown', 'keydown'].forEach((ev) => window.addEventListener(ev, poke, true));

// ---------------- Reload ----------------
async function reload() {
  setPlaying(false);
  toast('Reloading bookmarks…');
  const r = await vv.loadScenes();
  if (r.error) { showEmpty(r.error, 'Open settings', openSettings); return; }
  if (!r.scenes.length) { showEmpty('No Street View links found in your folder.', 'Open settings', openSettings); return; }
  state.scenes = r.scenes;
  state.order = [];
  buildOrder(false);
  hideEmpty();
  toast(`${r.scenes.length} places loaded${r.skipped.length ? `, ${r.skipped.length} skipped` : ''}`, 3500);
  if (r.skipped.length) console.warn('Skipped bookmarks:', r.skipped);
  await goTo(0);
  setPlaying(true);
}

// ---------------- Settings dialog ----------------
async function openSettings() {
  const s = state.settings;
  $('setKey').value = state.key;
  $('setSource').value = s.source;
  $('setFolder').value = s.folder;
  $('setFile').value = s.bookmarksFile;
  state.usage = await vv.getUsage();
  $('usage').textContent = `Clean-view loads this month: ${state.usage.count} of ${s.cleanMonthlyLimit} free.`;
  $('settings').showModal();
}

$('settings').addEventListener('close', async () => {
  if ($('settings').returnValue !== 'save') return;
  const key = $('setKey').value.trim();
  const keyChanged = key !== state.key;
  const before = { ...state.settings };
  await vv.setKey(key);
  state.key = key;
  await saveSettings({ source: $('setSource').value, folder: $('setFolder').value.trim() || 'places', bookmarksFile: $('setFile').value.trim() });
  syncControls();
  if (keyChanged && state.mapsPromise) { location.reload(); return; } // new key needs a fresh Maps load
  if (keyChanged || before.folder !== state.settings.folder || before.bookmarksFile !== state.settings.bookmarksFile || !state.scenes.length) {
    if (!state.key) { showEmpty('Add your Google Maps API key to begin.', 'Add API key', openSettings); return; }
    reload();
  } else if (before.source !== state.settings.source) {
    invalidatePreload();
    goTo(state.pos);
  }
});

// ---------------- Wire up controls ----------------
$('btnPlay').onclick = () => setPlaying(!state.playing);
$('btnRestart').onclick = restart;
$('btnShuffle').onclick = async () => {
  await saveSettings({ shuffle: !state.settings.shuffle });
  syncControls();
  buildOrder(true);
  updateCaption();
  toast(state.settings.shuffle ? 'Shuffle on' : 'Shuffle off');
  if (state.order.length > 1 && !busy) startPreload(nextPos(1));
  schedule();
};
$('btnReload').onclick = reload;
$('btnSettings').onclick = openSettings;

$('interval').addEventListener('change', async (e) => {
  let v = parseFloat(e.target.value);
  if (!isFinite(v) || v < 1) v = 1;
  await saveSettings({ interval: v });
  syncControls();
  schedule();
});

$('pan').addEventListener('change', async (e) => {
  await saveSettings({ pan: e.target.checked });
  if (state.settings.pan && state.settings.source === 'hybrid') {
    toast('Pan on: clean view (uses free monthly allowance)', 3500);
  }
  invalidatePreload();
  if (state.scenes.length && wantedMode() !== slots[front].mode) goTo(state.pos);
  else restartPan();
});

$('stage').addEventListener('dblclick', () => vv.toggleFullscreen());

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || $('settings').open) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); setPlaying(!state.playing); }
  else if (k === 'arrowright') goTo(nextPos(1));
  else if (k === 'arrowleft') goTo(nextPos(-1));
  else if (k === 'home') restart();
  else if (k === 's') $('btnShuffle').click();
  else if (k === 'p') $('pan').click();
  else if (k === 'r' && e.ctrlKey) { e.preventDefault(); reload(); }
  else if (k === 'f' || k === 'f11') { e.preventDefault(); vv.toggleFullscreen(); }
});

// ---------------- Start ----------------
(async function init() {
  state.settings = await vv.getSettings();
  state.key = await vv.getKey();
  state.usage = await vv.getUsage();
  syncControls();
  poke();
  if (!state.key) { showEmpty('Add your Google Maps API key to begin.', 'Add API key', openSettings); return; }
  showEmpty('Loading your places…');
  reload();
})();
