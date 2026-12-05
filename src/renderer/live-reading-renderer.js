const bridge = window.peekLiveReading;
const pasteForm = document.querySelector('form');
const scriptInput = document.querySelector('#script');
const loadButton = pasteForm.querySelector('button');
const readingPanel = document.querySelector('#reading');
const toggleButton = document.querySelector('#toggle');
const cueMode = document.querySelector('#cue-mode');
const closeButton = document.querySelector('#close');
const statusText = document.querySelector('#status');
const readerElement = document.querySelector('#reader');
const phraseElement = document.querySelector('#phrase-guide');
const reader = createReaderLines(readerElement);
const phraseGuide = createPhraseGuide(phraseElement);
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
let closing = false;
let renderedWord;
let renderedCue;
let hasPhraseGuide = false;

function isListening() {
  return state.phase === 'following' || state.phase === 'holding';
}

function render() {
  if (readingPanel.hidden || closing) return;
  const word = state.displayWordIndex ?? state.wordIndex;
  if (renderedWord !== word || renderedCue !== state.cueWordIndex) {
    renderedWord = word;
    renderedCue = state.cueWordIndex;
    reader.show(renderedWord, renderedCue);
  }
  if (hasPhraseGuide) phraseGuide.show(state.wordIndex, state.positionConfirmed, state.holdPhrase);
  toggleButton.textContent = isListening() ? 'Pause' : state.phase === 'paused' ? 'Resume' : 'Start';
  toggleButton.disabled = changing || state.phase === 'completed' ||
    state.error === 'model-invalid' || state.error === 'worker-exited';
  if (!changing) statusText.textContent = errors[state.error] ?? phases[state.phase] ?? '';
}

bridge.onState(next => {
  state = next;
  render();
});

pasteForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (loadButton.disabled || closing) return;
  loadButton.disabled = true;
  scriptInput.readOnly = true;
  statusText.textContent = 'Preparing the local speech model…';
  try {
    const result = await bridge.load(scriptInput.value);
    if (closing) return;
    if (result.error) {
      statusText.textContent = result.error;
      scriptInput.focus();
      return;
    }
    scriptInput.value = '';
    pasteForm.hidden = true;
    readingPanel.hidden = false;
    hasPhraseGuide = Boolean(result.phraseExperiment);
    if (hasPhraseGuide) {
      cueMode.setAttribute('aria-label', 'Reading display');
      cueMode.replaceChildren(new Option('Phrase guide', 'phrase', true, true), new Option('Word highlight', 'current'));
    } else if (result.slidingExperiment) {
      cueMode.setAttribute('aria-label', 'Reading highlight');
      cueMode.replaceChildren(new Option('Sliding highlight', 'sliding', true, true), new Option('Current highlight', 'current'));
    }
    cueMode.hidden = !hasPhraseGuide && !result.cueExperiment && !result.slidingExperiment;
    reader.layout(result.words);
    if (hasPhraseGuide) {
      // Reserve the phrase row's horizontal padding when measuring breaks.
      phraseGuide.layout(result.words, readerElement.clientWidth - 12);
      readerElement.hidden = true;
      phraseElement.hidden = false;
    }
    render();
    (toggleButton.disabled ? closeButton : toggleButton).focus();
  } catch {
    if (!closing) statusText.textContent = 'Could not load the script. Try again.';
  } finally {
    scriptInput.readOnly = false;
    loadButton.disabled = false;
  }
});

toggleButton.addEventListener('click', async () => {
  if (changing || closing) return;
  changing = true;
  const pause = isListening();
  toggleButton.disabled = true;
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
  if (failed && !closing) statusText.textContent = 'The reader could not reach the speech controls. Close and reopen Peek.';
  if (!closing && document.activeElement === document.body) (toggleButton.disabled ? closeButton : toggleButton).focus();
});

cueMode.addEventListener('change', () => {
  if (hasPhraseGuide) {
    readerElement.hidden = cueMode.value === 'phrase';
    phraseElement.hidden = !readerElement.hidden;
  }
  void bridge.setCueMode(cueMode.value).catch(() => {});
});

closeButton.addEventListener('click', () => {
  if (closing) return;
  closing = true;
  toggleButton.disabled = true;
  loadButton.disabled = true;
  statusText.textContent = 'Closing…';
  void bridge.close().catch(() => {});
});
