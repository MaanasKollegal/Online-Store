# Contributing

How changes get into this repository. These rules apply to everyone, including
AI assistants working on the code.

## Branches

| Branch                          | Purpose                                                                             |
| ------------------------------- | ----------------------------------------------------------------------------------- |
| `main`                          | Always working. Only changes that were reviewed (through a pull request) land here. |
| `feature/<topic>`               | New functionality, e.g. `feature/cart`, `feature/stripe-checkout`.                  |
| `fix/<topic>`                   | Bug fixes.                                                                          |
| `docs/<topic>`, `chore/<topic>` | Documentation or tooling only.                                                      |
| `django-prototype`              | The earlier Django version, kept for reference. Not merged into `main`.             |

Workflow:

```powershell
git switch main
git pull
git switch -c feature/my-change
# ...work, commit in small steps...
git push -u origin feature/my-change
# open a pull request into main on GitHub
```

Keep a branch focused on one thing. Each phase of the store is one feature
branch and one pull request.

## Commit messages: Conventional Commits

Format: `type(scope): summary in the imperative`, under ~72 characters, then a
blank line and a body explaining **why** when it isn't obvious.

| Type       | Use for                                     |
| ---------- | ------------------------------------------- |
| `feat`     | Something a shopper or the admin can now do |
| `fix`      | A bug fix                                   |
| `docs`     | Documentation only                          |
| `test`     | Adding or fixing tests                      |
| `refactor` | Code change with no behaviour change        |
| `style`    | Formatting only                             |
| `perf`     | A change that makes something faster        |
| `build`    | Dependencies, build or tooling config       |
| `ci`       | GitHub Actions workflows, Dependabot        |
| `chore`    | Housekeeping (gitignore, editor settings)   |
| `revert`   | Undoing an earlier commit                   |

Common scopes: `storefront`, `catalog`, `admin`, `cart`, `checkout`, `seed`,
`deps`. Examples from this repo:

```text
feat(storefront): add home, collection, product, search and about pages
feat(admin): use Payload's built-in avatar instead of Gravatar
build(lint): use eslint-config-next's flat configs
```

One logical change per commit. If the summary needs "and", consider two
commits.

## Before you push

Run these; all must pass:

```powershell
npm run format:check   # fix with: npm run format
npm run typecheck
npm run lint
npm run test:int
```

and, for changes to pages or the admin, `npm run test:e2e` (with sample data:
`npm run seed`).

CI runs all of these again on GitHub, plus a production build and the e2e
tests, on Linux and Windows with Node 22, 24 and 26 (see
[docs/CI.md](docs/CI.md)). Running them locally first just saves a round trip.

If you changed a collection, field or global:

1. `npm run generate:types` and commit the updated `src/payload-types.ts`.
2. If you added custom admin components, `npm run generate:importmap` and
   commit `src/app/(payload)/admin/importMap.js`.
3. Mention the schema change in the pull request (once the project uses
   migrations, include the migration file).

## Line endings

`.gitattributes` makes Git use LF line endings for text files on every OS,
including Windows, so Prettier and CI agree with your editor. VS Code handles
LF fine. If you cloned on Windows before `.gitattributes` existed, the
comment at its top has a one-time command to convert your copy.

## Never commit

- `.env` or any file with secrets (API keys, `PAYLOAD_SECRET`, Stripe keys).
  Add new variables to `.env.example` with a placeholder and a comment instead.
- `*.db` (the store's data) and `media/` (uploaded photos).
- `node_modules/`, `.next/`, test reports.

`.gitignore` covers all of these; check `git status` before committing anyway.

## Pull requests

- Title in Conventional Commit style, e.g. `feat(cart): guest cart and delivery options`.
  The **PR title** check fails otherwise; edit the title and it re-runs.
- Description: GitHub pre-fills it from `.github/pull_request_template.md`
  (what and why, how it was tested, screenshots, schema or env changes, and a
  checklist). Fill in each section.
- **CI must be green** before merging. If a check fails, open its
  **Details** link; [docs/CI.md](docs/CI.md) explains how to read and
  reproduce failures.
- Dependabot PRs (`build(deps): ...`, `ci(deps): ...`) are handled the same
  way: green CI, skim the release notes, merge. See docs/CI.md → Dependabot.
- Prefer **squash merging** only when the branch's commits are messy; otherwise
  keep the individual commits, since they document how the feature was built.
- Delete the branch after merging.

## Code style

- TypeScript everywhere, `strict` mode. Avoid `any`; use the generated types
  from `src/payload-types.ts`.
- Prettier formats on save in VS Code (`.prettierrc.json`); ESLint fixes on
  save.
- Server Components by default. Add `'use client'` only to components that
  need state, effects or browser events, and keep them small.
- All storefront database reads go through `src/lib/queries.ts`, which applies
  the visibility rule. Don't call `payload.find` on products from pages
  directly.
- Comment the **why**, not the what. Public helpers get a short doc comment.
