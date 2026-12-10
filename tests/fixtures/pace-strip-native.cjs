const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {app, BrowserWindow} = require('electron');

app.disableHardwareAcceleration();

function replay(source) {
  let clock = 1000;
  let frame;
  Object.defineProperty(performance, 'now', {value: () => clock});
  globalThis.requestAnimationFrame = callback => {
    frame = callback;
    return 1;
  };
  globalThis.cancelAnimationFrame = () => { frame = undefined; };
  globalThis.matchMedia = () => ({matches: false, addEventListener() {}});

  const viewport = document.getElementById('pace-reader');
  const strip = viewport.querySelector('.pace-strip');
  const reader = new Function(source + ';return createPaceStrip')()(viewport);
  const words = 'Today I am in a particularly comfortable room and it is calm'.split(' ');
  reader.layout(words.map(text => ({text})));
  const centers = [...strip.children].map(word => {
    const box = word.getBoundingClientRect();
    return box.left - strip.getBoundingClientRect().left + box.width / 2;
  });
  const screenCenter = viewport.clientWidth / 2;
  const x = () => new DOMMatrixReadOnly(getComputedStyle(strip).transform).m41;
  const show = (position, speaking, jumpCount = 0, atEnd = false) => reader.show({
    position, wordIndex: Math.floor(position), sampledAt: performance.timeOrigin + clock,
    speaking, wpm: 150, atEnd, jumpCount,
  });

  show(0, true);
  const start = x();
  const speeds = [];
  let previous = start;
  const duration = (words.length - 1) * 400;
  for (let ms = 20; ms <= duration; ms += 20) {
    clock = 1000 + ms;
    frame(clock);
    const next = x();
    speeds.push((previous - next) * 50);
    previous = next;
  }
  const end = x();
  show(words.length - 1, true, 0, true);
  const stoppedAtEnd = !frame && x() === end;
  const ordered = speeds.toSorted((a, b) => a - b);

  show(5, false, 1);
  const jump = x();
  show(5, true, 1);
  clock += 150;
  frame(clock);
  const beforePause = x();
  show(5.375, false, 1);
  const paused = x();
  const stoppedAtPause = !frame;
  clock += 500;
  show(5.375, true, 1);
  const resumed = x();
  reader.setReducedMotion(true);
  const reducedMotion = x();

  return {
    slow: ordered[Math.floor(ordered.length * 0.1)],
    fast: ordered[Math.floor(ordered.length * 0.9)],
    forward: speeds.every(speed => speed > 0),
    start, end, jump, beforePause, paused, resumed, reducedMotion, stoppedAtEnd, stoppedAtPause,
    firstCenter: screenCenter - centers[0],
    lastCenter: screenCenter - centers.at(-1),
    jumpCenter: screenCenter - centers[5],
  };
}

app.whenReady().then(async () => {
  const window = new BrowserWindow({
    show: false, width: 760, height: 140, webPreferences: {partition: 'pace-strip-test'},
  });
  await window.loadURL('data:text/html,<main class="voice-pace"><div id="pace-reader"><div class="pace-viewport"><div class="pace-strip"></div></div></div></main>');
  for (const name of ['voice-pace.css', 'peek-reader.css']) {
    await window.webContents.insertCSS(readFileSync(resolve('src/renderer', name), 'utf8'));
  }
  const source = readFileSync(resolve('src/renderer/pace-strip.js'), 'utf8');
  const result = await window.webContents.executeJavaScript('(' + replay.toString() + ')(' + JSON.stringify(source) + ')');
  console.log(JSON.stringify(result));
  app.exit(0);
}).catch(error => {
  console.error(error);
  app.exit(1);
});
