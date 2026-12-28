import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVars, readSide, match, buildStatus } from '../status-source.mjs';

// synthetic sample in the source's format
const SCRIPT = `
var paivitysaika='24.12.2026 08:58';
var iy_1='5';
var iy_1_nimi='Aleksin rinne (valaistu)';
var iy_1_extra1='10:00';
var iy_1_extra2='16:45';
var iy_1_extra5='67.552233,24.245744';
var iy_1_avoinna='Avoinna';
var iy_2='6';
var iy_2_nimi='Käärmemäki ';
var iy_2_extra1='10:00';
var iy_2_extra2='17:00';
var iy_2_extra5='63.295752,28.016606';
var iy_2_avoinna='Avoinna';
var iy_3='7';
var iy_3_nimi='Formulamäki';
var iy_3_extra1='10:00';
var iy_3_avoinna='Suljettu';
var iy_4='5';
var iy_4_nimi='Bike trail reusing number 5';
var iy_4_extra1='';
var iy_4_avoinna='';
var iy_5='';
var iy_5_nimi='';
var iy_6='31b';
var iy_6_nimi='Yhdysreitti';
var iy_6_extra1='10:00';
var iy_6_avoinna='Avoinna';
var iy_1_hi='1';
var iy_1_hi_nimi='Huippu';
var iy_1_hi_extra1='10:00';
var iy_1_hi_extra3='67.5600,24.2380';
var iy_1_hi_avoinna='Avoinna';
var iy_2_hi='2';
var iy_2_hi_nimi='Jokeri 1 ja 2';
var iy_2_hi_extra1='10:00';
var iy_2_hi_extra3='';
var iy_2_hi_avoinna='Avoinna';
var iy_3_hi='3';
var iy_3_hi_nimi='Rillumarei (pois käytöstä)';
var iy_3_hi_extra1='';
var iy_3_hi_avoinna='Suljettu';
`;
const OVERRIDE = `
 iy_2_extra1='x';
 iy_2_extra2='';
 if ((iy_2_extra1=='')||(iy_2_extra1.indexOf('x')>=0)) iy_2_avoinna='Suljettu';
`;
const line = (id, kind, ref, coordinates, name = '') => ({
  properties: { id, kind, ref, name }, geometry: { type: 'LineString', coordinates },
});
const FEATURES = [
  line(1, 'piste', '5', [[24.24, 67.55], [24.25, 67.56]]),
  line(2, 'piste', '6', [[24.24, 67.55], [24.25, 67.56]]),
  line(3, 'piste', '6, 7', [[24.24, 67.55], [24.25, 67.56]]),
  line(4, 'piste', '99', [[24.24, 67.55], [24.25, 67.56]]),
  line(5, 'lift', '', [[24.237, 67.558], [24.239, 67.562]], 'Unnamed in source'), // ~10 m from Huippu
  line(6, 'lift', '', [[24.30, 67.60], [24.31, 67.60]], 'Elsewhere'),
  line(7, 'lift', '', [[24.30, 67.60], [24.31, 67.60]], 'Jokeri 2'),
  line(8, 'lift', '', [[24.2375, 67.559], [24.2385, 67.561]], 'Rillumarei'), // next to Huippu, but named
  line(9, 'piste', '31', [[24.24, 67.55], [24.25, 67.56]]),
];
const side = () => readSide(parseVars(OVERRIDE, parseVars(SCRIPT)), 'iy');

test('reads open, closed, overridden and bad-coordinate entries', () => {
  const s = side();
  assert.equal(s.pistes.length, 5); // empty slot dropped
  assert.deepEqual(s.pistes.map((p) => p.open), [true, false, false, false, true]);
  assert.equal(s.pistes[0].name, 'Aleksin rinne (valaistu)');
  assert.equal(s.pistes[1].lat, undefined); // 63°N typo rejected
  assert.equal(s.lifts[0].open, true);
});

test('joins pistes by number', () => {
  const items = match(FEATURES, side());
  assert.equal(items[1].open, true); // first "5" wins over the bike trail
  assert.equal(items[1].name, 'Aleksin rinne (valaistu)');
  assert.equal(items[2].open, false);
  assert.equal(items[3].open, false); // "6, 7": both closed
  assert.equal(items[4], undefined); // unknown number → no status
  assert.equal(items[9].open, true); // "31" picks up "31b"
});

test('joins lifts by name first, then by distance', () => {
  const items = match(FEATURES, side());
  assert.equal(items[5].ref, '1'); // the resort's own lift number
  assert.equal(items[5].name, 'Huippu'); // no name match → nearest within 100 m
  assert.equal(items[6], undefined); // nothing near, no name
  assert.equal(items[7].open, true); // "Jokeri 1 ja 2" covers "Jokeri 2", even without coordinates
  assert.equal(items[8].open, false); // name beats the closer Huippu
});

test('an unrecognised page yields nothing', () => {
  assert.deepEqual(readSide(parseVars('<html>503</html>'), 'iy'), { pistes: [], lifts: [] });
});

test('refuses to build a status when one side is unreadable', () => {
  const good = parseVars(SCRIPT);
  assert.throws(() => buildStatus(FEATURES, [good, new Map()]), /yllasski/);
  const ys = parseVars(SCRIPT.replaceAll('iy_', 'ys_') + "var luonnon_lunta='43';");
  assert.equal(buildStatus(FEATURES, [good, ys]).snowCm, 43);
});
