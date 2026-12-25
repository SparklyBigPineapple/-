# Personal Project Hub UI/UX Phase 1 Baseline

## Status

This document records the code and browser audit completed before UI changes.
The production build `stage4-b24968fd5e53` was audited across 13 pages and four
viewports (1440, 1280, 1024 and 390 px). The repeatable script is
`scripts/ui-audit.mjs`; evidence is in `ui-audit-baseline/`.

## Page inventory

| Area | Route | Existing UI |
| --- | --- | --- |
| Login | `/login` | Authentication form with a decorative preview |
| Dashboard | `/dashboard` | Statistics, project overview, recent items, shortcuts, activity and categories |
| Project center | `/projects` and filtered variants | Grid/list/compact view, search, filters and actions |
| Project detail | `/projects/:id` | Header, overview, stack, environment, links and related records |
| Create/edit | `/projects/new`, `/projects/:id/edit` | Multi-section project form |
| Categories | `/categories` | Search, create/edit and project counts |
| Tags | `/tags` | Search, color, usage counts and associated projects |
| Local projects | `/local-projects` | Registered local paths and project actions |
| Monitoring | `/monitoring` | Status checks, history, indicators and run actions |
| Resources | `/resources` | Resource registry and access actions |
| Activity | `/activity` | Recent activity list |
| Settings | `/settings` | Setting groups, controls and disabled future options |
| Workspace | `/workspace/:id` | Browser-like shell with tabs, navigation and address bar |
| Not found | fallback route | Centered card with return action |

## Confirmed audit findings

### Design foundations

- Typography is too small for sustained use. Core interface text commonly sits
  between 9 and 11 px, while page headings are disproportionately larger.
- Semantic color variables exist, but many borders, backgrounds and state
  colors remain hard-coded. As a result, similar controls do not share one
  visual language.
- Corner radii vary between 3 and 9 px without a hierarchy.
- Spacing and density vary between adjacent toolbars, cards and form sections.
- Focus states are incomplete, and global keyboard focus treatment is not
  consistently defined.
- Reduced-motion support exists but must be preserved and extended for any new
  transitions.

### Layout and information architecture

- Dashboard gives six statistic cards nearly equal weight, which obscures the
  active project, health and latest activity. Most sections repeat the same
  bounded-card pattern.
- Project detail repeats descriptive information in the hero and overview, and
  treats unrelated metadata as equivalent card sections.
- Categories and tags are related management tasks but use separate,
  inconsistent visual structures.
- Workspace needs a distinct, dense application shell, but its control
  typography and feedback should align with the rest of the product.
- NotFound exists but is visually disconnected from the application's
  navigation and layout system.

### Components and interactions

- Search, select, segmented controls and action buttons do not share stable
  heights or focus treatment.
- Empty, loading, error and success states are implemented inconsistently.
- The global search shortcut label describes behavior that is not obvious from
  the control itself.
- Three project view modes are supported but the content layout does not
  communicate the difference strongly enough.
- Login contains a hard-coded fictional project preview and pre-filled
  credentials. This conflicts with the product's requirement to use real data
  and makes deployment-specific authentication look inconsistent.
- Settings contains disabled future features; the visual treatment and copy
  should make that limitation explicit rather than making them look broken.

### Browser evidence

- 52 page/viewport combinations completed with no browser console or API
  errors, and no page-level horizontal overflow. This proves the baseline is
  stable; it does not make the visual issues below acceptable.
- Every combination contains text below 12 px. Nine px is common for metadata
  and some operational copy is only 8 px.
- Activity contains 329 of 347 text nodes below 12 px. Project detail contains
  113 of 137, and Dashboard contains 66 of 96.
- Workspace tab titles are clipped at all four widths. Dashboard project names
  clip at 1024 px. Local project names and URLs clip at 390 px.
- At 390 px, the project detail title wraps into an orphaned character and the
  action region becomes visually bulky.
- Baseline screenshots:
  [1440 Dashboard](ui-audit-baseline/1440-dashboard.png),
  [1440 Projects](ui-audit-baseline/1440-projects.png),
  [1440 Project detail](ui-audit-baseline/1440-project-detail.png),
  [1440 Tags](ui-audit-baseline/1440-tags.png),
  [1024 Dashboard](ui-audit-baseline/1024-dashboard.png),
  [390 Dashboard](ui-audit-baseline/390-dashboard.png),
  [390 Project detail](ui-audit-baseline/390-project-detail.png).
- Raw measurements: [metrics.json](ui-audit-baseline/metrics.json).

### Prioritized issue list

| Priority | Page / area | Finding | Proposed resolution |
| --- | --- | --- | --- |
| P1 | Global | Repeated 8–10 px text prevents comfortable reading | Adopt a 12/13/14 px compact scale and 26–30 px page titles |
| P1 | Dashboard | Six equal statistic cards and repeated bounded sections flatten hierarchy | Combine operational metrics into one status band; emphasize projects and activity |
| P1 | Project detail | Description is duplicated, side information is over-cardified and the mobile title breaks poorly | One editorial overview, a contextual access rail and mobile-first title flow |
| P1 | Projects | Cards and controls are undersized; project title clips at 1024 | Increase card hierarchy, stable control heights and resilient wrapping |
| P1 | Categories / Tags | Related management tasks use unrelated visual structures | Shared flat management header/table language while retaining category icon cards |
| P2 | Workspace | Tabs clip and control labels are too small for a working application shell | Rebalance tab flexing, labels, nav density and loading/error feedback |
| P2 | Monitoring / Resources | Operational metadata is extremely small; history is hard to scan | Use readable rows, stronger status labels and clearer grouping |
| P2 | Login | Fictional preview, prefilled credentials and a decorative grid imply fake product data | Remove fictional preview/credential display while preserving authentication |
| P2 | Settings | Future options and form groups lack a clear state hierarchy | Clarify grouping, disabled affordances and status copy |
| P2 | Responsive | Breakpoint structure does not explicitly consider laptop and tablet widths | Add 1280/1024 rules and protect wrapping/overflow |
| P3 | Navigation | Top bar search shortcut label is ambiguous | Clarify search and command affordances without changing behavior |
| P3 | NotFound | Isolated page does not inherit the product shell | Bring it into the established visual language |

## Proposed design system

1. Use warm neutral page and surface tones with a restrained indigo brand
   accent, plus independent success, warning and danger semantics.
2. Establish a compact type scale: 12 px labels, 13 px table text, 14 px body,
   16–18 px section headings and 26–32 px page titles. Data numbers use tabular
   figures.
3. Use a 4 px spacing base with 8, 12, 16, 24, 32 and 48 px steps. Page
   sections use bands and rules more often than repeated cards.
4. Use 4 px controls, 6 px containers, 8 px dialogs and overlays. Keep shadows
   limited to menus and dialogs.
5. Standardize controls at 36 px and compact controls at 32 px, with visible
   hover, active, disabled and focus-visible states.
6. Preserve Lucide icons at 16/18/20 px and use them with concise labels for
   actions. Do not introduce emoji iconography.
7. Use skeleton or stable loading placeholders; empty and error states must
   offer a next action. Motion should use opacity and transform, and respect
   `prefers-reduced-motion`.

## Phased plan and impact

- Phase 2: update `src/styles.css` foundations, semantic tokens and shared
  control treatments.
- Phase 3: improve Dashboard, projects, project detail, tags and categories,
  changing markup only where hierarchy requires it.
- Phase 4: align resources, monitoring, activity, local projects, settings,
  login, workspace and NotFound with the same system.
- Phase 5: verify 1440, 1280, 1024 and 390 px layouts and interaction states.
- Phase 6: TypeScript/build, tests, API smoke checks and browser screenshots.

Expected impact is limited to frontend templates and styles. No backend, API
contract, authentication, database or production data change is planned. The
current database contains one real ECMS project and no demo seed data; the UI
work must not recreate or decorate it with fictional project data.
