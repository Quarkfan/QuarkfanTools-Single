---
name: quarkfantools-arm64-release
description: Build, validate, document, and report a QuarkfanTools-Single macOS Apple Silicon release. Use when asked to package, release, rebuild a DMG/ZIP, calculate checksums, or verify a 2.x Single arm64 delivery.
---

# QuarkfanTools ARM64 Release

Release only from `QuarkfanTools-Single/`. Do not package the parent repository or the MG / CH / MH / CR platform modules.

## Release Workflow

1. Read `AGENTS.md`, `docs/AI.md`, `STATUS.md`, `CHANGELOG.md`, `docs/operations.md`, and the files changed for the release.
2. Confirm the requested version. Do not silently bump or reuse a version; if the user asks to rebuild the current version, retain it and say so.
3. Update every applicable user and handoff surface before packaging:
   - `CHANGELOG.md`, `STATUS.md`, `README.md`
   - `docs/requirements.md`, `docs/architecture.md`, `docs/operations.md`, `docs/security.md`, `docs/decisions.md` when the change affects them
   - `electron/release-notes.ts` for the in-app update record
   - `src/main.ts` when the in-app usage manual needs new user instructions
   - `docs/AI.md` and `docs/PRODUCT_HANDOFF.md` for durable engineering behavior
4. Run `npm test` and `git diff --check`. Fix failures before packaging.
5. Build the unsigned arm64 distribution unless the user explicitly provides signing/notarization credentials:

```bash
CSC_IDENTITY_AUTO_DISCOVERY=false npm run pack:mac
```

6. Confirm actual artifact names with `find release/arm64 -maxdepth 1 -type f`. Do not assume the DMG exists until the pack command and file listing both finish.
7. Validate and hash the deliverables:

```bash
hdiutil verify release/arm64/QuarkfanTools-<version>-arm64.dmg
shasum -a 256 release/arm64/QuarkfanTools-<version>-arm64.dmg release/arm64/QuarkfanTools-<version>-arm64.zip release/arm64/QuarkfanTools-<version>-arm64.zip.blockmap
```

8. Report absolute artifact paths, SHA-256 values, test result, DMG verification result, target architecture, and signing/notarization status. State that a same-version rebuild replaces the prior artifacts and hashes.

## Guardrails

- Preserve user changes and untracked files such as `poc.png`; never use destructive cleanup outside the package script's ignored `release/` output.
- Keep `release/arm64` distribution-only after packing; do not treat `mac-arm64/` or `builder-debug.yml` as customer deliverables.
- Treat a missing DMG immediately after packaging as incomplete. Inspect active packaging processes and artifact directory, then wait or surface the failure; never report a package as complete before `hdiutil verify` succeeds.
- Default delivery remains macOS Apple Silicon / arm64 and unsigned/unnotarized unless explicitly changed.
