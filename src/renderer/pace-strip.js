function createPaceStrip(viewport) {
  const strip = viewport.querySelector('.pace-strip');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const wordsPerGroup = 3;
  const maxTimingShift = 0.45;
  let words = [];
  let centers = [];
  let arrivals = [];
  let slopes = [];
  let anchor = 0;
  let focusX = 0;
  let pace;
  let frame;
  let marked;
  let forceReducedMotion = false;
  const reduceMotion = () => forceReducedMotion || reducedMotion.matches;

  function timeWordCenters() {
    arrivals = centers.map((_, index) => index);
    // Keep each group's total reading time. Allow more time for wider gaps while
    // keeping each center within half a word of its original timing.
    for (let start = anchor; start < centers.length - 1; start += wordsPerGroup) {
      const end = Math.min(start + wordsPerGroup, centers.length - 1);
      const distance = centers[end] - centers[start];
      if (!distance) continue;
      for (let index = start + 1; index < end; index++) {
        const evenlySpaced = start + (end - start) * (centers[index] - centers[start]) / distance;
        arrivals[index] = Math.min(index + maxTimingShift, Math.max(index - maxTimingShift, evenlySpaced));
      }
    }
    const speeds = centers.slice(1).map((center, index) =>
      (center - centers[index]) / (arrivals[index + 1] - arrivals[index]));
    slopes = centers.map((_, index) => {
      const left = speeds[index - 1] ?? 0;
      const right = speeds[index] ?? 0;
      // Match the velocity across each word center.
      return left && right ? 2 * left * right / (left + right) : left || right;
    });
  }

  function measure() {
    const origin = strip.getBoundingClientRect().left;
    focusX = viewport.clientWidth / 2;
    centers = words.map(word => {
      const box = word.getBoundingClientRect();
      return box.left - origin + box.width / 2;
    });
    timeWordCenters();
  }

  function centerAt(position) {
    let index = Math.floor(position);
    if (index + 1 === centers.length) return centers[index];
    // A center can move by less than one word on the timeline.
    if (position < arrivals[index]) index--;
    else if (position >= arrivals[index + 1]) index++;

    const span = arrivals[index + 1] - arrivals[index];
    const fraction = (position - arrivals[index]) / span;
    const remaining = 1 - fraction;
    const distance = centers[index + 1] - centers[index];
    // Monotone cubic Hermite interpolation, in word-clock units.
    return centers[index] + fraction * fraction * (3 - 2 * fraction) * distance +
      fraction * remaining * span * (remaining * slopes[index] - fraction * slopes[index + 1]);
  }

  function moving() {
    return pace?.speaking && !pace.atEnd && !reduceMotion() && !viewport.hidden;
  }

  function paint(now) {
    if (!pace || !centers.length || viewport.hidden) return;
    const elapsed = moving() ? Math.max(0, performance.timeOrigin + now - pace.sampledAt) : 0;
    const position = Math.min(centers.length - 1, pace.position + elapsed * pace.wpm / 60_000);
    const center = reduceMotion() ? centers[pace.wordIndex] : centerAt(position);
    strip.style.transform = 'translate3d(' + (focusX - center) + 'px,0,0)';
    const current = words[pace.wordIndex];
    if (current !== marked) {
      marked?.removeAttribute('aria-current');
      current.setAttribute('aria-current', 'true');
      marked = current;
    }
    viewport.toggleAttribute('data-moving', moving());
  }

  function animate(now) {
    frame = undefined;
    paint(now);
    if (moving()) frame = requestAnimationFrame(animate);
  }

  function refresh() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    animate(performance.now());
  }

  const observer = new ResizeObserver(() => {
    if (viewport.hidden || !words.length) return;
    measure();
    refresh();
  });
  observer.observe(viewport);
  reducedMotion.addEventListener('change', refresh);

  return {
    setReducedMotion(reduced) {
      forceReducedMotion = reduced;
      refresh();
    },
    layout(script) {
      const content = document.createDocumentFragment();
      words = script.map((word, index) => {
        if (index) content.append(' ');
        const element = document.createElement('span');
        element.className = 'pace-word';
        element.textContent = word.text;
        if (index && word.startsParagraph) element.classList.add('paragraph-start');
        content.append(element);
        return element;
      });
      strip.replaceChildren(content);
      measure();
    },
    show(next) {
      const uninterrupted = moving() && next?.speaking && !next.atEnd && next.jumpCount === pace.jumpCount;
      if (next && next.jumpCount !== pace?.jumpCount) {
        anchor = next.wordIndex;
        timeWordCenters();
      }
      pace = next;
      if (!uninterrupted || frame === undefined) refresh();
    },
  };
}
