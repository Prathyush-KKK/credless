// `check-journeys`: every `*.journey.yaml` under the given folders, checked without a browser or a key. A journey's
// actors are checked against the persona catalog when the project's config can be found, so a typo in a persona id
// fails here rather than in the middle of a run.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadCatalog } from '../core/catalog.ts';
import { journeyFiles, journeyProblems, loadJourneys } from '../journeys/journey.ts';
import { findConfigFile } from './project.ts';

export interface JourneyCheck {
  /** journey files found */
  files: number;
  /** drafts among them */
  drafts: number;
  /** per file, its problems (only files that have some) */
  findings: Array<{ file: string; problems: string[] }>;
  /** where the persona ids came from, or why they were not checked */
  catalog: string;
}

/** The persona ids of the project around `cwd`, or why there are none. */
async function personaIds(cwd: string, configPath?: string): Promise<{ ids?: string[]; note: string }> {
  const file = configPath ? path.resolve(cwd, configPath) : findConfigFile(cwd);
  if (!file) return { note: 'no config found: persona ids not checked' };
  try {
    // Only the catalog's path is read from the config: a config that is not complete yet (init's placeholders)
    // still lets its journeys be checked.
    const mod = (await import(pathToFileURL(file).href)) as { default?: { personas?: { catalog?: string } } };
    const relative = mod.default?.personas?.catalog;
    if (!relative) return { note: `${path.basename(file)} names no persona catalog: persona ids not checked` };
    const catalogFile = path.resolve(path.dirname(file), relative);
    const catalog = loadCatalog(catalogFile);
    return { ids: Object.keys(catalog.personas), note: path.relative(cwd, catalogFile) || catalogFile };
  } catch (error) {
    return {
      note: `persona ids not checked (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`,
    };
  }
}

export async function checkJourneys(
  dirs: string[],
  options: { cwd: string; configPath?: string },
): Promise<JourneyCheck> {
  const { ids, note } = await personaIds(options.cwd, options.configPath);
  const result: JourneyCheck = { files: 0, drafts: 0, findings: [], catalog: note };
  const seenIds = new Map<string, string>();
  for (const dir of dirs) {
    const root = path.resolve(options.cwd, dir);
    if (!fs.existsSync(root)) throw new Error(`no such path: ${dir}`);
    result.files += journeyFiles(root).length;
    let journeys: ReturnType<typeof loadJourneys>;
    try {
      journeys = loadJourneys(root);
    } catch (error) {
      result.findings.push({ file: dir, problems: [error instanceof Error ? error.message : String(error)] });
      continue;
    }
    for (const j of journeys) {
      const file = path.relative(options.cwd, j.file ?? root);
      const problems = journeyProblems(j, ids);
      if (typeof j.id === 'string') {
        const other = seenIds.get(j.id);
        if (other) problems.push(`id ${j.id} is also the id of ${other}`);
        else seenIds.set(j.id, file);
      }
      if (j.draft) result.drafts += 1;
      if (problems.length) result.findings.push({ file, problems });
    }
  }
  return result;
}
