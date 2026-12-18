function createScriptTitleList(search, results, empty, {select, accept, reorder, emptyText, searchStatus}) {
  let scripts = [];
  let filtered = [];
  let activeId;
  let chosen;

  function choose(id, scroll = false) {
    chosen = id;
    let selected;
    for (const option of results.children) {
      const matches = option.dataset.id === chosen;
      option.setAttribute('aria-selected', String(matches));
      if (matches) selected = option;
    }
    if (selected) {
      search.setAttribute('aria-activedescendant', selected.id);
      if (scroll) selected.scrollIntoView({block: 'nearest'});
    } else search.removeAttribute('aria-activedescendant');
    select?.(filtered.find(script => script.id === chosen));
  }

  function draw(preferred = chosen) {
    const query = search.value.trim().toLowerCase();
    const matches = scripts.map((script, index) => ({script, index}))
      .filter(({script}) => script.title.toLowerCase().includes(query));
    filtered = matches.map(({script}) => script);
    results.replaceChildren(...matches.map(({script, index}) => {
      const option = document.createElement('li');
      option.id = results.id + '-' + index;
      option.dataset.id = script.id;
      option.setAttribute('role', 'option');
      const order = document.createElement('span');
      order.className = 'script-order';
      order.textContent = index + 1;
      order.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'script-title';
      name.textContent = script.title;
      option.append(order, name);
      if (script.id === activeId) {
        const active = document.createElement('span');
        active.className = 'script-active';
        active.textContent = 'In reader';
        option.append(active);
      }
      return option;
    }));
    empty.hidden = Boolean(filtered.length);
    empty.textContent = query ? 'No titles match your search.' : emptyText;
    choose(filtered.some(script => script.id === preferred) ? preferred : filtered[0]?.id);
  }

  search.addEventListener('input', () => {
    draw();
    if (!searchStatus) return;
    const message = filtered.length === 0 ? empty.textContent
      : filtered.length === 1 ? '1 matching script.' : filtered.length + ' matching scripts.';
    if (searchStatus.textContent !== message) searchStatus.textContent = message;
  });
  search.addEventListener('keydown', event => {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (event.altKey) {
      if (step && reorder) {
        event.preventDefault();
        if (!event.repeat) reorder(step);
      }
      return;
    }
    if (event.key === 'Enter' && chosen) {
      event.preventDefault();
      if (!event.repeat) accept(chosen);
    } else if (step && filtered.length) {
      event.preventDefault();
      const index = filtered.findIndex(script => script.id === chosen);
      choose(filtered[Math.max(0, Math.min(filtered.length - 1, index + step))].id, true);
    }
  });
  results.addEventListener('click', event => {
    const option = event.target.closest('[role="option"]');
    if (!option) return;
    choose(option.dataset.id);
    search.focus({preventScroll: true});
    if (event.detail === 2) accept(chosen);
  });

  return {
    update(next, current, preferred = chosen) {
      scripts = next;
      activeId = current;
      if (searchStatus && !search.value) searchStatus.textContent = '';
      draw(preferred);
    },
  };
}
