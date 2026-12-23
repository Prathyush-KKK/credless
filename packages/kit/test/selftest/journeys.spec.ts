// biome-ignore-all lint/suspicious/noTemplateCurlyInString: a journey's ${name} is its own syntax, filled in by the runner
// Journeys inside a real run (JN01 to JN06), against the demo: setup through the app's control extension and only
// it, what setup made filled into the steps, one browser per actor, the screen kept as text when a step fails,
// optional steps, and `ask` recording an answer for the judge. The demo's own journeys (apps/demo/e2e/journeys) run
// in the demo project; the checks of a journey file are unit-tested (test/unit/journeys.test.ts).
// biome-ignore lint/style/noRestrictedImports: this self-test reads the screen a failed step kept, and a recorded answer
import fs from 'node:fs';
import path from 'node:path';
import { ariaPath, reportDirFor } from '../../src/fixtures/evidence.ts';
import { expect, type Journey, runJourney, test } from '../../src/index.ts';
import { JUDGE } from '../../src/judge/judge.ts';

const journey = (over: Partial<Journey>): Journey => ({
  id: 'JN-selftest',
  title: 'a self-test journey',
  source: 'derived from code',
  expected: 'what each test says',
  actors: { member: { persona: 'member' } },
  steps: [],
  draft: true,
  ...over,
});

test.describe('journeys', () => {
  test('JN01 setup results and actor details are filled into the steps; each actor has its own browser', async ({
    personas,
    control,
  }) => {
    const result = await runJourney(
      journey({
        actors: { owner: { persona: 'owner' }, member: { persona: 'member' } },
        setup: [
          { call: 'workspace', with: { owner: 'owner', members: ['member'], documents: { owner: 1 } }, as: 'ws' },
        ],
        steps: [
          { on: 'member', do: 'tap', target: { role: 'link', label: '${ws.name}' } },
          { on: 'member', do: 'waitFor', target: { role: 'link', label: '${ws.documents.0.title}' } },
          { on: 'member', do: 'shot', name: 'workspace' },
          { on: 'owner', do: 'tap', target: { role: 'link', label: '${ws.name}' } },
          { on: 'owner', do: 'tap', target: { role: 'link', label: 'Members' } },
          { on: 'owner', do: 'waitFor', target: { role: 'button', label: 'Remove ${member.displayName}' } },
          { on: 'owner', do: 'shot', name: 'members' },
        ],
      }),
      { personas, control },
    );
    expect(result.skipped).toEqual([]);
    expect(result.made).toEqual(expect.arrayContaining(['ws.name', 'ws.documents.0.title', 'member.displayName']));
    // the workspace's code is a secret: never something a step can name
    expect(result.made.filter((name) => /code/i.test(name))).toEqual([]);
    expect(personas.sessions.map((s) => s.id)).toEqual(['owner', 'member']);
    expect(personas.sessions.map((s) => s.shots.length)).toEqual([1, 1]);
  });

  test('JN02 a failed step keeps the screen as text and says where it is', async ({ personas, control }, testInfo) => {
    await expect(
      runJourney(
        journey({
          id: 'JN-fails',
          steps: [
            { on: 'member', do: 'see', text: 'Workspaces' },
            { on: 'member', do: 'waitFor', target: { id: 'no-such-thing' }, timeoutMs: 500 },
            { on: 'member', do: 'shot', name: 'never' },
          ],
        }),
        { personas, control },
      ),
    ).rejects.toThrow(
      /JN-fails failed at step 2 \(member: waitFor \{"id":"no-such-thing"\}\)[\s\S]*kept as text in aria\/\S+--member-step-2-JN-fails\.yaml/,
    );
    const screen = fs.readFileSync(ariaPath(testInfo, 'member', 'step-2-JN-fails'), 'utf8');
    expect(screen).toContain('heading "Workspaces"');
    // the step after the failed one never ran; the shot below is this self-test's own (every opened screen needs one)
    expect(personas.sessions[0]?.shots).toEqual([]);
    await personas.sessions[0]?.shot('after');
  });

  test('JN03 an optional step that does not happen is noted, and the journey goes on', async ({
    personas,
    control,
  }) => {
    const { skipped } = await runJourney(
      journey({
        steps: [
          { on: 'member', do: 'tap', target: { role: 'button', label: 'Got it' }, optional: true, timeoutMs: 300 },
          { on: 'member', do: 'see', text: 'Workspaces' },
          { on: 'member', do: 'shot', name: 'home' },
        ],
      }),
      { personas, control },
    );
    expect(skipped).toEqual(['step 1 (member: tap {"role":"button","label":"Got it"})']);
  });

  test("JN04 setup reaches the app's control extension and nothing of the kit's own", async ({ personas, control }) => {
    for (const call of ['reset', 'cleanup', 'handle', 'constructor', 'secret']) {
      await expect(
        runJourney(journey({ setup: [{ call }], steps: [{ on: 'member', do: 'shot', name: 'x' }] }), {
          personas,
          control,
        }),
        call,
      ).rejects.toThrow(/which the app's control extension does not have \(it has .*workspace/);
    }
    expect(personas.sessions, 'no browser opened').toEqual([]);
  });

  test('JN05 a step naming something setup did not make stops before any browser opens', async ({
    personas,
    control,
  }) => {
    const wants = (text: string, name: string) =>
      runJourney(
        journey({
          setup: [{ call: 'workspace', with: { owner: 'owner', name }, as: 'ws' }],
          steps: [
            { on: 'member', do: 'see', text },
            { on: 'member', do: 'shot', name: 'seen' },
          ],
        }),
        { personas, control },
      );
    await expect(wants('${ws.title}', 'JN05 one')).rejects.toThrow(
      /\$\{ws\.title\} is not something this journey's setup made \(it made .*ws\.name/,
    );
    // the code the workspace was created with is a Secret: it is not among what setup made
    await expect(wants('${ws.joinCode}', 'JN05 two')).rejects.toThrow(/\$\{ws\.joinCode\} is not something/);
    expect(personas.sessions, 'no browser opened').toEqual([]);
  });

  test('JN06 ask records the answer for the judge, with what setup made filled into its facts and markers', async ({
    personas,
    control,
  }, testInfo) => {
    await runJourney(
      journey({
        setup: [
          { call: 'workspace', with: { owner: 'owner', members: ['member'], documents: { owner: 1 } }, as: 'ws' },
        ],
        steps: [
          { on: 'member', do: 'open', text: 'ask' },
          {
            on: 'member',
            do: 'ask',
            name: 'documents',
            text: 'Which documents can I see?',
            input: { label: 'Question' },
            send: { role: 'button', label: 'Ask' },
            answer: { id: 'answer' },
            facts: ['This person can see exactly one document, "${ws.documents.0.title}".'],
            must: ['${ws.documents.0.title}'],
            // markers only: the rubric's scoring is the judge stage's, tested on its own
            rubric: [],
          },
          { on: 'member', do: 'shot', name: 'answer' },
        ],
      }),
      { personas, control },
    );
    const ids = testInfo.annotations.filter((a) => a.type === 'judge').map((a) => a.description ?? '');
    expect(ids).toEqual([expect.stringMatching(/--member-documents-/)]);
    const recorded = JSON.parse(
      fs.readFileSync(path.join(reportDirFor(testInfo), JUDGE.cases, `${ids[0]}.json`), 'utf8'),
    ) as { question: string; answer: string; facts: string[]; must: string[] };
    expect(recorded.question).toBe('Which documents can I see?');
    expect(recorded.must).toHaveLength(1);
    expect(recorded.must[0]).not.toContain('${');
    expect(recorded.facts[0]).toContain(recorded.must[0]);
    // the answer read off the page is the settled one, and it names the document
    expect(recorded.answer).toContain(recorded.must[0]);
  });
});
