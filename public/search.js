/* Top bar search on the home feeds. Load after sidenav.js in index.html. */
(() => {
  document.head.insertAdjacentHTML('beforeend', `<style>
#search{flex:1;min-width:0;height:36px;padding:0 14px;border:1px solid var(--line);border-radius:20px;background:var(--soft);color:var(--ink);font:inherit;font-size:16px}
body.quotes #search,body:has(#tab-profile:not([hidden])) #search{display:none}
/* more room while searching */
body:not(.quotes) #header:has(#search:focus) :is(.brand,.scope-pill),
body.searching:not(.quotes) #header :is(.brand,.scope-pill){display:none}
body.searching main>.tab,body.searching #fab,#results,body.quotes #results{display:none!important}
body.searching:not(.quotes) #results{display:block!important}
</style>`);

  $('#scopePill').insertAdjacentHTML('beforebegin', '<input id="search" type="search" maxlength="50" placeholder="Search" aria-label="Search posts and usernames" autocomplete="off" enterkeyhint="search">');
  $('main').insertAdjacentHTML('beforeend', '<div id="results"></div>');

  const input = $('#search');
  let timer, feedY = 0;
  const searching = () => document.body.classList.contains('searching');

  function run() {
    const q = input.value.trim();
    if (!q) return clear();
    if (!searching()) { feedY = scrollY; document.body.classList.add('searching'); }
    // a fresh element each time, so a slow older search cannot overwrite a newer one
    const list = document.createElement('div');
    $('#results').replaceChildren(list);
    scrollTo(0, 0);
    lazyList(list, 'search?q=' + encodeURIComponent(q) + '&', 'No matching posts.');
  }

  function clear() {
    clearTimeout(timer);
    input.value = '';
    if (!searching()) return;
    document.body.classList.remove('searching');
    $('#results').replaceChildren();
    scrollTo(0, feedY);
  }

  input.onfocus = () => { if (!user) { input.blur(); openAuth(); } };
  input.oninput = () => { clearTimeout(timer); timer = setTimeout(run, 300); };
  input.onkeydown = e => {
    if (e.key === 'Enter') { clearTimeout(timer); run(); input.blur(); }
    if (e.key === 'Escape') { clear(); input.blur(); }
  };
  // leave search before the bottom nav switches tabs
  $('#nav').addEventListener('click', clear, true);
})();
