function createPaceStrip(viewport) {
  const strip = viewport.querySelector('.pace-strip');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let words = [];
  let centers = [];
  let slopes = [];
  let focusX = 0;
  let pace;
  let frame;
  let marked;
  let forceReducedMotion = false;
  const reduceMotion = () => forceReducedMotion || reducedMotion.matches;

  function measure() {
    const origin = strip.getBoundingClientRect().left;
    focusX = viewport.clientWidth / 2;
    centers = words.map(word => {
      const box = word.getBoundingClientRect();
      return box.left - origin + box.width / 2;
    });
    slopes = centers.map((center, index) => {
      const left = center - (centers[index - 1] ?? center);
      const right = (centers[index + 1] ?? center) - center;
      // A shared tangent at each center keeps unequal word widths from jolting the strip.
      return left && right ? 2 * left * right / (left + right) : left || right;
    });
  }

  function centerAt(position) {
    const index = Math.floor(position);
    const start = centers[index];
    if (index + 1 === centers.length) return start;
    const fraction = position - index;
    const remaining = 1 - fraction;
    const distance = centers[index + 1] - start;
    // Monotone cubic Hermite interpolation, in word-clock units.
    return start + fraction * fraction * (3 - 2 * fraction) * distance +
      fraction * remaining * (remaining * slopes[index] - fraction * slopes[index + 1]);
  }

  function moving() {
    return pace?.speaking && !pace.atEnd && !reduceMotion() && !viewport.hidden;
  }

  function paint(now) {
    if (!pace || !centers.length || viewport.hidden) return;
    const elapsed = moving() ? Math.max(0, performance.timeOrigin + now - pace.sampledAt) : 0;
    const position = reduceMotion() ? pace.wordIndex
      : Math.min(centers.length - 1, pace.position + elapsed * pace.wpm / 60_000);
    strip.style.transform = 'translate3d(' + (focusX - centerAt(position)) + 'px,0,0)';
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
      pace = next;
      if (!uninterrupted || frame === undefined) refresh();
    },
  };
}
