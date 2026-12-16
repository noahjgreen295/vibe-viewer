'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseMapsUrl, loadScenes } = require('../src/bookmarks');

test('parses a standard Street View URL', () => {
  const s = parseMapsUrl('https://www.google.com/maps/@40.7484405,-73.9856644,3a,75y,210.5h,95.2t/data=!3m6!1e1!3m4!1sAbC_dEf123!2e0!7i16384!8i8192?entry=ttu');
  assert.equal(s.lat, 40.7484405);
  assert.equal(s.lng, -73.9856644);
  assert.equal(s.fov, 75);
  assert.equal(s.heading, 210.5);
  assert.ok(Math.abs(s.pitch - 5.2) < 1e-9);
  assert.equal(s.pano, 'AbC_dEf123');
  assert.equal(s.photoSphere, false);
  assert.equal(s.isStreetView, true);
});

test('parses a place URL with photo sphere pano', () => {
  const s = parseMapsUrl('https://www.google.com/maps/place/Eiffel+Tower/@48.8583701,2.2944813,3a,90y,45h,80t/data=!3m8!1e1!3m6!1sAF1QipXyz%2Fabc!2e10!3e11');
  assert.equal(s.pano, 'AF1QipXyz/abc');
  assert.equal(s.photoSphere, true);
  assert.ok(Math.abs(s.pitch + 10) < 1e-9);
});

test('plain map URL still gives a location', () => {
  const s = parseMapsUrl('https://www.google.com/maps/@35.6,139.7,15z');
  assert.equal(s.isStreetView, false);
  assert.equal(s.lat, 35.6);
});

test('rejects non-maps URLs', () => {
  assert.equal(parseMapsUrl('https://example.com/@1,2'), null);
  assert.equal(parseMapsUrl('not a url'), null);
});

test('loads nested places folder from a Bookmarks file', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vv-')), 'Bookmarks');
  const sv = (id) => `https://www.google.com/maps/@1,2,3a,75y,10h,90t/data=!3m4!1e1!3m2!1s${id}!2e0`;
  fs.writeFileSync(file, JSON.stringify({ roots: {
    bookmark_bar: { type: 'folder', name: 'Bookmarks bar', children: [
      { type: 'url', name: 'outside', url: sv('nope') },
      { type: 'folder', name: 'Places', children: [
        { type: 'url', name: 'A', url: sv('a') },
        { type: 'folder', name: 'Europe', children: [
          { type: 'folder', name: 'France', children: [{ type: 'url', name: 'B', url: sv('b') }] },
          { type: 'url', name: 'junk', url: 'https://news.ycombinator.com' },
        ] },
      ] },
    ] },
    other: { type: 'folder', children: [] },
  } }));
  const r = await loadScenes({ file });
  assert.equal(r.error, null);
  assert.deepEqual(r.scenes.map((s) => s.pano), ['a', 'b']);
  assert.equal(r.scenes[1].folder, 'Europe / France');
  assert.equal(r.skipped.length, 1);
});

test('missing folder reports an error', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vv-')), 'Bookmarks');
  fs.writeFileSync(file, JSON.stringify({ roots: { bookmark_bar: { type: 'folder', children: [] } } }));
  const r = await loadScenes({ file });
  assert.match(r.error, /places/);
});
