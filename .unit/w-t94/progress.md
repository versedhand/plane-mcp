T-94 — scope issue writes and verify assignments and labels
status: complete (sandbox checks only)
Read the brief, project documentation, standards and branch history. No prior ledger was present.
Confirmed all five faults and the same unsafe state fallback on completion.
Isolated senders and ran the existing write suite. All 27 cases passed.
Added nine cases. Seven failed on the original implementation including both false receipts.
Ruling: Remove both workspace state fallbacks because states belong to projects. A project without a completion state will need one configured.
Ruling: Use the one-file sandbox exception because the runner requires remote execution. Other suites remain unchecked.
Shared explicit project state validation and scoped assignee resolution to active membership. The four lookup regressions now pass.
Grouped issue and relation changes in one SQL transaction. The injected insert failure now triggers rollback and release.
Unified the update receipt across both write paths. Read back active IDs for requested fields and compare sets including explicit clears.
Updated the README and tool help. Confirmed the built server returns the new descriptions through tools/list.
Ruling: Rebuilt the tracked dist runtime because the installed server runs it directly. Omitting it would leave the old behavior in use.
Replayed the final test file against the original source in isolation. The same seven regressions failed.
Passed 36 of 36 collected under nice -n 19 node_modules/.bin/vitest run src/update-description.test.ts with isolated fakes. Nine more cases than baseline.
Passed npm run build and git diff --check. The full suite and live behavior were outside the sandbox checks.
