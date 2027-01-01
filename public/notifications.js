/* Notifications tab and push alerts. Load after profile.js in index.html. */
(() => {
  const KEY = 'nothyp_push';
  const cap = window.Capacitor;
  // push works in the Android app only
  const Push = cap?.getPlatform?.() === 'android' ? cap.Plugins?.PushNotifications : null;
  const saved = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const save = v => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch (e) {} };

  document.head.insertAdjacentHTML('beforeend', `<style>
body:has(#tab-alerts:not([hidden])) #fab,body:has(#tab-alerts:not([hidden])) #search{display:none}
.sw{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px;border-bottom:1px solid var(--line)}
.sw small{display:block;color:var(--mute)}
.nb.unread .ic{position:relative}
.nb.unread .ic::after{content:"";position:absolute;top:4px;right:14px;width:9px;height:9px;border-radius:50%;background:#e5484d}
</style>`);
  $('main').insertAdjacentHTML('beforeend', '<section class="tab" id="tab-alerts" hidden></section>');
  TABS.push('alerts');

  const bell = () => $('.nb[data-tab="alerts"]');
  const oldNav = renderNav;
  renderNav = function () {
    oldNav();
    $('.nb[data-tab="profile"]').insertAdjacentHTML('beforebegin',
      '<button class="nb" data-tab="alerts" aria-label="Notifications"><span class="ic"><i class="fa-solid fa-bell"></i></span><span class="lbl">Alerts</span></button>');
    $$('.nb').forEach(b => b.classList.toggle('on', b.dataset.tab === current));
    checkUnread();
  };

  function render() {
    const on = !!saved();
    const note = Push ? 'Get a pop-up when someone quotes you.' : 'Pop-ups work in the Android app. Update it if you already have it.';
    $('#tab-alerts').innerHTML = `<div class="sw"><div><b>Push notifications</b><small>${note}</small></div>
      ${Push ? `<button class="btn ${on ? '' : 'ghost'}" id="pushBtn" aria-pressed="${on}">${on ? 'On' : 'Off'}</button>` : ''}</div><div></div>`;
    if (Push) $('#pushBtn').onclick = () => saved() ? turnOff() : turnOn();
    lazyList($('#tab-alerts').lastElementChild, 'replies?', 'No one has quoted you yet.');
    api('notif/seen', {}).then(() => bell()?.classList.remove('unread')).catch(() => {});
  }

  const oldSwitch = switchTab;
  switchTab = function (t) {
    if (t !== 'alerts') return oldSwitch(t);
    feeds.alerts = true; // stops the feed builder running for this tab
    if (current !== 'alerts') oldSwitch(t);
    render();
  };

  async function turnOn() {
    try {
      const p = await Push.requestPermissions();
      if (p.receive !== 'granted') return toast('Allow notifications for nothyp in your phone settings.');
      await Push.createChannel({ id: 'quotes', name: 'Quotes', importance: 5, visibility: 1 });
      await Push.register();
    } catch (e) { toast('Could not turn on notifications.'); }
  }
  async function turnOff() {
    try {
      await api('push/off', { token: saved() });
      save(null);
      render();
    } catch (e) { toast(e.message); }
  }

  // logging out must stop this phone getting the old account's alerts
  const oldApi = api;
  api = async function (path, body) {
    if (path === 'logout' && saved()) { await oldApi('push/off', { token: saved() }); save(null); }
    return oldApi(path, body);
  };

  function checkUnread() {
    if (!user) return;
    oldApi('notif/unread').then(d => bell()?.classList.toggle('unread', d.n > 0)).catch(() => {});
  }

  if (Push) {
    Push.addListener('registration', async ({ value }) => {
      try {
        await api('push/on', { token: value });
        save(value);
        if (current === 'alerts') render();
      } catch (e) { toast(e.message); }
    });
    Push.addListener('registrationError', () => toast('Could not turn on notifications.'));
    Push.addListener('pushNotificationReceived', checkUnread);
    // tapping a pop-up opens the quote
    Push.addListener('pushNotificationActionPerformed', ({ notification }) => {
      const id = notification.data?.post;
      if (!id) return;
      if (user) openThread(id); else history.replaceState(null, '', '#post-' + id);
    });
    if (saved()) Push.register(); // keeps the phone's token fresh
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUnread(); });
  if (user || geo.cc) renderNav();
})();
