# Continuous integration (CI)

Every change to this repository is checked automatically by **GitHub Actions**
on GitHub's own Linux and Windows machines. This page explains what runs, how
to read the results, how to reproduce a failure on your machine, and the
GitHub settings that make CI actually protect `main`.

Files involved:

| File                               | Purpose                                                      |
| ---------------------------------- | ------------------------------------------------------------ |
| `.github/workflows/ci.yml`         | The main pipeline: format, lint, types, tests, build.        |
| `.github/workflows/pr-title.yml`   | Checks pull request titles follow Conventional Commits.      |
| `.github/workflows/codeql.yml`     | Security scan of the source code (CodeQL).                   |
| `.github/codeql/codeql-config.yml` | Which files CodeQL skips.                                    |
| `.github/dependabot.yml`           | Weekly dependency update pull requests.                      |
| `.github/pull_request_template.md` | Pre-fills the description of every new pull request.         |
| `.gitattributes`                   | Keeps LF line endings on Windows (Prettier needs them).      |
| `playwright.config.ts`             | On CI, tests the production build instead of the dev server. |

---

## When CI runs

| Event                                     | What runs                 |
| ----------------------------------------- | ------------------------- |
| Push to `main` or any `feature/**` branch | CI                        |
| Pull request opened or updated (any base) | CI and the PR title check |
| PR title edited                           | PR title check only       |
| "Run workflow" button on the Actions tab  | CI on the branch you pick |

Other branches (`fix/...`, `docs/...`, `claude/...`) get CI through their pull
request, so the same commit isn't tested twice.

If you push again while a run is still going on the same branch or PR, the
older run is cancelled. Runs on `main` are never cancelled.

## What one run does

The **Test** job runs six times in parallel, once per combination of:

- **OS**: `ubuntu-latest` (where the store will be hosted) and
  `windows-latest` (where it's developed).
- **Node.js**: `22`, `24` and `26`, every LTS line in `package.json` →
  `engines`. Each resolves to the newest release of that line. `26` is the
  current LTS and the version recommended for development.

Each Test job runs these steps in order:

| #   | Step              | Command                  | Catches                                                          |
| --- | ----------------- | ------------------------ | ---------------------------------------------------------------- |
| 1   | Install           | `npm ci`                 | package.json and package-lock.json out of sync                   |
| 2   | Formatting        | `npm run format:check`   | Files not formatted with Prettier                                |
| 3   | Lint              | `npm run lint`           | ESLint errors (Next.js + TypeScript rules)                       |
| 4   | Typecheck         | `npm run typecheck`      | TypeScript errors (`tsc --noEmit`)                               |
| 5   | Integration tests | `npm run test:int`       | Broken data rules, access rules, queries (Vitest)                |
| 6   | Seed              | `npm run seed`           | A broken seed script; also gives e2e tests products              |
| 7   | Build             | `npm run build`          | Anything that breaks `next build`                                |
| 8   | Install Chromium  | `npx playwright install` | (setup)                                                          |
| 9   | Browser tests     | `npm run test:e2e`       | Broken pages or admin screens, against the **production** server |

Steps 2 to 7 run even if an earlier one failed (only a failed `npm ci` stops
everything), so one run lists every problem. The job still fails if any step
failed. Step 9 needs steps 6 and 7 to have passed.

Finally, the **CI result** job turns the six Test jobs into one pass/fail
status. That's the check to require in branch protection (below).

### Environment on CI

There is no `.env` on a CI machine (it's git-ignored). The workflow sets
throwaway values instead, at the top of `ci.yml`:

| Variable                  | CI value                                               |
| ------------------------- | ------------------------------------------------------ |
| `DATABASE_URL`            | `file:./online-store.ci.db` (deleted with the machine) |
| `PAYLOAD_SECRET`          | a fixed dummy string, not a real secret                |
| `NEXT_PUBLIC_SERVER_URL`  | `http://localhost:3000`                                |
| `NEXT_TELEMETRY_DISABLED` | `1`                                                    |
| `CI`                      | `true` (set by GitHub itself)                          |

When a feature needs a **real** secret on CI (for example a Stripe test key in
Phase 3), add it under the repository's **Settings → Secrets and variables →
Actions** and read it in the workflow as `${{ secrets.STRIPE_SECRET_KEY }}`.
Never write a real key into a workflow file.

### Why e2e tests use the production build on CI

With `CI=true`, `playwright.config.ts` starts `npm run start` (the output of
`npm run build`) instead of `npm run dev`:

- It tests what would actually be deployed.
- Pages don't compile on first visit, so tests are faster and less flaky.
- It never reuses a server that happens to be running.

Locally nothing changes: `npm run test:e2e` still uses (or starts) the dev
server.

---

## Reading the results

- **On a pull request**: the checks box at the bottom of the
  **Conversation** tab lists each job with ✅ or ❌. Click **Details** on a
  failed one to open its log.
- **Annotations**: ESLint, TypeScript, Vitest and Playwright failures are also
  shown inline on the **Files changed** tab, on the line that caused them.
- **Summary table**: each run's summary page (Actions tab → the run) has a
  table per OS and Node version showing which steps passed, failed or were
  skipped.
- **Playwright report**: when browser tests fail, the run's **Artifacts**
  section has `playwright-report-<os>-node<version>`. Download and unzip it,
  then open it with:

  ```powershell
  npx playwright show-report path\to\unzipped\playwright-report
  ```

  It includes a trace of each retried test: every step, network request and a
  screenshot of the page at each moment.

- **README badge**: the CI badge at the top of `README.md` shows the latest
  result for the branch it points to.

## Reproducing a CI failure on your machine

Run the same commands in the same order. On Windows (PowerShell):

```powershell
npm ci                       # exactly what CI installs (deletes node_modules first)
npm run format:check         # fix with: npm run format
npm run lint
npm run typecheck
npm run test:int
npm run build
# e2e against the production build, like CI:
$env:CI = 'true'; npm run test:e2e; Remove-Item Env:CI
```

macOS / Linux / Git Bash: same, but the last line is
`CI=true npm run test:e2e`.

Note that local runs use your `.env` and your `online-store.db`, while CI uses
the throwaway values above and a freshly seeded database. If a test passes
locally but fails on CI, data is the first suspect.

If it only fails on one OS or one Node version, the job name tells you which.
Check `node -v` locally and switch versions (for example with
[nvm-windows](https://github.com/coreybutler/nvm-windows) or
[fnm](https://github.com/Schniz/fnm)) to reproduce it.

---

## Pull request titles

`pr-title.yml` fails a pull request whose title isn't a Conventional Commit,
for example `feat(cart): add delivery options`. Allowed types: `feat`, `fix`,
`docs`, `test`, `refactor`, `style`, `perf`, `build`, `ci`, `chore`, `revert`
(see [CONTRIBUTING.md](../CONTRIBUTING.md)). Edit the title and the check
re-runs on its own; no push needed.

## CodeQL (security scanning)

`codeql.yml` runs GitHub's CodeQL analysis on the TypeScript/JavaScript source,
on the same pushes and pull requests as CI, plus every Monday morning on
`main` (so new vulnerability patterns are checked against unchanged code). It
reads the code without running it, looking for things like cross-site
scripting, injection, open redirects, unsafe regular expressions and leaked
secrets. It uses the `security-extended` query suite, which matters once the
store handles orders, addresses and payments.

- Results appear on pull requests as a **CodeQL** check with annotations on
  the changed lines, and in full under the repository's **Security** tab →
  **Code scanning**, each with an explanation and how to fix it.
- A finding you've checked and judged harmless can be dismissed there ("False
  positive" or "Used in tests"), with a reason.
- Generated files and `tests/` are skipped (`.github/codeql/codeql-config.yml`).
- This is CodeQL's "advanced setup" (a workflow file in the repo). Don't also
  turn on "default setup" in Settings → Code security; GitHub allows only one.

`.github/dependabot.yml` makes GitHub open pull requests that update
dependencies, every Monday at 6 AM Pacific:

- **npm packages**, grouped so related packages arrive in one PR:
  `payload` (all `@payloadcms/*`, which must share one version), `nextjs`,
  `react`, `testing`, and `dev-tooling` (other dev-only minor/patch updates).
  Major updates outside those groups come one PR each.
- **GitHub Actions** used by the workflows, in one PR.
- A **cooldown**: a release must be a few days old (two weeks for a major)
  before it's proposed. Bad or malicious npm releases are usually pulled
  within that window. Security fixes skip it.
- `@types/node` stays on the oldest supported Node line (22).

> GitHub only reads `dependabot.yml` from the default branch (`main`), so
> these PRs start once the Next.js work is merged into `main`.

Handling a Dependabot PR:

1. Wait for CI. Green means the update didn't break anything the tests
   cover.
2. Skim the release notes linked in the PR description, especially for a
   major version.
3. For Payload or Next.js updates, also pull the branch and click through the
   admin and the store (`npm ci`, `npm run dev`).
4. Merge, or comment `@dependabot ignore this major version` to skip it.

## GitHub settings to turn on (one-time, repository owner)

CI reports problems but can't block anything until branch protection requires
it.

**Branch protection** (Settings → Branches → Add branch ruleset, or "Add
classic branch protection rule"):

1. Target branch: `main` (repeat for `feature/nextjs-payload` while other
   work merges into it).
2. Enable **Require a pull request before merging**.
3. Enable **Require status checks to pass**, then add:
   - `CI result`
   - `Conventional Commit title`
   - `Analyze (javascript-typescript)` (CodeQL; optional but recommended)
4. Enable **Require branches to be up to date before merging** (optional:
   stricter, but means re-running CI after every merge into the target).
5. Enable **Block force pushes**.

The checks only appear in the search box after they have run at least once
(they have, on the pull request that added them).

**Dependabot security alerts** (Settings → Code security): enable
"Dependabot alerts" and "Dependabot security updates". These open PRs for
known vulnerabilities right away, independent of the weekly schedule.

---

## Changing the pipeline

- **Add a check**: add a step to the Test job in `ci.yml` with the same
  `if: ${{ !cancelled() && steps.install.outcome == 'success' }}` guard, give
  it an `id`, and add a row for it to the "Write job summary" step.
- **Add or drop a Node version** (e.g. 28 when it becomes LTS): edit
  `matrix.node`, and keep it in step with `engines` in `package.json`. Branch protection
  needs no change, since it requires `CI result`.
- **Speed**: the jobs run in parallel; each takes about 2 minutes on Linux
  and 3 to 4 on Windows (most of it `npm ci` and `next build`). The
  repository is public, so GitHub-hosted runner minutes are free. If the
  repository is made private, Windows minutes count double against the free
  monthly allowance; keeping only the newest Node on Windows (an `exclude:`
  entry in the matrix) cuts the Windows cost by two thirds.
- **Validate edits**: the Actions tab shows YAML errors when a workflow file is
  invalid. VS Code's "GitHub Actions" extension (`github.vscode-github-actions`)
  checks workflow files as you type.
