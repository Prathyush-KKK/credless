# Decisions

One line per proposal the v0.1 tasks raised against the frozen interfaces (`docs/conventions.md`,
`packages/kit/src/types.ts`) and per choice the assembly made. Format: source: what was proposed, what was done.

## Interfaces

- Task 1: `ControlInternals` cannot be `implements`-checked. Its doc comment says so; `Control` mirrors it as
  protected members.
- Task 1: `defaultSignals(partial, { apiOrigin })` needs the api origin. Kept; the fixtures pass `endpoints.api`.
- Task 1: no "staging unless allowed" knob. Kept Task 1's rule: a production word in a target's name or hosts is
  refused always, any other declared target is allowed. A per-target `requireConfirmation` is v0.2 if wanted.
- Task 1: `loadRunConfig(env, kitConfig)` plus `importKitConfig(path)` replace the stub's one call. The runner
  composes them in `runner/deps.ts` (`loadProjectConfig`); `global-setup.ts` uses the same.
- Task 1: factory aliases (`createKeySource` and friends), `StartBrokerOptions`, `RouteTable` from the contract,
  resolver-taking sink and provider factories. Kept as shipped; the aliases go in v0.2.
- Task 2: `EgressProxyOptions.contextId` optional. Applied; the proxy generates `ctx-<random>` when absent.
- Task 2: the schema should default `hosts.analytics` to the kit's list. Not changed: the fixtures fall back to the
  kit list when the list is empty, so `[]` means "the defaults"; an explicit "none" is v0.2.
- Task 2: resolve `control.module`, `session.module` and `mail.module` against the config dir. Applied in
  `loadRunConfig`; the module loaders import an absolute path as a file URL (Windows included).
- Task 2 and Task 4: where workers find the config. Unchanged: `<kit>.config.*` in the directory the run starts in,
  which is the project root `run` uses; a `CREDLESS_CONFIG` row is v0.2 if a layout needs them apart.
- Task 2: the `egressLookup` self-test option and the wider `KitTest` type. Kept; `check-tests` forbids
  `egressLookup` with the other launch options.
- Task 2: the config file must be ESM. Documented (conventions §12); a `doctor` check is v0.2.
- Task 3: `ScrubResult` carries a non-enumerable `collected`. Said in the `ScrubResult` doc comment.
- Task 3: scan.json's three extra fields. Added to `ScanResult` as optional (`leftAfterRemoval`, `secretValues`,
  `secretValuesIn`); `ScanFile` is the required form post-run writes.
- Task 3: the evidence-key fallback to the run id, and the "unlisted host" phrase SUMMARY.md reads. Both in
  conventions (§7, §6).
- Task 3: `trace.secrets` only for values workers hold. Kept; the generated Playwright config passes the plain
  trace mode (no value is known at config time).
- Task 4: `ENV.WORKER_PROXY_URL`. Added; `WORKER_PROXY_ENV` is that constant.
- Task 4: the marker travels with the kept folder. Yes (conventions §3, §7).
- Task 4: docker mode bind-mounts the project with its node_modules. Kept for v0.1; `docker.ts` takes the mounts as
  data, the named volume is v0.2.
- Task 4: a local target's key comes from the config's own source. The demo writes a fresh stand-in key with
  `--write-key` and the configs read it through `CREDLESS_DEMO_KEY_FILE` (Task 5's proposal); the harness and
  `credless demo` both do this.
- Task 4: the image digest table is unpinned. Unchanged; `doctor` says "unpinned".
- Task 5: the `CREDLESS_DEMO_KEY_FILE` row. Added (`ENV.DEMO_KEY_FILE`). In `server.ts` the `--write-key` flag now
  wins over the variable, because the harness sets the variable for its own processes and the server inherits it.
- Task 5: exempt `**/e2e/*.config.ts` from the biome override and the AST gate. Applied: biome excludes it;
  `check-tests` skips `*.config.*` in a directory walk and still checks a file named on the command line.
- Task 5: `fixtures.ts` narrows `control` to `DemoControl`. Kept; a typed `defineTest<DemoControl>()` is v0.2.
- Task 5: a `shot.pixelAt` for pixel proofs in test code. Not added; the demo's F02/F03 assert what the fixtures
  expose, the kit's own E04/E05 use the `shotPixel` helper from `fixtures/evidence.ts`.
- Task 5: the demo imports the kit's source by path. Kept for `apps/demo/e2e/credless.config.ts` only (the CLI
  imports it with plain Node before any build); the specs and the control import `credless` and `credless/adapters`
  through tsconfig paths.
- Task 7: root `skill:sync`, `skill:check`, `skill:validate`. Added; `check` runs the validator (built-in checks
  always, skills-ref through npx when reachable).
- Task 7: `templates/` into the published package. Moved to `packages/kit/templates/` (`files` lists it;
  `templatesDir()` looks there first). An eighth template, `playwright.config.ts`, makes an `init` project runnable:
  it spreads `kitPlaywrightConfig()` from `credless/config` (reporters, global setup, no retries).
- Task 7: the `init` body. In `runner/cli.ts`: `--target`, `--web`, `--api`, prompts on a TTY, `--yes` for the
  defaults; prints written, appended and kept files and the two next steps.
- Task 7: the rename list. Conventions §1.
- Task 8: `.gitignore` gains `.org-gate.local` (and `.release/`). Done.
- Task 8: root `release`, `org-gate`, `test:action`. Added; `check` runs the gate non-strict and the action's tests.
- Task 8: Starlight. Not wired; `docs/site/` stays plain Markdown with relative links.
- Task 8: the example app-level error code in the skill. Replaced by a made-up one (4201); the plugin copy re-synced.
- Task 8: the action and the dogfood workflow. The action resolves the CLI with Node from its working directory
  (never npx's registry fallback) and the dogfood runs with `working-directory: apps/demo`.
- Task 8: `credless demo --plant-secret`. Planned at first; implemented at launch (see "Launch packaging").
- Task 8: E09 landed, so the README and quickstart sentences about the planted secret stand.

## Dependencies

- `.needs-deps.md` (Task 5): `vitest@5.0.5` in `apps/demo` devDependencies. Added; the tsconfig path shim is gone,
  `apps/demo` has `unit: vitest run` and the root `unit` runs both packages. No new runtime dependency anywhere.

## Harness and CI (Task 6)

- Playwright 1.64's `webServer.wait: { stdout: /ready web=(?<DEMO_WEB>\S+) api=(?<DEMO_API>\S+)/ }` puts the named
  groups into `process.env` (uppercased) and the plugin runs before global setup, so the origins and the key file
  are in place when the kit config is read for the run.
- The demo starts as the webServer of the kit's config and of the demo's own config; under `credless demo` the CLI
  starts it and the demo's config leaves the webServer out (`DEMO_WEB` is set).
- `kitPlaywrightConfig()` (`runner/playwright-config.ts`, exported from `credless/config`) is the one place the
  reporters, the global-setup path, the trace and worker knobs and `retries: 0` are spelled; the kit's, the demo's
  and the template's Playwright configs spread it.
- The broker's allowlist is the core contract plus `testApi.contract` (global setup), the table the workers' client
  already used; the first run through the harness found it core-only (C01, C04 and C05 failed on it).
- `report summary` prints the kept SUMMARY.md instead of re-rendering a folder that is already evidence.
- `--twice` keeps Task 3's layout: post-run once, with the first folder, `compareWith` the second.
- The lockfile is written by pnpm 12 (`packageManager`); pnpm 10 reports it as broken and resolves from
  node_modules. CI and contributors use the pinned version (corepack or pnpm/action-setup).
- `checks.yml`: Linux and Windows, Node 24, `pnpm check` then the self-tests through the CLI, the evidence kept 14
  days, and a build job (tsdown, publint, attw, dry-run pack). The Windows job could not be run from the assembly
  machine; see the first CI run.

## Launch packaging (npm, no CI)

- Launch: the CLI was silent through npm's bin symlink (`import.meta.url` compared with argv[1] as a URL; argv[1] is
  the link). `runner/entry.ts` compares real paths, tolerant of errors and case-insensitive on Windows;
  `test/unit/cli-entry.test.ts` runs the CLI through a symlink.
- Launch: the demo ships in the package with apps/demo as its one source. `packages/kit/scripts/build-demo.ts` (the
  kit's `build`, after tsdown) bundles `apps/demo/src/server.ts` with what it imports into `dist/demo/server.js`,
  `app.html` and `fake-secrets.json` beside it, and writes the e2e project to `packages/kit/demo/` (gitignored, in
  `files`): the workspace's paths into the kit's source become `credless`, `credless/config`, `credless/adapters`;
  lines between `workspace-only:start` and `workspace-only:end` markers are dropped (the standalone webServer, the
  schema modeline, one comment); the build fails when a `../../../` path survives (`test/unit/build-demo.test.ts`
  converts the real files). Not chosen: a second, hand-written project for the package, or JavaScript specs (the
  shipped tests would stop being the ones the repository shows).
- Launch: `credless demo` from the package copies that project to a fresh temp dir (Node strips no types and
  Playwright transforms nothing under node_modules) whose `node_modules` holds two links: the kit's real package root
  and the `@playwright/test` the kit itself resolves, so the config, the specs and the fixtures share one Playwright.
  Per-package links rather than one link to the whole node_modules: that also works for a nested kit, pnpm's store
  and npx's cache; junctions on Windows need no privilege. Evidence goes to `./credless-demo/reports/<run id>/` under
  the working directory (`run()` gained an internal `reportsRoot`; `demo --reports-dir` overrides it); the temp copy
  and the key dir go on exit, a signal included. From a checkout the demo runs from apps/demo as before. The checkout
  is recognised from the kit's own package root (not under node_modules, `../../apps/demo` holds the demo); the walk
  up from the working directory is gone, since a person's own `apps/demo/src/server.ts` would have been started.
- Launch: without Chromium `demo` exits 2 and prints one command, `npx playwright@<resolved version> install
  chromium` (pinned, because from a directory without a local Playwright, such as npx's cache, a bare `npx
  playwright` fetches the latest). `runner/browsers.ts` is the check; doctor uses it too.
- Launch: `demo --plant-secret` sets `DEMO_PLANT_SECRET` through `extraEnv` (a demo variable like `DEMO_WEB`, not a
  kit knob, so no conventions §2 row; one would be accurate if wanted). The demo's Playwright config then adds a
  `plant-secret` project the suite depends on: the plant spec reads the runner's password file without deleting it and
  S1 deletes it, so the order is fixed. Without the flag the spec is not in the run (`testIgnore`); in any other
  project it skips by project name, since test code reads no `process`. The command exits 0 only when evidence was
  kept, the run exited 1, SUMMARY.md says FAIL with a LEAK line, scan.json counted a value and no kept file still
  holds it; a usage exit (a held lock) passes through as 2. Self-test D01 drives it from source; `smoke:pack` drives
  the package's copy.
- Launch: doctor reports a slot that is not set yet for a remote target as a warning (`run` still refuses, with the
  same words, before any secret is read); a malformed letter still fails. A first `doctor --offline` right after
  `init` otherwise failed on a choice `init` cannot make for the machine.
- Launch: `engines.node` is `>=22.18` in the kit, as at the root; doctor's one Node check is `NODE_FLOOR` (22.18
  strips types by default) and `NODE_DECLARED` is gone. `publishConfig` is `{ access: public }`: provenance needs a CI
  OIDC token this project will not have, and with it a local `npm publish` failed. npm metadata (description,
  keywords, homepage, repository with `directory`, bugs, author) is set in the kit and mirrored in the private root.
  `packages/kit/LICENSE` is a copy of the root one: npm does not take a workspace root's file, and `files` named a
  LICENSE that was not there. `kitVersion()` checks the manifest's name (two levels above `dist/` is the installing
  project's `node_modules`).
- Launch: no CI, so `pnpm verify` (check, selftest, demo, build, smoke:pack) is the release gate.
  `scripts/smoke-pack.mjs` packs the kit, installs the tarball and the pinned `@playwright/test` into a blank npm
  project, and drives
  `node_modules/.bin/credless` (help, version, init, doctor --offline, demo, demo --plant-secret, no temp dirs left),
  then `npx --yes --package=<tgz> credless demo` from an empty dir (`npx <file>.tgz` runs the path as a command on npm
  10). `scripts/release.mjs` refuses unless on main, clean and equal to origin/main, and unless the version is new
  here and on npm; runs `pnpm verify`; shows `npm pack --dry-run`; publishes with `npm publish --access public` only
  with `--yes`, then tags `v<version>` and prints the push. `scripts/package-managers.mjs` starts npm, npx and pnpm as
  Node scripts (no shell, no .cmd shim).
- Launch: Changesets is out of the release path and out of the repo: `.changeset/` and `@changesets/cli` removed
  (lockfile and the Renovate group too). The version is bumped by hand in `packages/kit/package.json` and written up
  in CHANGELOG.md. Left for the docs owner: the pull-request template's changeset checkbox, conventions §11's list.
- Launch: `init` writes `credless.config.mts`, `playwright.config.mts` and `e2e/example.spec.mts` when the project's
  nearest package.json is not `"type": "module"` (what `npm init -y` makes). In a CommonJS project Node and Playwright
  compile a `.ts` as CommonJS, where the config's `import.meta` and the kit's ES modules fail (found by running the
  shipped demo specs inside a blank `npm init -y` project: `SyntaxError: Cannot use 'import.meta' outside a module`);
  `.mts` is an ES module in any project. ESM projects keep `.ts`. `init` never writes a second config next to an
  existing `.ts` or `.mts` one. The packaged demo ships as `.mts` with no `"type"` in its package.json, so every
  `credless demo` run proves the CommonJS case, and `smoke:pack` runs a real suite inside the blank project.
- Launch: the root `contract/` (the core OpenAPI contract and the backend brief) is copied into the package at build;
  `files` listed `contract` before, but the folder never existed in `packages/kit`, so the tarball had neither.
- Launch: the maintainer's display name is public by choice (an independent maintainer, the npm `author`); the private
  gate pattern for it, inherited from the predecessor, is dropped from the local list.

## CLI for a first-time user

- A newcomer walk-through (help, init, doctor, run, report from a blank project) found eight rough edges, fixed here.
  `help <command>`, `<command> --help` and `-h` print the command's usage, what it does and examples, from one
  `COMMANDS` table in `runner/cli.ts` that the command list is also drawn from; `--help` after `--` stays
  Playwright's. A usage error prints one line and `Run \`credless help <command>\``, not the whole list (no command
  at all still prints it, on stderr, exit 2). An unknown command keeps `unknown command: X` and adds the nearest name
  within a third of its length in edits, a swapped pair counting as one.
- `credless slot [letter]` shows the machine's slot and its source, or writes the slot file. A remote target refused
  a first run with "no slot" and the only fix was a hand-made file. The config's `personas.slot` stays in the schema
  but `run` does not read it, and the docs now say so: a letter in a committed file would be every machine's, which
  is what slots exist to prevent. The skill and the concepts page said the default was `a`; that is true of local
  targets only.
- `report` alone, `report summary` and `report open` take the latest run; `report list` prints the kept runs, newest
  first, with the verdict from each SUMMARY.md's first line. Outside a project (no config found and no `./reports`),
  they read `./credless-demo/reports`, where `credless demo` from the package keeps its runs.
- An unknown target says `unknown target "x": the config defines a, b` (it named `CREDLESS_TARGET`, which a person
  passing `--target` never set). A missing key says what to do for the configured source (`runner/messages.ts`), the
  same words from `run`, `health` and `seed`, and never asks for the key in a session.
- doctor fails an origin under `.example` or `.invalid` as a placeholder from `init` and probes nothing; it used to
  blame "network or VPN". With `--offline` the same words are a warning, like an unset slot: a first
  `doctor --offline` after `init` checks the machine, and the origins are a choice `init` cannot make. The unit
  helper's dev target moved to `.test` hosts for that reason.
- `init` ends with the five steps to a first run (origins, the backend brief, `slot`, `doctor`, `run`) for the target
  it wrote, naming `credless.config.mts` in a CommonJS project. `REPO_URL` joins the names in `brand.ts`.

## Installs from a registry

- `pnpm smoke:registry` (`scripts/smoke-registry.mjs`) is the release's install check against a registry, run by
  hand before `pnpm release` because it needs the network (so not part of `pnpm verify`). It packs the kit with npm,
  starts a pinned Verdaccio on loopback that serves this package only from itself (never proxied, so the tarball under
  test is what installs even once a version is on npm) and everything else from npmjs, publishes the tarball with a
  throwaway user, and runs `credless demo` after `npm i -D`, `pnpm add -D`, `yarn add -D` (1.x, and Yarn 4 with
  `nodeLinker: node-modules`), `bun add -d`, `npm i -g`, `npx`, `pnpm dlx` and `bunx`. Every tool gets a temp user
  config and cache naming only the loopback registry; bunx reads no `.npmrc` outside a project and corepack fetches
  Yarn from repo.yarnpkg.com unless `COREPACK_NPM_REGISTRY` is set, so both get the registry by environment. Verdaccio
  is run with `npx` rather than added to devDependencies (some 300 packages for one script).
- smoke:pack now packs with `npm pack`, the packer `npm publish` in `pnpm release` uses. The two produced the same 62
  files and manifest, but pnpm rewrites a `workspace:` or `catalog:` range that npm publishes as written, so a test of
  pnpm's tarball would pass while the published one failed to install. The helpers both smoke scripts use are in
  `scripts/smoke-lib.mjs`.
- Yarn Plug'n'Play is refused in 0.x: `demo`, `run`, `seed` and `health` exit 2 with the fix (`nodeLinker:
  node-modules`), and doctor fails on it. Under Plug'n'Play the package is a zip only Yarn's patched `fs` can read;
  `demo` copies its project with the native `fs.cpSync` and links the package root into a temp dir, and failed on a
  path inside the zip. `run` was not shown to work either way. `version`, `help`, `init`, `doctor` and `slot` work and
  stay allowed. Supporting it would mean unplugging the kit or reading every file through Yarn's API; not chosen for
  0.x.
- Yarn 4 quarantines a version for days after publish (`npmMinimalAgeGate`); the smoke pre-approves the package
  (`npmPreapprovedPackages`), and the FAQ tells Yarn users the same for a first-day install.

## Before going public

- A clean clone, `corepack enable` and `pnpm install` failed on Node 22: its bundled corepack (0.34) starts pnpm from
  `bin/pnpm.cjs`, and pnpm 11 and later ship `bin/pnpm.mjs` (corepack 0.36 knows). CONTRIBUTING now updates corepack
  first, or installs the pinned pnpm with npm. Users of the package are not affected: nothing in it runs pnpm.
- The GitHub Action no longer runs `corepack enable`. Nothing after it called pnpm or yarn (the CLI is started with
  `node`, Playwright with `npx --no-install`), and on Node 22 the shims it installs could shadow a pnpm the workflow
  set up earlier and then fail to start pnpm 11 or later.
- TypeScript 6.0.3 for the workspace (was 5.9.3): typecheck and build clean, and the shipped `.d.ts` files are
  byte-identical. TypeScript 7 was tried and not taken: it has no stable compiler API yet (tsdown warns, and the
  declarations it emits differ), and it broke `check-tests`, which walks the AST through that API.
- That last point was a user-facing bug: in a project with TypeScript 7 installed, `credless check-tests` crashed
  ("Cannot read properties of undefined"). `usableTypescript()` now requires the functions and enums the AST engine
  calls; without them the auto engine is the tokenizer (same rules, and the output says `regex engine`), and a forced
  `--engine ts` exits 2 saying why. Checked from the packed package in a project with typescript@7.0.2.
- Not taken now: `@napi-rs/keyring` 2.1.2 (optional, ships to users, three days old at the time; 2.1.1 stays until
  a release has aged), Biome 2.6 (a day old), `@types/node` 26 (the types should match the Node floor, 22).

## From the predecessor's later work (Nov 2026)

- The predecessor went on to a 0.4 line. Taken now, as fixes: visible-only `see()`, the theme set once, the guard's
  WebKit rules (a navigation-cancelled fetch's page error is held two seconds and dropped only when a cancelled
  request for that URL is listed, so a real access-control failure still fails), the persona reset's own timeout,
  and the contract check's security rule. A unit test drives the guard's new rules through a stand-in context
  (WebKit itself is not installed where the self-tests run); self-test P09 covers `see()` in Chromium.
- Not taken yet, each a feature rather than a fix: a judge for answers a model wrote (markers in the test, a rubric
  scored after the run by a command, a quote check that voids any score whose quote is not in the answer), journeys
  (user flows as YAML, with drafts and a failed step's screen kept as text), a `--drafts` flag, a job queue that
  lets an agent request runs from a machine whose person holds the key, and a native lane for mobile apps (a
  one-time-code sign-in route the app redeems without the key). The predecessor's `PATCH` and `PUT` for
  `session.api()` were already here.

## 0.2.0: judged answers and drafts

- Answers a model wrote get three layers (markers in the test, a rubric after the run, the quote check), taken from
  the predecessor's design. No model runs while a test runs: a test's outcome never depends on a model's latency or
  rate limit, and the judge's verdict is evidence written into the run before the scrub and scan.
- The judge stage runs in `run` on the host, between the suite and post-run: the judge command lives on the machine,
  not in the Playwright image, and what it writes is then scrubbed and scanned with the rest. Post-run reads
  `judge/results.json` into the verdict. Only the first run of `--twice` is judged.
- The judge command is a JSON argv, started without a shell, with the prompt on stdin, 120 s per answer, and the
  environment minus every `CREDLESS_*` name (not the Playwright allowlist: a judge CLI needs its own login, which lives
  in variables the allowlist drops). The first failure stops asking: one broken command would otherwise cost 120 s
  per answer. A command that is not found is a usage error before any secret is read or test runs.
- Precedence: `--no-judge`, `--judge`, then the machine file beside the slot file. No judge in the committed config: a
  model CLI and its login differ per machine, as the slot does.
- A failed answer fails the run; unsure and unjudged ones do only with `--judge-gate`, so a team without a judge still
  gets the markers and a listed rubric. `credless judge <run>` rewrites `JUDGE.md` in a kept folder and does not
  re-render `SUMMARY.md` (post-run's alone).
- Drafts: an automatic fixture skips a test tagged `@draft` unless `CREDLESS_DRAFTS=1` (`run --drafts`). The JSON
  report keeps tags without the `@`, so the report matches both. Drafts are left out of the totals, the coverage and
  the verdict; a non-zero suite exit is accepted only when every failure is a draft's and there was no run error.
  Post-run's exit and `run`'s now both follow the summary's verdict, which already holds the suite's exit code.
- Docker mode starts the container as its image's user, so on Linux the run folder can hold root-owned files the
  host cannot write into. The judge stage there is not allowed to end the run: an error is reported, the answers
  stay recorded, `SUMMARY.md` names them as not settled with the `credless judge <run id>` that settles them. Mapping
  the container to the host user is the real fix, with `--isolate` in v0.3.
- The predecessor's items still not taken (journeys, the run queue, the native lane) are on the roadmap for v0.3 and
  later; the earlier v0.2 plans (`--isolate`, the broker as its own process, MCP) move to v0.3. Entries above that
  say "v0.2" for those mean v0.3 now.

## 0.2.0: journeys

- Journeys are taken from the predecessor's design (a flow as data, deterministic steps, the screen kept as text when a
  step fails, drafts), without its app-specific parts: no selectors of one app's chat, no built-in setup kinds, no
  layout switch. The device lane (simulators, connected phones) is not taken yet; journeys drive browsers.
- Setup is a list of calls to the app's control extension, one argument each. Only methods the extension class
  declares are callable: the kit's `Control` (accounts, sessions, mail, teardown, `secret`) and `_`-prefixed names are
  refused, an override of a kit method included. A YAML file is data an agent writes; it gets the app's state setup
  and nothing that mints a session or reads mail.
- Variables come from two places: what a setup call returned (`as: name`, every string, number and boolean by dotted
  path) and six public fields of an actor's persona. A `SecretValue` is skipped when a result is flattened, so a code
  can never reach a step's text, a locator or a failure message. A flow that types a secret stays a spec.
- Everything is filled in before a browser opens, so a wrong name costs no session.
- `journeys(dir)` returns descriptors and the project's own spec calls `test()`: Playwright places a test where
  `test()` was called, and a helper that called it inside the kit put every journey at a path in `node_modules`.
- Every actor needs a `shot` step, drafts included: the fixtures fail a passed test whose persona opened a screen and
  saved no screenshot, so the check says it before a run does.
- `ask` reads the newest element its `answer` target names once the text is new and has not changed for two seconds.
  No model runs in the step; the markers are checked there and the rubric after the run, as with `judgeAnswer()`.
- `check-journeys` reads only `personas.catalog` from the config (no schema validation), so journeys can be checked
  in a project whose config still has `init`'s placeholders.

