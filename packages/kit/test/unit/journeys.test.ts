// biome-ignore-all lint/suspicious/noTemplateCurlyInString: a journey's ${name} is its own syntax, filled in by the runner
// Journeys (user flows as data): the check of a parsed journey, what setup may call and what its results are known
// by, the files a folder holds, the tests they become, and `check-journeys`. Running one is self-tested against the
// demo (test/selftest/journeys.spec.ts).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { Control } from '../../src/core/control.ts';
import { Secret } from '../../src/core/secret.ts';
import {
  fillIn,
  flatten,
  type Journey,
  journeyFiles,
  journeyProblems,
  loadJourneys,
  setupMethods,
} from '../../src/journeys/journey.ts';
import { JOURNEY_TAG, journeys } from '../../src/journeys/tests.ts';
import { checkJourneys } from '../../src/runner/check-journeys.ts';
import type { StateControl } from '../../src/types.ts';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-journeys-'));
  made.push(dir);
  return dir;
};

const DEMO_E2E = fileURLToPath(new URL('../../../../apps/demo/e2e/', import.meta.url));

const valid = (over: Partial<Journey> = {}): Journey => ({
  id: 'JN-search-own-document',
  title: 'A member finds their document',
  source: 'spec §2',
  expected: 'the document is listed',
  actors: { member: { persona: 'member' } },
  setup: [{ call: 'workspace', with: { owner: 'owner' }, as: 'shared' }],
  steps: [
    { on: 'member', do: 'fill', target: { label: 'Search' }, text: '${shared.documents.0.title}' },
    { on: 'member', do: 'submit' },
    { on: 'member', do: 'shot', name: 'results' },
  ],
  ...over,
});

const YAML_OK = `id: JN-one
title: One
source: derived from code
expected: it works
actors:
  user: { persona: owner }
steps:
  - { on: user, do: see, text: Hello }
  - { on: user, do: shot, name: home }
`;

describe('journeyProblems', () => {
  test('a well-formed journey has none', () => {
    expect(journeyProblems(valid(), ['owner', 'member'])).toEqual([]);
  });

  test('a step that is not a mapping, or carries the wrong shape, is a problem and never a crash', () => {
    const problems = journeyProblems({
      ...valid(),
      steps: [
        'tap the button' as never,
        null as never,
        { on: 'member', do: 'see', text: 'x', must: 'one text' as never, rubric: 'grounded' as never },
        { on: 'member', do: 'shot', name: 'end' },
      ],
    }).join('\n');
    expect(problems).toMatch(/step 1: a step is a mapping/);
    expect(problems).toMatch(/step 2: a step is a mapping/);
    expect(problems).toMatch(/step 3: must is a list of texts/);
    expect(problems).toMatch(/step 3: rubric is a list of criteria/);
  });

  test('every problem is listed at once', () => {
    const problems = journeyProblems(
      {
        id: 'search',
        actors: { member: { persona: 'nobody' }, twin: { persona: 'nobody' } },
        setup: [{ call: 'work space', as: 'member' }],
        steps: [
          { on: 'ghost', do: 'tap' },
          { on: 'member', do: 'press' as never },
          { on: 'member', do: 'fill', target: { label: 'Search' } },
          { on: 'member', do: 'see', text: '${nothing.name}' },
          { on: 'member', do: 'ask', text: 'q' },
        ],
      },
      ['owner', 'member'],
    );
    const all = problems.join('\n');
    expect(all).toMatch(/id must look like/);
    expect(all).toMatch(/title is missing/);
    expect(all).toMatch(/source is missing/);
    expect(all).toMatch(/expected is missing/);
    expect(all).toMatch(/actor member: no persona "nobody" in the catalog/);
    expect(all).toMatch(/actor twin: persona "nobody" already has an actor/);
    expect(all).toMatch(/setup 1: call names a method/);
    expect(all).toMatch(/setup 1: "member" is an actor's name/);
    expect(all).toMatch(/step 1: no actor "ghost"/);
    expect(all).toMatch(/step 1: tap needs a target/);
    expect(all).toMatch(/step 2: unknown action "press"/);
    expect(all).toMatch(/step 3: fill needs text/);
    expect(all).toMatch(/step 4: \$\{nothing\.name\} names "nothing", which no setup call makes/);
    expect(all).toMatch(/step 5: ask needs input/);
    expect(all).toMatch(/step 5: ask needs answer/);
    expect(all).toMatch(/actor member never saves a shot/);
    expect(all).toMatch(/actor twin never saves a shot/);
  });

  test('every actor saves a shot, in a draft too: the kit asks it of every persona that opens a screen', () => {
    const steps = [
      { on: 'owner', do: 'see' as const, text: 'Hello' },
      { on: 'member', do: 'shot' as const, name: 'home' },
    ];
    const actors = { owner: { persona: 'owner' }, member: { persona: 'member' } };
    for (const draft of [true, false]) {
      expect(journeyProblems(valid({ actors, steps, setup: [], draft }))).toEqual([
        'actor owner never saves a shot (every persona that opens a screen saves one: { on: owner, do: shot, name: ... })',
      ]);
    }
  });

  test("an actor's public details can be named; nothing else of an actor", () => {
    const step = (text: string) =>
      valid({
        steps: [
          { on: 'member', do: 'see', text },
          { on: 'member', do: 'shot', name: 'seen' },
        ],
      });
    expect(journeyProblems(step('Remove ${member.displayName}'))).toEqual([]);
    expect(journeyProblems(step('${member.handle}')).join()).toMatch(/is not something known of an actor/);
    expect(journeyProblems(step('${member.attributes.plan}')).join()).toMatch(/is not something known of an actor/);
  });

  test('without a catalog the persona ids are not judged', () => {
    expect(journeyProblems(valid({ actors: { member: { persona: 'anyone' } } }))).toEqual([]);
  });
});

describe('what setup makes', () => {
  test('flatten: strings, numbers and booleans by dotted path; secrets and functions never', () => {
    const vars = flatten(
      {
        id: 7,
        name: 'Team',
        locked: false,
        joinCode: new Secret('418203', 'workspace code'),
        documents: [{ title: 'Q3 plan', url: 'http://x/d/1' }],
        document: () => 'no',
        nothing: null,
      },
      'shared',
    );
    expect(Object.fromEntries(vars)).toEqual({
      'shared.id': '7',
      'shared.name': 'Team',
      'shared.locked': 'false',
      'shared.documents.0.title': 'Q3 plan',
      'shared.documents.0.url': 'http://x/d/1',
    });
    expect([...vars.values()].join()).not.toContain('418203');
  });

  test('fillIn: a name setup did not make stops the journey and says what it did make', () => {
    const vars = new Map([['shared.name', 'Team']]);
    expect(fillIn('In ${shared.name}', vars, 'JN-x')).toBe('In Team');
    expect(() => fillIn('${shared.title}', vars, 'JN-x')).toThrow(
      /JN-x: \$\{shared\.title\} is not something this journey's setup made \(it made shared\.name\)/,
    );
  });

  test("setupMethods: the extension's own methods, never the kit's or private ones", () => {
    class AppControl extends Control {
      async workspace() {
        return {};
      }
      async _internal() {}
      // an override of a kit method stays the kit's: setup cannot reach it
      override async reset(): Promise<never> {
        throw new Error('not from a journey');
      }
      get label() {
        return 'x';
      }
    }
    class DeeperControl extends AppControl {
      async project() {
        return {};
      }
    }
    const control = Object.create(DeeperControl.prototype) as StateControl;
    expect(setupMethods(control)).toEqual(['project', 'workspace']);
    expect(setupMethods(Object.create(Control.prototype) as StateControl)).toEqual([]);
  });
});

describe('journey files', () => {
  test('*.journey.yaml under a folder and its subfolders, in path order; other YAML is left alone', () => {
    const dir = tempDir();
    fs.mkdirSync(path.join(dir, 'flows'));
    fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.writeFileSync(path.join(dir, 'b.journey.yaml'), YAML_OK.replace('JN-one', 'JN-b'));
    fs.writeFileSync(path.join(dir, 'flows', 'a.journey.yml'), YAML_OK.replace('JN-one', 'JN-a'));
    fs.writeFileSync(path.join(dir, 'personas.yaml'), 'version: 1\n');
    fs.writeFileSync(path.join(dir, 'node_modules', 'x.journey.yaml'), YAML_OK);
    expect(journeyFiles(dir).map((f) => path.relative(dir, f))).toEqual([
      'b.journey.yaml',
      path.join('flows', 'a.journey.yml'),
    ]);
    expect(loadJourneys(dir).map((j) => j.id)).toEqual(['JN-b', 'JN-a']);
    expect(journeyFiles(path.join(dir, 'missing'))).toEqual([]);
  });

  test('journeys(): one test per file, tagged; a draft is tagged @draft; a broken file is a failing test', async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'a.journey.yaml'), YAML_OK);
    fs.writeFileSync(path.join(dir, 'b.journey.yaml'), `${YAML_OK.replace('JN-one', 'JN-two')}draft: true\n`);
    fs.writeFileSync(path.join(dir, 'c.journey.yaml'), 'id: nope\nsteps: []\n');
    const tests = journeys(pathToFileURL(`${dir}/`));
    expect(tests.map((t) => t.title)).toEqual(['JN-one One', 'JN-two One', 'c.journey.yaml is not a valid journey']);
    expect(tests.map((t) => t.tags)).toEqual([[JOURNEY_TAG], [JOURNEY_TAG, '@draft'], [JOURNEY_TAG]]);
    await expect(tests[2]?.run({} as never)).rejects.toThrow(/c\.journey\.yaml:\n {2}- id must look like/);
  });

  test('journeys(): a file that is not YAML is one failing test that names it', async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'bad.journey.yaml'), 'id: [unclosed\n');
    const tests = journeys(dir);
    expect(tests.map((t) => t.title)).toEqual(['journeys could not be read']);
    await expect(tests[0]?.run({} as never)).rejects.toThrow(/bad\.journey\.yaml: not YAML/);
  });
});

describe('check-journeys', () => {
  test("the demo's journeys are valid against its catalog", async () => {
    const result = await checkJourneys(['.'], { cwd: DEMO_E2E });
    expect(result.findings).toEqual([]);
    expect(result.files).toBeGreaterThanOrEqual(3);
    expect(result.catalog).toBe('personas.yaml');
  });

  test('a persona that is not in the catalog and a repeated id are findings', async () => {
    const dir = tempDir();
    fs.cpSync(path.join(DEMO_E2E, 'personas.yaml'), path.join(dir, 'personas.yaml'));
    fs.writeFileSync(
      path.join(dir, 'credless.config.mjs'),
      "export default { targets: {}, personas: { catalog: './personas.yaml', addressPattern: '^x$' } };\n",
    );
    fs.writeFileSync(path.join(dir, 'a.journey.yaml'), YAML_OK);
    fs.writeFileSync(path.join(dir, 'b.journey.yaml'), YAML_OK.replace('persona: owner', 'persona: stranger'));
    const result = await checkJourneys(['.'], { cwd: dir, configPath: 'credless.config.mjs' });
    expect(result.files).toBe(2);
    expect(result.findings).toEqual([
      {
        file: 'b.journey.yaml',
        problems: ['actor user: no persona "stranger" in the catalog', 'id JN-one is also the id of a.journey.yaml'],
      },
    ]);
  });

  test('with no config the journeys are still checked, and the result says personas were not', async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'a.journey.yaml'), YAML_OK.replace('persona: owner', 'persona: anyone'));
    const result = await checkJourneys(['.'], { cwd: dir });
    expect(result.findings).toEqual([]);
    expect(result.catalog).toMatch(/persona ids not checked/);
  });
});
