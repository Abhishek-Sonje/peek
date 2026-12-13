const $ = id => document.getElementById(id);
const bridge = window.peek;
const search = $('search');
const editor = $('editor');
const libraryStatus = $('library-status');
const settingsStatus = $('settings-status');
const confirmRemove = $('confirm-remove');
const fields = ['deviceId', 'defaultWpm', 'textSize', 'placement', 'motion', 'opacity', 'transparency'];
let scripts = [];
let selected;
let currentId;
let editingId;
let settings;
let modelDownload;
let sessionSpeed;
let busy = false;
let settingsBusy = false;
let settingRequests = 0;
let bindingBusy = false;
const bindingRows = new Map();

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
  for (const key of ['edit', 'remove']) $(key).disabled = busy || index < 0;
  $('present').disabled = busy || index < 0 || (modelDownload && modelDownload.phase !== 'ready');
  $('move-up').disabled = busy || index <= 0;
  $('move-down').disabled = busy || index < 0 || index >= scripts.length - 1;
  $('paste').disabled = $('import').disabled = busy || !editor.hidden;
  $('return-reader').hidden = !currentId;
  $('return-reader').disabled = busy;
  editor.querySelector('[type=submit]').disabled = busy;
}

function update(data, preferred) {
  if (data.modelDownload) updateModelDownload(data.modelDownload);
  if (data.scripts) {
    scripts = data.scripts;
    currentId = data.currentId;
    titles.update(scripts, currentId, preferred);
  }
  if ('currentWpm' in data) {
    sessionSpeed = data.currentWpm;
    $('current-speed').textContent = sessionSpeed === undefined ? 'No active reader session.' : 'Current reader speed · ' + sessionSpeed + ' WPM';
  }
  if (data.shortcuts) updateShortcuts(data.shortcuts);
  if (data.settings) {
    settings = data.settings;
    for (const key of fields) {
      const field = $(key);
      if (key === 'deviceId' && !Array.from(field.options).some(option => option.value === settings.deviceId)) {
        field.add(new Option('Saved microphone (unavailable)', settings.deviceId));
      }
      if (document.activeElement !== field || !settingsBusy) field.value = settings[key];
    }
    updateOpacityLabel();
  }
}

function updateModelDownload(download) {
  modelDownload = download;
  const {phase, received, total, message} = download;
  const downloading = phase === 'downloading';
  const size = Math.round(total / 1_000_000);
  const downloadButton = $('download-model');
  const cancelButton = $('cancel-model-download');
  const focus = document.activeElement;
  $('model-setup').hidden = false;
  downloadButton.hidden = phase !== 'missing' && phase !== 'error';
  downloadButton.textContent = phase === 'error' ? 'Retry download' : 'Download Parakeet (' + size + ' MB)';
  cancelButton.hidden = !downloading;
  $('model-transfer').hidden = !downloading;
  const modelStatus = $('model-status');
  const statuses = {
    checking: 'Checking for a saved model…',
    missing: 'Download once to use Voice Pace offline.',
    downloading: received ? 'Downloading Parakeet…' : 'Starting download…',
    ready: 'Model ready. Voice Pace works offline.',
    error: message,
  };
  const nextStatus = statuses[phase];
  if (modelStatus.textContent !== nextStatus) modelStatus.textContent = nextStatus;
  if (downloading) {
    const progress = $('model-progress');
    progress.max = total;
    progress.value = received;
    $('model-progress-text').textContent = Math.floor(100 * received / total) + '% · '
      + Math.floor(received / 1_000_000) + ' of ' + size + ' MB';
  }
  if (focus === downloadButton && downloadButton.hidden) cancelButton.focus();
  if (focus === cancelButton && cancelButton.hidden) (downloadButton.hidden ? search : downloadButton).focus();
  updateControls();
}

function updateOpacityLabel() {
  const slider = $('opacity');
  const label = slider.value + '%';
  $('opacity-value').textContent = label;
  slider.setAttribute('aria-valuetext', label);
}

async function run(action, detail) {
  if (busy) return;
  if (action === 'present' && modelDownload && modelDownload.phase !== 'ready') {
    libraryStatus.textContent = 'Download Parakeet before presenting.';
    if (!$('download-model').hidden) $('download-model').focus();
    return;
  }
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
    } else if (data.imported?.length) {
      libraryStatus.textContent = 'Imported ' + data.imported.length + (data.imported.length === 1 ? ' script.' : ' scripts.');
    }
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
  if (busy || confirmRemove.open) return;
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
$('return-reader').onclick = () => { void run('resume'); };
$('download-model').onclick = () => { void run('download-model'); };
$('cancel-model-download').onclick = () => { void run('cancel-model-download'); };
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
$('opacity').addEventListener('input', updateOpacityLabel);

for (const key of fields) {
  $(key).addEventListener('change', async event => {
    const field = event.currentTarget;
    if (!field.validity.valid) {
      field.value = settings[key];
      settingsStatus.textContent = 'Enter a whole number from 80 to 300 WPM.';
      return;
    }
    settingRequests++;
    settingsBusy = true;
    try {
      const value = field.type === 'number' || field.type === 'range' ? field.valueAsNumber : field.value;
      const data = await bridge.request('settings', {[key]: value});
      if (data.error) throw Error(data.error);
      update(data);
      settingsStatus.textContent = 'Saved.';
    } catch {
      if (settings) field.value = settings[key];
      if (key === 'opacity') updateOpacityLabel();
      settingsStatus.textContent = 'Could not save the setting.';
    } finally {
      settingsBusy = --settingRequests > 0;
    }
  });
}

function normalizeBinding(value) {
  const text = value.trim();
  const alias = {
    ESC: 'Escape', ESCAPE: 'Escape', SPACE: 'Space', '-': 'Minus', MINUS: 'Minus', '+': 'Plus', PLUS: 'Plus',
    UP: 'ArrowUp', DOWN: 'ArrowDown', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight',
    ARROWUP: 'ArrowUp', ARROWDOWN: 'ArrowDown', ARROWLEFT: 'ArrowLeft', ARROWRIGHT: 'ArrowRight',
    PAGEUP: 'PageUp', PAGEDOWN: 'PageDown', HOME: 'Home', END: 'End',
    CONTROL: 'Ctrl', CTRL: 'Ctrl', ALT: 'Alt', SHIFT: 'Shift',
  };
  const key = value => {
    const upper = value.replace(/\s/g, '').toUpperCase();
    return alias[upper] ?? upper;
  };
  if (!text) return null;
  if (text === '+') return 'Plus';
  const parts = text.split('+').map(key);
  const base = parts.pop();
  const modifiers = ['Ctrl', 'Alt', 'Shift'].filter(modifier => parts.includes(modifier));
  return parts.length === modifiers.length ? [...modifiers, base].join('+') : text;
}

function updateShortcuts(shortcuts) {
  for (const binding of shortcuts) {
    let row = bindingRows.get(binding.id);
    if (!row) {
      const form = document.createElement('form');
      form.className = 'shortcut-row';
      const input = document.createElement('input');
      input.id = 'binding-' + binding.id;
      input.className = 'binding-input';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.placeholder = 'Unassigned';
      const label = document.createElement('label');
      label.htmlFor = input.id;
      label.textContent = binding.name;
      const scope = document.createElement('span');
      scope.className = 'scope';
      label.append(scope);
      const error = document.createElement('p');
      error.className = 'binding-error';
      error.id = input.id + '-error';
      error.setAttribute('role', 'status');
      const actions = document.createElement('div');
      actions.className = 'actions';
      for (const [name, action] of [['Clear', 'shortcut'], ['Reset', 'reset-shortcut']]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = name;
        button.setAttribute('aria-label', name + ' ' + binding.name.toLowerCase() + ' shortcut');
        button.onclick = () => saveBinding(action, binding.id, null);
        actions.append(button);
      }
      form.append(label, input, actions, error);
      form.onsubmit = event => {
        event.preventDefault();
        void saveBinding('shortcut', binding.id, normalizeBinding(input.value));
      };
      $('shortcuts').append(form);
      row = {input, scope, error};
      bindingRows.set(binding.id, row);
    }
    if (!bindingBusy || document.activeElement !== row.input) row.input.value = binding.key ?? '';
    row.scope.textContent = binding.global
      ? (binding.unavailable ? 'Windows conflict or service unavailable · Peek focused fallback' : 'Works over other apps')
      : 'Peek focused';
    row.scope.toggleAttribute('data-unavailable', binding.unavailable);
  }
}

async function saveBinding(action, id, key) {
  if (bindingBusy) return;
  bindingBusy = true;
  const status = $('shortcut-status');
  status.textContent = '';
  const row = bindingRows.get(id);
  for (const {input, error} of bindingRows.values()) {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
    error.textContent = '';
  }
  try {
    const data = await bridge.request(action, {id, key});
    if (!data || data.error) {
      if (row) {
        row.input.setAttribute('aria-invalid', 'true');
        row.input.setAttribute('aria-describedby', 'binding-guide ' + row.error.id);
      }
      (row?.error ?? status).textContent = data?.error ?? 'Could not change the shortcut.';
      return;
    }
    bindingBusy = false;
    updateShortcuts(data.shortcuts);
    status.textContent = action === 'reset-shortcuts' ? 'Default shortcuts restored.' : 'Shortcut saved.';
  } catch {
    status.textContent = 'Could not change the shortcut.';
  } finally {
    bindingBusy = false;
  }
}

$('reset-shortcuts').onclick = () => { void saveBinding('reset-shortcuts'); };

bridge.onUpdate(data => {
  update(data);
  if (data.focusLibrary) $('library-tab').click();
});
updateControls();
void run('library');
search.focus();
