---
description: Architectural guidelines for pattern-projector-core
---
<RULE[pattern-projector-architecture]>
When working on the `pattern-projector-core` repository, strictly adhere to the following architectural guidelines:
1. **Vanilla JS/DOM Only**: Maintain a strict vanilla JS/DOM approach. Do NOT introduce or suggest third-party state libraries (e.g., Redux, MobX, signals libraries) or UI frameworks (e.g., React, Vue).
2. **Componentization**: Break down UI views into small, composable functions located in the `src/components/` folder instead of creating massive closures in view files.
3. **State Management**: Avoid module-level variables (`let variableName;` outside of functions) for local view state. Use isolated state objects or integrate state predictably with `src/state.ts` to prevent closure and navigation bugs.
4. **Logic Separation**: Isolate complex math and business logic by placing it into engine/utility files (e.g., `src/views/*-engine.ts` or `src/lib/`) rather than mixing it within the UI render functions.
</RULE[pattern-projector-architecture]>
