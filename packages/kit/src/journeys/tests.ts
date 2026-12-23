// Journeys as Playwright tests: one test per `*.journey.yaml` file, registered by a spec the project owns, so each
// test's place in the reports is that spec and not a file of the kit:
//
//   // e2e/journeys.spec.ts
//   import { journeys, test } from 'credless';
//   for (const journey of journeys(new URL('./journeys/', import.meta.url))) {
//     test(journey.title, { tag: journey.tags }, journey.run);
//   }
//
// Each journey becomes `<id> <title>` with the `@journey` tag (and `@draft` when it is one, so it runs only with
// `run --drafts`, is listed apart and never counts). A file that is not a valid journey becomes a failing test that
// lists its problems, so a broken journey can never quietly drop out of the run.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from '@playwright/test';
import { about } from '../fixtures/about.ts';
import { DRAFT_TAG, type KitTestFixtures, type KitWorkerFixtures } from '../types.ts';
import { type Journey, journeyProblems, loadJourneys, runJourney } from './journey.ts';

/** The tag every journey test carries: `--grep @journey` runs the journeys alone. */
export const JOURNEY_TAG = '@journey';

/** One journey, ready to hand to `test()`. */
export interface JourneyTest {
  /** `<id> <title>`, or `<file> is not a valid journey` */
  title: string;
  /** `@journey`, and `@draft` for a draft */
  tags: string[];
  /** the test body: runs the journey with the kit's fixtures */
  run: (fixtures: KitTestFixtures & KitWorkerFixtures) => Promise<void>;
  /** the parsed file (absent when it could not be read) */
  journey?: Journey;
  /** why it cannot run; the test fails with these */
  problems: string[];
}

function failing(title: string, message: string): JourneyTest {
  return {
    title,
    tags: [JOURNEY_TAG],
    problems: [message],
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixture's dependencies from this pattern
    run: async ({}) => {
      throw new Error(message);
    },
  };
}

/** The journeys under `dir` (a path, or a `file:` URL such as `new URL('./journeys/', import.meta.url)`). */
export function journeys(dir: string | URL): JourneyTest[] {
  const root = typeof dir === 'string' ? path.resolve(dir) : fileURLToPath(dir);
  let loaded: Journey[];
  try {
    loaded = loadJourneys(root);
  } catch (error) {
    return [failing('journeys could not be read', error instanceof Error ? error.message : String(error))];
  }
  return loaded.map((journey) => {
    const file = path.relative(root, journey.file ?? '') || 'journey';
    const problems = journeyProblems(journey);
    if (problems.length) {
      return {
        ...failing(`${file} is not a valid journey`, `${file}:\n  - ${problems.join('\n  - ')}`),
        journey,
        problems,
      };
    }
    return {
      title: `${journey.id} ${journey.title}`,
      tags: journey.draft ? [JOURNEY_TAG, DRAFT_TAG] : [JOURNEY_TAG],
      journey,
      problems,
      run: async ({ personas, control, kit }) => {
        about(journey.source, journey.expected);
        const bootCover = kit.config.kit.evidence?.bootCover ?? kit.config.kit.signals?.bootCover;
        const { skipped } = await runJourney(journey, { personas, control, bootCover });
        for (const s of skipped) test.info().annotations.push({ type: 'optional step skipped', description: s });
      },
    };
  });
}
