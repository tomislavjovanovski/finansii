---
applyTo: "frontend/**"
---
# Frontend rules (React, TypeScript, Vite, Tailwind, shadcn/ui)

- Stack: React Router, TanStack Query (server state), React Hook Form + Zod (forms), Recharts (charts). No global store unless justified; server state belongs in TanStack Query.
- Feature-based layout: `src/features/<module>/{components,hooks,api,routes}`; shared primitives in `src/components/ui` (shadcn) and `src/lib`.
- Money display goes through one formatter (`formatMoney(Money, locale)`); never do arithmetic on display strings or JS numbers. Amounts from the API are decimal strings (`{ amount: "1250.50", currency }`) handed to `Intl.NumberFormat` as strings.
- Reuse Zod schemas from the shared API contract; do not redefine DTO shapes by hand.
- Design tokens via Tailwind theme/CSS variables; support light and dark mode; responsive down to 360px. No hardcoded colors.
- Every list/chart has loading, empty and error states. Charts need accessible labels and a table/summary alternative.
- Demo data must show a persistent "Demo data" badge; never mix demo and real figures in one total without labeling.
- Accessibility: semantic HTML, keyboard navigation, visible focus, WCAG AA contrast.
- Never persist tokens/financial data in `localStorage`. Never log financial values to the console.
- Test components with React Testing Library (query by role/label); critical flows with Playwright.
