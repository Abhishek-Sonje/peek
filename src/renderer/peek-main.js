const $ = id => document.getElementById(id);
const bridge = window.peek;
const search = $('search');
const editor = $('editor');
const libraryStatus = $('library-status');
const settingsStatus = $('settings-status');
const confirmRemove = $('confirm-remove');
const fields = ['deviceId', 'defaultWpm', 'textSize', 'placement', 'motion', 'transparency'];
let scripts = [];
let selected;
let currentId;
let editingId;
let settings;
let sessionSpeed;
let busy = false;
let settingsBusy = false;

const titles = createScriptTitleList(search, $('titles'), $('empty'), {
  emptyText: 'Paste a script or import text files to start your reading list.',
  select(script) {
    selected = script;
    updateControls();
  },
  accept: id => run('present', {id}),
  reorder: move,
});

function updateControls() {
  const index = scripts.findIndex(script => script.id === selected?.id);
  for (const key of ['present', 'edit', 'remove']) $(key).disabled = busy || index < 0;
  $('move-up').disabled = busy || index <= 0;
  $('move-down').disabled = busy || index < 0 || index >= scripts.length - 1;
  $('paste').disabled = $('import').disabled = busy || !editor.hidden;
  $('return-reader').hidden = !currentId;
  $('return-reader').disabled = busy;
  editor.querySelector('[type=submit]').disabled = busy;
}

function update(data, preferred) {
  if (data.scripts) {
    scripts = data.scripts;
    currentId = data.currentId;
    titles.update(scripts, currentId, preferred);
  }
  if ('currentWpm' in data) {
    sessionSpeed = data.currentWpm;
    $('current-speed').textContent = sessionSpeed === undefined ? 'No active reader session.' : 'Current reader speed · ' + sessionSpeed + ' WPM';
  }
  if (data.settings) {
    settings = data.settings;
    for (const key of fields) {
      const field = $(key);
      if (key === 'deviceId' && !Array.from(field.options).some(option => option.value === settings.deviceId)) {
        field.add(new Option('Saved microphone (unavailable)', settings.deviceId));
      }
      if (document.activeElement !== field || !settingsBusy) field.value = settings[key];
    }
  }
}

async function run(action, detail) {
  if (busy) return;
  busy = true;
  updateControls();
  libraryStatus.textContent = action === 'present' ? 'Preparing the reader…' : '';
  try {
    const data = await bridge.request(action, detail);
    if (!data || data.error) {
      libraryStatus.textContent = data?.error ?? 'Could not complete that action.';
      return;
    }
    libraryStatus.textContent = '';
    if (action === 'save' || data.imported?.length) search.value = '';
    update(data, data.id ?? data.imported?.[0]);
    if (data.failures?.length) {
      libraryStatus.textContent = data.failures.map(({file, error}) => file + ' — ' + error).join(' ');
    } else if (data.imported?.length) libraryStatus.textContent = 'Imported ' + data.imported.length + ' scripts.';
    return data;
  } catch {
    libraryStatus.textContent = 'Could not complete that action. Try again.';
  } finally {
    busy = false;
    updateControls();
  }
}

function finishEdit() {
  editor.reset();
  editor.hidden = true;
  $('script-index').hidden = false;
  updateControls();
  search.focus();
}

function openEditor(entry) {
  libraryStatus.textContent = '';
  editingId = entry?.id;
  $('editor-heading').textContent = entry ? 'Edit script' : 'Paste a script';
  $('title').value = entry?.title ?? '';
  $('source').value = entry?.source ?? '';
  $('script-index').hidden = true;
  editor.hidden = false;
  updateControls();
  $('title').focus();
}

async function move(direction) {
  if (!selected) return;
  const title = selected.title;
  const data = await run('move', {id: selected.id, direction});
  if (!data) return;
  const position = scripts.findIndex(script => script.id === selected?.id);
  libraryStatus.textContent = title + ' is ' + (position + 1) + ' of ' + scripts.length + '.';
  if (document.activeElement === document.body || document.activeElement.disabled) search.focus();
}

async function showSettings() {
  if (!editor.hidden || busy || confirmRemove.open) return;
  $('library').hidden = true;
  $('settings').hidden = false;
  $('settings-tab').setAttribute('aria-current', 'page');
  $('library-tab').removeAttribute('aria-current');
  const field = $('deviceId');
  field.focus();
  settingsStatus.textContent = 'Finding microphones…';
  try {
    const data = await bridge.request('devices');
    if (data.error) throw Error(data.error);
    field.replaceChildren(new Option('Windows default', 'default'));
    for (const device of data.devices) if (device.id !== 'default') field.add(new Option(device.name, device.id));
    if (settings) update({settings});
    settingsStatus.textContent = '';
  } catch {
    settingsStatus.textContent = 'Could not list microphones. Check your audio devices and reopen Settings.';
  }
}

$('library-tab').onclick = () => {
  $('library').hidden = false;
  $('settings').hidden = true;
  $('library-tab').setAttribute('aria-current', 'page');
  $('settings-tab').removeAttribute('aria-current');
  (editor.hidden ? search : $('title')).focus();
};
$('settings-tab').onclick = showSettings;
$('return-reader').onclick = () => { if (editor.hidden) void run('resume'); };
$('present').onclick = () => { if (selected) void run('present', {id: selected.id}); };
$('paste').onclick = () => openEditor();
$('edit').onclick = async () => {
  const data = selected && await run('entry', {id: selected.id});
  if (data?.entry) openEditor(data.entry);
};
$('import').onclick = async () => {
  await run('import');
  search.focus();
};
$('move-up').onclick = () => move(-1);
$('move-down').onclick = () => move(1);
$('remove').onclick = () => {
  if (!selected) return;
  confirmRemove.returnValue = '';
  $('confirm-description').textContent = '“' + selected.title + '” will be removed from your library.';
  confirmRemove.showModal();
};
confirmRemove.addEventListener('close', async () => {
  if (confirmRemove.returnValue !== 'remove' || !selected) return;
  await run('remove', {id: selected.id});
  search.focus();
});
$('cancel-edit').onclick = finishEdit;
editor.addEventListener('submit', async event => {
  event.preventDefault();
  if (await run('save', {id: editingId, title: $('title').value, source: $('source').value})) finishEdit();
});
editor.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !busy && !event.isComposing) finishEdit();
});
for (const key of fields) {
  $(key).addEventListener('change', async event => {
    const field = event.currentTarget;
    if (!field.validity.valid) {
      field.value = settings[key];
      settingsStatus.textContent = 'Enter a whole number from 80 to 300 WPM.';
      return;
    }
    settingsBusy = true;
    try {
      const data = await bridge.request('settings', {[key]: field.type === 'number' ? field.valueAsNumber : field.value});
      if (data.error) throw Error(data.error);
      update(data);
      settingsStatus.textContent = 'Saved.';
    } catch {
      if (settings) field.value = settings[key];
      settingsStatus.textContent = 'Could not save the setting.';
    } finally {
      settingsBusy = false;
    }
  });
}

bridge.onUpdate(data => {
  update(data);
  if (data.focusLibrary) $('library-tab').click();
});
updateControls();
void run('library');
search.focus();
