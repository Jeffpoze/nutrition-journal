# NutriJournal build workflow

## Start a change

1. For a feature with a product decision, fill in the build brief below. If the outcome is uncertain, compare two small versions of the same user task under the same conditions. For a focused fix, start with the observed behavior, expected behavior, and reproduction.
2. Trace the action from the screen to the code that owns the state. For a change across screens, storage, sync, or integrations, sketch two approaches and choose who owns each state change.
3. Deliver one complete journey. Give one owner the shared changes. Run independent work in parallel when each task has its own files or deliverable and the owner can integrate the results. Research, copy, and test preparation are candidates.
4. Run the relevant checks in [verify-nutrijournal](.agents/skills/verify-nutrijournal/SKILL.md). For UI changes, follow the Studio UI/UX gate in [AGENTS.md](AGENTS.md). Run `unslop` on changed documentation or release notes.
5. Review the running build when behavior changes. Record the build, checks and evidence, issues found, and the next decision. If a defect recurs, add a check that catches it. Review time to a usable build and rework before expanding parallel execution.

## Build brief

| Field | Fill in |
| --- | --- |
| User and job | [Who is trying to do what?] |
| Uncertainty and success signal | [What must we learn and what will we observe?] |
| Prototype comparison | [Options, timebox, same task and fixtures, observed result, decision] |
| First complete journey | [Known starting state, action, visible outcome, recovery or persistence] |
| Scope and deferred items | [What belongs in this build and what can wait] |
| Owner and handoffs | [Integration owner, reviewer, independent tasks, and evidence due at handoff] |
| Acceptance | [Exact command or steps, expected state, and where to capture evidence] |

## First-run example

Verify the existing diary-to-pantry journey before changing it. Using a test build and a synthetic pantry with six eggs, log two eggs in the diary with **Use pantry stock** enabled. Expect one two-egg diary entry and four eggs in the pantry. Fully close and reopen the app and check both states again. Remove the test entry and verify that it disappears and the pantry returns to six eggs. Reopen and verify the same state. Use the existing pantry and storage tests for fast feedback and record the actual device result separately.

If we later consider changing the pantry control, compare the two designs with the same item, amount, and task. Observe whether someone can predict the deduction and confirm the result without assistance. Select the design after reviewing those observations.

## Build handoff

- **Build and environment** [Commit, device or simulator, and synthetic fixture]
- **Test results** [Commands, pass or fail, and logs]
- **In-app results** [Steps, observed state, and screenshot or recording if useful]
- **Issue** [Reproduction, expected result, observed result, and evidence]
- **Next decision** [Continue, revise, or defer, with reason and owner]

## pstack in Codex

This checkout includes Lauren Tan's `unslop`, `technical-writing`, and `tdd` skills. Use them by name in Codex. The source is pinned to [cursor/plugins at 6806285](https://github.com/cursor/plugins/tree/6806285baa693aa11896f68bdb1b9d12d54ff779/pstack). See the [MIT license](.agents/skills/PSTACK-LICENSE). The steps above adapt pstack's planning and review practices to this repository. The verification skill supplies NutriJournal's commands and device scenarios. Cursor's full pstack plugin is a separate installation for teams that use Cursor.

## UI review reference

[Itesh Jain's unslop-ui](https://github.com/initeshjain/unslop-ui/blob/508c7de9caa92effd754d10ab4d65646e26ad9ca/SKILL.md) is the reference for the 83-rule visual audit. Use the checklist with the Studio UI/UX gate and the approved NutriJournal design tokens in [docs/DESIGN.md](docs/DESIGN.md). For native screens, review captures from the relevant Android or iOS builds at the target device sizes. Use the pstack `unslop` skill for prose.
