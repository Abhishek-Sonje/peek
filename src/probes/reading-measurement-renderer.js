const lines = createReaderLines(document.querySelector('#reader'));
const marker = document.querySelector('#frame-marker');

window.readingMeasurement.onFrame(({sequence, wordIndex, words}) => {
  if (words) lines.layout(words);
  lines.show(wordIndex);
  // The marker and highlight change in one render, so the compositor can identify the frame.
  marker.style.backgroundColor = `rgb(${sequence}, ${sequence}, ${sequence})`;
});
