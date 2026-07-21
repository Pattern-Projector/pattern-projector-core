---
name: Snapshot Testing Rule
description: Guidelines and workflow for writing, generating, and updating visual Playwright snapshot tests.
---

# Snapshot Testing Rule

When adding or updating Playwright visual snapshot tests (`*.spec.ts`):

1. **New Snapshots Generation**:
   - Whenever a new snapshot test (`expect(page).toHaveScreenshot(...)`) is added, immediately execute `npx playwright test [spec-file] --update-snapshots` with `BypassSandbox: true` to generate the new baseline snapshot artifact.

2. **Snapshot Updates & Diff Inspection**:
   - **MANDATORY**: When modifying UI code or renaming spec file resources, ALWAYS run the tests WITHOUT `--update-snapshots` first to identify any visual diffs or failing assertions.
   - **Walkthrough Diff presentation**: Copy the generated `expected.png`, `actual.png`, and `diff.png` from Playwright's `test-results` directory to the conversation's artifacts directory. Document the comparison by stacking these screenshots vertically (under separate headers for Expected, Actual, and Visual Diff) inside `walkthrough.md` to ensure they are displayed at maximum width.
   - Present this visual difference results to the user for comparison. Do NOT run `--update-snapshots` until the user confirms the diff looks correct or requests the update.
   - Run `--update-snapshots` with `BypassSandbox: true` only after validation or direct user instruction.

3. **Verification**:
   - Always verify that all test suites pass after snapshot updates.
