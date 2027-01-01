const DEF = { pos: 'above', count: 10, words: 2, chars: 15, byCont: false, built: 0 };
const json = (d, status = 200) => Response.json(d, { status, headers: { 'Cache-Control': 'no-store' } });
const clamp = (v, min, max, def) => Math.min(max, Math.max(min, parseInt(v) || def));

async function load(db) {
  const [r] = await db.query("SELECT value FROM settings WHERE key='trends'");
  return { ...DEF, ...(r[0] && JSON.parse(r[0].value)) };
}
const save = (db, s) => db.query("INSERT OR REPLACE INTO settings VALUES ('trends',?)", [JSON.stringify(s)]);

// counts phrases from the last 7 days; one user counts once per phrase
async function rebuild(db, s) {
  const [posts] = await db.query('SELECT user_id, cont, body FROM posts WHERE created_at>? ORDER BY id DESC LIMIT 1000', [Date.now() - 7 * 864e5]);
  const seen = {};
  for (const p of posts) {
    for (const part of p.body.toLowerCase().replace(/https?:\/\/\S+/g, '.').split(/[.,!?;:()"\n]+/)) {
      const w = part.split(/\s+/).filter(Boolean);
      if (!w.length) continue;
      const n = Math.min(s.words, w.length);
      for (let i = 0; i <= w.length - n; i++) {
        const phrase = w.slice(i, i + n).join(' ');
        for (const c of ['', p.cont]) ((seen[c] ||= new Map()).get(phrase) || seen[c].set(phrase, new Set()).get(phrase)).add(p.user_id);
      }
    }
  }
  const writes = [db.prep('DELETE FROM trends')];
  for (const c in seen) [...seen[c]].sort((a, b) => b[1].size - a[1].size).slice(0, 15)
    .forEach(([word, users]) => writes.push(db.prep('INSERT OR REPLACE INTO trends VALUES (?,?,?)', [c, word, users.size])));
  await db.batch(writes);
  s.built = Date.now();
  await save(db, s);
}

export async function adminTrends(db, post, body) {
  const s = await load(db);
  if (post) {
    Object.assign(s, {
      pos: ['above', 'after', 'off'].includes(body.pos) ? body.pos : 'above',
      count: clamp(body.count, 1, 15, 10), words: clamp(body.words, 1, 4, 2),
      chars: clamp(body.chars, 5, 50, 15), byCont: !!body.byCont
    });
  }
  await rebuild(db, s);
  const [rows] = await db.query('SELECT cont, word, count FROM trends ORDER BY cont, count DESC');
  return json({ settings: s, rows });
}

export async function trendRoutes(db, me, path, method, cont) {
  if (path === 'trends' && method === 'GET') {
    const s = await load(db);
    if (s.pos === 'off') return json({ pos: 'off', words: [] });
    if (Date.now() - s.built > 60000) await rebuild(db, s);
    const where = s.byCont ? (me?.cont || cont || '') : '';
    const [rows] = await db.query('SELECT word FROM trends WHERE cont=? ORDER BY count DESC LIMIT ?', [where, s.count]);
    return json({ pos: s.pos, chars: s.chars, words: rows.map(r => r.word) });
  }
  const m = /^posts\/(\d+)\/delete$/.exec(path);
  if (!m || method !== 'POST') return null;
  if (!me) return json({ error: 'Please log in.' }, 401);
  const [own] = await db.query('SELECT 1 FROM posts WHERE id=? AND user_id=?', [m[1], me.id]);
  if (!own.length) return json({ error: 'You can only delete your own posts.' }, 403);
  await db.batch([
    db.prep('UPDATE posts SET quotes=quotes-1 WHERE id=(SELECT parent_id FROM posts WHERE id=? AND user_id=?)', [m[1], me.id]),
    db.prep('DELETE FROM posts WHERE id=? AND user_id=?', [m[1], me.id])
  ]);
  const s = await load(db);
  s.built = 0;
  await save(db, s);
  return json({});
}
