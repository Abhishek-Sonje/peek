import {randomUUID} from 'node:crypto';
import {open, mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {basename, dirname, extname} from 'node:path';
import {prepareScript} from '../domain/script/prepare';

export const scriptLengthLimit = 24_000;
const titleLengthLimit = 120;
const importByteLimit = scriptLengthLimit * 3 + 3;

type Script = {id: string; title: string; source: string};

function isScript(value: unknown): value is Script {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<Script>;
  return typeof row.id === 'string' && typeof row.title === 'string' && typeof row.source === 'string';
}

function scriptError(source: string) {
  if (source.length > scriptLengthLimit) return 'Use 24,000 characters or fewer.';
  if (!prepareScript('library', source, 1).tokens.length) return 'Enter a script with words to read.';
}

function uniqueTitle(title: string, rows: Script[], id?: string) {
  const taken = new Set(rows.filter(row => row.id !== id).map(row => row.title.toLowerCase()));
  let name = title;
  for (let number = 2; taken.has(name.toLowerCase()); number++) {
    const suffix = ' (' + number + ')';
    name = title.slice(0, titleLengthLimit - suffix.length).trimEnd() + suffix;
  }
  return name;
}

async function importText(file: string) {
  if (extname(file).toLowerCase() !== '.txt') return {error: 'Choose a .txt file.'};
  let content: Buffer;
  try {
    const handle = await open(file, 'r');
    try {
      const info = await handle.stat();
      if (!info.isFile()) return {error: 'Could not read a regular text file.'};
      if (info.size > importByteLimit) return {error: 'File is too large.'};
      const chunks: Buffer[] = [];
      for await (const chunk of handle.createReadStream({end: importByteLimit, autoClose: false})) chunks.push(chunk);
      content = Buffer.concat(chunks);
      if (content.length > importByteLimit) return {error: 'File is too large.'};
    } finally {
      await handle.close();
    }
  } catch {
    return {error: 'Could not read the file.'};
  }
  const encoding = content[0] === 0xff && content[1] === 0xfe ? 'utf-16le'
    : content[0] === 0xfe && content[1] === 0xff ? 'utf-16be' : 'utf-8';
  let source: string;
  try { source = new TextDecoder(encoding, {fatal: true}).decode(content); }
  catch { return {error: 'Use UTF-8 or UTF-16 text.'}; }
  const error = scriptError(source);
  if (error) return {error};
  const title = basename(file).slice(0, -extname(file).length).trim().slice(0, titleLengthLimit) || 'Untitled script';
  return {title, source};
}

export function createScriptLibrary(file: string) {
  let writes = Promise.resolve();

  async function read(): Promise<Script[]> {
    let text;
    try { text = await readFile(file, 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    const saved = JSON.parse(text);
    if (saved?.version !== 1 || !Array.isArray(saved.scripts) || !saved.scripts.every(isScript) ||
        new Set(saved.scripts.map((row: Script) => row.id)).size !== saved.scripts.length) {
      throw Error('Invalid script library file');
    }
    return saved.scripts;
  }

  async function write(scripts: Script[]) {
    await mkdir(dirname(file), {recursive: true});
    const temp = file + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temp, JSON.stringify({version: 1, scripts}), {flag: 'wx', flush: true});
      await rename(temp, file);
    } finally {
      await rm(temp, {force: true}).catch(() => {});
    }
  }

  function mutate<Result>(update: (rows: Script[]) => Promise<Result>) {
    const action = writes.then(async () => update(await read()));
    writes = action.then(() => {}, () => {});
    return action;
  }

  const titles = (rows: Script[]) => rows.map(({id, title}) => ({id, title}));

  return {
    async list() {
      await writes;
      return titles(await read());
    },
    async get(id: unknown) {
      await writes;
      return (await read()).find(row => row.id === id);
    },
    async withCurrentScript<Result>(id: unknown,
      apply: (entry: Script | undefined, scripts: ReturnType<typeof titles>) => Promise<Result>) {
      let pending: Promise<void>;
      let rows: Script[];
      do {
        pending = writes;
        await pending;
        rows = await read();
      } while (pending !== writes);

      // Retry the read if a write overlaps it, then keep the snapshot current through the reveal.
      const action = Promise.resolve().then(() => apply(rows.find(row => row.id === id), titles(rows)));
      writes = action.then(() => {}, () => {});
      return action;
    },
    save(title: unknown, source: unknown, id?: unknown) {
      return mutate(async rows => {
        if (typeof title !== 'string' || !title.trim()) return {error: 'Enter a title.'};
        if (title.trim().length > titleLengthLimit) return {error: 'Use 120 characters or fewer for the title.'};
        if (typeof source !== 'string') return {error: 'Enter a script with words to read.'};
        const error = scriptError(source);
        if (error) return {error};
        const index = rows.findIndex(row => row.id === id);
        if (id !== undefined && index < 0) return {error: 'That script is no longer in the list.'};
        const row = {id: rows[index]?.id ?? randomUUID(), title: uniqueTitle(title.trim(), rows, rows[index]?.id), source};
        if (index < 0) rows.push(row);
        else rows[index] = row;
        await write(rows);
        return {id: row.id};
      });
    },
    move(id: unknown, direction: unknown) {
      return mutate(async rows => {
        if (direction !== -1 && direction !== 1) return;
        const index = rows.findIndex(row => row.id === id);
        const target = index + direction;
        if (index < 0 || !rows[target]) return;
        [rows[index], rows[target]] = [rows[target], rows[index]];
        await write(rows);
      });
    },
    remove(id: unknown) {
      return mutate(async rows => {
        const index = rows.findIndex(row => row.id === id);
        if (index < 0) return {error: 'That script is no longer in the list.'};
        rows.splice(index, 1);
        await write(rows);
        return {removed: true};
      });
    },
    import(files: readonly string[]) {
      return mutate(async rows => {
        const failures = [];
        const imported = [];
        for (const file of files) {
          const result = await importText(file);
          if ('error' in result) {
            failures.push({file: basename(file), error: result.error});
          } else {
            const row = {id: randomUUID(), title: uniqueTitle(result.title, rows), source: result.source};
            rows.push(row);
            imported.push(row.id);
          }
        }
        if (imported.length) await write(rows);
        return {imported, failures};
      });
    },
  };
}
