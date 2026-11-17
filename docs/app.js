// app.js — UI untuk versi web Compiler Mini.
(function () {
  'use strict';
  const { compile_source, EXAMPLES, STAGES, STAGE_NAMES } = window.CompilerMini;
  const TABS = [['summary', 'Ringkasan']].concat(STAGES);

  const editor = document.getElementById('editor');
  const select = document.getElementById('example');
  const output = document.getElementById('output');
  const tabsEl = document.getElementById('tabs');
  let result = null;
  let activeTab = 'summary';

  EXAMPLES.forEach(([name], i) => {
    const o = document.createElement('option');
    o.value = i; o.textContent = name;
    select.appendChild(o);
  });

  function renderTabs() {
    tabsEl.innerHTML = '';
    for (const [key, name] of TABS) {
      const b = document.createElement('button');
      b.className = 'tab' + (key === activeTab ? ' active' : '');
      b.textContent = name;
      const dot = document.createElement('span');
      dot.className = 'dot' + (result ? ' ' + ({ BERHASIL: 'ok', GAGAL: 'fail', DILEWATI: 'skip' }[result.status[key]] || '') : '');
      b.appendChild(dot);
      b.onclick = () => { activeTab = key; renderTabs(); renderOutput(); };
      tabsEl.appendChild(b);
    }
  }

  function renderOutput() {
    if (!result) { output.textContent = '(belum dikompilasi)'; return; }
    output.textContent = result.texts[activeTab] || '(kosong)';
  }

  function compile() {
    result = compile_source(editor.value);
    renderTabs();
    renderOutput();
  }

  select.onchange = () => {
    editor.value = EXAMPLES[Number(select.value)][1];
    activeTab = 'summary';
    compile();
  };
  document.getElementById('compile').onclick = compile;
  document.getElementById('clear').onclick = () => {
    editor.value = '';
    result = null;
    renderTabs();
    renderOutput();
    editor.focus();
  };

  // Muat contoh pertama dan kompilasi otomatis.
  editor.value = EXAMPLES[0][1];
  compile();
})();
