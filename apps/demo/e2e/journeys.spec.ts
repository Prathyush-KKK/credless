// The quickstart suite's journeys: user flows written as data in journeys/*.journey.yaml, one test each. A journey
// is what an agent exploring the app writes first; when a step fails, the run keeps the screen as text in aria/, so
// the step can be repaired from what was really there.
import { journeys } from 'credless';
import { test } from './fixtures.ts';

for (const journey of journeys(new URL('./journeys/', import.meta.url))) {
  test(journey.title, { tag: journey.tags }, journey.run);
}
