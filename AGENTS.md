# AGENTS.md

## Mandatory rules

- Do not perform git commit, merge, or push without explicit permission or direct request (always require approval and propose the commit message before committing)
- For any code modification task, proactively draft and propose a commit message after completing and verifying the work (still wait for user approval before committing)
- Do not make a release — no version bump, tag, or merge into `main` — unless explicitly asked
- Verify before claiming completion: run the relevant commands and check the actual output
- Do not use Chinese or Japanese unless the user explicitly requests
- Frontend visual design: use StyleSeed (the styleseed pi package, ss-* skills) — ss-build to build, ss-review / ss-score / ss-verify to check before showing the result

## Frontend component structure

The `frontend/src/components/` tree is two trees in one directory:

- Shared UI vocabulary: `atoms/`, `molecules/`, `organisms/`, `templates/` — domain-agnostic, cross-domain by rule; never import domain code or domain vocabulary (props in, events out)
- Screen tree: `pages/<domain>/` — domain-specific components live inside their domain, never lifted into the atomic layers just because they are "components"
- One screen = one folder: when a screen gains private sub-components, give it `pages/<domain>/<screen>/` holding the page entry and its private files (e.g. `pages/record/archive/`); single-file screens stay flat (`pages/record/RecordAgreePage.tsx`)
- Promote a component to the shared layers only when a second domain actually needs it, not pre-emptively
- Dependency direction is one-way: `pages/<domain>/*` -> `organisms` -> `molecules` -> `atoms`; shared layers must never import `pages/<domain>/*`
- Small single-use helpers stay colocated (inline in the file that uses them); a non-component utility shared within a screen folder goes in a plain module (e.g. `archive/dash.ts`), not mixed with component exports in the same file (`react-refresh/only-export-components`)

## Frontend styling

- Conditional class names: use the `cn()` utility (`frontend/src/utils/cn.ts`) instead of template-literal string concatenation (`className={`...`}`)
- Tailwind CSS warnings: resolve Tailwind v4 `suggestCanonicalClasses` warnings in new or modified code (prefer shorthand opacity like `white/8` over `white/[0.08]`, `bg-linear-to-*` over `bg-gradient-to-*`, `shrink-0` over `flex-shrink-0`, and standard scale classes like `h-0.5` or `min-h-56` over arbitrary pixel values)
- Tooltips: use the shared `Tooltip` component (`frontend/src/components/atoms/Tooltip.tsx`) by default instead of native HTML `title` attributes in new or modified UI

## Git workflow

- Only commit, merge, or push when explicitly permitted or requested by the user
- Always write and propose the commit message for review before committing
- For any code modification task, automatically draft and propose a commit message at the end of the task after verification, without waiting for a separate prompt to write it
- `main` - default branch; only verified releasable commits
- `dev` - primary development branch
- `feat/*` - feature branches cut from `dev`, merged back with `--no-ff`
- `release/*` - cut from `dev` to prepare a release; lands in `main` as a squash merge
- Commit message convention:
  - Format: `<type>: <subject>` in English (e.g. `feat: add audio player controls`, `fix: resolve token expiry issue`)
  - Common types: `feat:`, `fix:`, `docs:`, `style:`, `refactor:`, `test:`, `chore:`
  - Do NOT include domain or layer prefixes like `[FE]`, `[BE]`, or scope parentheses (e.g. `feat(auth):`)
  - Use short imperative sentences in English, no emojis, no non-ASCII characters, no trailing period

## Docs

- Design docs: `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`
- Implementation plans: `docs/superpowers/plans/YYYY-MM-DD-<topic>.md`
- Design approved before implementation; plan written before touching code
- Product docs (`docs/*.md`, excluding `docs/superpowers/`): English-only, with a translation hint table at the top of the document
- Translation hint table: for ambiguous or important words, ask the user for the Korean term (user-prompted glossary); the pre-defined glossary is empty in this version and will be updated gradually.
