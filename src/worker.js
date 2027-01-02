import { pushRoutes, notifyQuote } from './push.js';
import { adminTrends, trendRoutes } from './trends.js';

// Small wrapper over D1: returns [rows] and expands IN (?) lists
function wrap(d1) {
  const prep = (sql, args = []) => {
    let i = 0;
    const flat = [];
    const text = sql.replace(/\?/g, () => {
      const a = args[i++];
      if (Array.isArray(a)) { flat.push(...a); return a.map(() => '?').join(','); }
      flat.push(a);
      return '?';
    });
    return d1.prepare(text).bind(...flat);
  };
  return {
    prep,
    batch: list => d1.batch(list),
    async query(sql, args) {
      const r = await prep(sql, args).all();
      return [/^\s*(SELECT|WITH)/i.test(sql) ? r.results : { insertId: r.meta.last_row_id }];
    }
  };
}

const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const fail = (msg, status = 400) => json({ error: msg }, status);
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function hashPass(pass, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256));
}
const cookie = (v, age) => ({ 'Set-Cookie': `sid=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}` });
const publicUser = u => u && { name: u.name, handle: u.username, cc: u.cc, cont: u.cont, emoji: u.emoji };

async function startSession(db, user) {
  const token = random(32), age = 60 * 60 * 24 * 30;
  await db.query('INSERT INTO sessions VALUES (?,?,?)', [await sha(token), user.id, Date.now() + age * 1000]);
  return json({ user: publicUser(user) }, 200, cookie(token, age));
}

// Shapes rows for the app, with the quoted post and this user's reaction
async function shape(db, rows, me) {
  if (!rows.length) return [];
  const select = 'SELECT p.*, u.name, u.username, u.emoji FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id IN (?)';
  const parents = rows.map(r => r.parent_id).filter(Boolean);
  const [quoted] = parents.length ? await db.query(select, [parents]) : [[]];
  const [mine] = await db.query('SELECT post_id, value FROM reactions WHERE user_id=? AND post_id IN (?)', [me?.id || 0, rows.map(r => r.id)]);
  const base = r => ({ id: String(r.id), name: r.name, handle: r.username, cc: r.cc, emoji: r.emoji, text: r.body, ts: Number(r.created_at) });
  return rows.map(r => {
    const q = quoted.find(x => x.id === r.parent_id), v = mine.find(x => x.post_id === r.id)?.value;
    return { ...base(r), likes: r.likes, dislikes: r.dislikes, quotes: r.quotes, quoted: q ? base(q) : null, myLike: v === 1, myDislike: v === -1 };
  });
}

const JOIN = 'SELECT p.*, u.name, u.username, u.emoji FROM posts p JOIN users u ON u.id=p.user_id';
const BEST = 'ORDER BY score DESC, id DESC';
const DAY = 864e5;
// age: 0 = last 24 hours, 1 = 1 to 7 days, 2 = older
const AGED = 'SELECT *, CASE WHEN created_at>? THEN 0 WHEN created_at>? THEN 1 ELSE 2 END age FROM posts WHERE created_at<=?';
// ranks posts inside every country, separately for each age group
const topCountry = where => `SELECT id, cont, age, score, ROW_NUMBER() OVER (PARTITION BY cc, age ${BEST}) rc FROM (${AGED}) a ${where}`;

// random-looking order that stays the same for one seed, so pages don't reshuffle while scrolling
const SHUFFLE = '((((p.id + CAST(? AS INTEGER)) * (p.id + CAST(? AS INTEGER))) % 2147483647) * 48271) % 2147483647, p.id';

async function feed(db, me, scope, offset, seed, at) {
  if (scope === 'mine') {
    const [rows] = await db.query(`${JOIN} WHERE p.user_id=? ORDER BY p.id DESC LIMIT 20 OFFSET ?`, [me.id, offset]);
    return shape(db, rows, me);
  }
  const s = Math.abs(seed) % 1000000000; // keeps the maths from overflowing
  const times = [at - DAY, at - 7 * DAY, at];
  let pool, args;
  if (scope === 'country') {
    pool = `SELECT id, age FROM (${AGED}) a WHERE cc=?`;
    args = [...times, me.cc];
  } else if (scope === 'continent') {
    // top 10 of every country in this continent, per age group
    pool = `SELECT id, age FROM (${topCountry('WHERE cont=?')}) t WHERE rc<=10`;
    args = [...times, me.cont];
  } else {
    // top 20 of every continent per age group, taken from the country winners
    pool = `SELECT id, age FROM (SELECT id, age, ROW_NUMBER() OVER (PARTITION BY cont, age ${BEST}) rk FROM (${topCountry('')}) c WHERE rc<=10) w WHERE rk<=20`;
    args = times;
  }
  // new, week, new, week... then everything older than a week
  const sql = `${JOIN} JOIN (${pool}) t ON t.id=p.id
    ORDER BY t.age=2, ROW_NUMBER() OVER (PARTITION BY t.age ORDER BY ${SHUFFLE}), t.age
    LIMIT 20 OFFSET ?`;
  const [rows] = await db.query(sql, [...args, s, s, offset]);
  return shape(db, rows, me);
}

// Admin routes, protected by the ADMIN_KEY secret
async function admin(request, db, url, path, body, env) {
  const given = (request.headers.get('Authorization') || '').replace('Bearer ', '');
  if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 12 || (await sha(given)) !== (await sha(env.ADMIN_KEY))) return fail('Wrong admin key.', 403);
  const q = async (sql, args) => (await db.query(sql, args))[0];
  const id = Number(body.id) || 0, post = request.method === 'POST';
  if (path === 'trends') return adminTrends(db, post, body);
  if (path === 'stats') return json({
    users: await q('SELECT cc, cont, COUNT(*) n FROM users GROUP BY cc, cont'),
    posts: await q('SELECT cc, cont, SUM(parent_id IS NULL) posts, SUM(parent_id IS NOT NULL) quotes FROM posts GROUP BY cc, cont')
  });
  if (path === 'users') return json(await q('SELECT u.id, u.username, u.cc, (SELECT COUNT(*) FROM posts p WHERE p.user_id=u.id) posts FROM users u WHERE instr(u.username, ?)>0 ORDER BY u.id DESC LIMIT 50', [(url.searchParams.get('q') || '').toLowerCase()]));
  if (path === 'posts') {
    const user = Number(url.searchParams.get('user')) || 0;
    return json(await q('SELECT p.id, p.body, p.cc, p.parent_id, u.username FROM posts p JOIN users u ON u.id=p.user_id WHERE (?=0 OR p.user_id=?) AND instr(lower(p.body), ?)>0 ORDER BY p.id DESC LIMIT 50', [user, user, (url.searchParams.get('q') || '').toLowerCase()]));
  }
  if (path === 'announcements' && !post) return json(await q('SELECT * FROM announcements ORDER BY id DESC LIMIT 50'));
  if (path === 'announcements') {
    const scope = body.scope, text = String(body.text || '').trim();
    const target = scope === 'world' ? '' : String(body.target || '');
    if (!['world', 'continent', 'country'].includes(scope) || (scope !== 'world' && !/^[A-Z]{2}$/.test(target))) return fail('Choose who should see it.');
    if (!text || text.length > 500) return fail('Write between 1 and 500 characters.');
    await q('INSERT INTO announcements (scope,target,body,created_at) VALUES (?,?,?,?)', [scope, target, text, Date.now()]);
    return json({});
  }
  if (post && path === 'delete-announcement') { await q('DELETE FROM announcements WHERE id=?', [id]); return json({}); }
  if (post && path === 'delete-post') {
    await db.batch([
      db.prep('UPDATE posts SET quotes=quotes-1 WHERE id=(SELECT parent_id FROM posts WHERE id=?)', [id]),
      db.prep('DELETE FROM posts WHERE id=?', [id])
    ]);
    return json({});
  }
  if (post && path === 'delete-user') {
    const had = v => `(SELECT COUNT(*) FROM reactions r WHERE r.post_id=posts.id AND r.user_id=? AND r.value=${v})`;
    // fix counts on other people's posts first, then the delete cascades
    await db.batch([
      db.prep(`UPDATE posts SET likes=likes-${had(1)}, dislikes=dislikes-${had(-1)} WHERE id IN (SELECT post_id FROM reactions WHERE user_id=?)`, [id, id, id]),
      db.prep('UPDATE posts SET quotes=quotes-(SELECT COUNT(*) FROM posts c WHERE c.parent_id=posts.id AND c.user_id=?) WHERE id IN (SELECT parent_id FROM posts WHERE user_id=?)', [id, id]),
      db.prep('DELETE FROM users WHERE id=?', [id])
    ]);
    return json({});
  }
  return fail('Not found', 404);
} 

async function api(request, db, url, env, ctx) {
  const path = url.pathname.slice(5), method = request.method;
  let body = {};
  if (method === 'POST') {
    // JSON only, which also blocks cross-site form posts
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) return fail('Bad request');
    body = (await request.json().catch(() => null)) || {};
  }
  if (path.startsWith('admin/')) return admin(request, db, url, path.slice(6), body, env);
  const token = /(?:^|; )sid=([a-f0-9]{64})/.exec(request.headers.get('Cookie') || '')?.[1];
  const [found] = token ? await db.query('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?', [await sha(token), Date.now()]) : [[]];
  const me = found[0];
  const cc = request.cf?.country, cont = request.cf?.continent;
  const extra = await trendRoutes(db, me, path, method, cont);
  if (extra) return extra;
  
  if (path === 'me') return json({ user: publicUser(me) || null, cc: cc || null, cont: cont || null, now: Date.now() });

  if (path === 'signup' && method === 'POST') {
    const username = String(body.username || '').trim().toLowerCase(), pass = String(body.password || '');
    if (!/^[a-z0-9_]{3,20}$/.test(username)) return fail('Username must be 3 to 20 letters, numbers or underscores.');
    if (pass.length < 5 || pass.length > 100) return fail('Password must be at least 5 characters.');
    if (!/^[A-Z]{2}$/.test(cc || '') || cc === 'XX' || !cont) return fail('We could not detect your country. Turn off VPN or Tor and try again.');
    const salt = random(16), name = username; // name column mirrors the username
    try {
      const [r] = await db.query('INSERT INTO users (username,name,pass_hash,salt,cc,cont,created_at) VALUES (?,?,?,?,?,?,?)', [username, name, await hashPass(pass, salt), salt, cc, cont, Date.now()]);
      return startSession(db, { id: r.insertId, name, username, cc, cont });
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) return fail('That username is taken.');
      throw e;
    }
  }
  if (path === 'login' && method === 'POST') {
    const [rows] = await db.query('SELECT * FROM users WHERE username=?', [String(body.username || '').trim().toLowerCase()]);
    const u = rows[0];
    if (!u || (await hashPass(String(body.password || '').slice(0, 100), u.salt)) !== u.pass_hash) return fail('Wrong username or password.', 401);
    return startSession(db, u);
  }
  // visitors may only read the World feed and its announcements
  const guestRead = method === 'GET' && (path === 'feed' || path === 'announcements') && url.searchParams.get('scope') === 'world';
  if (!me && !guestRead) return fail('Please log in.', 401);
  const push = await pushRoutes(path, method, body, env, me);
  if (push) return push;

  if (path === 'logout' && method === 'POST') {
    await db.query('DELETE FROM sessions WHERE token_hash=?', [await sha(token)]);
    return json({}, 200, cookie('', 0));
  }
  if (path === 'announcements') {
    const scope = url.searchParams.get('scope');
    const target = scope === 'continent' ? me.cont : scope === 'country' ? me.cc : '';
    return json((await db.query('SELECT body, created_at ts FROM announcements WHERE scope=? AND target=? ORDER BY id DESC LIMIT 3', [scope, target]))[0]);
  }
  const offset = Math.max(0, parseInt(url.searchParams.get('offset')) || 0);
  if (path === 'feed') {
    const now = Date.now(), at = Math.min(Number(url.searchParams.get('at')) || now, now);
    return json(await feed(db, me, url.searchParams.get('scope'), offset, parseInt(url.searchParams.get('seed')) || 1, at));
  }
  if (path === 'search' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 50);
    if (!q) return json([]);
    const [rows] = await db.query(`${JOIN} WHERE instr(lower(p.body), lower(?))>0 OR instr(u.username, lower(?))>0 ORDER BY p.id DESC LIMIT 20 OFFSET ?`, [q, q, offset]);
    return json(await shape(db, rows, me));
  }
  if (path === 'search-users' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 50);
    if (!q) return json([]);
    const [rows] = await db.query('SELECT username AS handle, cc, emoji FROM users WHERE instr(username, lower(?))>0 ORDER BY instr(username, lower(?)), username LIMIT 20 OFFSET ?', [q, q, offset]);
    return json(rows);
  }
  if (path === 'user-posts' && method === 'GET') {
    const [rows] = await db.query(`${JOIN} WHERE u.username=? ORDER BY p.id DESC LIMIT 20 OFFSET ?`, [url.searchParams.get('name') || '', offset]);
    return json(await shape(db, rows, me));
  }
  // other people's quotes of my posts and quotes, newest first
  if (path === 'replies' && method === 'GET') {
    const [rows] = await db.query(`${JOIN} JOIN posts parent ON parent.id=p.parent_id WHERE parent.user_id=? AND p.user_id<>? ORDER BY p.id DESC LIMIT 20 OFFSET ?`, [me.id, me.id, offset]);
    return json(await shape(db, rows, me));
  }
  if (path === 'emoji' && method === 'POST') {
    const emoji = String(body.emoji || '').trim();
    if (emoji && !/^\p{RGI_Emoji}$/v.test(emoji)) return fail('Choose one emoji only.');
    await db.query('UPDATE users SET emoji=? WHERE id=?', [emoji || null, me.id]);
    return json({ emoji });
  }

  if (path === 'posts' && method === 'POST') {
    const text = String(body.text || '').trim(), parent = /^\d+$/.test(body.quoteId) ? body.quoteId : null;
    if (!text || text.length > 500) return fail('Write between 1 and 500 characters.');
    const [recent] = await db.query('SELECT 1 FROM posts WHERE user_id=? AND created_at>?', [me.id, Date.now() - 5000]);
    if (recent.length) return fail('Wait a few seconds before posting again.', 429);
    if (parent && !(await db.query('SELECT 1 FROM posts WHERE id=?', [parent]))[0].length) return fail('That post no longer exists.', 404);
    const writes = [db.prep('INSERT INTO posts (user_id,parent_id,cc,cont,body,created_at) VALUES (?,?,?,?,?,?)', [me.id, parent && Number(parent), me.cc, me.cont, text, Date.now()])];
    if (parent) writes.push(db.prep('UPDATE posts SET quotes=quotes+1 WHERE id=?', [parent]));
    const [r] = await db.batch(writes);
    if (parent) ctx.waitUntil(notifyQuote(env, parent, me, r.meta.last_row_id, text).catch(console.error));
    
    const [rows] = await db.query(`${JOIN} WHERE p.id=?`, [r.meta.last_row_id]);
    return json((await shape(db, rows, me))[0]);
  }

  const m = /^posts\/(\d+)(\/quotes|\/react)?$/.exec(path);
  if (!m) return fail('Not found', 404);
  const [, id, sub] = m;
  if (sub === '/quotes') {
    const [rows] = await db.query(`${JOIN} WHERE p.parent_id=? ORDER BY p.id DESC LIMIT 20 OFFSET ?`, [id, offset]);
    return json(await shape(db, rows, me));
  }
  const [rows] = await db.query(`${JOIN} WHERE p.id=?`, [id]);
  if (!rows.length) return fail('Post not found', 404);
  if (sub === '/react' && method === 'POST') {
    const value = [1, -1].includes(body.value) ? body.value : 0;
    // one batch runs as one transaction; counts update before the reaction changes
    const had = v => `IFNULL((SELECT value=${v} FROM reactions WHERE user_id=? AND post_id=?),0)`;
    await db.batch([
      db.prep(`UPDATE posts SET likes=likes+?-${had(1)}, dislikes=dislikes+?-${had(-1)} WHERE id=?`, [+(value === 1), me.id, id, +(value === -1), me.id, id, id]),
      value ? db.prep('REPLACE INTO reactions VALUES (?,?,?)', [me.id, id, value]) : db.prep('DELETE FROM reactions WHERE user_id=? AND post_id=?', [me.id, id])
    ]);
    const [after] = await db.query(`${JOIN} WHERE p.id=?`, [id]);
    return json((await shape(db, after, me))[0]);
  }
  return json((await shape(db, rows, me))[0]);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await api(request, wrap(env.DB), url, env, ctx);
    } catch (e) {
      console.error(e);
      return fail('Something went wrong. Try again.', 500);
    }
  }
};
