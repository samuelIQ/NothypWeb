/* User profiles and emoji pictures. Load after search.js in index.html. */
(() => {
  document.head.insertAdjacentHTML('beforeend', `<style>
[data-user]{cursor:pointer}
.av[data-emoji]:not([data-emoji=""]){font-size:28px}
.pav[data-emoji]:not([data-emoji=""]){font-size:52px}
.qav[data-emoji]:not([data-emoji=""]){font-size:13px}
#resList .cm .av[data-emoji]:not([data-emoji=""]){font-size:20px}
#person{display:none}
body.person:not(.quotes) #person{display:block}
body.person main>.tab,body.person #results,body.person #fab,body.person #search{display:none!important}
#person .back{padding:14px 16px;border-bottom:1px solid var(--line);width:100%}
#emojiIn{width:100%;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--soft);color:var(--ink);font:inherit;font-size:28px;text-align:center}
#emojiRemove{margin-top:12px}
</style>`);
  $('main').insertAdjacentHTML('beforeend', '<div id="person"></div>');

  let people = {}, shown = null, baseY = 0, fromSearch = false;

  function showPerson(u) {
    if (!people[u.handle]) {
      const el = people[u.handle] = document.createElement('div');
      el.innerHTML = `<button class="back"><i class="fa-solid fa-arrow-left"></i>Back</button>
        <div class="phead">${avatar('pav', u)}<div class="pname"><span>${esc(u.handle)}</span>${cty(u.cc)}</div></div>
        <div class="ptabs"><button class="on">Posts</button></div><div></div>`;
      el.querySelector('.back').onclick = () => history.back();
      lazyList(el.lastElementChild, 'user-posts?name=' + encodeURIComponent(u.handle) + '&', 'No posts yet.');
    }
    shown = u.handle;
    $('#person').replaceChildren(people[u.handle]);
    document.body.classList.add('person');
  }

  function closePerson() {
    shown = null;
    document.body.classList.remove('person');
    $('#person').replaceChildren();
  }

  function openPerson(u) {
    if (shown === u.handle && !threadId) return;
    if (!shown && !threadId) {
      baseY = scrollY;
      fromSearch = document.body.classList.contains('searching');
    }
    // remember where we were, for the back button
    history.replaceState({ ...history.state, y: scrollY }, '');
    history.pushState({ person: u }, '', '#user-' + u.handle);
    if (threadId) showThread(null);
    showPerson(u);
    scrollTo(0, 0);
  }

  function editEmoji() {
    $('#sheetBody').innerHTML = `<div class="sh"><button class="x" data-act="close" aria-label="Close"><i class="fa-solid fa-xmark"></i></button><span>Profile picture</span><button class="btn" id="emojiSave">Save</button></div>
      <div class="sbody"><input id="emojiIn" maxlength="16" placeholder="🙂" aria-label="One emoji" autocomplete="off" value="${esc(user.emoji || '')}">
      <p class="meta">Choose one emoji from your keyboard.</p><button class="btn ghost" id="emojiRemove">Remove emoji</button></div>`;
    $('#backdrop').classList.add('open');
    $('#sheet').classList.add('open');
    const save = async emoji => {
      try {
        user.emoji = (await api('emoji', { emoji })).emoji;
        applyEmoji();
        closeSheet();
        toast('Profile picture updated');
      } catch (e) { toast(e.message); }
    };
    $('#emojiSave').onclick = () => {
      const v = $('#emojiIn').value.trim();
      if (v) save(v); else toast('Choose one emoji.');
    };
    $('#emojiRemove').onclick = () => save('');
    setTimeout(() => $('#emojiIn').select(), 260);
  }

  // update pictures already on screen
  function applyEmoji() {
    for (const p of Object.values(posts)) {
      for (const x of [p, p.quoted]) if (x && x.handle === user.handle) x.emoji = user.emoji;
    }
    $$(`[data-user="${user.handle}"]`).forEach(el => {
      el.dataset.emoji = user.emoji || '';
      const pic = el.matches('.av,.qav,.pav') ? el : el.querySelector('.av');
      pic.dataset.emoji = user.emoji || '';
      pic.innerHTML = user.emoji ? esc(user.emoji) : '<i class="fa-solid fa-user"></i>';
    });
    // saved pages reload with the new picture next time
    for (const k in threads) if (k !== threadId) delete threads[k];
    people = shown ? { [shown]: people[shown] } : {};
  }

  // runs before the post's own click, so a picture tap does not open the post
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-user]');
    if (!el || !user) return;
    e.stopPropagation();
    if (el.matches('.pav')) {
      if (el.dataset.user === user.handle) editEmoji();
      return;
    }
    openPerson({ handle: el.dataset.user, cc: el.dataset.cc, emoji: el.dataset.emoji });
  }, true);

  addEventListener('popstate', () => {
    const state = history.state;
    if (state?.person) showPerson(state.person);
    else if (shown) closePerson();
    else return;
    if (state?.y !== undefined) requestAnimationFrame(() => scrollTo(0, state.y));
  });

  $('#nav').addEventListener('click', () => {
    if (!shown) return;
    closePerson();
    history.replaceState(null, '', '/');
    if (!fromSearch) scrollTo(0, baseY);
  }, true);

  const ownProfile = renderProfile;
  renderProfile = function () {
    ownProfile();
    $('#tab-profile .pav').outerHTML = avatar('pav', user);
  };
})();
