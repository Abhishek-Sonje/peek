import type {createLiveReading} from './liveReading';
import type {createScriptLibrary} from './scriptLibrary';

export function createVoicePaceLibrary(
  library: ReturnType<typeof createScriptLibrary>,
  reader: ReturnType<typeof createLiveReading>,
  chooseFiles: () => Promise<string[]>,
  showLibrary: (visible: boolean) => void,
) {
  let open = false;
  let busy = false;
  let currentId: string | undefined;
  let currentSource: string | undefined;

  async function view() {
    const scripts = await library.list();
    const index = scripts.findIndex(script => script.id === currentId);
    return {scripts, currentId, next: index < 0 ? undefined : scripts[index + 1]};
  }

  async function select(id: unknown, restart = false) {
    const entry = await library.get(id);
    if (!entry) return {error: 'Choose a script from the list.'};
    const reading = entry.id !== currentId || entry.source !== currentSource || restart
      ? await reader.load(entry.source, true) : undefined;
    if (reading && 'error' in reading) return {error: reading.error};
    if (!reading && open) reader.cancelEdit();
    currentId = entry.id;
    currentSource = entry.source;
    open = false;
    showLibrary(false);
    return {reading, closed: true, ...await view()};
  }

  return {
    async run(request: unknown) {
      if (!request || typeof request !== 'object') return {error: 'Invalid script request.'};
      const {action, id, title, source, direction} = request as Record<string, unknown>;
      if (busy) return {error: 'Wait for the current script action to finish.'};
      busy = true;
      try {
        if (action === 'open') {
          if (!open) {
            if (!await reader.editScript()) return {error: 'Could not pause the reader. Try again.'};
            open = true;
            showLibrary(true);
          }
          return await view();
        }
        if (action === 'next' && !open) {
          const {next} = await view();
          return next ? await select(next.id) : {error: 'You’re at the end of the list.'};
        }
        if (!open) return {error: 'Open Scripts first.'};
        switch (action) {
          case 'close': return currentId ? await select(currentId) : {error: 'Choose a script to begin.'};
          case 'read': return await select(id);
          case 'restart': return currentId ? await select(currentId, true) : {error: 'Choose a script to begin.'};
          case 'get': return {entry: await library.get(id)};
          case 'save': {
            const result = await library.save(title, source, id);
            if ('error' in result) return result;
            return {...result, ...await view()};
          }
          case 'move':
            await library.move(id, direction);
            return await view();
          case 'import': {
            let files;
            try { files = await chooseFiles(); }
            catch { return {error: 'Could not open the protected Windows file picker.'}; }
            if (!files.length) return {canceled: true};
            return {...await library.import(files), ...await view()};
          }
          default: return {error: 'Invalid script action.'};
        }
      } catch {
        return {error: 'Could not read or save the local script library.'};
      } finally {
        busy = false;
      }
    },
  };
}
