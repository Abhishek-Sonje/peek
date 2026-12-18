function createPaceStrip(viewport) {
  const strip = viewport.querySelector('.pace-strip');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const smoothingRadius = 4;
  const maxCenterShift = 0.45;
  const settleDuration = 110;
  let words = [];
  let centers = [];
  let motionCenters = [];
  let slopes = [];
  let anchor = 0;
  let focusX = 0;
  let pace;
  let frame;
  let marked;
  let paintedCenter;
  let settle;
  let visible = true;
  let forceReducedMotion = false;
  const reduceMotion = () => forceReducedMotion || reducedMotion.matches;

  function smoothWordCenters() {
    const last = centers.length - 1;
    // Continue the spacing beyond both ends so the average reaches each end exactly.
    function reflectedCenter(index) {
      if (index < anchor) return 2 * centers[anchor] - centers[Math.min(last, 2 * anchor - index)];
      if (index > last) return 2 * centers[last] - centers[Math.max(anchor, 2 * last - index)];
      return centers[index];
    }

    motionCenters = centers.map((center, index) => {
      if (index <= anchor || index === last) return center;
      let weightedCenter = 0;
      for (let offset = -smoothingRadius; offset <= smoothingRadius; offset++) {
        const weight = smoothingRadius + 1 - Math.abs(offset);
        weightedCenter += weight * reflectedCenter(index + offset);
      }
      const average = weightedCenter / (smoothingRadius + 1) ** 2;
      // At each word's scheduled time the guide stays closer to it than to either neighbor.
      const left = center - (center - centers[index - 1]) * maxCenterShift;
      const right = center + (centers[index + 1] - center) * maxCenterShift;
      return Math.max(left, Math.min(right, average));
    });
    slopes = motionCenters.map((center, index) => {
      const left = center - (motionCenters[index - 1] ?? center);
      const right = (motionCenters[index + 1] ?? center) - center;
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
    smoothWordCenters();
  }

  function centerAt(position) {
    const index = Math.floor(position);
    const start = motionCenters[index];
    if (index + 1 === motionCenters.length) return start;
    const fraction = position - index;
    const remaining = 1 - fraction;
    const distance = motionCenters[index + 1] - start;
    // Monotone cubic Hermite interpolation, in word-clock units.
    return start + fraction * fraction * (3 - 2 * fraction) * distance +
      fraction * remaining * (remaining * slopes[index] - fraction * slopes[index + 1]);
  }

  function moving() {
    return pace?.speaking && !pace.atEnd && !reduceMotion() && visible && !viewport.hidden;
  }

  function paint(now) {
    if (!pace || centers.length !== words.length || !words[pace.wordIndex] || viewport.hidden) return;
    const elapsed = moving() ? Math.max(0, performance.timeOrigin + now - pace.sampledAt) : 0;
    const position = Math.min(centers.length - 1, pace.position + elapsed * pace.wpm / 60_000);
    let center = reduceMotion() ? centers[pace.wordIndex] : centerAt(position);
    if (settle) {
      const remaining = Math.max(0, 1 - (now - settle.start) / settleDuration);
      center += settle.offset * remaining ** 3;
      if (remaining === 0) settle = undefined;
    }
    paintedCenter = center;
    strip.style.transform = 'translate3d(' + (focusX - center) + 'px,0,0)';
    const current = words[pace.wordIndex];
    if (current !== marked) {
      marked?.removeAttribute('aria-current');
      current.setAttribute('aria-current', 'true');
      marked = current;
    }
    viewport.toggleAttribute('data-moving', moving());
    viewport.toggleAttribute('data-settling', Boolean(settle));
  }

  function animate(now) {
    frame = undefined;
    if (!visible || viewport.hidden || reduceMotion()) settle = undefined;
    paint(now);
    if (moving() || settle) frame = requestAnimationFrame(animate);
  }

  function refresh() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    animate(performance.now());
  }

  const observer = new ResizeObserver(() => {
    if (viewport.hidden || !words.length) return;
    settle = undefined;
    measure();
    refresh();
  });
  observer.observe(viewport);
  reducedMotion.addEventListener('change', refresh);

  return {
    setVisible(show) {
      visible = show;
      refresh();
    },
    setReducedMotion(reduced) {
      if (forceReducedMotion === reduced) return;
      forceReducedMotion = reduced;
      refresh();
    },
    layout(script) {
      paintedCenter = settle = undefined;
      const content = document.createDocumentFragment();
      words = script.map((word, index) => {
        if (index) content.append(' ');
        const element = document.createElement('span');
        element.className = 'pace-word';
        const text = document.createElement('span');
        text.textContent = word.text;
        element.append(text);
        if (index && word.startsParagraph) element.classList.add('paragraph-start');
        content.append(element);
        return element;
      });
      strip.replaceChildren(content);
      if (viewport.hidden) centers = motionCenters = slopes = [];
      else measure();
    },
    show(next) {
      const jumped = next && next.jumpCount !== pace?.jumpCount;
      const corrected = next && pace && next.correctionCount !== pace.correctionCount && !next.speaking && !next.atEnd;
      const uninterrupted = moving() && next?.speaking && !next.atEnd && !jumped;
      if (jumped) {
        anchor = next.wordIndex;
        smoothWordCenters();
      }
      if (corrected && visible && !viewport.hidden && !reduceMotion() && paintedCenter !== undefined) {
        const offset = paintedCenter - centerAt(next.position);
        settle = Math.abs(offset) > 1 ? {offset, start: performance.now()} : undefined;
      } else if (jumped || !next || next.atEnd || (!next.speaking && next.position !== pace?.position)) {
        settle = undefined;
      }
      pace = next;
      if (!uninterrupted || frame === undefined) refresh();
    },
  };
}
