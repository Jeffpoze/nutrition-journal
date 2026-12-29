# Design direction

Evergreen dark mode with a lime accent, built around the notebook-and-leaf mark. The app opens to a quick read of the day, with detail one tap away.

## Palette

Defined as `colors` in `src/theme.js`. Use these tokens rather than new hex values.

| Token | Value | Use |
|---|---|---|
| `background` | `#0E1915` deep evergreen | Screens, bottom navigation, text on lime |
| `surface` | `#1B2A24` pine | Meal groups, nutrient cards, chart panels |
| `elevated` | `#263A31` forest | Sheets, filters, selected rows, secondary buttons |
| `border` | `#40594C` muted pine | Dividers, field outlines, card edges |
| `text` | `#F3F7F0` soft cream | Titles, food names, key numbers |
| `secondary` | `#C0CEC4` soft sage | Units, dates, sources, secondary labels |
| `accent` | `#C6F78C` leaf lime | Log food, selected controls, weight trend line |
| water (planned) | `#8CCBF4` cool blue | Hydration progress and quick adds |
| `review` | `#F2C477` warm amber | Possible duplicates, partial totals, sync issues |

- Use lime sparingly. On Today, **Log food** is the strongest lime element. Keep data in cream and sage.
- Never rely on color alone: pair status colors with text or an icon.
- Dark text on filled lime buttons.

## Type, layout, motion, accessibility

- Inter for labels and body (planned; system font until then). Tabular numerals for calories, macros and weigh-ins. Numbers carry the hierarchy.
- 8-point spacing, about 20 px side padding, 16–20 px card corners. Dividers between meal rows keep the diary compact.
- Short transitions for opening the log sheet, expanding meals and changing ranges. Light haptic on a successful scan or save. Respect reduced motion.
- Tap targets at least 48 × 48. Respect system text size. Verify contrast on both phones. Label every control for screen readers.

## Principles from the design references

Drawn from Make Interfaces Feel Better, Hallmark, UI UX Pro Max and Mobile App UI Design.

- **Type scale:** at most four sizes (44 hero numbers, 24 titles, 16 body, 13 captions) and three weights (400, 600, 800). Values outweigh labels: "142 g" is larger than "Protein".
- **Surfaces:** cards are lighter than the canvas; elevation is lightness, not shadow or glow. Nested corners are concentric (outer radius = inner radius + padding).
- **Touch:** primary actions sit in the thumb zone above the tab bar. Pressables scale to 0.96 on press. Targets are at least 48 × 48.
- **Selection over typing:** meal chips, serving chips (½, 1, 1½, 2) and recent foods before any text field. Search is never blank: it opens on recents and favorites.
- **States:** every list has an empty state that names what is empty and offers one action. Removal runs at once with Undo instead of a confirm dialog.
- **Peak and end:** saving a food and reaching a protein or fiber goal get a short check and a light haptic. No confetti, no glow.
- **Motion restraint:** no animation on high-frequency taps beyond the press scale. Reduced motion turns it off.

## Branding

- Launcher icon: the notebook-and-leaf mark (`assets/icon.png`, Android adaptive foreground in `assets/adaptive-icon.png`).
- The **NutriJournal** wordmark is for onboarding and About. Daily screens use descriptive titles such as **Today** and **Progress**.
- The installed app name is still **Nutrition Journal**. Changing it is a separate decision.

## Screens

| Screen | Design |
|---|---|
| Today | Date and a large calories-logged number. Protein and fiber side by side, carbs and fat below. Compact meal rows. **Log food** and **Scan barcode** within thumb reach. Later: water, latest weight, today's workout. |
| Diary | Compact date picker, expandable meal groups. Rows show portion and calories; source (e.g. Cronometer) in the entry detail. Missing data beside the total, e.g. "3 foods missing calories". |
| Log food | Bottom sheet with Scan, Search and Manual entry at similar prominence, plus recent foods. After a scan, go straight to product and serving with a clear **Save to Breakfast** button. |
| Progress | Latest weigh-in and change since a chosen start. Raw weigh-ins as muted dots, 7-day trend as a lime line. Easy "Since October" or custom range. Body composition in its own section with source and units. Later a Training section. |
| Settings | Cronometer imports, Apple Health, device sync with last successful sync in plain language, backup and restore. Duplicate review gets its own screen with a clear decision per match. |

Navigation: four tabs, Today, Diary, Progress and Settings, the same on iPhone and Pixel. Design Today and Log food first: scan → adjust serving → save → see totals update.

## Training

- The Lazy Bowflex Workout (Mon/Wed/Fri) is the default routine and can be edited: name, days, time, exercises and their order. Past sessions keep the exercises they had.
- Checklist completion with optional reps and resistance per set, a 45-second rest countdown after each set, last performance beside each exercise, and a full per-exercise history with the heaviest set. In-progress sessions survive closing the app.
- Walks are logged by hand (minutes, optional distance); steps keep coming from Apple Health.
- Exercise is shown separately from nutrition. Calories logged stay food intake; estimated burn never raises the food budget.

## v0.4 additions

- **Today** leads with the rings, then Next up (protein to go, a dose that's due, the workout), then meals, water, the day's note and body stats.
- **Food scale:** a live gram readout with a clear steady state (white text, a light tap, a VoiceOver announcement); the button to use the weight only unlocks when steady. Grams are what's logged; the scale's own unit is shown as a caption.
- **Doses** never suggest amounts or timing. The schedule only records what the prescriber set, to drive the reminder and the one-tap log.
- **Body scans** show values exactly as the scale app's report wrote them. Nothing is estimated or recomputed.
- Tap targets are at least 44 pt (chips and segments included); text scales up to 2× (hero numbers 1.3×).

## Companion visual preview

Preserve the notebook-and-leaf identity, existing bundle IDs, database, goals, units, health source labels and all screens. Four main tabs use one 230 ms entrance transition with reduced-motion support; the active tab has a clear selected surface. Shared progress bars interpolate only the displayed ratio. The dashboard stacks its rings and bars on narrow or large-text displays and keeps unknown nutrition explicit for TiKwit food records. Settings explains pairing the existing vault with TiKwit. This is an isolated preview: physical iPhone and Pixel design approval and regression QA are required before release.
