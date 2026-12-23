# Journeys: user flows as data

A journey is one user flow written as a YAML file: who is in it, the state it starts from, and the steps, each one
action on one named thing. It runs as an ordinary credless test (personas, guard, egress proxy, evidence, the judge),
and nothing decides anything while it runs: no model, no retry, no healing.

Journeys are for the flows an agent or a person finds by walking through the app. Writing one needs no TypeScript,
only what is on the screen. When a step fails, the run keeps that screen as text (its aria snapshot) in the
evidence, so whoever wrote the journey sees what was really there and repairs the step without a guess. A new journey
is a `draft` until it has passed in two runs.

Use a spec instead when a case needs logic: a loop, a computed value, the server's answer (`session.api()`), an
expected HTTP error (`guard.expectStatus`), or a secret typed into a field. Journeys have none of those on purpose.

## A journey

```yaml
# e2e/journeys/owner-removes-member.journey.yaml
id: JN-owner-removes-member
title: An owner removes a member, who then sees nothing of the workspace
source: workspaces spec §3, case 1          # the doc and section, or "derived from code"
expected: the member's row is gone for the owner, and the member's home no longer lists the workspace
actors:
  owner: { persona: owner }                  # each actor is its own signed-in browser
  member: { persona: member }
setup:
  - call: workspace                          # a method of your control extension
    with: { owner: owner, members: [member] }
    as: shared                               # its result, by name
steps:
  - { on: member, do: see, text: '${shared.name}' }
  - { on: owner, do: tap, target: { role: link, label: '${shared.name}' } }
  - { on: owner, do: tap, target: { role: link, label: Members } }
  - { on: owner, do: tap, target: { role: button, label: 'Remove ${member.displayName}' } }
  - { on: owner, do: gone, target: { role: button, label: 'Remove ${member.displayName}' } }
  - { on: owner, do: shot, name: members-after }
  - { on: member, do: open, text: / }
  - { on: member, do: see, text: You are in no workspace yet. }
  - { on: member, do: shot, name: home-after }
```

One spec turns every `*.journey.yaml` under a folder into a test:

```ts
// e2e/journeys.spec.ts
import { journeys, test } from 'credless';

for (const journey of journeys(new URL('./journeys/', import.meta.url))) {
  test(journey.title, { tag: journey.tags }, journey.run);
}
```

Each test is named `<id> <title>` and tagged `@journey` (`credless run --target staging -g @journey` runs them
alone; `-g JN-owner` runs one). A file that is not a valid journey becomes a failing test that lists its problems, so
a broken journey never drops out of a run unnoticed. `credless check-journeys` checks them all without a browser or
a key.

## Fields

| Field | Meaning |
|---|---|
| `id` | `JN-…`, unique; the test's name starts with it |
| `title` | one line: who does what |
| `source` | the doc and section the flow comes from, or `derived from code`; the coverage table shows it |
| `expected` | what a passing run shows |
| `actors` | a name per person in the flow, each with a `persona` from the catalog; one browser per persona |
| `setup` | calls to your control extension, in order (below) |
| `steps` | the flow |
| `draft` | `true` until it has passed twice: runs only with `run --drafts`, listed apart, never counted |

## Steps

Every step names its actor (`on`) and one action (`do`).

| `do` | Needs | Does |
|---|---|---|
| `tap` | `target` | clicks it |
| `fill` | `target`, `text` | types the text into the field |
| `submit` | | presses Enter |
| `see` | `text` | the text is visible on screen (substring) |
| `notSee` | `text` | the text is not visible on screen |
| `waitFor` | `target` | the thing becomes visible |
| `gone` | `target` | the thing is no longer there |
| `scrollTo` | `target` | scrolls it into view |
| `back` | | the browser's back |
| `open` | `text` | opens a path of the app (`/settings`), then waits for the boot cover to go |
| `ask` | `text`, `input`, `answer` | asks a question and records the answer for the judge (below) |
| `shot` | `name` | saves a screenshot as evidence |

A **target** names a thing the way a person would, by one of:

| Target | Finds |
|---|---|
| `{ id: document-title }` | the test id (`data-testid`) |
| `{ label: Search }` | the field with that label |
| `{ text: Save changes }` | the exact visible text |
| `{ role: button, label: Ask }` | the role, with its accessible name when given |

Only visible things count: an app that keeps an earlier screen mounted and hidden does not get its hidden copy
tapped. Any step may carry `timeoutMs`, a `name` (its label in a failure), and `optional: true` for a screen that
only sometimes shows (a first-run prompt): a failed optional step is noted on the test and the journey goes on.

Every actor saves at least one `shot`: the kit asks a screenshot of every persona that opened a screen, in a journey
as in a spec.

## Setup and what the steps may name

`setup` calls methods of your control extension (`control.module` in the config), each with one argument:

```yaml
setup:
  - call: workspace
    with: { owner: owner, members: [member], documents: { owner: 1 } }
    as: shared
```

Only the methods your extension class declares can be called. The kit's own control (accounts, sessions, mail,
teardown) is out of a journey's reach, and so is anything whose name starts with `_`. What a call creates is tracked
and removed at teardown exactly as it is from a spec.

A step names what setup made as `${name.path}`: `${shared.name}`, `${shared.documents.0.title}`. Every string, number
and boolean in the result is reachable by its path. An actor's own public details are known the same way:
`${member.displayName}`, `${member.email}`, `${member.firstName}`, `${member.lastName}`, `${member.role}`,
`${member.id}`.

**Secrets are never names.** A value your control wrapped with `this.secret()` (a join code, a one-time code) is
left out, so a journey cannot type, match or print one. A flow that needs a secret typed is a spec, with
`typeSecret()`.

Everything is filled in before any browser opens: a step that names something setup did not make stops the journey
there, and the error lists what setup did make.

## Asking a model

An answer a model wrote is never string-matched ([judging](judging.md)). `ask` types the question, sends it, waits
until the answer has stopped changing for two seconds (so a streamed answer is read whole), and records it with
`judgeAnswer()`:

```yaml
- on: member
  do: ask
  name: visible-documents                    # the answer's name in JUDGE.md
  text: Which documents can I see?
  input: { label: Question }                 # the field the question goes in
  send: { role: button, label: Ask }         # what sends it; without it, Enter in the field
  answer: { id: answer }                     # where the answer is written; the newest one is read
  facts:
    - 'This person can see exactly one document, "${shared.documents.0.title}".'
  must: ['${shared.documents.0.title}']
  mustNot: ['${elsewhere.documents.0.title}']
  # rubric, threshold: as in judgeAnswer(); the default rubric is GROUNDED_ANSWER
```

The markers fail the step at once; the rubric is scored after the run by the judge you chose.

## When a step fails

```
JN-search-own-document failed at step 4 (member: waitFor {"role":"link","label":"Q3 plan"}): …
The screen at that moment is kept as text in aria/JN-search-own-document-…--member-step-4-JN-search-own-document.yaml.
```

That file is the page's aria snapshot: every heading, link, button and field the persona could see, with its name.
It goes through the scrub and the scan with the rest of the evidence. Read it, fix the step's target or text from
what is there, and run the journey again. Do not loosen a step until it passes: if the screen shows the app is wrong,
that is the finding.

## From draft to coverage

1. Walk the flow and write the journey with `draft: true`.
2. `credless check-journeys`, then `credless run --target staging --drafts -g JN-your-id`.
3. Repair from the kept screens until it passes, then run it `--twice`.
4. After two green runs, remove `draft: true`. From then on it counts, and a failure fails the run.

## Checking

```sh
credless check-journeys            # every *.journey.yaml under e2e/
credless check-journeys e2e/journeys
```

It lists every problem of every file at once: an unknown action, a step without its target or text, an actor that is
not in the journey, a `${name}` no setup call makes, an actor that never saves a shot, a repeated id, and (when the
project's config and catalog are found) a persona that is not in the catalog. Exit 1 when a journey has a problem.

## What a journey is not

- Not a recorder and not self-healing: a step that no longer matches the app fails, and a person or an agent
  repairs it from the kept screen.
- Not a way around the kit: journeys run through the same fixtures, so the guard, the egress proxy, the evidence
  rules and teardown hold as they do for a spec.
- Not for devices yet: journeys drive browsers. Flows on simulators and connected phones are on the roadmap.
