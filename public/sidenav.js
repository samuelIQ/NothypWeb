/* Side menu: Settings and Download App. Load after the main script in index.html. */
(() => {
  const APK = 'https://github.com/samuelIQ/NothypWeb/releases/download/nothyp-latest/nothyp-Android.apk';
  
  document.head.insertAdjacentHTML('beforeend', `<style>
.header{justify-content:flex-start;gap:12px}
.brand{margin-right:auto}
#menuBtn{width:36px;height:36px;margin-left:-8px;border-radius:50%;font-size:19px}
body.quotes #menuBtn{display:none}
#shade{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:54;opacity:0;visibility:hidden;transition:.2s}
#drawer{position:fixed;top:0;bottom:0;left:0;width:min(80%,300px);z-index:55;background:var(--bg);border-right:1px solid var(--line);padding:calc(18px + var(--safe-t)) 10px 18px;transform:translateX(-100%);visibility:hidden;transition:.25s}
#shade.open{opacity:1;visibility:visible}
#drawer.open{transform:none;visibility:visible}
#drawer .brand{padding:0 12px 16px}
.mi{display:flex;align-items:center;gap:14px;width:100%;padding:13px 12px;border-radius:12px;font-weight:700;text-align:left;color:inherit;text-decoration:none}
.mi:hover{background:var(--soft)}
.mi i{width:22px;text-align:center;font-size:18px}
.mi small{display:block;font-weight:500;color:var(--mute)}
#settings{position:fixed;inset:0;z-index:56;background:var(--page);overflow-y:auto;overscroll-behavior:contain}
#settings .col{width:min(100%,var(--col));min-height:100%;margin:0 auto;background:var(--bg);padding-top:var(--safe-t)}
#settings .back{padding:14px 16px;border-bottom:1px solid var(--line)}
#settings #out{margin-top:14px}
</style>`);

  $('#header').insertAdjacentHTML('afterbegin', '<button id="menuBtn" aria-label="Open menu"><i class="fa-solid fa-bars"></i></button>');
  document.body.insertAdjacentHTML('beforeend', `
<div id="shade"></div>
<aside id="drawer" aria-label="Menu">
  <div class="brand">nothyp</div>
  <button class="mi" id="openSettings"><i class="fa-solid fa-gear"></i>Settings</button>
  <a class="mi" id="dl" href="${APK}" rel="noopener"><i class="fa-solid fa-download"></i><span>Download App<small>For Android</small></span></a>
</aside>
<div id="settings" role="dialog" aria-modal="true" aria-label="Settings" hidden></div>`);

  const menu = open => { $('#drawer').classList.toggle('open', open); $('#shade').classList.toggle('open', open); };

  function renderSettings() {
    const chips = ['white', 'dark', 'blue', 'black']
      .map(t => `<button class="chip ${theme() === t ? 'on' : ''}" data-pick="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('');
    $('#settings').innerHTML = `<div class="col">
      <button class="back" id="closeSettings"><i class="fa-solid fa-arrow-left"></i>Settings</button>
      <div class="set"><b>Theme</b><div class="chips">${chips}</div>${user ? '<button class="btn ghost" id="out">Log out</button>' : ''}</div></div>`;
    $('#closeSettings').onclick = () => $('#settings').hidden = true;
    $$('[data-pick]').forEach(b => b.onclick = () => {
      document.documentElement.dataset.theme = b.dataset.pick;
      try { localStorage.setItem('nothyp_theme', b.dataset.pick); } catch (e) {}
      renderSettings();
    });
    if (user) $('#out').onclick = async () => {
      try { await api('logout', {}); location.reload(); } catch (e) { toast(e.message); }
    };
  }

  $('#menuBtn').onclick = () => menu(true);
  $('#shade').onclick = $('#dl').onclick = () => menu(false);
  $('#openSettings').onclick = () => { menu(false); renderSettings(); $('#settings').hidden = false; };
  addEventListener('keydown', e => { if (e.key === 'Escape') { menu(false); $('#settings').hidden = true; } });
  addEventListener('popstate', () => { menu(false); $('#settings').hidden = true; });

  // Profile now shows posts only; its settings live in the side menu.
  renderProfile = function () {
    $('#tab-profile').innerHTML = `<div class="phead">${avatar('pav')}<div class="pname"><span>${esc(user.handle)}</span>${cty(user.cc)}</div></div>
      <div class="ptabs"><button class="on">Posts</button></div><div id="pbody"></div>`;
    lazyList($('#pbody'), 'feed?scope=mine&', 'No posts yet.');
  };
})();
