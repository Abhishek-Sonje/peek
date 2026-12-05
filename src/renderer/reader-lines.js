function createReaderLines(reader) {
  const [currentLine, nextLine] = reader.children;
  let lines = [];
  let lineByWord = [];

  function layout(words) {
    const meter = document.createElement('canvas').getContext('2d');
    meter.font = getComputedStyle(reader).font;
    const width = reader.clientWidth;
    lines = [];
    lineByWord = [];
    let text = '';
    for (const [index, word] of words.entries()) {
      if (!text || word.startsParagraph || meter.measureText(`${text} ${word.text}`).width > width) {
        lines.push([]);
        text = '';
      }
      lineByWord[index] = lines.length - 1;
      lines.at(-1).push({index, text: word.text});
      text += (text ? ' ' : '') + word.text;
    }
  }

  function render(line, words, activeIndex, cueIndex) {
    const content = document.createDocumentFragment();
    for (const [position, word] of (words ?? []).entries()) {
      if (position) content.append(' ');
      if (word.index === activeIndex) {
        const highlight = document.createElement('mark');
        highlight.textContent = word.text;
        content.append(highlight);
      } else if (word.index === cueIndex) {
        const cue = document.createElement('span');
        cue.className = 'cue-word';
        cue.textContent = word.text;
        content.append(cue);
      } else {
        content.append(word.text);
      }
    }
    line.replaceChildren(content);
  }

  return {
    layout,
    adjacentLine(wordIndex, delta) {
      return lines[lineByWord[wordIndex] + delta]?.[0]?.index;
    },
    show(wordIndex, cueIndex) {
      const line = lineByWord[wordIndex];
      render(currentLine, lines[line], wordIndex, cueIndex);
      render(nextLine, lines[line + 1], wordIndex, cueIndex);
    },
  };
}
