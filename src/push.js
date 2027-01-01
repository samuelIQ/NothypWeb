// Push notifications through Firebase Cloud Messaging. Needs the FCM_KEY secret.
const json = (d, status = 200) => Response.json(d, { status, headers: { 'Cache-Control': 'no-store' } });

export async function pushRoutes(path, method, body, env, me) {
  if (!me) return null;
  const db = env.DB;
  if (path === 'notif/unread') {
    const r = await db.prepare(`SELECT COUNT(*) n FROM posts p JOIN posts parent ON parent.id=p.parent_id
      WHERE parent.user_id=?1 AND p.user_id<>?1 AND p.id>IFNULL((SELECT last_id FROM notif_seen WHERE user_id=?1),0)`).bind(me.id).first();
    return json({ n: r.n });
  }
  if (method !== 'POST') return null;
  if (path === 'notif/seen') {
    await db.prepare('REPLACE INTO notif_seen (user_id,last_id) VALUES (?, (SELECT IFNULL(MAX(id),0) FROM posts))').bind(me.id).run();
    return json({});
  }
  if (path === 'push/on' || path === 'push/off') {
    const token = String(body.token || '');
    if (!token || token.length > 4096) return json({ error: 'Bad request' }, 400);
    if (path === 'push/on') await db.prepare('REPLACE INTO devices (token,user_id) VALUES (?,?)').bind(token, me.id).run();
    else await db.prepare('DELETE FROM devices WHERE token=? AND user_id=?').bind(token, me.id).run();
    return json({});
  }
  return null;
}

const b64 = data => btoa(String.fromCharCode(...new Uint8Array(data))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const enc = o => b64(new TextEncoder().encode(JSON.stringify(o)));

async function accessToken(account) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = enc({ alg: 'RS256', typ: 'JWT' }) + '.' + enc({
    iss: account.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600
  });
  const der = Uint8Array.from(atob(account.private_key.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + b64(sig) })
  });
  const d = await r.json();
  if (!d.access_token) throw new Error('FCM sign in failed: ' + d.error);
  return d.access_token;
}

export async function notifyQuote(env, parentId, me, postId, text) {
  if (!env.FCM_KEY) return;
  const { results } = await env.DB.prepare(
    'SELECT d.token FROM devices d JOIN posts p ON p.user_id=d.user_id WHERE p.id=? AND d.user_id<>?'
  ).bind(parentId, me.id).all();
  if (!results.length) return;
  const account = JSON.parse(env.FCM_KEY), auth = await accessToken(account);
  await Promise.all(results.slice(0, 20).map(async ({ token }) => {
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: {
        token,
        notification: { title: `${me.username} quoted your post`, body: text.slice(0, 120) },
        data: { post: String(postId) },
        android: { priority: 'HIGH', notification: { channel_id: 'quotes' } }
      } })
    });
    // 404 means the app was removed from that phone
    if (r.status === 404) await env.DB.prepare('DELETE FROM devices WHERE token=?').bind(token).run();
    else if (!r.ok) console.error('FCM', r.status, await r.text());
  }));
}
