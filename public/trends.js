/* Delete own posts, and World trends. Load after profile.js. */
(() => {
  document.head.insertAdjacentHTML('beforeend', `<style>
.more{margin-left:auto;flex:none;width:32px;height:24px;color:var(--mute)}
.capturing .more{display:none}
#trends h2{margin:0;padding:16px 16px 12px;font-size:20px}
#trends .list{display:flex;flex-wrap:wrap;gap:10px;padding:0 16px 16px}
#trends .list button{background:var(--soft);border-radius:999px;padding:10px 18px;font-size:13px;font-weight:400}
#trends{border-bottom:1px solid var(--line)}
</style>`);
  const box = document.createElement('div');
  box.id = 'trends';
  let pos = 'off';

  function place() {
    const items = $('#tab-world .items');
    if (!items || pos === 'off') { if (box.isConnected) box.remove(); return; }
    const first = pos === 'after' && items.querySelector('.post');
    if (first) { if (first.nextElementSibling !== box) first.after(box); }
    else if (items.previousElementSibling !== box) items.before(box);
    const feed = box.querySelector('.feedh');
    if (feed && feed.hidden !== !!first) feed.hidden = !!first;
  }
  function addMenus() {
    if (!user) return;
    $$('.post').forEach(p => {
      const who = p.querySelector('.who');
      if (!p.querySelector('.more') && who.querySelector('.nm').textContent === user.handle)
        who.insertAdjacentHTML('beforeend', '<button class="more" aria-label="Post options"><i class="fa-solid fa-ellipsis-vertical"></i></button>');
    });
  }
  new MutationObserver(() => { addMenus(); place(); }).observe(document.body, { childList: true, subtree: true });

  async function loadTrends() {
    try {
      const d = await api('trends');
      pos = d.words.length ? d.pos : 'off';
      const short = w => w.length > d.chars ? w.slice(0, d.chars).trim() + '...' : w;
      box.innerHTML = `<h2>Trending</h2><div class="list">${d.words.map(w => `<button data-trend="${esc(w)}">${esc(short(w[0].toUpperCase() + w.slice(1)))}</button>`).join('')}</div><h2 class="feedh">Feed</h2>`;
      place();
    } catch (e) {}
  }
  const build = buildFeed;
  buildFeed = s => { build(s); if (s === 'world') loadTrends(); };
  if (feeds.world) loadTrends();

  async function remove(id) {
    if (!confirm('Delete this post? This cannot be undone.')) return;
    try {
      await api(`posts/${id}/delete`, {});
      closeSheet();
      if (threadId === id) { history.replaceState(null, '', '/'); showThread(null); }
      for (const k in threads) delete threads[k];
      $$(`.post[data-id="${id}"], .qt[data-q="${id}"]`).forEach(el => el.remove());
      delete posts[id];
      loadTrends();
      toast('Post deleted');
    } catch (e) { toast(e.message); }
  }

  document.addEventListener('click', e => {
    const more = e.target.closest('.more'), trend = e.target.closest('[data-trend]');
    if (!more && !trend) return;
    e.stopPropagation();
    if (trend) {
      if (!user) return openAuth();
      $('#search').value = trend.dataset.trend;
      $('#search').onkeydown({ key: 'Enter' });
      return;
    }
    const id = more.closest('.post').dataset.id;
    $('#sheetBody').innerHTML = '<div class="sh"><span>Your post</span><button class="x" data-act="close" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div><div class="sbody"><button class="btn" id="delPost">Delete post</button></div>';
    $('#delPost').onclick = () => remove(id);
    $('#backdrop').classList.add('open');
    $('#sheet').classList.add('open');
  }, true);
})();
