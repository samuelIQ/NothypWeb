/* Trends tab: settings, list and delete. */
(() => {
  $('#panel').insertAdjacentHTML('beforeend', `<div data-page="trd" hidden>
<section><h2>Trend settings</h2>
<p><label>Position <select id="tpos"><option value="above">Above posts</option><option value="after">After 1st post</option><option value="off">Turn off</option></select></label></p>
<p><label>Trends shown (1–15) <input id="tcount" type="number" min="1" max="15"></label></p>
<p><label>Most words per trend (1–4) <input id="twords" type="number" min="1" max="4"></label></p>
<p><label>Characters per trend (5–50) <input id="tchars" type="number" min="5" max="50"></label></p>
<p><label><input id="tcont" type="checkbox"> Show each continent its own trends</label></p>
<button id="tsave">Save</button></section>
<section><h2>All trends</h2><table id="trows"></table>
<p style="display:flex;justify-content:space-between;align-items:center">
<button class="ghost" id="tprev" aria-label="Previous page"><i class="fa-solid fa-chevron-left"></i></button><span id="tpage"></span>
<button class="ghost" id="tnext" aria-label="Next page"><i class="fa-solid fa-chevron-right"></i></button></p>
<button class="ghost" id="trestore">Restore deleted trends</button></section></div>`);
  $('#nav').insertAdjacentHTML('beforeend', '<button data-go="trd" aria-label="Trend"><i class="fa-solid fa-arrow-trend-up"></i><span>Trend</span></button>');
  let rows = [], page = 0;

  function list() {
    const pages = Math.max(1, Math.ceil(rows.length / 30));
    page = Math.max(0, Math.min(page, pages - 1));
    $('#trows').innerHTML = '<tr><th>Words</th><th>Count</th><th>Continent</th><th></th></tr>' +
      rows.slice(page * 30, page * 30 + 30).map(r => `<tr><td>${esc(r.word)}</td><td>${r.count}</td><td>${esc(CONT[r.cont] || 'World')}</td><td><button class="ghost" style="color:#e5484d" data-word="${esc(r.word)}" aria-label="Delete trend"><i class="fa-solid fa-trash" style="margin:0"></i></button></td></tr>`).join('');
    $('#tpage').textContent = `Page ${page + 1} of ${pages}`;
    $('#tprev').disabled = !page;
    $('#tnext').disabled = page >= pages - 1;
    for (const b of [$('#tprev'), $('#tnext')]) b.style.opacity = b.disabled ? .3 : 1;
  }
  function show(d, settings = true) {
    const s = d.settings;
    if (settings) {
      $('#tpos').value = s.pos; $('#tcount').value = s.count; $('#twords').value = s.words;
      $('#tchars').value = s.chars; $('#tcont').checked = s.byCont;
    }
    rows = d.rows;
    list();
  }
  new MutationObserver(run(async () => { if (!$('#panel').hidden) show(await api('trends')); }))
    .observe($('#panel'), { attributeFilter: ['hidden'] });
  $('#tsave').onclick = run(async () => {
    show(await api('trends', { pos: $('#tpos').value, count: $('#tcount').value, words: $('#twords').value, chars: $('#tchars').value, byCont: $('#tcont').checked }));
    alert('Saved');
  });
  $('#trows').onclick = e => {
    const b = e.target.closest('[data-word]');
    if (b && confirm(`Delete the trend "${b.dataset.word}"?`)) run(async () => show(await api('trends', { remove: b.dataset.word }), false))();
  };
  $('#trestore').onclick = run(async () => show(await api('trends', { restore: true }), false));
  $('#tprev').onclick = () => { page--; list(); };
  $('#tnext').onclick = () => { page++; list(); };
})();
