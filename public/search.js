/* Top bar search on the home feeds. Load after sidenav.js in index.html. */
(() => {
  document.head.insertAdjacentHTML('beforeend', `<style>
#search{flex:0 1 200px;min-width:0;margin-left:auto;height:36px;padding:0 14px;border:1px solid var(--line);border-radius:20px;background:var(--soft);color:var(--ink);font:inherit;font-size:16px}
body.quotes #search,body:has(#tab-profile:not([hidden])) #search{display:none}
/* more room while searching */
body:not(.quotes) #header:has(#search:focus) .brand,
body.searching:not(.quotes) #header .brand{display:none}
/* no tab tag in the top bar */
#scopePill{display:none}
body.searching main>.tab,body.searching #fab,#results,body.quotes #results{display:none!important}
body.searching:not(.quotes) #results{display:block!important}
/* floating tabs, only as wide as their text */
#findTabs{position:sticky;top:calc(var(--head) + var(--safe-t) + 8px);z-index:10;display:flex;gap:4px;width:max-content;margin:10px 14px;padding:4px;background:var(--bg);border:1px solid var(--line);border-radius:24px;box-shadow:0 6px 18px rgba(0,0,0,.14)}
#findTabs button{padding:7px 16px;border-radius:20px;font-weight:700;color:var(--mute)}
#findTabs button.on{background:var(--ink);color:var(--bg)}
#resList .cm{align-items:center;width:100%;padding:12px 15px;text-align:left}
body.person #findTabs,body.person #resList,body.person #search,#person{display:none}
body.person #person{display:block}
body.person:not(.quotes) #header .brand{display:block}
#person .back{padding:14px 16px;border-bottom:1px solid var(--line);width:100%}
</style>`);

  $('#scopePill').insertAdjacentHTML('beforebegin', '<input id="search" type="search" maxlength="50" placeholder="Search" aria-label="Search posts and usernames" autocomplete="off" enterkeyhint="search">');
  $('main').insertAdjacentHTML('beforeend', `<div id="results">
    <div id="findTabs"><button data-find="users">Users</button><button data-find="posts" class="on">Posts</button></div>
    <div id="resList"></div><div id="person"></div></div>`);

  const input = $('#search');
  let timer, feedY = 0, mode = 'posts', listY = 0;
  const searching = () => document.body.classList.contains('searching');

  function run() {
    const q = input.value.trim();
    if (!q) return clear();
    if (!searching()) { feedY = scrollY; document.body.classList.add('searching'); }
    // a fresh element each time, so a slow older search cannot overwrite a newer one
    const list = document.createElement('div');
    $('#resList').replaceChildren(list);
    scrollTo(0, 0);
    const query = 'q=' + encodeURIComponent(q) + '&';
    if (mode === 'users') userList(list, query);
    else lazyList(list, 'search?' + query, 'No matching posts.');
  }

  const userRow = u => `<button class="cm" data-user="${esc(u.handle)}" data-cc="${esc(u.cc)}">${avatar('av')}<span class="who"><span class="nm">${esc(u.handle)}</span>${cty(u.cc)}</span></button>`;

  function openPerson(name, cc) {
    listY = scrollY;
    history.pushState({ person: 1 }, '', '#user-' + name);
    document.body.classList.add('person');
    $('#person').innerHTML = `<button class="back"><i class="fa-solid fa-arrow-left"></i>Back</button>
      <div class="phead">${avatar('pav')}<div class="pname"><span>${esc(name)}</span>${cty(cc)}</div></div>
      <div class="ptabs"><button class="on">Posts</button></div><div></div>`;
    $('#person .back').onclick = () => history.back();
    lazyList($('#person').lastElementChild, 'user-posts?name=' + encodeURIComponent(name) + '&', 'No posts yet.');
    scrollTo(0, 0);
  }

  function closePerson() {
    document.body.classList.remove('person');
    $('#person').replaceChildren();
  }

  $('#resList').addEventListener('click', e => {
    const row = e.target.closest('[data-user]');
    if (row) openPerson(row.dataset.user, row.dataset.cc);
  });
  // the phone or browser back button leaves the profile
  addEventListener('popstate', () => {
    if (document.body.classList.contains('person') && !hashId() && !history.state?.person) {
      closePerson();
      requestAnimationFrame(() => scrollTo(0, listY));
    }
  });

  // users load 20 at a time, like posts
  function userList(el, query) {
    el.innerHTML = '<div></div><div class="foot"></div>';
    const items = el.firstChild, foot = el.lastChild;
    let offset = 0, busy = false;
    foot._more = async () => {
      if (busy) return;
      busy = true;
      io.unobserve(foot);
      foot.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i>';
      try {
        const found = await api('search-users?' + query + 'offset=' + offset);
        offset += found.length;
        items.insertAdjacentHTML('beforeend', found.map(userRow).join(''));
        foot.innerHTML = '';
        if (found.length === 20) requestAnimationFrame(() => io.observe(foot));
        else foot.innerHTML = `<div class="end">${offset ? "You're all caught up." : 'No matching users.'}</div>`;
      } catch (e) {
        foot.innerHTML = '<button class="btn">Try again</button>';
        foot.firstChild.onclick = foot._more;
      }
      busy = false;
    };
    foot._more();
  }

  function clear() {
    clearTimeout(timer);
    input.value = '';
    closePerson();
    if (history.state?.person) history.replaceState(null, '', '/');
    if (!searching()) return;
    document.body.classList.remove('searching');
    $('#resList').replaceChildren();
    scrollTo(0, feedY);
  }

  input.onfocus = () => { if (!user) { input.blur(); openAuth(); } };
  input.oninput = () => { clearTimeout(timer); timer = setTimeout(run, 300); };
  input.onkeydown = e => {
    if (e.key === 'Enter') { clearTimeout(timer); run(); input.blur(); }
    if (e.key === 'Escape') { clear(); input.blur(); }
  };
  $$('[data-find]').forEach(b => b.onclick = () => {
    mode = b.dataset.find;
    $$('[data-find]').forEach(x => x.classList.toggle('on', x === b));
    clearTimeout(timer);
    run();
  });
  // leave search before the bottom nav switches tabs
  $('#nav').addEventListener('click', clear, true);
})();
