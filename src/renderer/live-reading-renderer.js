const bridge = window.peekLiveReading;
const pasteForm = document.querySelector('form');
const scriptInput = document.querySelector('#script');
const loadButton = pasteForm.querySelector('button');
const cancelEditButton = document.querySelector('#cancel-edit');
const editScriptButton = document.querySelector('#edit-script');
const restartScriptButton = document.querySelector('#restart-script');
const readingPanel = document.querySelector('#reading');
const toggleButton = document.querySelector('#toggle');
const cueMode = document.querySelector('#cue-mode');
const paceControls = document.querySelector('#pace-controls');
const paceInput = document.querySelector('#reading-pace');
const previousLine = document.querySelector('#previous-line');
const nextLine = document.querySelector('#next-line');
const previousParagraph = document.querySelector('#previous-paragraph');
const nextParagraph = document.querySelector('#next-paragraph');
const slower = document.querySelector('#slower');
const faster = document.querySelector('#faster');
const microphoneStatus = document.querySelector('#microphone-status');
const micControl = document.querySelector('#mic-control');
const micKey = document.querySelector('#mic-key');
const closeButton = document.querySelector('#close');
const statusText = document.querySelector('#status');
const readerElement = document.querySelector('#reader');
const paceElement = document.querySelector('#pace-reader');
const phraseElement = document.querySelector('#phrase-guide');
const reader = createReaderLines(readerElement);
const phraseGuide = createPhraseGuide(phraseElement);
const voicePaceWindow = new URLSearchParams(location.search).has('voicePace');
const paceStrip = voicePaceWindow ? createPaceStrip(paceElement) : undefined;
if (voicePaceWindow) {
  document.body.classList.add('voice-pace');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let revealFrame;
  bridge.onWindowVisibility(visible => {
    cancelAnimationFrame(revealFrame);
    if (!visible || reducedMotion.matches) {
      document.body.toggleAttribute('data-revealed', visible);
      return;
    }
    // Commit a transparent frame before revealing the newly shown HWND.
    revealFrame = requestAnimationFrame(() => {
      revealFrame = requestAnimationFrame(() => document.body.setAttribute('data-revealed', ''));
    });
  });
  for (const item of document.querySelectorAll('.pace-only')) item.hidden = false;
  closeButton.textContent = '×';
  closeButton.title = 'Close Peek';
  closeButton.setAttribute('aria-label', 'Close Peek');
  micControl.append(toggleButton);
  document.querySelector('#window-controls').prepend(cueMode);
  const visibilityButton = document.querySelector('#visibility-toggle');
  const label = visibilityButton.querySelector('span');
  visibilityButton.title = 'Hide or show Peek (F8)';
  visibilityButton.setAttribute('aria-label', 'Hide Peek (F8)');
  visibilityButton.addEventListener('click', () => { void bridge.toggleVisibility().catch(() => {}); });
  bridge.onVisibilityShortcut(status => {
    const available = status === 'available';
    visibilityButton.disabled = !available;
    visibilityButton.toggleAttribute('data-available', available);
    label.textContent = available ? 'Hide' : 'unavailable';
    visibilityButton.title = available ? 'Hide or show Peek (F8)' : 'F8 is unavailable';
    visibilityButton.setAttribute('aria-label', available ? 'Hide Peek (F8)' : 'F8 is unavailable');
    if (available) visibilityButton.setAttribute('aria-keyshortcuts', 'F8');
    else visibilityButton.removeAttribute('aria-keyshortcuts');
  });
}
scriptInput.focus();
const errors = {
  'model-invalid': 'Could not load the local model. Check the Windows setup and reopen Peek.',
  'device-unavailable': 'Could not open the microphone. Check the input device and try again.',
  'permission-denied': 'Windows denied microphone access. Check permission and try again.',
  overloaded: 'The speech worker fell behind. Try starting again.',
  'worker-exited': 'The speech worker stopped. Close and reopen Peek.',
};
const phases = {
  ready: 'Ready. Start when you want Peek to listen.',
  following: 'Listening',
  holding: 'Listening · waiting for matching words',
  paused: 'Paused · microphone off',
  completed: 'Finished · microphone off',
};
let state = {phase: 'idle', wordIndex: 0};
let changing = false;
let scriptAction = false;
let loadedSource;
let closing = false;
let renderedWord;
let renderedCue;
let hasPhraseGuide = false;

function isListening() {
  return state.phase === 'following' || state.phase === 'holding';
}

function render() {
  if (readingPanel.hidden || closing) return;
  const pace = state.pace;
  if (voicePaceWindow) {
    readerElement.hidden = Boolean(pace);
    paceElement.hidden = !pace;
    paceControls.dataset.mode = pace ? 'pace' : 'current';
    paceStrip.show(pace);
  }
  const word = state.displayWordIndex ?? state.wordIndex;
  if (!pace && (renderedWord !== word || renderedCue !== state.cueWordIndex)) {
    renderedWord = word;
    renderedCue = state.cueWordIndex;
    reader.show(renderedWord, renderedCue);
  }
  if (hasPhraseGuide) phraseGuide.show(state.wordIndex, state.positionConfirmed, state.holdPhrase);
  const micChanging = state.mic === 'starting' || state.mic === 'stopping';
  const action = isListening() ? 'Pause' : state.phase === 'paused' ? 'Resume' : 'Start';
  if (toggleButton.textContent !== action) toggleButton.textContent = action;
  const micTransition = changing || micChanging || scriptAction;
  toggleButton.disabled = (!voicePaceWindow && micTransition) || state.phase === 'completed' ||
    state.error === 'model-invalid' || state.error === 'worker-exited';
  paceControls.hidden = !voicePaceWindow;
  if (voicePaceWindow) {
    const micBusy = micTransition || isListening();
    editScriptButton.disabled = micTransition;
    restartScriptButton.disabled = micTransition;
    toggleButton.setAttribute('aria-disabled', String(micTransition || toggleButton.disabled));
    cueMode.disabled = micBusy;
    document.body.toggleAttribute('data-mic-busy', micBusy);
    const mic = state.mic ?? 'off';
    const micLabel = {on: 'Mic on', off: 'Mic off', starting: 'Opening mic…', stopping: 'Closing mic…'}[mic];
    const shortcutLabel = state.micShortcut === 'available' ? 'F7 toggles the microphone'
      : state.micShortcut === 'unavailable' ? 'F7 unavailable' : 'Checking F7…';
    if (microphoneStatus.textContent !== micLabel) microphoneStatus.textContent = micLabel;
    micControl.dataset.mic = mic;
    micKey.dataset.availability = state.micShortcut ?? 'pending';
    micControl.title = shortcutLabel;
    toggleButton.title = shortcutLabel;
    if (state.micShortcut === 'available') toggleButton.setAttribute('aria-keyshortcuts', 'F7');
    else toggleButton.removeAttribute('aria-keyshortcuts');
    toggleButton.setAttribute('aria-label', isListening() ? 'Pause and turn microphone off'
      : (state.phase === 'paused' ? 'Resume and turn microphone on' : 'Start and turn microphone on'));
  }
  if (pace) {
    previousLine.disabled = reader.adjacentLine(pace.wordIndex, -1) === undefined;
    nextLine.disabled = reader.adjacentLine(pace.wordIndex, 1) === undefined;
    previousParagraph.disabled = pace.paragraph === 0;
    nextParagraph.disabled = pace.paragraph + 1 >= pace.paragraphCount;
    slower.disabled = pace.wpm <= Number(paceInput.min);
    faster.disabled = pace.wpm >= Number(paceInput.max);
    if (document.activeElement !== paceInput) paceInput.value = String(pace.wpm);
  }
  if (!changing) {
    let status = phases[state.phase] ?? '';
    if (pace && isListening()) {
      status = pace.atEnd ? 'End of script'
        : pace.speaking ? 'Following your pace' : 'Waiting for speech · highlight held';
    }
    if (voicePaceWindow && state.micShortcut === 'unavailable') status = 'F7 unavailable. Use the mic button.';
    setStatus(errors[state.error] ?? status, Boolean(state.error) || (voicePaceWindow && state.micShortcut === 'unavailable'));
  }
}

function setStatus(message, visible = false) {
  if (statusText.textContent !== message) statusText.textContent = message;
  statusText.toggleAttribute('data-visible', visible);
}

function showScriptEditor(editing) {
  pasteForm.hidden = !editing;
  readingPanel.hidden = editing;
  if (voicePaceWindow) {
    document.body.classList.toggle('script-loaded', !editing);
    editScriptButton.hidden = restartScriptButton.hidden = cueMode.hidden = editing;
    cancelEditButton.hidden = !editing;
  }
}

bridge.onState(next => {
  state = next;
  render();
});

pasteForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (loadButton.disabled || scriptAction || closing) return;
  loadButton.disabled = true;
  cancelEditButton.disabled = true;
  scriptInput.readOnly = true;
  const replacing = loadedSource !== undefined;
  setStatus(replacing ? 'Loading script…' : 'Preparing the local speech model…', true);
  const source = scriptInput.value;
  try {
    const result = await bridge.load(source);
    if (closing) return;
    if (result.error) {
      setStatus(result.error, true);
      scriptInput.focus();
      return;
    }
    if (voicePaceWindow) loadedSource = source;
    else scriptInput.value = '';
    showScriptEditor(false);
    hasPhraseGuide = Boolean(result.phraseExperiment);
    if (voicePaceWindow && !replacing) {
      cueMode.setAttribute('aria-label', 'Reading mode');
      cueMode.replaceChildren(new Option('Voice pace', 'voice-pace', true, true), new Option('Current reader', 'current'));
    } else if (hasPhraseGuide) {
      cueMode.setAttribute('aria-label', 'Reading display');
      cueMode.replaceChildren(new Option('Phrase guide', 'phrase', true, true), new Option('Word highlight', 'current'));
    } else if (result.slidingExperiment) {
      cueMode.setAttribute('aria-label', 'Reading highlight');
      cueMode.replaceChildren(new Option('Sliding highlight', 'sliding', true, true), new Option('Current highlight', 'current'));
    }
    cueMode.hidden = !voicePaceWindow && !hasPhraseGuide && !result.cueExperiment && !result.slidingExperiment;
    renderedWord = renderedCue = undefined;
    readerElement.hidden = false;
    reader.layout(result.words);
    if (paceStrip) {
      paceElement.hidden = false;
      paceStrip.layout(result.words);
    }
    if (hasPhraseGuide) {
      // Reserve the phrase row's horizontal padding when measuring breaks.
      phraseGuide.layout(result.words, readerElement.clientWidth - 12);
      readerElement.hidden = true;
      phraseElement.hidden = false;
    }
    render();
    (toggleButton.disabled ? closeButton : toggleButton).focus();
  } catch {
    if (!closing) setStatus('Could not load the script. Try again.', true);
  } finally {
    scriptInput.readOnly = false;
    loadButton.disabled = false;
    cancelEditButton.disabled = false;
  }
});

editScriptButton.addEventListener('click', async () => {
  if (scriptAction || closing) return;
  scriptAction = true;
  render();
  let opened = false;
  try { opened = await bridge.editScript(); }
  catch { /* Keep the reader open if the editor cannot be opened. */ }
  finally { scriptAction = false; }
  if (closing) return;
  if (opened) {
    showScriptEditor(true);
    setStatus('');
    scriptInput.focus();
  } else {
    render();
    setStatus('Could not open the script editor. Try again.', true);
  }
});

cancelEditButton.addEventListener('click', async () => {
  if (scriptAction || loadButton.disabled || closing) return;
  scriptAction = true;
  let cancelled = false;
  try { cancelled = await bridge.cancelEdit(); }
  catch { /* Leave the editor open if cancelling fails. */ }
  finally { scriptAction = false; }
  if (closing) return;
  if (cancelled) {
    scriptInput.value = loadedSource;
    showScriptEditor(false);
    render();
    editScriptButton.focus();
  } else setStatus('Could not return to the reader. Try again.', true);
});

restartScriptButton.addEventListener('click', async () => {
  if (scriptAction || closing) return;
  scriptAction = true;
  render();
  let restarted = false;
  try { restarted = await bridge.restartScript(); }
  catch { /* Keep the reader available for another attempt. */ }
  finally {
    scriptAction = false;
    render();
  }
  if (closing) return;
  if (restarted && !toggleButton.disabled) toggleButton.focus();
  else if (!restarted) setStatus('Could not restart the script. Try again.', true);
});

toggleButton.addEventListener('click', async () => {
  if (changing || closing || toggleButton.getAttribute('aria-disabled') === 'true') return;
  changing = true;
  const pause = isListening();
  render();
  statusText.textContent = pause ? 'Pausing…' : 'Starting…';
  let failed = false;
  try {
    await (pause ? bridge.pause() : bridge.start());
  } catch {
    failed = true;
  } finally {
    changing = false;
    render();
  }
  if (failed && !closing) setStatus('Could not reach the speech controls. Close and reopen Peek.', true);
  if (!closing && document.activeElement === document.body) (toggleButton.disabled ? closeButton : toggleButton).focus();
});

cueMode.addEventListener('change', () => {
  if (hasPhraseGuide) {
    readerElement.hidden = cueMode.value === 'phrase';
    phraseElement.hidden = !readerElement.hidden;
  }
  void bridge.setCueMode(cueMode.value).catch(() => {});
});

function moveLine(direction) {
  const target = reader.adjacentLine(state.pace?.wordIndex, direction);
  if (target !== undefined) void bridge.moveReadingLine(target).catch(() => {});
}
for (const [button, direction] of [[previousLine, -1], [nextLine, 1]]) {
  button.addEventListener('click', () => moveLine(direction));
}
for (const [button, direction] of [[slower, -1], [faster, 1]]) {
  button.addEventListener('click', () => { void bridge.stepReadingPace(direction).catch(() => {}); });
}
previousParagraph.addEventListener('click', () => { void bridge.moveParagraph(-1).catch(() => {}); });
nextParagraph.addEventListener('click', () => { void bridge.moveParagraph(1).catch(() => {}); });
paceInput.addEventListener('change', () => {
  if (!Number.isInteger(paceInput.valueAsNumber) || !paceInput.validity.valid) {
    paceInput.value = String(state.pace?.wpm ?? 150);
    return;
  }
  void bridge.setReadingPace(paceInput.valueAsNumber).catch(() => {});
});

document.addEventListener('keydown', event => {
  if (!state.pace || closing || event.altKey || event.ctrlKey || event.metaKey) return;
  const editing = event.target instanceof Element && (event.target.closest('input, textarea, select') ||
    event.target.isContentEditable);
  const direction = event.key === '+' || event.code === 'NumpadAdd' ? 1
    : event.key === '-' || event.key === '−' || event.code === 'NumpadSubtract' ? -1 : 0;
  if (direction) {
    if (editing || event.defaultPrevented || event.isComposing) return;
    event.preventDefault();
    if (!event.repeat) void bridge.stepReadingPace(direction).catch(() => {});
    return;
  }
  if (event.shiftKey) return;
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    if (editing) return;
    event.preventDefault();
    if (event.repeat) return;
    moveLine(event.key === 'ArrowUp' ? -1 : 1);
    return;
  }
  const button = {PageUp: previousParagraph, PageDown: nextParagraph}[event.key];
  if (!button) return;
  event.preventDefault();
  if (!event.repeat) button.click();
});

closeButton.addEventListener('click', () => {
  if (closing) return;
  closing = true;
  toggleButton.disabled = true;
  loadButton.disabled = true;
  setStatus('Closing…', true);
  void bridge.close().catch(() => {});
});
