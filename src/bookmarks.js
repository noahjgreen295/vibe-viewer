'use strict';
// Reads Chrome's local Bookmarks file and turns the Street View links inside
// the "places" folder (and all its subfolders) into scene objects.

const fs = require('fs');
const path = require('path');
const os = require('os');

const SHORT_LINK = /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\//i;

function defaultBookmarksPath() {
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(base, 'Google', 'Chrome', 'User Data', 'Default', 'Bookmarks');
}

// Find a folder by name (case-insensitive). Looks in the bookmarks bar first,
// then anywhere else in the tree.
function findFolder(json, name) {
  const want = name.trim().toLowerCase();
  const roots = json.roots || {};
  const order = ['bookmark_bar', 'other', 'synced'];
  const search = (node) => {
    if (!node || node.type !== 'folder') return null;
    if ((node.name || '').trim().toLowerCase() === want) return node;
    for (const child of node.children || []) {
      const hit = search(child);
      if (hit) return hit;
    }
    return null;
  };
  // Prefer a direct child of the bookmarks bar.
  const bar = roots.bookmark_bar;
  const direct = (bar && bar.children || []).find(
    (c) => c.type === 'folder' && (c.name || '').trim().toLowerCase() === want);
  if (direct) return direct;
  for (const key of order) {
    const hit = search(roots[key]);
    if (hit) return hit;
  }
  return null;
}

// Flatten every URL under a folder, keeping the folder path for display.
function collectUrls(folder, trail = []) {
  const out = [];
  for (const child of folder.children || []) {
    if (child.type === 'url') {
      out.push({ title: child.name || '', url: child.url, folder: trail.join(' / ') });
    } else if (child.type === 'folder') {
      out.push(...collectUrls(child, [...trail, child.name]));
    }
  }
  return out;
}

// Parse a Google Maps / Street View URL.
// Example: https://www.google.com/maps/@40.75,-73.98,3a,75y,210h,95t/data=!3m6!1e1!3m4!1sPANO!2e0!7i16384!8i8192
function parseMapsUrl(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (!/google\.[a-z.]+$/i.test(u.hostname) || !u.pathname.includes('/maps')) return null;

  const full = decodeURIComponent(u.pathname + u.search);
  const at = full.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)((?:,[^/]*)?)/);
  if (!at) return null;

  const scene = {
    lat: parseFloat(at[1]),
    lng: parseFloat(at[2]),
    heading: 0,
    pitch: 0,
    fov: 90,
    pano: null,
    photoSphere: false,
    isStreetView: false,
  };

  for (const part of (at[3] || '').split(',').filter(Boolean)) {
    const m = part.match(/^(-?\d+(?:\.\d+)?)([a-z])$/i);
    if (!m) continue;
    const v = parseFloat(m[1]);
    switch (m[2]) {
      case 'a': if (v === 3) scene.isStreetView = true; break;
      case 'y': scene.fov = Math.min(120, Math.max(10, v)); break;
      case 'h': scene.heading = ((v % 360) + 360) % 360; break;
      case 't': scene.pitch = Math.min(90, Math.max(-90, v - 90)); break;
    }
  }

  const data = full.split('/data=')[1] || '';
  const pano = data.match(/!1s([^!]+)!2e(\d+)/);
  if (pano) {
    scene.pano = pano[1];
    scene.photoSphere = pano[2] === '10';
    scene.isStreetView = true;
  } else if (/!1e1(!|$)/.test(data)) {
    scene.isStreetView = true;
  }
  return scene;
}

// Follow a maps.app.goo.gl short link to its full URL. `fetchImpl` lets the
// Electron main process pass its own fetch.
async function resolveShortLink(url, fetchImpl = fetch) {
  let current = url;
  for (let i = 0; i < 5 && !/\/maps\/.*@/.test(current); i++) {
    const res = await fetchImpl(current, { redirect: 'manual' });
    const next = res.headers.get('location');
    if (!next) break;
    current = new URL(next, current).toString();
  }
  return current;
}

// Main entry: read the file, find the folder, parse every bookmark.
// Returns { scenes, skipped, error }.
async function loadScenes({ file = defaultBookmarksPath(), folder = 'places', fetchImpl } = {}) {
  let json;
  try {
    json = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return { scenes: [], skipped: [], error: `Could not read Chrome bookmarks at ${file}: ${e.message}` };
  }
  const root = findFolder(json, folder);
  if (!root) return { scenes: [], skipped: [], error: `No bookmark folder named "${folder}" found.` };

  const scenes = [];
  const skipped = [];
  for (const bm of collectUrls(root)) {
    let url = bm.url;
    if (SHORT_LINK.test(url)) {
      try { url = await resolveShortLink(url, fetchImpl); } catch { /* fall through */ }
    }
    const parsed = parseMapsUrl(url);
    if (parsed) scenes.push({ ...bm, ...parsed, url });
    else skipped.push(bm);
  }
  return { scenes, skipped, error: null };
}

module.exports = { defaultBookmarksPath, findFolder, collectUrls, parseMapsUrl, resolveShortLink, loadScenes };
