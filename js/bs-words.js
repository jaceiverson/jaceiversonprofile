// Corporate B.S. Generator helpers. Word lists live in /api/bs/words.json
// (originally from https://www.atrixnet.com/bs-generator.html).
// Used by /bs. The /api/bs endpoint itself is a Cloudflare Worker (workers/bs-api).

const BS_ORDER = ['adverbs', 'verbs', 'adjectives', 'nouns'];

// Fetches the word lists once. `base` is the path to the site root from the calling page.
function loadBsWords(base = '') {
  return fetch(base + 'api/bs/words.json').then(r => r.json());
}

// One random word from each column, in order: adverb, verb, adjective, noun.
function bsPhrase(words) {
  return BS_ORDER.map(k => words[k][Math.floor(Math.random() * words[k].length)]).join(' ');
}
