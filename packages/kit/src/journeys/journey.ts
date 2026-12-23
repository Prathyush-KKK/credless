// Journeys: user flows written as data (`*.journey.yaml`), by a person or by an agent exploring the app.
//
// A journey names its actors (one persona each), the state to set up through the app's control extension, and steps.
// Each step is one action with the target it acts on, so a run is deterministic: no model decides anything while it
// runs. What makes it agent-friendly is the other direction: when a step fails, the run keeps the screen as text
// (the aria snapshot: every role, name and field the persona could see) in the evidence, so whoever wrote the journey
// can see what was really there and repair the step without a guess. `optional` steps cover screens that only
// sometimes show (a first-run prompt). A journey marked `draft` runs only with `run --drafts` and never counts.
//
// Setup calls the methods of the app's control extension (`config.control.module`), and only those: the kit's own
// `Control` (accounts, sessions, mail, teardown) is never reachable from a YAML file. What setup returns is known to
// the steps as `${name.path}`: `${shared.documents.0.title}`. An actor's own public details are known the same way:
// `${member.displayName}`, `${member.email}`. Secret values (a join code) are never variables: a step cannot type,
// print or match one, so a journey file can never leak one into a step title or a report.
import fs from 'node:fs';
import path from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import YAML from 'yaml';
import { Control } from '../core/control.ts';
import { redact } from '../core/secret.ts';
import { isSecretValue, ready } from '../fixtures/dom.ts';
import { type AnswerToJudge, judgeAnswer } from '../fixtures/judge.ts';
import type { Criterion } from '../judge/judge.ts';
import type { PersonaSession, Personas, StateControl } from '../types.ts';

/** The file name a journey has: `<anything>.journey.yaml` (or `.yml`), so it can sit beside the specs it runs with. */
export const JOURNEY_FILE = /\.journey\.ya?ml$/;

export const ACTIONS = [
  'tap',
  'fill',
  'submit',
  'see',
  'notSee',
  'waitFor',
  'gone',
  'scrollTo',
  'back',
  'open',
  'ask',
  'shot',
] as const;
export type Action = (typeof ACTIONS)[number];

/**
 * What a step acts on, in the order a person would name it: a test id (`id`, Playwright's `getByTestId`), a label
 * (`label`: a field's label), the exact visible text (`text`), or a role with an optional accessible name
 * (`role: button, label: Ask`). Only visible elements count: apps often keep an earlier screen mounted and hidden.
 */
export type Target = { id: string } | { label: string } | { text: string } | { role: string; label?: string };

export interface Step {
  /** which actor acts */
  on: string;
  do: Action;
  target?: Target;
  /** fill: what to type. see/notSee: the text. open: a path of the app. ask: the question */
  text?: string;
  /** shot: the evidence name. Any step: its label in a failure */
  name?: string;
  /** a screen that only sometimes shows: a failure here is noted and the journey goes on */
  optional?: boolean;
  timeoutMs?: number;
  /** ask: the field the question is typed into */
  input?: Target;
  /** ask: what sends it (default: Enter in the field) */
  send?: Target;
  /** ask: the element the answer is written into; the newest one is read once its text has settled */
  answer?: Target;
  /** ask: what the answer is held to (judgeAnswer) */
  facts?: string[];
  must?: string[];
  mustNot?: string[];
  rubric?: Criterion[];
  threshold?: number;
}

/** One call to the app's control extension before the first step: `{ call: workspace, with: {...}, as: shared }`. */
export interface SetupCall {
  /** a method of the app's control extension */
  call: string;
  /** its one argument; strings in it may use the results of earlier calls */
  with?: unknown;
  /** the name its result is known by in the steps: `${shared.name}` */
  as?: string;
}

export interface Journey {
  /** `JN-search-own-document` */
  id: string;
  title: string;
  /** the doc and section this flow comes from, or "derived from code" */
  source: string;
  /** what a passing run shows */
  expected: string;
  /** actor name to persona id; every actor is its own signed-in browser */
  actors: Record<string, { persona: string }>;
  setup?: SetupCall[];
  steps: Step[];
  /** an exploration nobody has yet seen pass: runs with `run --drafts`, listed apart, never counted */
  draft?: boolean;
  /** where it was read from (set by {@link loadJourneys}) */
  file?: string;
}

const ID = /^[A-Z][A-Z0-9]*-[A-Za-z0-9-]+$/;
const NAME = /^[a-z][A-Za-z0-9]*$/;
const TARGET_KEYS = ['id', 'label', 'text', 'role'];
const NEEDS_TARGET: Action[] = ['tap', 'fill', 'waitFor', 'gone', 'scrollTo'];
const NEEDS_TEXT: Action[] = ['fill', 'see', 'notSee', 'open', 'ask'];
/** What a step may name of an actor: `${member.displayName}`. Never the handle or anything about the session. */
export const ACTOR_FIELDS = ['id', 'email', 'firstName', 'lastName', 'displayName', 'role'] as const;
/** `${name.path}`: what a step may name from setup or of an actor. */
const VAR = /\$\{([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9_-]+)*)\}/g;

const isTarget = (t: unknown): t is Target =>
  typeof t === 'object' && t !== null && TARGET_KEYS.some((k) => typeof (t as Record<string, unknown>)[k] === 'string');

/**
 * Every problem with a parsed journey, so one check lists them all. `personaIds`, when given, is the catalog: an
 * actor whose persona is not in it is a problem.
 */
export function journeyProblems(j: Partial<Journey>, personaIds?: readonly string[]): string[] {
  const problems: string[] = [];
  const need = (ok: unknown, what: string) => {
    if (!ok) problems.push(what);
  };
  need(typeof j.id === 'string' && ID.test(j.id), 'id must look like JN-search-own-document');
  need(typeof j.title === 'string' && j.title, 'title is missing');
  need(typeof j.source === 'string' && j.source, 'source is missing (the doc and section, or "derived from code")');
  need(typeof j.expected === 'string' && j.expected, 'expected is missing');
  const actors = j.actors && typeof j.actors === 'object' ? j.actors : {};
  need(Object.keys(actors).length, 'actors is empty');
  const seen = new Set<string>();
  for (const [name, actor] of Object.entries(actors)) {
    need(NAME.test(name), `actor ${name}: an actor's name is a plain name like member`);
    const persona = (actor as { persona?: unknown })?.persona;
    need(typeof persona === 'string' && persona, `actor ${name}: persona is missing`);
    if (typeof persona !== 'string') continue;
    if (personaIds) need(personaIds.includes(persona), `actor ${name}: no persona "${persona}" in the catalog`);
    need(!seen.has(persona), `actor ${name}: persona "${persona}" already has an actor (one browser per persona)`);
    seen.add(persona);
  }
  const named = new Set<string>();
  for (const [i, s] of (Array.isArray(j.setup) ? j.setup : []).entries()) {
    const at = `setup ${i + 1}`;
    need(typeof s?.call === 'string' && /^[A-Za-z][A-Za-z0-9]*$/.test(s.call), `${at}: call names a method`);
    if (s?.as !== undefined) {
      need(typeof s.as === 'string' && NAME.test(s.as), `${at}: as must be a plain name like shared`);
      need(!named.has(s.as), `${at}: "${s.as}" is already a name`);
      need(!(s.as in actors), `${at}: "${s.as}" is an actor's name`);
      named.add(s.as);
    }
  }
  if (j.setup !== undefined) need(Array.isArray(j.setup), 'setup is a list of calls');
  need(Array.isArray(j.steps) && j.steps.length, 'steps is empty');
  for (const [i, step] of (Array.isArray(j.steps) ? j.steps : []).entries()) {
    const at = `step ${i + 1}`;
    if (typeof step !== 'object' || step === null) {
      need(false, `${at}: a step is a mapping ({ on: member, do: tap, target: ... })`);
      continue;
    }
    need(typeof step.on === 'string' && step.on in actors, `${at}: no actor "${String(step.on)}"`);
    for (const list of ['facts', 'must', 'mustNot'] as const) {
      const value: unknown = step[list];
      if (value === undefined) continue;
      need(Array.isArray(value) && value.every((v) => typeof v === 'string'), `${at}: ${list} is a list of texts`);
    }
    if (step.rubric !== undefined && !Array.isArray(step.rubric)) {
      need(false, `${at}: rubric is a list of criteria ({ id, ask, weight })`);
      continue;
    }
    need(
      (ACTIONS as readonly string[]).includes(step.do),
      `${at}: unknown action "${String(step.do)}" (${ACTIONS.join(', ')})`,
    );
    if (NEEDS_TARGET.includes(step.do))
      need(isTarget(step.target), `${at}: ${step.do} needs a target (id, label, text or role)`);
    if (NEEDS_TEXT.includes(step.do))
      need(typeof step.text === 'string' && step.text.length, `${at}: ${step.do} needs text`);
    if (step.do === 'shot') need(step.name, `${at}: shot needs a name`);
    if (step.do === 'ask') {
      need(isTarget(step.input), `${at}: ask needs input (the field the question goes in)`);
      need(isTarget(step.answer), `${at}: ask needs answer (the element the answer is written into)`);
      if (step.send !== undefined) need(isTarget(step.send), `${at}: send is a target`);
    }
    for (const r of step.rubric ?? []) {
      need(
        Number.isFinite(r.weight ?? 1) && (r.weight ?? 1) > 0,
        `${at}: the rubric's weight for "${r.id}" must be above zero`,
      );
    }
    for (const text of textsOf(step)) {
      for (const m of text.matchAll(VAR)) {
        const [root = '', ...rest] = (m[1] ?? '').split('.');
        if (root in actors) {
          need(
            rest.length === 1 && (ACTOR_FIELDS as readonly string[]).includes(rest[0] ?? ''),
            `${at}: \${${m[1]}} is not something known of an actor (${ACTOR_FIELDS.join(', ')})`,
          );
        } else {
          need(named.has(root), `${at}: \${${m[1]}} names "${root}", which no setup call makes (as: ${root})`);
        }
      }
    }
  }
  // The kit's evidence rule holds for a journey as for any test: a persona that opened a screen saves a shot of it.
  for (const name of Object.keys(actors)) {
    need(
      (Array.isArray(j.steps) ? j.steps : []).some((s) => s?.on === name && s?.do === 'shot'),
      `actor ${name} never saves a shot (every persona that opens a screen saves one: { on: ${name}, do: shot, name: ... })`,
    );
  }
  return problems;
}

/** Every string of a step that may carry `${...}`. */
function textsOf(step: Step): string[] {
  const out: string[] = [];
  if (typeof step.text === 'string') out.push(step.text);
  for (const t of [step.target, step.input, step.send, step.answer]) {
    if (t) for (const v of Object.values(t)) if (typeof v === 'string') out.push(v);
  }
  for (const list of [step.facts, step.must, step.mustNot]) {
    if (Array.isArray(list)) out.push(...list.filter((v) => typeof v === 'string'));
  }
  return out;
}

/** The journeys in a folder and the folders under it (`*.journey.yaml`), in path order. */
export function journeyFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (d: string) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (JOURNEY_FILE.test(entry.name)) out.push(full);
    }
  };
  walk(dir);
  return out;
}

/** Parse the journeys of a folder; a file that is not YAML throws with its name. */
export function loadJourneys(dir: string): Journey[] {
  return journeyFiles(dir).map((file) => {
    let parsed: unknown;
    try {
      parsed = YAML.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new Error(`${file}: not YAML (${error instanceof Error ? error.message : String(error)})`);
    }
    if (typeof parsed !== 'object' || parsed === null) throw new Error(`${file}: a journey is a YAML mapping`);
    return { ...(parsed as Journey), file };
  });
}

/** The element a target names. Only visible matches: an app often keeps an earlier screen mounted and hidden. */
export function locate(page: Page, target: Target): Locator {
  const found =
    'id' in target
      ? page.getByTestId(target.id)
      : 'text' in target
        ? page.getByText(target.text, { exact: true })
        : 'role' in target
          ? page.getByRole(
              target.role as Parameters<Page['getByRole']>[0],
              target.label === undefined ? {} : { name: target.label, exact: true },
            )
          : page.getByLabel(target.label, { exact: true });
  return found.filter({ visible: true });
}

// ---------------------------------------------------------------------------------------------------------------
// Setup: the app's control extension, and only it
// ---------------------------------------------------------------------------------------------------------------

/**
 * The methods a journey's setup may call: those the app's extension class declares (and the classes between it
 * and the kit's `Control`), never the kit's own (accounts, sessions, mail, teardown) or anything private.
 */
export function setupMethods(control: StateControl): string[] {
  const names = new Set<string>();
  let proto: object | null = Object.getPrototypeOf(control);
  while (proto && proto !== Control.prototype && proto !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === 'constructor' || name.startsWith('_')) continue;
      const desc = Object.getOwnPropertyDescriptor(proto, name);
      if (desc && typeof desc.value === 'function') names.add(name);
    }
    proto = Object.getPrototypeOf(proto);
  }
  // Methods the kit's Control declares stay the kit's, even when an extension overrides one.
  for (const name of Object.getOwnPropertyNames(Control.prototype)) names.delete(name);
  return [...names].sort();
}

/**
 * What a setup result is known by in the steps: every string, number and boolean reachable from it, by dotted path
 * (`documents.0.title`). Secret values and functions are left out, so a journey can never name a code.
 */
export function flatten(
  value: unknown,
  prefix: string,
  out = new Map<string, string>(),
  depth = 0,
): Map<string, string> {
  if (value === null || value === undefined || depth > 6 || isSecretValue(value)) return out;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    out.set(prefix, String(value));
    return out;
  }
  if (typeof value !== 'object') return out;
  const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value);
  for (const [key, v] of entries) {
    if (typeof v === 'function') continue;
    flatten(v, `${prefix}.${key}`, out, depth + 1);
  }
  return out;
}

/** `${name.path}` filled in from setup; a name setup did not make stops the journey before any browser opens. */
export function fillIn(text: string, vars: ReadonlyMap<string, string>, journeyId: string): string {
  return text.replace(VAR, (whole, key: string) => {
    const value = vars.get(key);
    if (value === undefined) {
      const near = [...vars.keys()].filter((k) => k.startsWith(`${key.split('.')[0]}.`)).slice(0, 12);
      throw new Error(
        `${journeyId}: ${whole} is not something this journey's setup made${near.length ? ` (it made ${near.join(', ')})` : ''}`,
      );
    }
    return value;
  });
}

/** The strings in a `with:` value, filled in. */
function fillDeep(value: unknown, vars: ReadonlyMap<string, string>, journeyId: string): unknown {
  if (typeof value === 'string') return fillIn(value, vars, journeyId);
  if (Array.isArray(value)) return value.map((v) => fillDeep(v, vars, journeyId));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillDeep(v, vars, journeyId)]));
  }
  return value;
}

function resolveStep(step: Step, vars: ReadonlyMap<string, string>, id: string): Step {
  const target = (t: Target | undefined) =>
    t === undefined
      ? undefined
      : (Object.fromEntries(
          Object.entries(t).map(([k, v]) => [k, typeof v === 'string' ? fillIn(v, vars, id) : v]),
        ) as Target);
  return {
    ...step,
    target: target(step.target),
    input: target(step.input),
    send: target(step.send),
    answer: target(step.answer),
    text: step.text === undefined ? undefined : fillIn(step.text, vars, id),
    facts: step.facts?.map((t) => fillIn(t, vars, id)),
    must: step.must?.map((t) => fillIn(t, vars, id)),
    mustNot: step.mustNot?.map((t) => fillIn(t, vars, id)),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------------------------------------------

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What `journeyProblems` already required of a step; a journey run without that check stops here, by name. */
function has<T>(value: T | undefined, step: Step, field: string): T {
  if (value === undefined) throw new Error(`a ${step.do} step needs ${field}`);
  return value;
}

/**
 * Ask a question and read the answer: the newest element the `answer` target names, once its text is not empty, is
 * not what it said before the question, and has not changed for two seconds (an answer that streams in is read
 * whole).
 */
async function ask(page: Page, step: Step, timeoutMs: number): Promise<string> {
  const answers = locate(page, has(step.answer, step, 'answer'));
  const textOfNewest = async () => {
    const n = await answers.count();
    return n
      ? (
          await answers
            .nth(n - 1)
            .innerText()
            .catch(() => '')
        ).trim()
      : '';
  };
  const before = { count: await answers.count(), text: await textOfNewest() };
  const field = locate(page, has(step.input, step, 'input')).first();
  await field.fill(has(step.text, step, 'text'));
  if (step.send) await locate(page, step.send).first().click();
  else await field.press('Enter');
  const deadline = Date.now() + timeoutMs;
  let last = '';
  let since = Date.now();
  for (;;) {
    const count = await answers.count();
    const text = await textOfNewest();
    const fresh = text && (count > before.count || text !== before.text);
    if (fresh && text !== last) {
      last = text;
      since = Date.now();
    } else if (fresh && Date.now() - since >= 2_000) {
      return text;
    }
    if (Date.now() >= deadline) {
      throw new Error(
        last ? `the answer was still changing after ${timeoutMs} ms` : `no answer appeared within ${timeoutMs} ms`,
      );
    }
    await sleep(250);
  }
}

async function perform(
  session: PersonaSession,
  step: Step,
  index: number,
  bootCover: string | undefined,
): Promise<void> {
  const { page } = session;
  const options = step.timeoutMs ? { timeout: step.timeoutMs } : undefined;
  const target = () => has(step.target, step, 'a target');
  const text = () => has(step.text, step, 'text');
  switch (step.do) {
    case 'tap':
      return locate(page, target()).first().click(options);
    case 'fill':
      return locate(page, target()).first().fill(text(), options);
    case 'submit':
      return page.keyboard.press('Enter');
    case 'see':
      return expect(
        page.getByText(text(), { exact: false }).filter({ visible: true }).first(),
        `"${step.text}" is on screen`,
      ).toBeVisible(options);
    case 'notSee':
      return expect(
        page.getByText(text(), { exact: false }).filter({ visible: true }),
        `"${step.text}" is not on screen`,
      ).toHaveCount(0);
    case 'waitFor':
      return expect(locate(page, target()).first()).toBeVisible(options);
    case 'gone':
      return expect(locate(page, target())).toHaveCount(0, options);
    case 'scrollTo':
      return locate(page, target()).first().scrollIntoViewIfNeeded(options);
    case 'back':
      await page.goBack();
      return;
    case 'open':
      await session.goto(`/${text().replace(/^\/+/, '')}`);
      return ready(page, bootCover);
    case 'shot':
      await session.shot(step.name);
      return;
    case 'ask': {
      const answer = await ask(page, step, step.timeoutMs ?? 90_000);
      const input: AnswerToJudge = {
        persona: session.id,
        step: step.name ?? `step-${index + 1}`,
        question: text(),
        answer,
        facts: step.facts,
        must: step.must,
        mustNot: step.mustNot,
        rubric: step.rubric,
        threshold: step.threshold,
      };
      judgeAnswer(input);
      return;
    }
  }
}

function label(step: Step, index: number): string {
  const what = step.name ? ` "${step.name}"` : '';
  const target = step.target ? ` ${JSON.stringify(step.target)}` : '';
  // The question of an ask and the text of a fill are not repeated: the step's own record has them.
  const text = step.text !== undefined && ['see', 'notSee', 'open'].includes(step.do) ? ` "${step.text}"` : '';
  return `step ${index + 1}${what} (${step.on}: ${step.do}${target}${text})`;
}

export interface JourneyContext {
  personas: Personas;
  control: StateControl;
  /** the app's boot cover, waited for after `open` */
  bootCover?: string;
}

export interface JourneyResult {
  /** optional steps that did not happen, by label */
  skipped: string[];
  /** the names setup made, for the record (values are not kept) */
  made: string[];
}

/**
 * Run a journey. Setup first (so a step naming something setup did not make fails before any browser opens), then
 * one signed-in browser per actor, then the steps in order. On the first failed step that is not optional the
 * actor's screen is kept as text in the evidence (`aria/`) and the error says where.
 */
export async function runJourney(journey: Journey, ctx: JourneyContext): Promise<JourneyResult> {
  const problems = journeyProblems(journey);
  if (problems.length) throw new Error(`${journey.id ?? 'journey'} is not runnable:\n  - ${problems.join('\n  - ')}`);

  const vars = new Map<string, string>();
  // An actor's public details, known before any browser opens (and to setup's `with:`).
  for (const [name, actor] of Object.entries(journey.actors)) {
    const persona = ctx.personas.persona(actor.persona);
    for (const field of ACTOR_FIELDS) vars.set(`${name}.${field}`, String(persona[field]));
  }
  const allowed = setupMethods(ctx.control);
  for (const [i, s] of (journey.setup ?? []).entries()) {
    if (!allowed.includes(s.call)) {
      throw new Error(
        `${journey.id}: setup ${i + 1} calls "${s.call}", which the app's control extension does not have` +
          (allowed.length ? ` (it has ${allowed.join(', ')})` : ' (config.control.module names none)'),
      );
    }
    // `allowed` holds only functions the extension class declares, so this is one.
    const method = (ctx.control as unknown as Record<string, (arg?: unknown) => unknown>)[s.call] as (
      arg?: unknown,
    ) => unknown;
    const arg = s.with === undefined ? undefined : fillDeep(s.with, vars, journey.id);
    const result = await method.call(ctx.control, arg);
    if (s.as) flatten(result, s.as, vars);
  }
  const steps = journey.steps.map((step) => resolveStep(step, vars, journey.id));

  const cast = Object.entries(journey.actors);
  const sessions = await ctx.personas.open(...cast.map(([, actor]) => actor.persona));
  const actors = new Map<string, PersonaSession>();
  for (const [i, [name]] of cast.entries()) {
    const session = sessions[i];
    if (!session) throw new Error(`${journey.id}: no browser was opened for the actor "${name}"`);
    await session.goto('/');
    await ready(session.page, ctx.bootCover);
    actors.set(name, session);
  }

  const skipped: string[] = [];
  for (const [i, step] of steps.entries()) {
    const session = actors.get(step.on);
    if (!session) throw new Error(`${journey.id}: step ${i + 1} is on "${step.on}", who is not an actor`);
    try {
      await perform(session, step, i, ctx.bootCover);
    } catch (error) {
      const where = label(step, i);
      if (step.optional) {
        skipped.push(where);
        continue;
      }
      // The step number first: a long id is what a file name's length limit cuts.
      const screen = `step-${i + 1}-${journey.id}`;
      let kept = '';
      try {
        const file = await session.aria(screen);
        kept = `\nThe screen at that moment is kept as text in ${path.basename(path.dirname(file))}/${path.basename(file)}.`;
      } catch {
        kept = '\nThe screen could not be read.';
      }
      throw new Error(
        redact(`${journey.id} failed at ${where}: ${error instanceof Error ? error.message : String(error)}${kept}`),
      );
    }
  }
  return { skipped, made: [...vars.keys()] };
}
