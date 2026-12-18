<!--
  Thanks for the PR! GitHub pre-fills this template for every new pull request.
  Fill in each section; delete a section only if it truly doesn't apply.

  Title: Conventional Commit style, e.g. `feat(cart): guest cart and delivery options`.
  The "PR title" check fails if it isn't. Rules: CONTRIBUTING.md.
-->

## What and why

<!-- What does this change, and why is it needed? Link any issue: "Closes #12". -->

## Type of change

<!-- Tick one. It should match the type in the PR title. -->

- [ ] `feat`: something a shopper or the admin can now do
- [ ] `fix`: a bug fix
- [ ] `docs`: documentation only
- [ ] `test`: tests only
- [ ] `refactor` / `style`: no behaviour change
- [ ] `build` / `ci` / `chore`: dependencies, tooling, CI or housekeeping

## How it was tested

<!--
  What you ran and what you clicked through by hand. CI runs the automated
  checks on Linux and Windows; list anything it can't cover (e.g. "uploaded a
  20 MB photo in the admin", "checked the page on my phone").
-->

## Screenshots

<!-- For anything visual: before / after, desktop and mobile. Delete if not visual. -->

## Database and config changes

<!--
  - Changed a collection, field or global? Say which, and confirm types were regenerated.
  - New environment variable? Name it here and add it to .env.example.
  Write "None" if neither.
-->

## Checklist

- [ ] The PR title follows Conventional Commits.
- [ ] `npm run format:check`, `npm run lint`, `npm run typecheck` and `npm run test:int` pass locally.
- [ ] `npm run test:e2e` passes locally (for changes to pages or the admin).
- [ ] Changed a collection or field: ran `npm run generate:types` and committed `src/payload-types.ts`.
- [ ] Added custom admin components: ran `npm run generate:importmap` and committed the import map.
- [ ] No secrets, `.env`, `*.db` or `media/` files are included.
- [ ] Docs (README, `docs/`) are updated if behaviour or setup changed.
