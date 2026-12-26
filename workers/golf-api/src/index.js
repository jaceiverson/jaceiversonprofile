// Found-ball API for jaceiverson.com/golf/found-a-ball/.
//
//   GET  /api/golf/finds          -> {"finds": [...]}   public list for the map (notes stay private)
//   POST /api/golf/finds          -> {"ok": true, "find": {...}}   record a found ball
//   GET  /api/golf/courses?q=...  -> {"courses": [...]} golf course autocomplete
//   GET  /B                       -> 302 to the form; Telegram ping per QR scan
//
// Finds live in the D1 database bound as DB (schema.sql). Course suggestions come from
// OpenStreetMap through Photon (photon.komoot.io), biased toward the visitor's rough location
// from Cloudflare, plus courses already in the database.
// Turnstile is checked only when the TURNSTILE_SECRET secret is set, and each new find is sent
// to Telegram when TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const SPOTS = ['Tee box', 'Fairway', 'Rough', 'Bunker', 'Water', 'Trees', 'Green', 'Out of bounds', 'Other'];
const RATE_LIMIT = 5;           // finds per visitor...
const RATE_WINDOW_MIN = 60;     // ...per this many minutes

const json = (body, status = 200, extra = {}) =>
  Response.json(body, { status, headers: { ...CORS, 'Cache-Control': 'no-store', ...extra } });

const clean = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');

    // QR short link on the golf balls: ping Telegram, then send the finder to the form.
    if (path === '/B') {
      ctx.waitUntil(notifyScan(request, env).catch(err => console.error('scan notify', err)));
      return Response.redirect(`${url.origin}/golf/found-a-ball/?src=qr`, 302);
    }

    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });

    try {
      if (path === '/api/golf/finds' && request.method === 'GET') return await listFinds(env);
      if (path === '/api/golf/finds' && request.method === 'POST') return await addFind(request, env, ctx);
      if (path === '/api/golf/courses' && request.method === 'GET') return await courses(request, url, env, ctx);
    } catch (err) {
      console.error(err);
      return json({ error: 'Something went wrong on my end. Try again in a minute?' }, 500);
    }
    return json({ error: 'Not found' }, 404);
  },
};

async function listFinds(env) {
  const { results } = await env.DB.prepare(
    `SELECT id, course, city, state, lat, lon, hole, spot, spot_detail, name, found_on
       FROM finds WHERE hidden = 0 ORDER BY found_on DESC, id DESC LIMIT 500`
  ).all();
  return json({ finds: results }, 200, { 'Cache-Control': 'public, max-age=30' });
}

async function addFind(request, env, ctx) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Bad request' }, 400); }

  // Honeypot: people never see this field, bots fill it in. Pretend it worked.
  if (clean(body.website, 200)) return json({ ok: true });

  const ip = request.headers.get('CF-Connecting-IP') || 'local';

  if (env.TURNSTILE_SECRET) {
    const ok = await verifyTurnstile(env.TURNSTILE_SECRET, body.turnstile, ip);
    if (!ok) return json({ error: "Couldn't verify you're human. Refresh and try again." }, 400);
  }

  const course = clean(body.course, 120);
  const foundOn = clean(body.found_on, 10);
  const hole = body.hole === null || body.hole === '' || body.hole === undefined ? null : Number(body.hole);
  const spot = clean(body.spot, 40);
  const errors = [];
  if (!course) errors.push('Which course?');
  if (hole !== null && !(Number.isInteger(hole) && hole >= 1 && hole <= 36)) errors.push('Hole should be 1-36.');
  if (!SPOTS.includes(spot)) errors.push('Where on the hole?');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(foundOn) || isNaN(Date.parse(foundOn))) errors.push('When did you find it?');
  else if (Date.parse(foundOn) > Date.now() + 36 * 3600e3) errors.push("That date hasn't happened yet.");
  if (errors.length) return json({ error: errors.join(' ') }, 400);

  const ipHash = await sha256(`${env.IP_SALT || 'golf'}:${ip}`);
  const recent = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM finds WHERE ip_hash = ? AND created_at > datetime('now', ?)`
  ).bind(ipHash, `-${RATE_WINDOW_MIN} minutes`).first();
  if (recent.n >= RATE_LIMIT) return json({ error: "That's a lot of balls. Try again a little later." }, 429);

  // Coordinates come from the picked suggestion; a typed-in course gets one best-effort lookup.
  let lat = num(body.lat, -90, 90), lon = num(body.lon, -180, 180);
  let city = clean(body.city, 80), state = clean(body.state, 80);
  if (lat === null || lon === null) {
    const [hit] = await photon(course, request.cf, 1);
    if (hit) ({ lat, lon, city, state } = hit);
  }

  const row = await env.DB.prepare(
    `INSERT INTO finds (course, city, state, lat, lon, hole, spot, spot_detail, name, note, found_on, ip_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING id, course, city, state, lat, lon, hole, spot, spot_detail, name, found_on`
  ).bind(
    course, city || null, state || null, lat, lon, hole, spot,
    clean(body.spot_detail, 200) || null, clean(body.name, 60) || null, clean(body.note, 1000) || null,
    foundOn, ipHash
  ).first();

  const note = clean(body.note, 1000);
  ctx.waitUntil(notify(env, row, note).catch(err => console.error('notify failed', err)));

  return json({ ok: true, find: row }, 201);
}

// Telegram alert for each new find. Needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID secrets.
async function notify(env, f, note) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  const where = [f.city, f.state].filter(Boolean).join(', ');
  const lines = [
    '⛳ Someone found one of your balls!',
    `${f.course}${where ? ` (${where})` : ''}`,
    `${f.hole ? `Hole ${f.hole}` : 'Hole ?'} · ${f.spot}${f.spot_detail ? ` — ${f.spot_detail}` : ''}`,
    `Found ${f.found_on}${f.name ? ` by ${f.name}` : ''}`,
  ];
  if (note) lines.push('', `Note: ${note}`);
  if (f.lat != null) lines.push('', `https://www.openstreetmap.org/?mlat=${f.lat}&mlon=${f.lon}#map=15/${f.lat}/${f.lon}`);
  lines.push('https://jaceiverson.com/golf/found-a-ball/');
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: lines.join('\n'), disable_web_page_preview: true }),
  });
  if (!res.ok) console.error('telegram', res.status, await res.text());
}

// Each QR scan: a row in the SCANS database (bots included, flagged), then a Telegram alert
// for real visitors. Skips link-preview bots so a shared link doesn't ping.
// Past SCAN_LIMIT (wrangler.toml) a scan is neither saved nor sent; the finder is redirected either way.
async function notifyScan(request, env) {
  if (env.SCAN_LIMIT) {
    const { success } = await env.SCAN_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'local' });
    if (!success) return;
  }

  const ua = request.headers.get('User-Agent') || '';
  const isBot = /bot|crawler|spider|preview|facebookexternalhit|slack|whatsapp|telegram|discord/i.test(ua);
  const cf = request.cf || {};
  const device = /iphone|ipad/i.test(ua) ? 'iPhone/iPad' : /android/i.test(ua) ? 'Android' : 'other device';

  if (env.SCANS) {
    const ip = request.headers.get('CF-Connecting-IP') || 'local';
    const ipHash = await sha256(`${env.IP_SALT || 'golf'}:${ip}`);
    const lat = num(cf.latitude, -90, 90), lon = num(cf.longitude, -180, 180);
    await env.SCANS.prepare(
      `INSERT INTO scans (ip_hash, city, region, postal_code, country, timezone, lat, lon, asn, network,
                          colo, device, user_agent, language, query, is_bot)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      ipHash, cf.city || null, cf.region || null, cf.postalCode || null, cf.country || null, cf.timezone || null,
      lat, lon, cf.asn ?? null, cf.asOrganization || null, cf.colo || null, device,
      ua.slice(0, 500) || null, (request.headers.get('Accept-Language') || '').slice(0, 100) || null,
      new URL(request.url).search.slice(1, 200) || null, isBot ? 1 : 0,
    ).run().catch(err => console.error('scan insert', err));
  }

  if (isBot || !env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  const where = [cf.city, cf.region, cf.country].filter(Boolean).join(', ') || 'unknown location';
  const text = `📷 Golf ball QR scanned\n${where} · ${device}`;
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
  });
  if (!res.ok) console.error('telegram', res.status, await res.text());
}

async function courses(request, url, env, ctx) {
  const q = clean(url.searchParams.get('q'), 80);
  if (q.length < 2) return json({ courses: [] });

  const [osm, known] = await Promise.all([
    photon(q, request.cf, 8).catch(() => []),
    env.DB.prepare(
      `SELECT course AS name, city, state, lat, lon, COUNT(*) AS finds FROM finds
        WHERE hidden = 0 AND course LIKE ? GROUP BY course ORDER BY finds DESC LIMIT 5`
    ).bind(`%${q}%`).all().then(r => r.results).catch(() => []),
  ]);

  // Courses with finds first, then OSM; drop duplicate names.
  const seen = new Set();
  const out = [];
  for (const c of [...known, ...osm]) {
    const key = c.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: c.name, city: c.city || null, state: c.state || null, lat: c.lat ?? null, lon: c.lon ?? null });
  }
  return json({ courses: out.slice(0, 8) }, 200, { 'Cache-Control': 'public, max-age=300' });
}

// Golf course search on OpenStreetMap data, nudged toward where the request came from.
async function photon(q, cf, limit) {
  const p = new URLSearchParams({ q, limit: String(limit), lang: 'en', osm_tag: 'leisure:golf_course' });
  if (cf?.latitude && cf?.longitude) { p.set('lat', cf.latitude); p.set('lon', cf.longitude); }
  const res = await fetch(`https://photon.komoot.io/api/?${p}`, {
    headers: { 'User-Agent': 'jaceiverson.com found-ball form' },
    cf: { cacheTtl: 86400, cacheEverything: true },
  });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.features || [])
    .filter(f => f.properties?.name)
    .map(f => ({
      name: f.properties.name,
      city: f.properties.city || f.properties.county || null,
      state: f.properties.state || f.properties.country || null,
      lat: f.geometry.coordinates[1],
      lon: f.geometry.coordinates[0],
    }));
}

async function verifyTurnstile(secret, token, ip) {
  if (!token) {
    console.warn('turnstile rejected: no token sent');
    return false;
  }
  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  form.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  const out = await res.json();
  if (!out.success) console.warn('turnstile rejected', out['error-codes'], out.hostname);
  return out.success === true;
}

function num(v, min, max) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

async function sha256(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
