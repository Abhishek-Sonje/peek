const reader = document.querySelector('#reader');
const [currentLine, nextLine] = reader.children;
const marker = document.querySelector('#frame-marker');
let lines = [];
let lineByWord = [];

function layout(words) {
  const meter = document.createElement('canvas').getContext('2d');
  meter.font = getComputedStyle(reader).font;
  lines = [];
  lineByWord = [];
  let text = '';
  for (const [index, word] of words.entries()) {
    if (!text || word.startsParagraph || meter.measureText(text + ' ' + word.text).width > reader.clientWidth) {
      lines.push([]);
      text = '';
    }
    lineByWord[index] = lines.length - 1;
    lines.at(-1).push({index, text: word.text});
    text += (text ? ' ' : '') + word.text;
  }
}

function show(line, words, activeIndex) {
  const content = document.createDocumentFragment();
  for (const [position, word] of (words ?? []).entries()) {
    if (position) content.append(' ');
    if (word.index === activeIndex) {
      const highlight = document.createElement('mark');
      highlight.textContent = word.text;
      content.append(highlight);
    } else {
      content.append(word.text);
    }
  }
  line.replaceChildren(content);
}

window.readingMeasurement.onFrame(({sequence, wordIndex, words}) => {
  if (words) layout(words);
  const line = lineByWord[wordIndex];
  show(currentLine, lines[line], wordIndex);
  show(nextLine, lines[line + 1], wordIndex);
  // The marker and highlight change in one render, so the compositor can identify the frame.
  marker.style.backgroundColor = `rgb(${sequence}, ${sequence}, ${sequence})`;
});
