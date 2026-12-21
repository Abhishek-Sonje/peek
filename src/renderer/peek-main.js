const $ = id => document.getElementById(id);
const bridge = window.peek;
const search = $('search');
const editor = $('editor');
const editorStatus = $('editor-status');
const libraryStatus = $('library-status');
const importFailures = $('import-failures');
const settingsStatus = $('settings-status');
const confirmRemove = $('confirm-remove');
const fields = ['deviceId', 'defaultWpm', 'textSize', 'placement', 'motion', 'opacity', 'transparency'];
let scripts = [];
let selected;
let currentId;
let editingId;
let settings;
let modelDownload;
let libraryLoaded = false;
let setupComplete = false;
let busy = false;
let settingsBusy = false;
let settingRequests = 0;
let findingDevices = false;
let bindingBusy = false;
const bindingRows = new Map();

const titles = createScriptTitleList(search, $('titles'), $('empty'), {
  emptyText: 'Paste a script or import text files to start your reading list.',
  searchStatus: $('search-status'),
  select(script) {
    selected = script;
    updateControls();
  },
  accept: id => run('present', {id}),
  reorder: move,
});

function showSetupStep(id, number, complete, current) {
  const step = $(id);
  step.toggleAttribute('data-complete', complete);
  if (current) step.setAttribute('aria-current', 'step');
  else step.removeAttribute('aria-current');
  step.querySelector('.setup-step-number').textContent = complete ? '✓' : number;
}

function placeControl(control, destination, first = false) {
  if (control.parentElement === destination) return;
  if (first) destination.prepend(control);
  else destination.append(control);
}

function updateSetup(hasSelection) {
  const modelReady = !modelDownload || modelDownload.phase === 'ready';
  const show = libraryLoaded && (!setupComplete || !modelReady);
  const emptyLibrary = libraryLoaded && !show && !scripts.length && editor.hidden;
  $('setup-guide').hidden = !show;
  $('library-empty').hidden = !emptyLibrary;
  $('script-index').hidden = !editor.hidden || !libraryLoaded || !scripts.length;
  const addSlot = show ? 'setup-add-slot' : emptyLibrary ? 'empty-add-slot' : 'library-add-slot';
  placeControl($('script-actions'), $(addSlot));
  $('script-actions').hidden = !show && !editor.hidden;
  placeControl($('present'), $(show ? 'setup-present-slot' : 'library-actions'), !show);
  if (show) $('present').setAttribute('aria-describedby', 'setup-present-note');
  else $('present').removeAttribute('aria-describedby');
  $('paste').classList.toggle('primary', (show || emptyLibrary) && !scripts.length);
  $('download-model').classList.toggle('primary', Boolean(scripts.length));
  if (!show) return;

  showSetupStep('setup-script', '1', Boolean(scripts.length), !scripts.length);
  showSetupStep('model-setup', '2', modelReady, Boolean(scripts.length) && !modelReady);
  showSetupStep('setup-present', '3', false, Boolean(scripts.length) && modelReady);
  $('setup-script-status').textContent = scripts.length
    ? scripts.length + (scripts.length === 1 ? ' script saved.' : ' scripts saved.')
    : 'Paste your text or import a .txt file.';
  if (!modelDownload) $('model-status').textContent = 'Using the local development model.';
  $('model-requirements').hidden = !modelDownload || modelReady;
  const waitForModel = {
    checking: 'Wait while Peek checks for a saved model.',
    downloading: 'Available when the model download finishes.',
    missing: 'Download Parakeet to enable Present.',
    error: 'Retry the model download to enable Present.',
  };
  $('setup-present-note').textContent = !scripts.length ? 'Add a script to continue.'
    : !modelReady ? waitForModel[modelDownload.phase]
    : !hasSelection ? 'Select a script from the Library.'
    : 'Opens the reader near your camera with the mic off.';
}

function updateControls() {
  const index = scripts.findIndex(script => script.id === selected?.id);
  const noResults = Boolean(scripts.length) && index < 0;
  $('no-results').hidden = !noResults;
  $('library-toolbar').hidden = noResults;
  search.setAttribute('aria-expanded', String(index >= 0));
  for (const key of ['edit', 'remove']) $(key).disabled = busy || index < 0;
  $('present').disabled = busy || index < 0 || Boolean(modelDownload && modelDownload.phase !== 'ready');
  $('present').textContent = currentId && selected?.id === currentId ? 'Present from start' : 'Present';
  $('move-up').disabled = busy || index <= 0;
  $('move-down').disabled = busy || index < 0 || index >= scripts.length - 1;
  $('paste').disabled = $('import').disabled = busy || !editor.hidden;
  $('return-reader').hidden = !currentId;
  $('return-note').hidden = !currentId;
  $('return-reader').disabled = busy;
  editor.querySelector('[type=submit]').disabled = busy;
  $('cancel-edit').disabled = busy;
  $('title').readOnly = $('source').readOnly = busy;
  updateSetup(index >= 0);
}

function update(data, preferred) {
  if ('setupComplete' in data) setupComplete = data.setupComplete;
  if (data.modelDownload) updateModelDownload(data.modelDownload);
  if (data.scripts) {
    libraryLoaded = true;
    scripts = data.scripts;
    currentId = data.currentId;
    titles.update(scripts, currentId, preferred);
  }
  if ('currentWpm' in data) {
    $('current-speed').textContent = data.currentWpm === undefined
      ? 'No active reader session.' : 'Current reader speed is ' + data.currentWpm + ' WPM.';
  }
  if (data.shortcuts) updateShortcuts(data.shortcuts);
  if (data.settings) {
    settings = data.settings;
    document.body.toggleAttribute('data-reduce-motion', settings.motion === 'reduce');
    for (const key of fields) {
      const field = $(key);
      if (key === 'deviceId' && !Array.from(field.options).some(option => option.value === settings.deviceId)) {
        const missing = new Option('Saved microphone (unavailable)', settings.deviceId);
        missing.disabled = true;
        field.add(missing);
      }
      if (document.activeElement !== field || !settingsBusy) field.value = settings[key];
    }
    updateOpacityLabel();
  }
  updateControls();
}

function updateModelDownload(download) {
  modelDownload = download;
  const {phase, received, total, message} = download;
  const downloading = phase === 'downloading';
  const size = Math.round(total / 1_000_000);
  const downloadButton = $('download-model');
  const cancelButton = $('cancel-model-download');
  const focus = document.activeElement;
  downloadButton.hidden = phase !== 'missing' && phase !== 'error';
  downloadButton.textContent = phase === 'error' ? (received ? 'Resume download' : 'Retry download') : 'Download Parakeet (' + size + ' MB)';
  cancelButton.hidden = !downloading;
  $('model-transfer').hidden = !downloading;
  const modelStatus = $('model-status');
  const statuses = {
    checking: 'Checking for a saved model…',
    missing: 'A one-time ' + size + ' MB download. Internet required for setup.',
    downloading: message ?? (received ? 'Downloading Parakeet…' : 'Starting download…'),
    ready: 'Saved on this PC and ready to use offline.',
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
  updateControls();
  if (focus === downloadButton && downloadButton.hidden && !cancelButton.hidden) cancelButton.focus();
  if (focus === cancelButton && cancelButton.hidden) focusLibraryAction(true);
}

function updateOpacityLabel() {
  const slider = $('opacity');
  const label = slider.value + '%';
  $('opacity-value').textContent = label;
  slider.setAttribute('aria-valuetext', label);
}

function showImportResult({imported = [], failures = []}) {
  const message = [];
  if (imported.length) message.push('Imported ' + imported.length + (imported.length === 1 ? ' script.' : ' scripts.'));
  if (failures.length) message.push(failures.length === 1 ? '1 file could not be imported.' : failures.length + ' files could not be imported.');
  libraryStatus.textContent = message.join(' ');
  for (const {file, error} of failures) {
    const item = document.createElement('li');
    const filename = document.createElement('strong');
    filename.textContent = file;
    const reason = document.createElement('span');
    reason.textContent = error;
    item.append(filename, reason);
    importFailures.append(item);
  }
  importFailures.hidden = !failures.length;
}

async function run(action, detail) {
  if (busy) return;
  if (action === 'present' && modelDownload && modelDownload.phase !== 'ready') {
    libraryStatus.textContent = 'Download Parakeet before presenting.';
    if (!$('download-model').hidden) $('download-model').focus();
    return;
  }
  const setupStatus = $('setup-presentation-status');
  let status = libraryStatus;
  if (action === 'save') status = editorStatus;
  if (action === 'present' && !$('setup-guide').hidden) status = setupStatus;
  if (action === 'resume' && !$('settings').hidden) status = settingsStatus;
  setupStatus.textContent = '';
  libraryStatus.textContent = '';
  editorStatus.textContent = '';
  importFailures.hidden = true;
  importFailures.replaceChildren();
  status.textContent = '';
  busy = true;
  updateControls();
  if (action === 'present') status.textContent = 'Preparing the reader…';
  try {
    const data = await bridge.request(action, detail);
    if (!data || data.error) {
      status.textContent = data?.error ?? 'Could not complete that action.';
      return;
    }
    status.textContent = '';
    if (action === 'save' || data.imported?.length) search.value = '';
    update(data, data.id ?? data.imported?.[0]);
    if (action === 'import') showImportResult(data);
    return data;
  } catch {
    status.textContent = action === 'save' ? 'Could not save the script. Try again.'
      : action === 'import' ? 'Could not import the files. Try again.' : 'Could not complete that action. Try again.';
  } finally {
    busy = false;
    updateControls();
  }
}

function focusLibraryAction(advance = false) {
  if (!editor.hidden) {
    $('title').focus();
  } else if (!scripts.length) {
    $('paste').focus();
  } else if (advance && !$('setup-guide').hidden && !$('download-model').hidden) {
    $('download-model').focus();
  } else if (advance && !$('setup-guide').hidden && !$('present').disabled) {
    $('present').focus();
  } else {
    search.focus();
  }
}

function finishEdit(advance = false, returnToTrigger = false) {
  const trigger = $(editingId ? 'edit' : 'paste');
  editingId = undefined;
  editor.reset();
  editor.hidden = true;
  editor.removeAttribute('data-entering');
  editorStatus.textContent = '';
  updateControls();
  if (returnToTrigger && !trigger.disabled) trigger.focus();
  else focusLibraryAction(advance);
}

function openEditor(entry, animate) {
  libraryStatus.textContent = '';
  importFailures.hidden = true;
  editingId = entry?.id;
  $('editor-heading').textContent = entry ? 'Edit script' : 'Paste a script';
  $('title').value = entry?.title ?? '';
  $('source').value = entry?.source ?? '';
  editor.toggleAttribute('data-entering', animate);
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

async function refreshDevices() {
  if (findingDevices) return;
  findingDevices = true;
  const field = $('deviceId');
  const status = $('device-status');
  const refresh = $('refresh-devices');
  refresh.setAttribute('aria-disabled', 'true');
  field.disabled = true;
  status.textContent = 'Finding microphones…';
  try {
    const data = await bridge.request('devices');
    if (data.error) throw Error(data.error);
    field.replaceChildren(new Option('Windows default', 'default'));
    for (const device of data.devices) if (device.id !== 'default') field.add(new Option(device.name, device.id));
    if (settings) {
      update({settings});
      field.value = settings.deviceId;
    }
    status.textContent = field.selectedOptions[0]?.disabled
      ? 'Reconnect your saved microphone and refresh, or choose Windows default.'
      : data.devices.length ? '' : 'Windows reported no microphones. Connect one and refresh.';
  } catch {
    status.textContent = 'Could not list microphones. Check Windows audio settings and refresh.';
  } finally {
    findingDevices = false;
    field.disabled = false;
    refresh.removeAttribute('aria-disabled');
  }
}

function showSettings(event) {
  if (busy || confirmRemove.open) return;
  const settingsView = $('settings');
  settingsView.toggleAttribute('data-entering', settingsView.hidden && event.detail > 0);
  editor.removeAttribute('data-entering');
  $('library').hidden = true;
  settingsView.hidden = false;
  $('settings-tab').setAttribute('aria-current', 'page');
  $('library-tab').removeAttribute('aria-current');
  $('settings-heading').focus();
  void refreshDevices();
}

$('library-tab').onclick = event => {
  const libraryView = $('library');
  libraryView.toggleAttribute('data-entering', libraryView.hidden && event.detail > 0);
  libraryView.hidden = false;
  $('settings').hidden = true;
  $('library-tab').setAttribute('aria-current', 'page');
  $('settings-tab').removeAttribute('aria-current');
  focusLibraryAction();
};
$('settings-tab').onclick = showSettings;
$('refresh-devices').onclick = refreshDevices;
search.addEventListener('input', () => {
  if (!busy && importFailures.hidden) libraryStatus.textContent = '';
});
$('clear-search').onclick = () => {
  search.value = '';
  search.dispatchEvent(new Event('input'));
  search.focus();
};
$('return-reader').onclick = () => { void run('resume'); };
$('download-model').onclick = () => { void run('download-model'); };
$('cancel-model-download').onclick = () => { void run('cancel-model-download'); };
$('present').onclick = () => { if (selected) void run('present', {id: selected.id}); };
$('paste').onclick = event => openEditor(undefined, event.detail > 0);
$('edit').onclick = async event => {
  const data = selected && await run('entry', {id: selected.id});
  if (data?.entry) openEditor(data.entry, event.detail > 0);
};
$('import').onclick = async () => {
  const data = await run('import');
  focusLibraryAction(Boolean(data?.imported?.length));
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
  if (confirmRemove.returnValue !== 'remove' || !selected) {
    if (!$('remove').disabled) $('remove').focus();
    return;
  }
  await run('remove', {id: selected.id});
  focusLibraryAction();
});
$('cancel-edit').onclick = () => finishEdit(false, true);
editor.addEventListener('submit', async event => {
  event.preventDefault();
  if (await run('save', {id: editingId, title: $('title').value, source: $('source').value})) {
    finishEdit(!editingId);
    libraryStatus.textContent = 'Script saved.';
  } else if (document.activeElement === document.body) {
    $('source').focus();
  }
});
editor.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !busy && !event.isComposing) finishEdit(false, true);
});
$('opacity').addEventListener('input', updateOpacityLabel);

for (const key of fields) {
  $(key).addEventListener('change', async event => {
    const field = event.currentTarget;
    if (!settings) return;
    if (key === 'defaultWpm') $('wpm-error').textContent = '';
    if (!field.validity.valid) {
      field.value = settings[key];
      $('wpm-error').textContent = 'Enter a whole number from 80 to 300 WPM.';
      return;
    }
    settingRequests++;
    settingsBusy = true;
    try {
      const value = field.type === 'number' || field.type === 'range' ? field.valueAsNumber : field.value;
      const data = await bridge.request('settings', {[key]: value});
      if (data.error) throw Error(data.error);
      update(data);
      if (key === 'deviceId') {
        field.value = settings.deviceId;
        for (const option of [...field.options]) {
          if (option.disabled && !option.selected) option.remove();
        }
        $('device-status').textContent = 'Microphone selection saved.';
      } else settingsStatus.textContent = 'Setting saved.';
    } catch {
      if (settings) field.value = settings[key];
      if (key === 'opacity') updateOpacityLabel();
      (key === 'deviceId' ? $('device-status') : settingsStatus).textContent = 'Could not save the setting. Try again.';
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
      scope.id = input.id + '-scope';
      const description = document.createElement('div');
      description.append(label, scope);
      input.setAttribute('aria-describedby', scope.id + ' binding-guide');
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
      form.append(description, input, actions, error);
      form.onsubmit = event => {
        event.preventDefault();
        void saveBinding('shortcut', binding.id, normalizeBinding(input.value));
      };
      $('shortcuts').append(form);
      row = {input, scope, error};
      bindingRows.set(binding.id, row);
    }
    if (!bindingBusy || document.activeElement !== row.input) row.input.value = binding.key ?? '';
    let scope = binding.global ? 'Works over other apps' : 'Works while the reader has focus';
    if (binding.unavailable) {
      scope = binding.id === 'hide' ? 'Windows could not register this key. Opens the Library from the focused reader.'
        : 'Windows could not register this key. Works while the reader has focus.';
    }
    row.scope.textContent = binding.key ? scope : 'Unassigned';
    row.scope.toggleAttribute('data-unavailable', binding.unavailable);
  }
}

async function saveBinding(action, id, key) {
  if (bindingBusy) return;
  bindingBusy = true;
  const status = $('shortcut-status');
  status.textContent = '';
  const row = bindingRows.get(id);
  for (const {input, scope, error} of bindingRows.values()) {
    input.removeAttribute('aria-invalid');
    input.setAttribute('aria-describedby', scope.id + ' binding-guide');
    error.textContent = '';
  }
  try {
    const data = await bridge.request(action, {id, key});
    if (!data || data.error) {
      if (row) {
        row.input.setAttribute('aria-invalid', 'true');
        row.input.setAttribute('aria-describedby', row.scope.id + ' binding-guide ' + row.error.id);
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
void run('library').then(data => {
  if (data && document.activeElement === document.body) focusLibraryAction();
});
