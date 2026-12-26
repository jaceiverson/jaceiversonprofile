// Corporate B.S. phrase API: GET https://jaceiverson.com/api/bs -> {"bs": "..."}
// Add ?format=text for the plain phrase. Any other path under the route (for example
// /api/bs/words.json) passes through to GitHub Pages unchanged.
// Word lists are bundled from the site's api/bs/words.json at deploy time
// (originally from https://www.atrixnet.com/bs-generator.html).
import words from '../../../api/bs/words.json';

const ORDER = ['adverbs', 'verbs', 'adjectives', 'nouns'];

function phrase() {
  return ORDER.map(k => words[k][Math.floor(Math.random() * words[k].length)]).join(' ');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/bs' && url.pathname !== '/api/bs/') {
      return fetch(request);
    }

    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    };
    if (env.LIMITER) {
      const { success } = await env.LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') || 'local' });
      if (!success) {
        return Response.json({ error: 'Too many requests. Try again in a few seconds.' },
          { status: 429, headers: { ...headers, 'Retry-After': '10' } });
      }
    }

    const bs = phrase();
    if (url.searchParams.get('format') === 'text') {
      return new Response(bs + '\n', { headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
    }
    return Response.json({ bs }, { headers });
  },
};
