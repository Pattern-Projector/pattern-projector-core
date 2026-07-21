# Testing Rules

1. **Test & Snapshot Requirement**: Always add or update unit tests (Vitest) and UI visual snapshots (Playwright) whenever fixing a bug or adding a new feature.
2. **Test-Driven or Test-Accompanied Development**: New features and major refactors must be accompanied by appropriate tests. 
3. **Frameworks**:
   - Use **Vitest** for isolated unit testing of logic, math, and independent utilities.
   - Use **Playwright** for UI, integration, and visual regression testing.
4. **No Uncovered Logic**: All core utilities (like parsing, math, transformations) should have unit tests.
5. **Visual Verification**: Use Playwright to verify that DOM modifications and component extractions do not visually break the user interface.
6. **Always Green**: The test suite must be fully green before moving on to new features.
