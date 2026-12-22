// The sun: shadows in 3D at a date and time, from the project's location (Settings) or, without one,
// from the drawing's National Grid coordinates. The date and time are a choice of each computer, not saved.
import { sunPosition, daysIn } from './sunpos.js';
import { fromBng, isBng, utcOffset, zoneName, zoneOk } from './geo.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const KEY = 'kca-sun';
const PLAY = 14000; // ms for a whole day
const clock = h => { const m = Math.round(h * 60); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

// Where the project is: the location saved in Settings, else one worked out from National Grid coordinates
export function locate(saved, centre) {
  if (saved && Number.isFinite(saved.lat) && Number.isFinite(saved.lon)) return { north: 0, zone: 'Europe/London', ...saved, from: 'settings' };
  if (centre && isBng(centre[0], centre[1])) return { ...fromBng(centre[0], centre[1]), from: 'grid' };
  return null;
}
// The sun at a clock time of a day, for a location { lat, lon, north, zone }
export function sunAt(loc, month, day, hour) {
  const tz = utcOffset(loc.zone, month, day, hour);
  return sunPosition({ lat: loc.lat, lon: loc.lon, north: loc.north || 0, tz }, month, day, hour);
}
// Sunrise and sunset, clock hours, to the nearest minute or so
export function daylight(loc, month, day) {
  let rise = null, set = null;
  for (let h = 0; h <= 24; h += 1 / 30) if (sunAt(loc, month, day, h).altitude > 0) { if (rise === null) rise = h; set = h; }
  return rise === null ? null : { rise, set };
}

// opts: location() saved location or null, centre() a point of the scheme [x, y] or null, to3d(), settings(), toast(text)
export function makeSun(view, opts) {
  const $ = id => document.getElementById(id), bar = $('sunbar'), btn = $('sun'), time = $('stime');
  let s = { month: 3, day: 21, hour: 12 };
  try { s = { ...s, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { }
  let on = false, playing = 0, told = false;
  $('smonth').replaceChildren(...MONTHS.map((m, i) => new Option(m, i + 1)));
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { } };
  const loc = () => locate(opts.location(), opts.centre());
  const days = new Map(), daylit = (l, m, d) => { // sunrise and sunset change only with the place and the day
    const k = [l.lat, l.lon, l.zone, m, d].join();
    if (!days.has(k)) { if (days.size > 50) days.clear(); days.set(k, daylight(l, m, d)); }
    return days.get(k);
  };

  function update() {
    btn.setAttribute('aria-pressed', on);
    bar.hidden = !on;
    if (!on) { stop(); view.setSun(null); return; }
    s.day = Math.min(Math.max(1, Math.round(s.day) || 1), daysIn(s.month));
    $('smonth').value = s.month; $('sday').value = s.day;
    for (const b of $('sdays').children) b.setAttribute('aria-pressed', +b.dataset.m === s.month && +b.dataset.d === s.day);
    const l = loc();
    if (!l) { view.setSun(null); $('sclock').textContent = ''; $('snote').textContent = 'Set the project location in Settings first.'; time.disabled = true; return; }
    if (l.from === 'grid' && !told) { told = true; opts.toast(`Location from the drawing's National Grid coordinates: ${l.lat.toFixed(3)}°, ${l.lon.toFixed(3)}°, true north ${l.north.toFixed(2)}°. Settings can change it.`); }
    const d = daylit(l, s.month, s.day);
    time.disabled = !d;
    if (d) { time.min = d.rise; time.max = d.set; s.hour = Math.min(d.set, Math.max(d.rise, s.hour)); time.value = s.hour; }
    const p = sunAt(l, s.month, s.day, s.hour), up = p.altitude > 0;
    view.setSun(up ? p.vec : null);
    $('sclock').textContent = `${clock(s.hour)} ${zoneName(l.zone, s.month, s.day, s.hour)}`;
    $('snote').textContent = !d ? 'No sun on this day.' : !up ? 'The sun is down.' : `${view.mode !== '3d' ? 'Shadows on the ground. ' : ''}Sun ${Math.round(p.altitude)}° high, from ${Math.round(p.azimuth)}°`;
    keep();
  }
  function stop() { if (playing) { cancelAnimationFrame(playing); playing = 0; } $('splay').textContent = '▶'; }
  function play() {
    if (playing) return stop();
    const l = loc(), d = l && daylit(l, s.month, s.day); if (!d) return;
    if (s.hour >= d.set - 0.01) s.hour = d.rise;
    $('splay').textContent = '❚❚';
    let last = performance.now();
    const step = now => {
      s.hour += (now - last) / PLAY * 24; last = now;
      if (s.hour >= d.set) { s.hour = d.set; update(); return stop(); }
      update(); playing = requestAnimationFrame(step);
    };
    playing = requestAnimationFrame(step);
  }
  btn.onclick = () => { on = !on; btn.blur(); if (on && view.mode !== '3d') opts.to3d(); update(); };
  $('sclose').onclick = () => { on = false; update(); };
  $('splay').onclick = play;
  time.oninput = () => { stop(); s.hour = +time.value; update(); };
  $('smonth').onchange = () => { s.month = +$('smonth').value; update(); };
  $('sday').onchange = () => { s.day = +$('sday').value; update(); };
  for (const b of $('sdays').children) b.onclick = () => { s.month = +b.dataset.m; s.day = +b.dataset.d; update(); };
  for (const el of [bar]) el.addEventListener('keydown', e => e.stopPropagation()); // typing here is not a shortcut of the drawing

  return {
    get on() { return on; },
    get at() { return { ...s }; }, // the day and hour picked, also while it is off
    refresh: () => { if (on) update(); }, // the location or the mode changed
    north: () => (loc()?.north || 0) * Math.PI / 180, // true north from the drawing's Y axis, radians anticlockwise
    locate: loc,
    zoneOk,
  };
}
