# Envelo — Zero-Based Envelope Budgeting

**Envelo** is a zero-based personal budgeting web application inspired by YNAB (You Need A Budget). This repository contains the complete product specification, domain model, UI/UX breakdown, user flows, and functional requirements.

The specification is based on a systematic audit of the modern YNAB web application (`Plan`, `Reflect`, `Accounts`, `Targets`, `Payees`, `Settings`, and `Display Options`).

## Core Philosophy (Zero-Based Budgeting)

Unlike traditional expense trackers that only look backward or forecast money you do not yet have, this application implements **zero-based envelope budgeting**:

1. **Give Every Unit of Money a Job** — Only money currently held in Cash/Budget accounts enters **Ready to Assign** and is allocated into spending/saving categories until Ready to Assign equals `0.00`.
2. **Embrace True Expenses** — Large, irregular, or annual expenses are broken into predictable monthly/weekly/yearly **Targets**.
3. **Roll With the Punches** — Overspending in one category is resolved by moving money from another category (`Move Money`), keeping the budget realistic.
4. **Age Your Money** — Track how long money sits in budget accounts between earning and spending (**Age of Money**) and assign money to future months.

## Documentation Index

| Document | Description |
| --- | --- |
| [01-functional-requirements.md](docs/01-functional-requirements.md) | Complete catalog of numbered Functional Requirements (`FR-001` – `FR-084`) grouped by module, with priority tiers (`MVP`, `P1`, `P2`) and acceptance criteria. |
| [02-domain-model-and-rules.md](docs/02-domain-model-and-rules.md) | Domain entities, Mermaid ER diagram, integer currency representation (milliunits), and exact accounting formulas (Ready to Assign, Available, Rollover, Credit Cards, Targets, Age of Money). |
| [03-screens-and-ui-spec.md](docs/03-screens-and-ui-spec.md) | Screen-by-screen UI/UX specification covering Navigation, Plan (Budget) grid, Right Inspector, Targets editor, Reflect reports, Accounts register, Modals, Display Options, and full Keyboard Shortcuts. |
| [04-user-flows.md](docs/04-user-flows.md) | Step-by-step end-to-end user journeys, edge cases, and state transitions. |
| [05-non-functional-and-scope.md](docs/05-non-functional-and-scope.md) | Non-functional requirements (precision, performance, undo/redo, security, accessibility, i18n) and phased implementation roadmap. |

## Repository Status

- **Phase 0 (Completed):** Site exploration, functional audit, domain modeling, and requirements specification.
- **Next Phase:** Architecture selection (tech stack, DB schema, API design) and MVP implementation.
