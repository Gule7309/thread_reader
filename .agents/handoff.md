## Current Status
- **Last Agent**: Codex
- **Active Directory / Branch**: C:\Users\USER\Desktop\GULE\thread_reader / feat/issue-1-collector
- **Task**: Implement Issue #1 local-only Threads saved-post collector and open a review PR.
- **Changed Files & Symbols**: extension/ (core parsing/merge/compare, scanner.scan, content adapter, popup); tests/; scripts/check.cjs; TESTING.md; README.md; CI.
- **Checks Run**: npm test: 10 passed (isolated Chromium MV3, DOM recycling/async loads/transient mutations, stop/recovery/storage errors); npm run check and git diff --check passed.
- **Next Step**: Owner review PR; run TESTING.md real-account checklist in Chrome and Edge before relying on archives.
- **Open Blockers / Gotchas**: No logged-in account validation. DOM heuristics and 12-second stable bottom are uncertain; matching passes never prove total coverage. No private feed data used.
