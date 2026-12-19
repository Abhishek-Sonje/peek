const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {app, BrowserWindow} = require('electron');

const profile = app.commandLine.getSwitchValue('user-data-dir');
app.setPath('userData', profile);
app.setPath('sessionData', profile);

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
  const show = (position, speaking, jumpCount = 0, atEnd = false, correctionCount = 0) => reader.show({
    position, wordIndex: Math.floor(position), sampledAt: performance.timeOrigin + clock,
    speaking, wpm: 150, atEnd, jumpCount, correctionCount,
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

  reader.setReducedMotion(false);
  reader.layout(('Today I am testing a small reading assistant on my own computer. ' +
    'The aim is to see how well it understands my normal speaking voice while keeping all of the speech processing local.')
    .split(' ').map(text => ({text})));
  show(0, true, 2);
  const markedSpeeds = [];
  let checkpoint = x();
  for (let ms = 20; ms <= 6100; ms += 20) {
    clock += 20;
    frame(clock);
    if (ms % 100 === 0) {
      const next = x();
      if (ms > 4400) markedSpeeds.push((checkpoint - next) * 10);
      checkpoint = next;
    }
  }

  viewport.closest('.voice-pace').dataset.size = 'large';
  const longText = 'Extraordinaryinternationalcollaborationinitiative';
  reader.layout([{text: 'Start'}, {text: longText}, {text: 'Next paragraph', startsParagraph: true}]);
  show(1, false, 3);
  const longWord = strip.querySelector('[aria-current="true"]');
  const range = document.createRange();
  range.selectNodeContents(longWord.firstElementChild);
  const wrappedLines = new Set([...range.getClientRects()].map(rect => rect.y)).size;
  const markerOffset = word => {
    const box = word.getBoundingClientRect();
    return (box.left + box.right) / 2 - viewport.getBoundingClientRect().left - screenCenter;
  };
  const wrappedWordOffset = markerOffset(longWord);
  const upcomingVisible = strip.children[2].getBoundingClientRect().left < viewport.getBoundingClientRect().right;
  show(2, false, 4, true);
  const paragraphOffset = markerOffset(strip.querySelector('[aria-current="true"]'));

  reader.layout(words.map(text => ({text})));
  show(6, true, 5);
  const advanceFrame = delta => {
    clock += delta;
    const callback = frame;
    frame = undefined;
    callback(clock);
  };
  advanceFrame(80);
  const beforeCorrection = x();
  show(4, false, 6, false, 1);
  const correctionStart = x();
  advanceFrame(35);
  const correctionMiddle = x();
  advanceFrame(90);
  const correctionEnd = x();
  const correctionOffset = markerOffset(strip.querySelector('[aria-current="true"]'));
  const stoppedAfterCorrection = !frame;

  show(5, false, 7, false, 2);
  show(1, false, 8, false, 2);
  const manualOffset = markerOffset(strip.querySelector('[aria-current="true"]'));
  const stoppedAfterManualJump = !frame;

  reader.setReducedMotion(true);
  show(3, false, 9, false, 3);
  const reducedCorrectionOffset = markerOffset(strip.querySelector('[aria-current="true"]'));
  const stoppedWithReducedMotion = !frame;
  reader.setReducedMotion(false);
  show(4, true, 10, false, 3);
  reader.setVisible(false);
  const stoppedWhenHidden = !frame;

  return {
    slow: ordered[Math.floor(ordered.length * 0.1)],
    fast: ordered[Math.floor(ordered.length * 0.9)],
    forward: speeds.every(speed => speed > 0),
    start, end, jump, beforePause, paused, resumed, reducedMotion, stoppedAtEnd, stoppedAtPause,
    firstCenter: screenCenter - centers[0],
    lastCenter: screenCenter - centers.at(-1),
    jumpCenter: screenCenter - centers[5],
    markedSpeedRatio: Math.max(...markedSpeeds) / Math.min(...markedSpeeds),
    wrappedLines, wrappedWordOffset, upcomingVisible, paragraphOffset,
    beforeCorrection, correctionStart, correctionMiddle, correctionEnd, correctionOffset, stoppedAfterCorrection,
    manualOffset, stoppedAfterManualJump, reducedCorrectionOffset, stoppedWithReducedMotion, stoppedWhenHidden,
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
