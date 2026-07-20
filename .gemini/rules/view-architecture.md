---
name: View Separation Rule
description: Defines the required three-module architecture for major views in the Pattern Projector app to keep things simple and consistent.
---

# View Separation Rule for Pattern Projector
Always structure major views using three distinct modules to keep things simple and consistent:

- `[view].ts`: Acts strictly as the orchestrator to assemble the UI elements and wire them up.
- `[view]-engine.ts`: Holds the primary business logic, heavy lifting, state management, and computations.
- `[view]-interaction.ts`: Handles all pointer events, gesture delegations, keyboard shortcuts, and view manipulation actions.

Do not create massive monolithic view files. Stick strictly to this separation of concerns.
