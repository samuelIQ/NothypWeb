// Nothyp Worker: serves the SAME URLs the Flutter app already calls
// (/mobile-api/<name>.php) so the app only needs a new baseUrl.
// Auth: Authorization: Bearer <token> (api_tokens table, sha256), same as PHP.
import bcrypt from 'bcryptjs';

const GUEST_ACCOUNT_IDS = [1, 20, 21, 23, 24];
const QUOTE_MAX = 2;
const CONTINENTS = { AF: 'Africa', EU: 'Europe', AS: 'Asia', NA: 'North America', SA: 'South America', OC: 'Oceania', AN: 'Antarctica' };
// While R2 is not set up, every file/image field is blanked in responses.
const FILE_KEYS = new Set(['image', 'profile_image', 'cover_image', 'voice_note', 'logo', 'chart_image', 'banner_image', 'sticker', 'icon', 'post_image', 'post_profile_image', 'comment_image', 'comment_voice_note', 'post_voice_note']);

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const randomHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const nowSql = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

async function pbkdf2(pass, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256));
}
async function hashPassword(pass) { const salt = randomHex(16); return `pbkdf2$${salt}$${await pbkdf2(pass, salt)}`; }
async function verifyPassword(pass, stored) {
  if (stored.startsWith('pbkdf2$')) { const [, salt, h] = stored.split('$'); return (await pbkdf2(pass, salt)) === h; }
  return bcrypt.compare(pass, stored); // legacy PHP hashes ($2y$...)
}

function strip(v, imagesOn) {
  if (imagesOn) return v;
  if (Array.isArray(v)) return v.map(x => strip(x, imagesOn));
  if (v && typeof v === 'object') {
    const o = {};
    for (const k in v) o[k] = FILE_KEYS.has(k) ? (v[k] == null ? v[k] : '') : strip(v[k], imagesOn);
    return o;
  }
  return v;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const m = /^\/mobile-api\/([a-z_]+)\.php$/.exec(url.pathname);
    if (!m) return new Response(JSON.stringify({ success: false, message: 'Not found' }), { status: 404, headers: { 'Content-Type': 'application/json', ...cors } });
    const imagesOn = env.IMAGES_ENABLED === '1';
    try {
      const h = ROUTES[m[1]];
      if (!h) throw new HttpError(501, `Endpoint ${m[1]} is not migrated to Cloudflare yet`);
      const ctx = await makeCtx(request, env, url);
      const data = await h(ctx);
      return new Response(JSON.stringify(strip(data, imagesOn)), { status: ctx.status || 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors } });
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (!(e instanceof HttpError)) console.error(e);
      return new Response(JSON.stringify({ success: false, message: e instanceof HttpError ? e.message : 'Server error' }), { status, headers: { 'Content-Type': 'application/json', ...cors } });
    }
  }
};

// ---------------------------------------------------------------- context
async function makeCtx(request, env, url) {
  const db = env.DB;
  const ctx = {
    request, env, url, db, status: 200, uid: 0,
    cc: request.cf?.country && /^[A-Z]{2}$/.test(request.cf.country) && request.cf.country !== 'XX' ? request.cf.country : null,
    cont: request.cf?.continent || null,
    q: url.searchParams,
    all: async (sql, args = []) => (await db.prepare(sql).bind(...args).all()).results,
    first: async (sql, args = []) => (await db.prepare(sql).bind(...args).first()) || null,
    run: async (sql, args = []) => db.prepare(sql).bind(...args).run(),
  };
  ctx.body = async () => {
    if (request.method !== 'POST') return {};
    const ct = request.headers.get('Content-Type') || '';
    if (ct.includes('multipart/form-data') || ct.includes('urlencoded')) {
      const fd = await request.formData(); const o = {};
      for (const [k, v] of fd.entries()) if (typeof v === 'string') o[k] = v; // files ignored (no storage yet)
      return o;
    }
    return (await request.json().catch(() => ({}))) || {};
  };
  ctx.requireAuth = async () => {
    const id = await authUser(ctx);
    if (!id) throw new HttpError(401, 'Invalid or expired token');
    return id;
  };
  ctx.optionalAuth = async () => {
    const hdr = request.headers.get('Authorization');
    if (!hdr) return 0;
    return ctx.requireAuth();
  };
  return ctx;
}

async function authUser(ctx) {
  const hdr = ctx.request.headers.get('Authorization') || '';
  if (!/^Bearer /i.test(hdr)) throw new HttpError(401, 'Missing or invalid Authorization header');
  const row = await ctx.first('SELECT user_id, expires_at FROM api_tokens WHERE token_hash = ?', [await sha(hdr.slice(7).trim())]);
  if (!row) return 0;
  if (row.expires_at && new Date(row.expires_at.replace(' ', 'T') + 'Z') < new Date()) throw new HttpError(401, 'Token expired, please log in again');
  ctx.uid = row.user_id;
  // Backfill country/continent from Cloudflare so Community scopes work for old accounts.
  if (ctx.cc && ctx.cont) {
    await ctx.run('UPDATE users SET cc = ?, cont = ? WHERE user_id = ? AND (cc IS NULL OR cc = \'\')', [ctx.cc, ctx.cont, ctx.uid]);
  }
  return ctx.uid;
}

async function rateLimit(ctx, key, max, seconds) {
  const w = Math.floor(Date.now() / 1000 / seconds) * seconds;
  await ctx.run('INSERT INTO rate_limits (rl_key, window_start, hits) VALUES (?, ?, 1) ON CONFLICT(rl_key, window_start) DO UPDATE SET hits = hits + 1', [key, w]);
  const r = await ctx.first('SELECT hits FROM rate_limits WHERE rl_key = ? AND window_start = ?', [key, w]);
  if (r && r.hits > max) throw new HttpError(429, 'Too many requests, try again later');
}

const blocked = (col, uid) => uid > 0
  ? ` AND ${col} NOT IN (SELECT blocked_id FROM user_blocks WHERE blocker_id = ${uid | 0} UNION SELECT blocker_id FROM user_blocks WHERE blocked_id = ${uid | 0})` : '';
async function isBlockedBetween(ctx, a, b) {
  return !!(await ctx.first('SELECT 1 x FROM user_blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?) LIMIT 1', [a, b, b, a]));
}
async function notify(ctx, to, from, type, postId = null, commentId = null) {
  if (to === from) return;
  await ctx.run('INSERT INTO notifications (user_id, from_user_id, type, post_id, comment_id) VALUES (?,?,?,?,?)', [to, from, type, postId, commentId]);
}

// ---------------------------------------------------------------- posts
const POST_COLS = `p.post_id, p.user_id, p.content, p.image, p.category, p.is_boosted, p.created_at,
  u.username, u.full_name, u.profile_image, u.is_pro,
  (SELECT COUNT(*) FROM likes WHERE post_id = p.post_id) AS likes_count,
  (SELECT COUNT(*) FROM dislikes WHERE post_id = p.post_id) AS dislikes_count,
  (SELECT COUNT(*) FROM comments WHERE post_id = p.post_id) AS comments_count`;
const MINE_COLS = `, EXISTS(SELECT 1 FROM likes WHERE post_id = p.post_id AND user_id = ?) AS my_like,
  EXISTS(SELECT 1 FROM dislikes WHERE post_id = p.post_id AND user_id = ?) AS my_dislike`;

function fixPost(r) {
  r.is_boosted = !!r.is_boosted; r.is_pro = !!r.is_pro;
  r.my_like = !!r.my_like; r.my_dislike = !!r.my_dislike;
  return r;
}

// Link-based quotes (same model as PHP): up to 2 post links inside content.
function quoteIds(content) {
  const ids = [];
  for (const m of String(content || '').matchAll(/https?:\/\/[^\s\/]+\/post\.php\?id=(\d+)/gi)) {
    const id = +m[1];
    if (id > 0 && !ids.includes(id)) ids.push(id);
    if (ids.length >= QUOTE_MAX) break;
  }
  return ids;
}
async function attachQuotes(ctx, posts, viewer) {
  const per = posts.map(p => quoteIds(p.content));
  const all = [...new Set(per.flat())];
  const found = {};
  if (all.length) {
    const rows = await ctx.all(`SELECT p.post_id, p.user_id, p.content, p.image, p.created_at, u.username, u.full_name, u.profile_image, u.is_pro
      FROM posts p JOIN users u ON u.user_id = p.user_id WHERE p.post_id IN (${all.map(() => '?').join(',')})${blocked('p.user_id', viewer)}`, all);
    for (const r of rows) { r.is_pro = !!r.is_pro; found[r.post_id] = r; }
  }
  posts.forEach((p, i) => { p.quoted_posts = per[i].map(id => found[id] || { post_id: id, unavailable: true }); });
}

async function listPosts(ctx, viewer, where, args, order, limit, offset) {
  const sql = `SELECT ${POST_COLS}${MINE_COLS} FROM posts p JOIN users u ON u.user_id = p.user_id ${where} ORDER BY ${order} LIMIT ? OFFSET ?`;
  const posts = (await ctx.all(sql, [viewer, viewer, ...args, limit, offset])).map(fixPost);
  await attachQuotes(ctx, posts, viewer);
  return posts;
}

// ---------------------------------------------------------------- routes
const ROUTES = {
  async login(ctx) {
    if (ctx.request.method !== 'POST') throw new HttpError(405, 'POST required');
    const d = await ctx.body(); const username = String(d.username || '').trim(), password = String(d.password || '');
    if (!username || !password) throw new HttpError(400, 'username and password are required');
    const ip = ctx.request.headers.get('CF-Connecting-IP') || 'x';
    await rateLimit(ctx, 'login_ip_' + ip, 5, 900); await rateLimit(ctx, 'login_user_' + username.toLowerCase(), 5, 900);
    const u = await ctx.first('SELECT * FROM users WHERE username = ?', [username]);
    if (!u || !(await verifyPassword(password, u.password))) throw new HttpError(401, 'Invalid username or password');
    if (u.is_blocked) throw new HttpError(403, 'This account has been blocked');
    if (!u.password.startsWith('pbkdf2$')) await ctx.run('UPDATE users SET password = ? WHERE user_id = ?', [await hashPassword(password), u.user_id]); // upgrade legacy hash
    if (ctx.cc && ctx.cont && !u.cc) { await ctx.run('UPDATE users SET cc=?, cont=? WHERE user_id=?', [ctx.cc, ctx.cont, u.user_id]); u.cc = ctx.cc; u.cont = ctx.cont; }
    const token = await issueToken(ctx, u.user_id, d.device_name);
    delete u.password;
    return { success: true, token, user: u };
  },

  async register(ctx) {
    if (ctx.request.method !== 'POST') throw new HttpError(405, 'POST required');
    const d = await ctx.body();
    const username = String(d.username || '').trim(), password = String(d.password || ''), full = String(d.full_name || '').trim(), category = String(d.category || 'forex').trim();
    if (!username || !password || !full) throw new HttpError(400, 'username, password and full_name are required');
    if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) throw new HttpError(400, 'Username must be 3-30 letters, numbers or underscores');
    if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
    if (await ctx.first('SELECT 1 x FROM users WHERE username = ?', [username])) throw new HttpError(409, 'Username already taken');
    const r = await ctx.run('INSERT INTO users (username, email, password, full_name, category, cc, cont) VALUES (?,?,?,?,?,?,?)', [username, '', await hashPassword(password), full, category, ctx.cc, ctx.cont]);
    const userId = r.meta.last_row_id;
    const token = await issueToken(ctx, userId, d.device_name);
    return { success: true, token, user: { user_id: userId, username, email: '', full_name: full, category } };
  },

  async logout(ctx) {
    const hdr = ctx.request.headers.get('Authorization') || '';
    if (/^Bearer /i.test(hdr)) await ctx.run('DELETE FROM api_tokens WHERE token_hash = ?', [await sha(hdr.slice(7).trim())]);
    return { success: true, message: 'Logged out' };
  },

  async me(ctx) {
    const uid = await ctx.requireAuth();
    const u = await ctx.first(`SELECT user_id, username, email, full_name, bio, profile_image, cover_image, is_pro, pro_expires_at, is_admin, category, created_at, birth_year, gender, age_changed_at, cc, cont,
      (SELECT COUNT(*) FROM followers WHERE user_id = users.user_id) AS followers_count,
      (SELECT COUNT(*) FROM followers WHERE follower_user_id = users.user_id) AS following_count,
      (SELECT COUNT(*) FROM posts WHERE posts.user_id = users.user_id) AS posts_count FROM users WHERE user_id = ?`, [uid]);
    if (!u) throw new HttpError(404, 'User not found');
    u.age = u.birth_year != null ? new Date().getUTCFullYear() - u.birth_year : null;
    u.age_locked_until = null; delete u.birth_year; delete u.age_changed_at;
    return { success: true, user: u };
  },

  // Updates feed (home). Same posts table the Community scopes read from.
  async feed(ctx) {
    const uid = await ctx.optionalAuth();
    if (uid === 0) {
      const ph = GUEST_ACCOUNT_IDS.map(() => '?').join(',');
      const posts = (await ctx.all(`SELECT ${POST_COLS} FROM posts p JOIN users u ON u.user_id = p.user_id WHERE p.user_id IN (${ph}) ORDER BY p.created_at DESC LIMIT 10`, GUEST_ACCOUNT_IDS)).map(fixPost);
      posts.forEach(p => { p.connected_comments = []; });
      await attachQuotes(ctx, posts, 0);
      return { success: true, page: 1, limit: posts.length, posts };
    }
    const page = Math.max(1, +ctx.q.get('page') || 1), limit = Math.min(50, Math.max(1, +ctx.q.get('limit') || 15));
    const cat = (ctx.q.get('category') || '').trim(), onlyFollowing = ctx.q.get('only_following') === '1';
    let where = 'WHERE 1=1' + blocked('p.user_id', uid); const args = [];
    if (cat) { where += ' AND p.category = ?'; args.push(cat); }
    if (onlyFollowing) { where += ' AND (p.user_id = ? OR p.user_id IN (SELECT user_id FROM followers WHERE follower_user_id = ?))'; args.push(uid, uid); }
    const posts = await listPosts(ctx, uid, where, args, 'p.created_at DESC, p.post_id DESC', limit, (page - 1) * limit);
    for (const p of posts) p.connected_comments = []; // TODO port connected comments
    return { success: true, page, limit, posts };
  },

  // NEW: Community (Crib) feed. scope=world|continent|country. Same posts as Updates.
  async community(ctx) {
    const uid = await ctx.requireAuth();
    const me = await ctx.first('SELECT cc, cont FROM users WHERE user_id = ?', [uid]);
    const scope = ctx.q.get('scope') || 'world';
    const offset = Math.max(0, +ctx.q.get('offset') || 0), limit = 20;
    const base = blocked('p.user_id', uid);
    let where = 'WHERE 1=1' + base, args = [], order = 'p.post_id DESC';
    if (scope === 'country') { if (!me?.cc) return { success: true, posts: [], ...names(me), message: 'Country not detected yet' }; where += ' AND u.cc = ?'; args = [me.cc]; }
    else if (scope === 'continent') { if (!me?.cont) return { success: true, posts: [], ...names(me), message: 'Continent not detected yet' }; where += ' AND u.cont = ?'; args = [me.cont];
      order = '((SELECT COUNT(*) FROM likes WHERE post_id = p.post_id) + (SELECT COUNT(*) FROM comments WHERE post_id = p.post_id) - (SELECT COUNT(*) FROM dislikes WHERE post_id = p.post_id)) DESC, p.post_id DESC'; }
    else { order = '((SELECT COUNT(*) FROM likes WHERE post_id = p.post_id) + (SELECT COUNT(*) FROM comments WHERE post_id = p.post_id) - (SELECT COUNT(*) FROM dislikes WHERE post_id = p.post_id)) DESC, p.post_id DESC'; }
    const posts = await listPosts(ctx, uid, where, args, order, limit, offset);
    return { success: true, scope, offset, has_more: posts.length === limit, ...names(me), posts };
  },

  async post_detail(ctx) {
    const uid = await ctx.optionalAuth();
    const id = +ctx.q.get('id') || 0; if (!id) throw new HttpError(400, 'id is required');
    const rows = await listPosts(ctx, uid, 'WHERE p.post_id = ?' + blocked('p.user_id', uid), [id], 'p.post_id', 1, 0);
    if (!rows.length) throw new HttpError(404, 'Post not found');
    return { success: true, post: rows[0] };
  },

  async post_create(ctx) {
    const uid = await ctx.requireAuth();
    if (ctx.request.method !== 'POST') throw new HttpError(405, 'POST required');
    const d = await ctx.body(); const content = String(d.content || '').trim(), category = String(d.category || 'Career').trim();
    if (!content) throw new HttpError(400, 'Content cannot be empty');
    const r = await ctx.run('INSERT INTO posts (user_id, content, image, category) VALUES (?,?,?,?)', [uid, content, null, category]);
    const postId = r.meta.last_row_id;
    for (const qid of quoteIds(content)) {
      const o = await ctx.first('SELECT user_id FROM posts WHERE post_id = ?', [qid]);
      if (o && !(await isBlockedBetween(ctx, uid, o.user_id))) await notify(ctx, o.user_id, uid, 'quote', postId);
    }
    return { success: true, post_id: postId, image: null };
  },

  async post_delete(ctx) {
    const uid = await ctx.requireAuth(); const d = await ctx.body(); const id = +d.post_id || 0;
    const p = await ctx.first('SELECT user_id FROM posts WHERE post_id = ?', [id]);
    if (!p) throw new HttpError(404, 'Post not found');
    if (p.user_id !== uid) throw new HttpError(403, 'You can only delete your own posts');
    await ctx.db.batch([
      ctx.db.prepare('DELETE FROM comment_likes WHERE comment_id IN (SELECT comment_id FROM comments WHERE post_id = ?)').bind(id),
      ctx.db.prepare('DELETE FROM comment_dislikes WHERE comment_id IN (SELECT comment_id FROM comments WHERE post_id = ?)').bind(id),
      ctx.db.prepare('DELETE FROM comments WHERE post_id = ?').bind(id),
      ctx.db.prepare('DELETE FROM likes WHERE post_id = ?').bind(id),
      ctx.db.prepare('DELETE FROM dislikes WHERE post_id = ?').bind(id),
      ctx.db.prepare('DELETE FROM posts WHERE post_id = ?').bind(id),
    ]);
    return { success: true };
  },

  like: ctx => react(ctx, 'likes', 'dislikes', true),
  dislike: ctx => react(ctx, 'dislikes', 'likes', false),

  async comments(ctx) {
    const uid = await ctx.requireAuth();
    if (ctx.request.method === 'GET') {
      const postId = +ctx.q.get('post_id') || 0, parent = ctx.q.get('parent_comment_id') ? +ctx.q.get('parent_comment_id') : null;
      const page = Math.max(1, +ctx.q.get('page') || 1), limit = Math.min(100, Math.max(1, +ctx.q.get('limit') || 30)), offset = (page - 1) * limit;
      if (!postId && !parent) throw new HttpError(400, 'post_id or parent_comment_id is required');
      const cols = `c.comment_id, c.user_id, c.post_id, c.parent_comment_id, c.content, c.image, c.voice_note, c.created_at,
        u.username, u.full_name, u.profile_image, u.is_pro,
        (SELECT COUNT(*) FROM comment_likes WHERE comment_id = c.comment_id) AS likes_count,
        (SELECT COUNT(*) FROM comment_dislikes WHERE comment_id = c.comment_id) AS dislikes_count,
        EXISTS(SELECT 1 FROM comment_likes WHERE comment_id = c.comment_id AND user_id = ?) AS my_like,
        EXISTS(SELECT 1 FROM comment_dislikes WHERE comment_id = c.comment_id AND user_id = ?) AS my_dislike`;
      const rows = parent
        ? await ctx.all(`SELECT ${cols} FROM comments c JOIN users u ON u.user_id = c.user_id WHERE c.parent_comment_id = ?${blocked('c.user_id', uid)} ORDER BY c.created_at ASC LIMIT ? OFFSET ?`, [uid, uid, parent, limit, offset])
        : await ctx.all(`SELECT ${cols}, (SELECT COUNT(*) FROM comments r WHERE r.parent_comment_id = c.comment_id) AS reply_count FROM comments c JOIN users u ON u.user_id = c.user_id WHERE c.post_id = ? AND c.parent_comment_id IS NULL${blocked('c.user_id', uid)} ORDER BY c.created_at ASC LIMIT ? OFFSET ?`, [uid, uid, postId, limit, offset]);
      rows.forEach(r => { r.my_like = !!r.my_like; r.my_dislike = !!r.my_dislike; r.is_pro = !!r.is_pro; });
      return { success: true, comments: rows, page, limit, has_more: rows.length === limit };
    }
    if (ctx.request.method !== 'POST') throw new HttpError(405, 'Method not allowed');
    const d = await ctx.body();
    if (d.action === 'delete_comment') {
      const id = +d.comment_id || 0; const o = await ctx.first('SELECT user_id FROM comments WHERE comment_id = ?', [id]);
      if (!o) throw new HttpError(404, 'Comment not found');
      if (o.user_id !== uid) throw new HttpError(403, 'You can only delete your own comments');
      await ctx.db.batch([
        ctx.db.prepare('DELETE FROM comment_likes WHERE comment_id = ? OR comment_id IN (SELECT comment_id FROM comments WHERE parent_comment_id = ?)').bind(id, id),
        ctx.db.prepare('DELETE FROM comment_dislikes WHERE comment_id = ? OR comment_id IN (SELECT comment_id FROM comments WHERE parent_comment_id = ?)').bind(id, id),
        ctx.db.prepare('DELETE FROM comments WHERE comment_id = ? OR parent_comment_id = ?').bind(id, id),
      ]);
      return { success: true };
    }
    const postId = +d.post_id || 0, parent = d.parent_comment_id ? +d.parent_comment_id : null, content = String(d.content || '').trim();
    if (!postId) throw new HttpError(400, 'post_id is required');
    if (!content) throw new HttpError(400, 'Comment cannot be empty');
    const r = await ctx.run('INSERT INTO comments (user_id, post_id, parent_comment_id, content, image, voice_note) VALUES (?,?,?,?,?,?)', [uid, postId, parent, content, '', '']);
    const cid = r.meta.last_row_id;
    if (parent) { const o = await ctx.first('SELECT user_id FROM comments WHERE comment_id = ?', [parent]); if (o) await notify(ctx, o.user_id, uid, 'reply', postId, cid); }
    else { const o = await ctx.first('SELECT user_id FROM posts WHERE post_id = ?', [postId]); if (o) await notify(ctx, o.user_id, uid, 'comment', postId, cid); }
    for (const name of new Set([...content.matchAll(/@(\w+)/g)].map(m => m[1]))) {
      const mu = await ctx.first('SELECT user_id FROM users WHERE username = ?', [name]); if (mu) await notify(ctx, mu.user_id, uid, 'mention', postId, cid);
    }
    return { success: true, comment_id: cid, image: '', voice_note: '' };
  },

  comment_like: ctx => commentReact(ctx, 'comment_likes', 'comment_dislikes'),
  comment_dislike: ctx => commentReact(ctx, 'comment_dislikes', 'comment_likes'),

  async follow(ctx) {
    const uid = await ctx.requireAuth(); const d = await ctx.body(); const t = +d.user_id || 0;
    if (!t) throw new HttpError(400, 'user_id is required');
    if (t === uid) throw new HttpError(400, "You can't follow yourself");
    if (await isBlockedBetween(ctx, uid, t)) throw new HttpError(403, "You can't follow this user");
    const ex = await ctx.first('SELECT follower_id FROM followers WHERE user_id = ? AND follower_user_id = ?', [t, uid]);
    let following;
    if (ex) { await ctx.run('DELETE FROM followers WHERE follower_id = ?', [ex.follower_id]); following = false; }
    else { await ctx.run('DELETE FROM haters WHERE user_id = ? AND hater_user_id = ?', [t, uid]); await ctx.run('INSERT INTO followers (user_id, follower_user_id) VALUES (?,?)', [t, uid]); following = true; await notify(ctx, t, uid, 'follow'); }
    const c = await ctx.first('SELECT COUNT(*) c FROM followers WHERE user_id = ?', [t]);
    return { success: true, is_following: following, followers_count: c.c, is_hating: false };
  },

  async notifications(ctx) {
    const uid = await ctx.requireAuth();
    if (ctx.request.method === 'GET') {
      const rows = await ctx.all(`SELECT n.notification_id, n.type, n.post_id, n.comment_id, n.is_read, n.created_at, u.username AS from_username, u.full_name AS from_full_name, u.profile_image AS from_profile_image
        FROM notifications n JOIN users u ON u.user_id = n.from_user_id WHERE n.user_id = ?${blocked('n.from_user_id', uid)} ORDER BY n.created_at DESC LIMIT 100`, [uid]);
      let unread = 0; rows.forEach(r => { r.is_read = !!r.is_read; if (!r.is_read) unread++; });
      return { success: true, notifications: rows, unread_count: unread };
    }
    const d = await ctx.body(); const nid = +d.notification_id || 0;
    if (nid) await ctx.run('UPDATE notifications SET is_read = 1 WHERE notification_id = ? AND user_id = ?', [nid, uid]);
    else await ctx.run('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [uid]);
    return { success: true };
  },

  async games(ctx) {
    const cols = 'id, name, icon, url, users_count';
    const trending = await ctx.all(`SELECT ${cols} FROM games WHERE is_active = 1 AND is_trending = 1 ORDER BY trend_order, id LIMIT 5`);
    const ids = trending.map(g => g.id);
    const games = await ctx.all(`SELECT ${cols} FROM games WHERE is_active = 1 ${ids.length ? `AND id NOT IN (${ids.join(',')})` : ''} ORDER BY sort_order, id DESC`);
    const streams = await ctx.all('SELECT id, name, image AS icon, url FROM streams WHERE is_active = 1 ORDER BY sort_order, id');
    return { success: true, trending, games, streams };
  },

  async trending(ctx) {
    const tag = (ctx.q.get('tag') || '').trim();
    if (!tag) return { success: true, hashtags: await ctx.all('SELECT title, hits FROM trends WHERE LENGTH(title) > 6 ORDER BY hits DESC LIMIT 9') };
    return { success: true, tag, posts: [] }; // TODO port tag search
  },

  async promo_ads() { return { success: true, ads: {} }; },
  async promo_event() { return { success: true }; },
  async pro_status(ctx) {
    const uid = await ctx.requireAuth(); const r = await ctx.first('SELECT is_pro, pro_expires_at FROM users WHERE user_id = ?', [uid]);
    return { success: true, is_pro: !!r?.is_pro, pro_expires_at: r?.pro_expires_at || null };
  },
};

// ---------------------------------------------------------------- helpers
async function issueToken(ctx, userId, device) {
  const token = randomHex(32); const exp = new Date(Date.now() + 90 * 864e5).toISOString().replace('T', ' ').slice(0, 19);
  await ctx.run('INSERT INTO api_tokens (user_id, token_hash, device_name, expires_at) VALUES (?,?,?,?)', [userId, await sha(token), String(device || 'mobile').slice(0, 100), exp]);
  return token;
}
function names(me) {
  let country = null; try { country = me?.cc ? new Intl.DisplayNames(['en'], { type: 'region' }).of(me.cc) : null; } catch {}
  return { cc: me?.cc || null, cont: me?.cont || null, country_name: country, continent_name: CONTINENTS[me?.cont] || null };
}
async function react(ctx, mine, other, notifyOwner) {
  const uid = await ctx.requireAuth(); if (ctx.request.method !== 'POST') throw new HttpError(405, 'POST required');
  const postId = +(await ctx.body()).post_id || 0; if (!postId) throw new HttpError(400, 'Invalid post');
  const ex = await ctx.first(`SELECT 1 x FROM ${mine} WHERE post_id = ? AND user_id = ?`, [postId, uid]);
  let action;
  if (ex) { await ctx.run(`DELETE FROM ${mine} WHERE post_id = ? AND user_id = ?`, [postId, uid]); action = 'removed'; }
  else {
    await ctx.run(`DELETE FROM ${other} WHERE post_id = ? AND user_id = ?`, [postId, uid]);
    await ctx.run(`INSERT INTO ${mine} (user_id, post_id) VALUES (?,?)`, [uid, postId]); action = 'added';
    if (notifyOwner) { const o = await ctx.first('SELECT user_id FROM posts WHERE post_id = ?', [postId]); if (o) await notify(ctx, o.user_id, uid, 'like', postId); }
  }
  const c = await ctx.first('SELECT (SELECT COUNT(*) FROM likes WHERE post_id = ?) AS likes_count, (SELECT COUNT(*) FROM dislikes WHERE post_id = ?) AS dislikes_count', [postId, postId]);
  return { success: true, action, ...c };
}
async function commentReact(ctx, mine, other) {
  const uid = await ctx.requireAuth(); if (ctx.request.method !== 'POST') throw new HttpError(405, 'POST required');
  const id = +(await ctx.body()).comment_id || 0; if (!id) throw new HttpError(400, 'Invalid comment');
  const ex = await ctx.first(`SELECT 1 x FROM ${mine} WHERE comment_id = ? AND user_id = ?`, [id, uid]);
  let action;
  if (ex) { await ctx.run(`DELETE FROM ${mine} WHERE comment_id = ? AND user_id = ?`, [id, uid]); action = 'removed'; }
  else { await ctx.run(`DELETE FROM ${other} WHERE comment_id = ? AND user_id = ?`, [id, uid]); await ctx.run(`INSERT INTO ${mine} (user_id, comment_id) VALUES (?,?)`, [uid, id]); action = 'added'; }
  const c = await ctx.first('SELECT (SELECT COUNT(*) FROM comment_likes WHERE comment_id = ?) AS likes_count, (SELECT COUNT(*) FROM comment_dislikes WHERE comment_id = ?) AS dislikes_count', [id, id]);
  return { success: true, action, ...c };
}
