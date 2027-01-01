/* Trend settings on the Overview page. */
(() => {
  $('[data-page="over"]').insertAdjacentHTML('afterbegin', `<section><h2>Trends</h2>
<p><label>Position <select id="tpos"><option value="above">Above posts</option><option value="after">After 1st post</option><option value="off">Turn off</option></select></label></p>
<p><label>Trends shown (1–15) <input id="tcount" type="number" min="1" max="15"></label></p>
<p><label>Words per trend (1–4) <input id="twords" type="number" min="1" max="4"></label></p>
<p><label>Characters per trend (5–50) <input id="tchars" type="number" min="5" max="50"></label></p>
<p><label><input id="tcont" type="checkbox"> Show each continent its own trends</label></p>
<button id="tsave">Save</button><table id="trows"></table></section>`);
  function show({ settings: s, rows }) {
    $('#tpos').value = s.pos; $('#tcount').value = s.count; $('#twords').value = s.words;
    $('#tchars').value = s.chars; $('#tcont').checked = s.byCont;
    $('#trows').innerHTML = '<tr><th>Words</th><th>Count</th><th>Continent</th></tr>' +
      rows.map(r => `<tr><td>${esc(r.word)}</td><td>${r.count}</td><td>${esc(CONT[r.cont] || 'World')}</td></tr>`).join('');
  }
  new MutationObserver(run(async () => { if (!$('#panel').hidden) show(await api('trends')); }))
    .observe($('#panel'), { attributeFilter: ['hidden'] });
  $('#tsave').onclick = run(async () => {
    show(await api('trends', { pos: $('#tpos').value, count: $('#tcount').value, words: $('#twords').value, chars: $('#tchars').value, byCont: $('#tcont').checked }));
    alert('Saved');
  });
})();
