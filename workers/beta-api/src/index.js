// Beta sign-ups for the iPhone apps on jaceiverson.com/projects.
//
//   POST /api/beta  {name, email, apps: [...], why, website, turnstile}  ->  {"ok": true}
//
// Each request is sent to Telegram with the same bot as golf-api (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID).
// `turnstile` is the page's Cloudflare Turnstile token, checked when the TURNSTILE_SECRET secret is set.
// `website` is a honeypot: people never see it, bots fill it in.

const ORIGINS = ['https://jaceiverson.com', 'https://www.jaceiverson.com'];
// The apps on the page that take beta testers. Anything else in `apps` is dropped.
const APPS = ['Playlist Roulette', 'Cardoku', 'SkratchPad', 'Road Trip', 'Gyro Playground', 'Buttons'];

const cors = (request) => {
  const origin = request.headers.get('Origin');
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
};

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[ \t]+/g, ' ').trim().slice(0, max) : '');

export default {
  async fetch(request, env) {
    const headers = { ...cors(request), 'Cache-Control': 'no-store' };
    const json = (body, status = 200) => Response.json(body, { status, headers });
    const path = new URL(request.url).pathname.replace(/\/+$/, '');

    if (request.method === 'OPTIONS') return new Response(null, { headers });
    if (path !== '/api/beta' || request.method !== 'POST') return json({ error: 'Not found' }, 404);

    try {
      const ip = request.headers.get('CF-Connecting-IP') || 'local';
      if (env.LIMITER) {
        const { success } = await env.LIMITER.limit({ key: ip });
        if (!success) return json({ error: 'Too many requests. Try again in a minute.' }, 429);
      }

      let body;
      try { body = await request.json(); } catch { return json({ error: 'Bad request' }, 400); }
      if (clean(body.website, 200)) return json({ ok: true });   // honeypot: pretend it worked

      const name = clean(body.name, 80);
      const email = clean(body.email, 120);
      const apps = (Array.isArray(body.apps) ? body.apps : []).filter((a) => APPS.includes(a));
      const why = clean(body.why, 1500);
      const problems = [];
      if (!name) problems.push('your name');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('a valid email');
      if (!apps.length) problems.push('at least one app');
      if (!why) problems.push('why you want to join');
      if (problems.length) return json({ error: `Please add ${problems.join(', ')}.` }, 400);

      if (env.TURNSTILE_SECRET && !(await verifyTurnstile(env.TURNSTILE_SECRET, body.turnstile, ip))) {
        return json({ error: "Couldn't verify you're human. Refresh and try again." }, 400);
      }

      if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) throw new Error('Telegram secrets are not set');
      const text = [
        '🧪 Beta request',
        `Apps: ${apps.join(', ')}`,
        '',
        `Name: ${name}`,
        `Apple ID email: ${email}`,
        '',
        'Why:',
        why,
      ].join('\n');
      const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
      });
      if (!res.ok) throw new Error(`telegram ${res.status}: ${await res.text()}`);
      return json({ ok: true });
    } catch (err) {
      console.error(err);
      return json({ error: "Couldn't send that. Try again, or email me instead." }, 502);
    }
  },
};

async function verifyTurnstile(secret, token, ip) {
  if (typeof token !== 'string' || !token) {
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
