const $ = id => document.getElementById(id);
const bridge = window.peek;
const main = $('reader-main');
const strip = createPaceStrip($('pace-reader'));
const lines = createReaderLines($('reader'));
const errors = {
  'model-invalid': 'Local speech model unavailable',
  'device-unavailable': 'Microphone unavailable. Check Settings.',
  'permission-denied': 'Windows denied microphone access',
  overloaded: 'Speech worker fell behind. Try again.',
  'worker-exited': 'Speech worker stopped. Reopen Peek.',
};
let state;
let script;
let next;
let busy = false;

function layout() {
  if (!script) return;
  strip.layout(script.words);
  lines.layout(script.words);
}

function update(data) {
  if (data.settings) {
    const {textSize, motion, transparency} = data.settings;
    document.body.dataset.size = textSize;
    document.body.toggleAttribute('data-opaque', transparency === 'reduce');
    strip.setReducedMotion(motion === 'reduce');
    layout();
  }
  if ('next' in data) next = data.next;
  if (data.reading) {
    script = data.reading;
    layout();
  }
  if (data.state) state = data.state;
  draw();
}

function draw() {
  const pace = state?.pace;
  if (script && pace) strip.show(pace);
  const mic = state?.mic ?? 'off';
  $('mic').textContent = {on: 'Mic on', off: 'Mic off', starting: 'Opening mic…', stopping: 'Closing mic…'}[mic];
  $('mic').setAttribute('aria-pressed', String(mic === 'on'));
  $('mic').title = mic === 'on' ? 'Pause and release microphone' : 'Start listening';
  $('mic').disabled = !script || busy || mic === 'starting' || mic === 'stopping' ||
    state?.phase === 'completed' || ['model-invalid', 'worker-exited'].includes(state?.error);
  $('reader-error').textContent = errors[state?.error] ?? '';
  $('wpm').textContent = (pace?.wpm ?? 150) + ' WPM';
  $('slower').disabled = !script || pace?.wpm <= 80;
  $('faster').disabled = !script || pace?.wpm >= 300;
  $('next').disabled = !next || busy;
  $('next-title').textContent = next?.title ?? '';
  $('next').title = next ? 'Next · ' + next.title : 'End of the reading list';
  $('line-up').disabled = lines.adjacentLine(pace?.wordIndex, -1) === undefined;
  $('line-down').disabled = lines.adjacentLine(pace?.wordIndex, 1) === undefined;
  $('paragraph-up').disabled = !pace?.paragraph;
  $('paragraph-down').disabled = !pace || pace.paragraph + 1 >= pace.paragraphCount;
}

async function run(action, value) {
  if (busy) return;
  const switching = ['next', 'restart', 'main', 'hide'].includes(action);
  busy = switching;
  if (switching) draw();
  try {
    const result = await bridge.request(action, value);
    if (result?.error) throw Error(result.error);
    if (result) update(result);
  } catch (error) {
    $('reader-error').textContent = error.message || 'Could not complete that reader action.';
  } finally {
    busy = false;
    if (switching) {
      draw();
      if (document.activeElement === document.body || document.activeElement.disabled) main.focus();
    }
  }
}

const commands = {
  mic: ['mic'], slower: ['pace-step', -1], faster: ['pace-step', 1], next: ['next'], restart: ['restart'],
  'paragraph-up': ['pace-paragraph', -1], 'paragraph-down': ['pace-paragraph', 1], main: ['main'], hide: ['hide'],
};
for (const [id, command] of Object.entries(commands)) $(id).onclick = () => run(...command);
for (const [id, step] of [['line-up', -1], ['line-down', 1]]) {
  $(id).onclick = () => {
    const word = lines.adjacentLine(state?.pace?.wordIndex, step);
    if (word !== undefined) void run('pace-line', word);
  };
}

function showCommands(open) {
  $('commands').hidden = !open;
  $('more').setAttribute('aria-expanded', String(open));
  void bridge.request('resize', open);
  (open ? $('restart') : $('more')).focus();
}
$('more').onclick = () => showCommands($('commands').hidden);
document.addEventListener('keydown', event => {
  if (event.isComposing || event.defaultPrevented) return;
  const command = {ArrowUp: 'line-up', ArrowDown: 'line-down', PageUp: 'paragraph-up', PageDown: 'paragraph-down',
    '-': 'slower', '+': 'faster', F7: 'mic', F8: 'hide', F9: 'next'}[event.key];
  const target = event.key === ' ' && !event.target.closest('button') ? 'mic'
    : event.ctrlKey && event.key === 'Home' ? 'restart'
    : !event.ctrlKey && !event.altKey && !event.metaKey ? command : undefined;
  if (event.key === 'Escape' && !$('commands').hidden) {
    event.preventDefault();
    showCommands(false);
  } else if (target && !event.repeat) {
    event.preventDefault();
    $(target).click();
  }
});

bridge.onUpdate(update);
new ResizeObserver(() => { if (script) lines.layout(script.words); }).observe(main);
void bridge.request('reader').then(update);
main.focus();
