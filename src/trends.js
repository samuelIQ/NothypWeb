const STOP = new Set('1 2 3 4 5 6 7 8 9 0 a about above across after again against all almost alone along already also although always among am an and another any anybody anyone anything anywhere are area areas around as ask asked asking asks at away back backed backing backs be became because become becomes been before began behind being beings best better between big both but by came can cannot case cases certain certainly clear clearly come could d did differ different differently do does done down during e each early either end ended ending ends enough entry exit even evenly ever every everybody everyone everything everywhere f face faces fact facts far felt few find finds first for four from full fully further furthered furthering furthers g gave general generally get gets give given gives go going good goods got great greater greatest group grouped grouping groups h had has have having he her here herself high him himself his how however i if im in interest interested interesting interests into is it its itself just k keep keeps kind knew know known knows large largely last later latest long least less let lets like likely longentry longer longest lots lot m made make making man many may me member members men might more most mostly mr mrs much must my myself n necessary need needed needing needs never new newer newest next no nobody non noone not nothing now nowhere number numbers o of off often old older oldest on once one only open opened opening opens or order ordered ordering orders other others our out over p part parted parting parts per perhaps place places point pointed pointing points possible present presented presenting presents problem problems put puts q quite r rather really right room rooms s said same saw say says second seconds see seem seemed seeming seems sees several shall short she should show showed showing shows side sides since small smaller smallest so some somebody someone something somewhere state states still strategy such sure t take taken than that the their them then there therefore these they thing think thinks this those though thought thoughts three through thus to today together too took toward turn turned turning turns two u under until up upon us use used uses v very w want wanted wanting wants was way ways we well wells went were what when where whether which while who whole whose why will with within without work worked working works would x y year years yet you young younger youngest your yours z lol haha omg hey ill iframe wonder else hate sleepy reason little yes bye choose br post posts trading trader forex crypto bitcoin ethereum trade account funded challenge prop firm funding payout withdrawal ive dont doesnt didnt cant couldnt wont wouldnt shouldnt isnt arent wasnt werent thats theres heres whats whos youre theyre wereve youve pls please thanks thank okay ok yeah yup nah bro guys guy people person tomorrow yesterday morning afternoon night days week weeks month months time times things stuff posted posting comment comments link links image images video videos photo photos na buy sell buying selling market price prices chart charts candle candles tp sl entries profit loss risk reward pips shortentry lotsstrategy shortentryexit tps'.split(' '));
// ignores apostrophes, symbols and a trailing 's when matching
function blocked(w) {
  const k = w.replace(/[^\p{L}\p{N}]/gu, '');
  return !k || STOP.has(k) || STOP.has(w.replace(/['’]s$/, ''));
}
const DEF = { pos: 'above', count: 10, words: 3, chars: 15, byCont: false, built: 0, hidden: [] };
const json = (d, status = 200) => Response.json(d, { status, headers: { 'Cache-Control': 'no-store' } });
const clamp = (v, min, max, def) => Math.min(max, Math.max(min, parseInt(v) || def));

async function load(db) {
  const [r] = await db.query("SELECT value FROM settings WHERE key='trends'");
  return { ...DEF, ...(r[0] && JSON.parse(r[0].value)) };
}
const save = (db, s) => db.query("INSERT OR REPLACE INTO settings VALUES ('trends',?)", [JSON.stringify(s)]);

// a phrase may contain these, but cannot start or end with one
const GLUE = new Set('a an the and or but of to in on at for from with by as is am are was were be been being i me my we us our you your he him his she her it its they them their this that these those do does did has have had will would can could should may might must if so than then not no just very'.split(' '));
const plain = w => w.replace(/[^\p{L}\p{N}]/gu, '');
const usable = w => w.every(plain) && (w.length === 1 ? !blocked(w[0])
  : !GLUE.has(plain(w[0])) && !GLUE.has(plain(w.at(-1))) && w.some(x => !blocked(x)));
const pairs = p => { const w = p.split(' '); return w.slice(1).map((x, i) => w[i] + ' ' + x); };

// keeps whole phrases: drops the pieces of a longer phrase, and overlapping repeats
function pick(map, hidden) {
  const list = [...map].map(([word, users]) => ({ word, n: users.size, len: word.split(' ').length }));
  const covered = new Set();
  for (const { word, n, len } of list) {
    const w = word.split(' ');
    for (let size = 1; size < len; size++) for (let i = 0; i + size <= len; i++) {
      const part = w.slice(i, i + size).join(' ');
      if (map.has(part) && n >= map.get(part).size * 0.7) covered.add(part);
    }
  }
  const used = new Set(), out = [];
  for (const t of list.sort((a, b) => b.n - a.n || b.len - a.len)) {
    if (out.length === 200) break;
    if (covered.has(t.word) || hidden.includes(t.word) || pairs(t.word).some(p => used.has(p))) continue;
    pairs(t.word).forEach(p => used.add(p));
    out.push(t);
  }
  return out;
}

// counts phrases from the last 7 days; one user counts once per phrase
async function rebuild(db, s) {
  const [posts] = await db.query('SELECT user_id, cont, body FROM posts WHERE created_at>? ORDER BY id DESC LIMIT 1000', [Date.now() - 7 * 864e5]);
  const seen = {};
  for (const p of posts) {
    for (const part of p.body.toLowerCase().replace(/https?:\/\/\S+/g, '.').split(/[.,!?;:()"\n]+/)) {
      const w = part.split(/\s+/).filter(Boolean);
      for (let n = 1; n <= s.words; n++) for (let i = 0; i + n <= w.length; i++) {
        const gram = w.slice(i, i + n);
        if (!usable(gram)) continue;
        const phrase = gram.join(' ');
        for (const c of ['', p.cont]) {
          const map = (seen[c] ||= new Map());
          if (!map.has(phrase)) map.set(phrase, new Set());
          map.get(phrase).add(p.user_id);
        }
      }
    }
  }
  const rows = [];
  for (const c in seen) pick(seen[c], s.hidden).forEach(t => rows.push([c, t.word, t.n]));
  await db.batch([
    db.prep('DELETE FROM trends'),
    db.prep("INSERT OR REPLACE INTO trends SELECT json_extract(value,'$[0]'), json_extract(value,'$[1]'), json_extract(value,'$[2]') FROM json_each(?)", [JSON.stringify(rows)])
  ]);
  s.built = Date.now();
  await save(db, s);
}

export async function adminTrends(db, post, body) {
  const s = await load(db);
  if (post && body.remove) s.hidden = [...new Set([...s.hidden, String(body.remove)])];
  else if (post && body.restore) s.hidden = [];
  else if (post) {
    Object.assign(s, {
      pos: ['above', 'after', 'off'].includes(body.pos) ? body.pos : 'above',
      count: clamp(body.count, 1, 15, 10), words: clamp(body.words, 1, 4, 3),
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
