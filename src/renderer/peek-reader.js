const $ = id => document.getElementById(id);
const bridge = window.peek;
const main = $('reader-main');
const footer = $('pace-controls');
const more = $('more');
const viewport = $('pace-reader');
const finder = $('finder');
const finderSearch = $('finder-search');
const finderResults = $('finder-results');
const openScript = $('open-script');
const cancelFind = $('cancel-find');
const legend = $('legend');
const menu = $('commands');
const strip = createPaceStrip(viewport);
strip.setVisible(false);
const lines = createReaderLines($('reader'));
const errors = {
  'model-invalid': 'Local speech assets unavailable. Reinstall Peek if installed.',
  'vulkan-unavailable': 'Voice Pace needs a compatible dedicated Vulkan GPU. Check your graphics driver and available GPU memory.',
  'runtime-unavailable': 'Could not load the bundled speech runtime. Reinstall Peek.',
  'device-unavailable': 'Microphone unavailable. Check Settings.',
  'permission-denied': 'Windows denied microphone access',
  overloaded: 'Speech worker fell behind. Try again.',
  'worker-exited': 'Speech worker stopped. Reopen Peek.',
};
const titleList = createScriptTitleList(finderSearch, finderResults, $('finder-empty'), {
  emptyText: 'No scripts yet. Add one in the Library.',
  searchStatus: $('finder-search-status'),
  select(selection) {
    finderSelection = selection;
    finderSearch.setAttribute('aria-expanded', String(Boolean(selection)));
    drawFinder();
  },
  accept: chooseScript,
});
let state;
let script;
let next;
let currentId;
let scripts = [];
let finderSelection;
let finderReturnFocus;
let busy = false;
let pinned = false;
let hasSpoken = false;
let lastWordReached = false;
let readerError = '';
let editNotice = '';
let requestedHeight;
let resizeQueued = false;
let readingWidth;
let shortcuts = [
  {id: 'mic', name: 'Start or pause', key: 'F7'},
  {id: 'readerMic', name: 'Start or pause in reader', key: 'Space'},
  {id: 'hide', name: 'Hide or restore', key: 'F8'},
  {id: 'next', name: 'Next script', key: 'F9'},
  {id: 'line-up', name: 'Previous line', key: 'ArrowUp'},
  {id: 'line-down', name: 'Next line', key: 'ArrowDown'},
  {id: 'paragraph-up', name: 'Previous paragraph', key: 'PageUp'},
  {id: 'paragraph-down', name: 'Next paragraph', key: 'PageDown'},
  {id: 'slower', name: 'Decrease WPM', key: 'Minus'},
  {id: 'faster', name: 'Increase WPM', key: 'Plus'},
  {id: 'restart', name: 'Restart', key: 'Ctrl+Home'},
  {id: 'find', name: 'Find script', key: 'Ctrl+K'},
  {id: 'find-global', name: 'Find from other apps', key: 'Ctrl+Alt+K'},
  {id: 'help', name: 'Shortcut help', key: '?'},
  {id: 'dismiss', name: 'Dismiss panel', key: 'Escape'},
  {id: 'main', name: 'Open main app', key: 'Ctrl+Shift+L'},
];

function layout() {
  const words = script?.words ?? [];
  strip.layout(words);
  lines.layout(words);
}

function queuePopupResize() {
  if (resizeQueued) return;
  resizeQueued = true;
  queueMicrotask(() => {
    resizeQueued = false;
    const panelOpen = !finder.hidden || !legend.hidden || !menu.hidden;
    const frame = getComputedStyle(document.body);
    const height = Math.ceil(main.getBoundingClientRect().top + main.scrollHeight +
      parseFloat(frame.bottom) + parseFloat(frame.borderBottomWidth));
    const scale = window.devicePixelRatio;
    if (requestedHeight?.height === height && requestedHeight.panelOpen === panelOpen && requestedHeight.scale === scale) return;
    requestedHeight = {height, panelOpen, scale};
    void bridge.request('resize', {height, panelOpen});
  });
}

function update(data) {
  if (data.settings) {
    const {textSize, motion, opacity, transparency, pinHelp} = data.settings;
    const textSizeChanged = document.body.dataset.size !== textSize;
    document.body.dataset.size = textSize;
    document.body.style.setProperty('--reader-opacity', opacity + '%');
    document.body.toggleAttribute('data-opaque', transparency === 'reduce');
    document.body.toggleAttribute('data-reduce-motion', motion === 'reduce');
    strip.setReducedMotion(motion === 'reduce');
    if (pinned !== pinHelp) {
      pinned = pinHelp;
      $('pin').setAttribute('aria-pressed', String(pinned));
      if (finder.hidden) legend.hidden = !pinned;
    }
    if (textSizeChanged && !('reading' in data)) layout();
    queuePopupResize();
  }
  if (data.shortcuts) {
    shortcuts = data.shortcuts;
    showHints();
  }
  if ('next' in data) next = data.next;
  if (data.scripts) {
    scripts = data.scripts;
    currentId = data.currentId;
    if (!finder.hidden) titleList.update(scripts, currentId);
  }
  if ('reading' in data) {
    script = data.reading;
    hasSpoken = false;
    lastWordReached = false;
    editNotice = script?.restartedAfterEdit ? 'Script changed. Restarted at the beginning.' : '';
    layout();
  }
  if (data.state) {
    state = data.state;
    if (state.mic === 'on') editNotice = '';
  }
  if (data.error) readerError = data.error;
  if (data.closeCommands) {
    if (!menu.hidden) showMenu(false);
    if (finder.hidden) legend.hidden = !pinned;
  }
  if (data.finderOpen !== undefined) showFinder(data.finderOpen, data.restoreReaderFocus, data.animateFinder === true);
  if (data.focusFinder) finderSearch.focus();
  if (data.focusReader && finder.hidden) main.focus();
  if (data.visible !== undefined) {
    document.body.toggleAttribute('data-revealed', data.visible);
    strip.setVisible(data.visible);
  }
  draw();
}

function label(key) {
  return {Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓', PageUp: 'Page Up', PageDown: 'Page Down', Minus: '−', Plus: '+'}[key] ?? key ?? 'Unassigned';
}

function hint(id) {
  const entry = shortcuts.find(entry => entry.id === id);
  if (!entry?.key) return 'Unassigned';
  return label(entry.key) + (entry.unavailable ? ' (Peek focused)' : '');
}

function showHints() {
  const menuButtons = Array.from(menu.querySelectorAll('button'));
  for (const button of menuButtons) {
    const key = button.querySelector('kbd');
    key.textContent = hint(button.id);
    key.setAttribute('aria-hidden', 'true');
  }
  cancelFind.querySelector('kbd').textContent = hint('dismiss');
  for (const id of [...menuButtons.map(button => button.id), 'cancel-find', 'mic', 'slower', 'faster', 'next']) {
    const button = $(id);
    const keys = id === 'mic' ? ['mic', 'readerMic'] : [id === 'cancel-find' ? 'dismiss' : id];
    const aria = keys.map(key => shortcuts.find(entry => entry.id === key)?.key).filter(Boolean)
      .map(key => key.replace('Ctrl+', 'Control+').replace(/^Minus$/, '-').replace(/^Plus$/, '+')).join(' ');
    if (aria) button.setAttribute('aria-keyshortcuts', aria);
    else button.removeAttribute('aria-keyshortcuts');
  }
  $('legend-keys').replaceChildren(...shortcuts.map(entry => {
    const row = document.createElement('div');
    const action = document.createElement('dt');
    const binding = document.createElement('dd');
    const key = document.createElement('kbd');
    action.textContent = entry.name;
    key.textContent = hint(entry.id);
    if (entry.global && !entry.unavailable && entry.key) key.title = 'Works over other apps';
    else key.title = 'Peek focused';
    binding.append(key);
    row.append(action, binding);
    return row;
  }));
}

function drawFinder() {
  openScript.disabled = busy || !finderSelection;
  const label = finderSelection && finderSelection.id === currentId ? 'Return to script' : 'Open script';
  if (openScript.textContent !== label) openScript.textContent = label;
  if ($('finder-notice').textContent !== readerError) $('finder-notice').textContent = readerError;
}

function draw() {
  const pace = script ? state?.pace : undefined;
  if (pace) strip.show(pace);
  const mic = script ? state?.mic ?? 'off' : 'off';
  hasSpoken = mic === 'on' && (hasSpoken || Boolean(pace?.speaking));
  lastWordReached = Boolean(pace?.atEnd && (lastWordReached || pace.wordIndex > 0 || pace.speaking));
  document.body.toggleAttribute('data-speaking', mic === 'on' && Boolean(pace?.speaking && !pace.atEnd));
  const retryMic = mic === 'off' && state?.micRetry === 'available';
  const micButton = $('mic');
  const micLabel = {on: 'Pause mic', off: retryMic ? 'Retry mic' : 'Start mic', starting: 'Starting mic…', stopping: 'Stopping mic…'}[mic];
  if (micButton.textContent !== micLabel) micButton.textContent = micLabel;
  if (micButton.dataset.mic !== mic) micButton.dataset.mic = mic;
  micButton.title = micLabel + ' · ' + hint('mic') + ' / ' + hint('readerMic');
  micButton.disabled = !script || busy || state?.phase === 'completed' || (state?.phase === 'error' && !retryMic);
  micButton.setAttribute('aria-disabled', String(mic === 'starting' || mic === 'stopping'));
  const status = $('reader-status');
  const micStatus = {
    on: lastWordReached ? 'Last word · mic on' : !pace?.speaking && hasSpoken ? 'Holding · mic on' : 'Listening',
    off: lastWordReached ? 'Last word · mic off' : 'Mic off',
    starting: 'Starting mic…',
    stopping: 'Stopping mic…',
  }[mic];
  if (status.textContent !== micStatus) status.textContent = micStatus;
  status.toggleAttribute('data-listening', mic === 'on');
  const errorText = state?.micRetry === 'stop-failed'
    ? 'Could not confirm the microphone stopped. Reopen Peek.'
    : (finder.hidden && readerError) || errors[state?.error] || '';
  const notice = $('reader-notice');
  const message = errorText && editNotice ? errorText + ' ' + editNotice : errorText || editNotice;
  if (notice.textContent !== message) notice.textContent = message;
  notice.toggleAttribute('data-error', Boolean(errorText));
  const speed = (pace?.wpm ?? 150) + ' WPM';
  if ($('wpm').textContent !== speed) $('wpm').textContent = speed;
  $('slower').disabled = !script || pace?.wpm <= 80;
  $('slower').title = hint('slower');
  $('faster').disabled = !script || pace?.wpm >= 300;
  $('faster').title = hint('faster');
  const nextButton = $('next');
  nextButton.disabled = !next || busy;
  if ($('next-title').textContent !== (next?.title ?? '')) $('next-title').textContent = next?.title ?? '';
  const nextLabel = next ? 'Next script, ' + next.title : 'Next script';
  if (nextButton.getAttribute('aria-label') !== nextLabel) nextButton.setAttribute('aria-label', nextLabel);
  nextButton.title = next ? 'Next · ' + next.title + ' · ' + hint('next') : 'End of the reading list';
  $('restart').disabled = !script;
  $('line-up').disabled = lines.adjacentLine(pace?.wordIndex, -1) === undefined;
  $('line-down').disabled = lines.adjacentLine(pace?.wordIndex, 1) === undefined;
  $('paragraph-up').disabled = !pace?.paragraph;
  $('paragraph-down').disabled = !pace || pace.paragraph + 1 >= pace.paragraphCount;
  if (!finder.hidden) drawFinder();
}

async function run(action, value) {
  if (busy) return;
  const switching = ['next', 'restart', 'main', 'hide', 'choose'].includes(action);
  busy = switching;
  readerError = '';
  if (switching) draw();
  try {
    const result = await bridge.request(action, value);
    if (result?.error) throw Error(result.error);
    if (result) update(result);
  } catch (error) {
    readerError = error.message || 'Could not complete that reader action.';
  } finally {
    busy = false;
    draw();
    if (switching && (document.activeElement === document.body || document.activeElement.disabled)) {
      (finder.hidden ? main : finderSearch).focus();
    }
  }
}

const commands = {
  mic: ['mic'], slower: ['pace-step', -1], faster: ['pace-step', 1], next: ['next'], restart: ['restart'],
  'paragraph-up': ['pace-paragraph', -1], 'paragraph-down': ['pace-paragraph', 1], main: ['main'], hide: ['hide'],
  'cancel-find': ['dismiss-find'],
};
for (const [id, command] of Object.entries(commands)) $(id).onclick = () => {
  if ($(id).getAttribute('aria-disabled') === 'true') return;
  if (!menu.hidden) showMenu(false);
  void run(...command);
};
for (const [id, step] of [['line-up', -1], ['line-down', 1]]) {
  $(id).onclick = () => {
    const word = lines.adjacentLine(state?.pace?.wordIndex, step);
    if (!menu.hidden) showMenu(false);
    if (word !== undefined) void run('pace-line', word);
  };
}

function showMenu(open, focus = true, animate = false) {
  menu.toggleAttribute('data-entering', open && animate);
  menu.hidden = !open;
  more.setAttribute('aria-expanded', String(open));
  if (finder.hidden) {
    legend.removeAttribute('data-entering');
    legend.hidden = open || !pinned;
  }
  if (focus) (open ? $('find') : more).focus();
  queuePopupResize();
}

function showLegend(open, animate = false) {
  if (!menu.hidden) showMenu(false, false);
  if (!open && pinned) void run('pin', false);
  legend.hidden = !open;
  legend.toggleAttribute('data-entering', open && animate);
  (open ? $('pin') : more).focus();
  queuePopupResize();
}

function showFinder(open, restoreFocus, animate) {
  if (!open && finder.hidden) return;
  if (open) finderReturnFocus = menu.contains(document.activeElement) ? more : document.activeElement;
  finder.toggleAttribute('data-entering', open && animate);
  finder.hidden = !open;
  main.scrollTop = 0;
  viewport.hidden = footer.hidden = $('reader-notice').hidden = open;
  legend.removeAttribute('data-entering');
  readerError = '';
  if (open) {
    showMenu(false, false);
    legend.hidden = true;
    finderSearch.value = '';
    titleList.update(scripts, currentId, currentId);
    finderSearch.focus({preventScroll: true});
    finderResults.querySelector('[aria-selected="true"]')?.scrollIntoView({block: 'nearest'});
  } else {
    legend.hidden = !pinned;
    if (restoreFocus) {
      const target = finderReturnFocus;
      (target && (footer.contains(target) || target === main) && !target.disabled ? target : main).focus();
    }
    finderReturnFocus = undefined;
  }
  queuePopupResize();
}

function chooseScript(id) {
  if (id && !finder.hidden) void run('choose', {id});
}

openScript.onclick = () => chooseScript(finderSelection?.id);
$('find').onclick = event => { void run('find', {animate: event.detail > 0}); };
more.onclick = event => showMenu(menu.hidden, true, event.detail > 0);
$('help').onclick = event => showLegend(!menu.hidden || legend.hidden, event.detail > 0);
$('close-legend').onclick = () => showLegend(false);
$('pin').onclick = () => { void run('pin', !pinned); };

function dismiss() {
  if (!finder.hidden) cancelFind.click();
  else if (!menu.hidden) showMenu(false);
  else if (!legend.hidden) showLegend(false);
}

function eventKey(event) {
  const symbols = {' ': 'Space', '-': 'Minus', '−': 'Minus', '+': 'Plus'};
  const key = symbols[event.key] ?? (event.key.length === 1 && /^[a-z]$/i.test(event.key) ? event.key.toUpperCase() : event.key);
  return (event.ctrlKey ? 'Ctrl+' : '') + (event.altKey ? 'Alt+' : '') +
    (event.shiftKey && key !== '?' && key !== 'Plus' ? 'Shift+' : '') + key;
}

document.addEventListener('keydown', event => {
  if (event.isComposing || event.defaultPrevented || event.metaKey || event.getModifierState('AltGraph')) return;
  if (!finder.hidden && event.key === 'Tab') {
    event.preventDefault();
    const controls = [finderSearch, cancelFind, openScript].filter(control => !control.disabled);
    const index = controls.indexOf(document.activeElement);
    const step = event.shiftKey ? -1 : 1;
    const nextIndex = index < 0 && event.shiftKey ? controls.length - 1 : (index + step + controls.length) % controls.length;
    controls[nextIndex].focus();
    return;
  }
  const binding = shortcuts.find(entry => entry.key === eventKey(event) && (!entry.global || entry.unavailable));
  if (!binding) return;
  const id = binding.id;
  if (id === 'dismiss') {
    if (finder.hidden && legend.hidden && menu.hidden) return;
    event.preventDefault();
    if (!event.repeat) dismiss();
    return;
  }
  if (event.target.closest('#legend-keys') && ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(event.key)) return;
  if (!finder.hidden || event.target.closest('input, textarea, select, [contenteditable]') ||
      (event.key === ' ' && event.target.closest('button'))) return;
  const button = $(id === 'readerMic' ? 'mic' : id === 'find-global' ? 'find' : id);
  if (!button) return;
  event.preventDefault();
  if (!event.repeat) button.click();
});

document.addEventListener('pointerdown', event => {
  if (!menu.hidden && !menu.contains(event.target) && !more.contains(event.target)) showMenu(false, false);
});

bridge.onUpdate(update);
new ResizeObserver(([{contentRect}]) => {
  if (readingWidth !== contentRect.width) {
    readingWidth = contentRect.width;
    if (script) {
      lines.layout(script.words);
      draw();
    }
  }
  queuePopupResize();
}).observe(main);
showHints();
void bridge.request('reader').then(update);
void document.fonts.ready.then(() => {
  if (script) {
    layout();
    draw();
  }
});
main.focus();
