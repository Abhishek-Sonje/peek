function createScriptLibraryPanel(request, showLibrary, showReader, reportReaderError) {
  const panel = document.querySelector('#script-library');
  const openButton = document.querySelector('#scripts');
  const nextButton = document.querySelector('#next-script');
  const backButton = panel.querySelector('#library-back');
  const index = panel.querySelector('#library-index');
  const search = panel.querySelector('#library-search');
  const empty = panel.querySelector('#library-empty');
  const results = panel.querySelector('#library-results');
  const status = panel.querySelector('#library-status');
  const paste = panel.querySelector('#library-paste');
  const importButton = panel.querySelector('#library-import');
  const read = panel.querySelector('#library-read');
  const edit = panel.querySelector('#library-edit');
  const up = panel.querySelector('#library-up');
  const down = panel.querySelector('#library-down');
  const restart = panel.querySelector('#library-restart');
  const editor = panel.querySelector('#library-editor');
  const title = editor.querySelector('#library-title');
  const text = editor.querySelector('#library-text');
  const save = editor.querySelector('button[type=submit]');
  const cancel = editor.querySelector('#library-cancel-edit');

  let scripts = [];
  let filtered = [];
  let currentId;
  let chosen;
  let next;
  let editingId;
  let busy = false;
  let micChanging = false;

  function updateControls() {
    const position = scripts.findIndex(script => script.id === chosen);
    openButton.hidden = nextButton.hidden = !panel.hidden;
    openButton.setAttribute('aria-expanded', String(!panel.hidden));
    openButton.disabled = busy || micChanging;
    nextButton.disabled = busy || micChanging || !next;
    nextButton.textContent = next ? 'Next · ' + next.title : 'Next';
    nextButton.title = next ? 'Next · ' + next.title + ' (F9)' : 'End of the reading list';
    backButton.hidden = !currentId;
    backButton.disabled = busy;
    for (const button of [paste, importButton, save, cancel]) button.disabled = busy;
    read.disabled = edit.disabled = busy || position < 0;
    up.disabled = busy || position <= 0;
    down.disabled = busy || position < 0 || position === scripts.length - 1;
    restart.disabled = busy || !currentId;
    search.readOnly = title.readOnly = text.readOnly = busy;
  }

  function select(id, scroll = false) {
    chosen = id;
    for (const option of results.children) {
      option.setAttribute('aria-selected', String(option.dataset.scriptId === chosen));
    }
    const option = chosen && document.getElementById('script-option-' + chosen);
    if (option) {
      search.setAttribute('aria-activedescendant', option.id);
      if (scroll) option.scrollIntoView({block: 'nearest'});
    } else search.removeAttribute('aria-activedescendant');
    updateControls();
  }

  function draw() {
    const query = search.value.trim().toLocaleLowerCase();
    filtered = scripts.filter(script => script.title.toLocaleLowerCase().includes(query));
    const options = filtered.map(script => {
      const option = document.createElement('li');
      option.id = 'script-option-' + script.id;
      option.dataset.scriptId = script.id;
      option.setAttribute('role', 'option');
      const number = document.createElement('span');
      number.className = 'library-position';
      number.textContent = String(scripts.indexOf(script) + 1);
      number.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'library-row-title';
      name.textContent = script.title;
      name.title = script.title;
      option.append(number, name);
      if (script.id === currentId) {
        const current = document.createElement('span');
        current.className = 'library-current';
        current.textContent = 'Current';
        option.append(current);
      }
      return option;
    });
    results.replaceChildren(...options);
    empty.hidden = filtered.length > 0;
    empty.textContent = query ? 'No titles match your search.' : 'Paste a script or import text files to start your reading list.';
    select(filtered.some(script => script.id === chosen) ? chosen : filtered[0]?.id);
  }

  function update(result) {
    scripts = result.scripts;
    currentId = result.currentId;
    next = result.next;
    draw();
  }

  function showIndex() {
    editor.hidden = true;
    index.hidden = false;
    title.value = text.value = '';
    editingId = undefined;
    search.focus();
  }

  function showEditor(entry) {
    editingId = entry?.id;
    title.value = entry?.title ?? '';
    text.value = entry?.source ?? '';
    status.replaceChildren();
    index.hidden = true;
    editor.hidden = false;
    title.focus();
  }

  async function run(action, details = {}) {
    if (busy) return;
    busy = true;
    updateControls();
    status.replaceChildren();
    let result;
    try { result = await request({action, ...details}); }
    catch { result = {error: 'Could not open the local script library.'}; }
    finally {
      busy = false;
      updateControls();
    }
    if (!result || result.error) {
      const message = result?.error ?? 'Could not complete the script action.';
      if (panel.hidden) reportReaderError(message);
      else status.textContent = message;
      return;
    }
    if (result.scripts) update(result);
    if (result.closed) {
      panel.hidden = true;
      showReader(result.reading);
      updateControls();
      openButton.focus();
    }
    return result;
  }

  async function open() {
    if (busy) return;
    const result = await run('open');
    if (!result) return;
    panel.hidden = false;
    showLibrary();
    search.value = '';
    chosen = currentId;
    showIndex();
    draw();
  }

  async function saveScript(event) {
    event.preventDefault();
    const result = await run('save', {id: editingId, title: title.value, source: text.value});
    if (!result) return;
    const wasCurrent = editingId && editingId === currentId;
    search.value = '';
    chosen = result.id;
    showIndex();
    draw();
    status.textContent = wasCurrent ? 'Saved. If the text changed, it will start at the first word.' : 'Script saved.';
  }

  async function importScripts() {
    const result = await run('import');
    if (!result || result.canceled) return;
    if (result.imported.length) {
      search.value = '';
      chosen = result.imported[0];
      draw();
      search.focus();
    }
    const summary = document.createElement('div');
    summary.textContent = 'Imported ' + result.imported.length + (result.imported.length === 1 ? ' script.' : ' scripts.');
    status.replaceChildren(summary);
    if (result.failures.length) {
      const failures = document.createElement('ul');
      for (const failure of result.failures) {
        const item = document.createElement('li');
        item.textContent = failure.file + ' · ' + failure.error;
        failures.append(item);
      }
      status.append(failures);
    }
  }

  openButton.addEventListener('click', () => { void open(); });
  nextButton.addEventListener('click', () => { void run('next'); });
  backButton.addEventListener('click', () => { void run('close'); });
  paste.addEventListener('click', () => showEditor());
  importButton.addEventListener('click', () => { void importScripts(); });
  read.addEventListener('click', () => { void run('read', {id: chosen}); });
  edit.addEventListener('click', async () => {
    const result = await run('get', {id: chosen});
    if (result?.entry) showEditor(result.entry);
  });
  restart.addEventListener('click', () => { void run('restart'); });
  up.addEventListener('click', () => { void run('move', {id: chosen, direction: -1}); });
  down.addEventListener('click', () => { void run('move', {id: chosen, direction: 1}); });
  editor.addEventListener('submit', saveScript);
  cancel.addEventListener('click', showIndex);
  search.addEventListener('input', draw);
  results.addEventListener('click', event => {
    const option = event.target.closest('[data-script-id]');
    if (!option || busy) return;
    select(option.dataset.scriptId);
    search.focus();
  });
  results.addEventListener('dblclick', event => {
    const option = event.target.closest('[data-script-id]');
    if (option) void run('read', {id: option.dataset.scriptId});
  });
  search.addEventListener('keydown', event => {
    if (event.isComposing || busy) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const row = filtered.findIndex(script => script.id === chosen);
      const target = Math.max(0, Math.min(filtered.length - 1, row + (event.key === 'ArrowUp' ? -1 : 1)));
      select(filtered[target]?.id, true);
    } else if (event.key === 'Enter' && chosen) {
      event.preventDefault();
      void run('read', {id: chosen});
    }
  });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === 'F9' && panel.hidden && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) nextButton.click();
      return;
    }
    if (panel.hidden || event.key !== 'Escape') return;
    event.preventDefault();
    if (busy) return;
    if (!editor.hidden) showIndex();
    else if (currentId) void run('close');
  });

  return {
    open,
    setMicChanging(value) {
      if (micChanging === value) return;
      micChanging = value;
      updateControls();
    },
  };
}
