# Project agent instructions

<!-- STUDIO-UI-UX:BEGIN -->
## Mandatory Studio UI/UX quality gate (v2.0)

Apply the installed `studio-ui-ux` skill automatically to every new or changed user-facing or developer-facing interface, including games, HUDs, menus, apps, websites, tools, dashboards, installers, prototypes and indirect UI changes. Do not wait for an explicit invocation or ask for a separate routine polish pass. Include this requirement in delegated UI work. For non-UI tasks mark the gate not applicable; do not introduce unrelated UI work.

Before implementation, read the skill and its project/system, anti-slop, and review references. Always preserve the project's own approved visual language, art direction, typography, palette, layouts, game feedback, purposeful effects, controller mappings, data contracts and existing functionality. Do not impose a generic minimalist style. Safety, accessibility, explicit user instructions, approved design intent and native platform conventions govern each decision. Do not modify locked designs, unrelated functionality or production state without authorization.

Apply all relevant 83 anti-slop checks across color/surfaces, typography/formatting, icons/imagery/charts, layout, copy/real data, components/states, motion/performance and accessibility/localization. If the full skill cannot be loaded, apply these minimum requirements, record the missing full audit as pending, and do not claim production readiness:
- Use purposeful palette, hierarchy, imagery, spacing, alignment, typography and component consistency; remove meaningless decoration and generic templates while preserving approved identity.
- Keep necessary content, real data, truthful status/progress, clear actions, accessible labels, focus and contrast; distinguish loading, empty, error, offline and stale states; never invent metrics or features.
- Preserve functional controls, permissions, data, navigation, localization and save state. Use purposeful motion, reduced-motion alternatives and stable layouts; protect platform-specific accessibility and performance budgets.
- Verify actual rendered interfaces and critical interactions using relevant desktop/phone/tablet breakpoints or native/game targets, including gamepad, handheld, ultrawide, safe areas and supported languages as applicable. Compare matched baseline/final captures and retest changes.
- Record applicable checks as PASS, FAIL, PENDING or justified N/A; fix authorized defects and report missing evidence or material blockers. Never claim a production-ready UI with unresolved required checks. Keep routine review silent; ask only for material scope/identity changes, standalone audit approvals, or blocked decisions. Audit-only work is read-only.

Existing project-specific instructions and approved decisions remain in force.
<!-- STUDIO-UI-UX:END -->

## Build and verification

Use [BUILD.md](BUILD.md) for features that need a product decision, a prototype comparison, or work across several areas. For a focused bug, record the reproduction and the expected behavior, then run the closest existing check.

- Trace the user action through the state it changes before editing. Check storage, sync, and pantry effects when the change crosses those boundaries.
- Use the repository's `tdd` skill for a bug with a practical failing test. Use `unslop` for a prose review of changed documentation and release notes. The Studio UI/UX gate above covers interface changes.
- Use [verify-nutrijournal](.agents/skills/verify-nutrijournal/SKILL.md) to select tests and record the evidence before handoff. Report launch, in-app behavior, and automated tests by the evidence each produced.
