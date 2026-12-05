const phraseClauseEnd = /[,;:\u2013\u2014]["'’”\])}]*$/u;
const phraseSentenceEnd = /[.!?…]["'’”\])}]*$/u;
const phraseAbbreviation = /^(?:[A-Za-z]|Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St)\.$/iu;
const phraseConnectors = /^(?:a|an|the|and|or|but|to|of|in|at|by|for|from|with|my|your|our|their|his|her|its)$/iu;

function planPhrases(words, fits) {
  const phrases = [];
  const phraseByWord = [];
  let start = 0;
  for (const [index, word] of words.entries()) {
    const end = index + 1;
    if (words[end] && !words[end].startsParagraph &&
        (!phraseSentenceEnd.test(word.text) || phraseAbbreviation.test(word.text))) continue;

    // Balance each sentence or paragraph separately so a width break never
    // carries part of one sentence into the next.
    while (start < end) {
      let boundary = start + 1;
      let text = words[start].text;
      while (boundary < end && boundary - start < 8) {
        const candidate = `${text} ${words[boundary].text}`;
        if (!fits(candidate)) break;
        text = candidate;
        boundary++;
      }

      if (end - start >= 6) {
        const clause = words.slice(start + 2, boundary).findLastIndex(({text}) => phraseClauseEnd.test(text));
        if (clause >= 0 && end - (start + clause + 3) >= 2) boundary = start + clause + 3;
        else if (boundary < end) {
          if (end - boundary < 3 && boundary - start >= 5) boundary = end - 3;
          if (boundary - start > 3 && phraseConnectors.test(words[boundary - 1].text)) boundary--;
        }
      }

      for (let position = start; position < boundary; position++) phraseByWord[position] = phrases.length;
      phrases.push({start, end: boundary});
      start = boundary;
    }
  }
  return {phrases, phraseByWord};
}

function createPhraseGuide(guide) {
  const [current, next] = guide.children;
  let words = [];
  let phrases = [];
  let phraseByWord = [];
  let displayed;
  let underlined;

  function fill(line, phrase) {
    const content = document.createDocumentFragment();
    const nodes = [];
    if (phrase) {
      for (const word of words.slice(phrase.start, phrase.end)) {
        if (nodes.length) content.append(' ');
        const node = document.createElement('span');
        node.textContent = word.text;
        content.append(node);
        nodes.push(node);
      }
    }
    line.replaceChildren(content);
    return nodes;
  }

  let currentWords = [];
  return {
    layout(scriptWords, width) {
      const meter = document.createElement('canvas').getContext('2d');
      meter.font = getComputedStyle(guide).font;
      words = scriptWords;
      ({phrases, phraseByWord} = planPhrases(words, text => meter.measureText(text).width <= width));
      displayed = undefined;
      underlined = undefined;
    },
    show(wordIndex, positionConfirmed, holdPhrase) {
      const index = phraseByWord[wordIndex];
      if (index === undefined || (holdPhrase && displayed !== undefined && displayed !== index)) return;
      const phrase = phrases[index];
      if (displayed !== index) {
        currentWords = fill(current, phrase);
        fill(next, phrases[index + 1]);
        displayed = index;
        underlined = undefined;
      }
      const word = positionConfirmed ? currentWords[wordIndex - phrase.start] : undefined;
      if (underlined !== word) {
        underlined?.classList.remove('confirmed-word');
        word?.classList.add('confirmed-word');
        underlined = word;
      }
    },
  };
}
