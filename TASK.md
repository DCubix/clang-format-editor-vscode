# TASK: Clang Config Editor (VS Code extension)
> Created: 2026-12-04 | Updated: 2026-12-04

## Goal
VS Code custom editor for `.clang-format`, `_clang-format`, `.clangd` and `.clang-tidy`. Options are edited with form controls built from SchemaStore schemas. `.clang-format` gets a live clang-format preview. Commands create these files when missing.

## Plan
- [x] Project setup (git, package.json, tsconfig, esbuild, launch config)
- [x] SchemaStore schemas in `schemas/` + `scripts/fetch-schemas.mjs`
- [x] `src/yamlEdit.ts` set/remove keys keeping comments, with tests
- [x] Custom editor + webview form (`src/extension.ts`, `media/editor.js`, `media/editor.css`)
- [x] clang-format preview and style defaults from `--dump-config`
- [x] Create-file commands (`Clang Config: Create .clang-format/.clangd/.clang-tidy`)
- [x] Package `.vsix`
- [x] GitHub repo (public) and push
- [x] UI restyle and responsiveness pass
- [x] Marketplace prep: icon, metadata, CHANGELOG, third-party notices
- [x] Open VSX job in publish workflow (build once, publish to Marketplace and Open VSX in separate jobs)
- [ ] Open VSX one-time setup by user: account + Publisher Agreement, namespace `diegotek`, first manual publish of 0.1.0, trusted publisher (env `openvsx`)
- [ ] Manual test in a real Extension Development Host (F5)
- [x] Marketplace publisher ID is `diegotek` (set in package.json)
- [ ] Add a real VS Code screenshot to README
- [x] Publish workflow `.github/workflows/publish.yml` (tag `v*` → test, package, `vsce publish --oidc`)
- [ ] Add Trusted Publishing policy on the `diegotek` publisher (user)
- [x] Push tag `v0.1.0` (run 47461029658)
- [x] Re-run publish after the Trusted Publishing policy was fixed (attempt 2)

## Log
### 2026-12-04
- YAML helper tests — `npm test` → pass 6, fail 0
- Build — `npm run build` → `dist/extension.js 265.8kb`, tsc no errors
- clang-format inline JSON style — `clang-format --assume-filename=sample.cpp '--style={"BasedOnStyle":"Google",...}' < media/sample.cpp` → formatted output, exit 0
- Webview form in browser with a mocked `acquireVsCodeApi` — search "shortfunc" shows 2 rows; select change posts `{type:'set', path:['AllowShortFunctionsOnASingleLine'], value:'Inline'}`; ColumnLimit placeholder `default: 80`; clangd "Only set" shows CompileFlags.Add and Diagnostics.UnusedIncludes
- Package — `npm run package` → `clang-config-editor-0.1.0.vsix (13 files, 84.6 KB)`

- UI pass, checked in browser with mocked VS Code API at 1280x800, 1000x700 and 375x812:
  - typing `8` in IndentWidth sends `set IndentWidth 8` after 400 ms; status shows `Formatting…` then `Up to date`
  - search "brace" opens BraceWrapping group with badge `1 set`; toolbar count `4 set · 254 options`
  - 375 px width: form stacked above sample and result, both visible
  - splitter drag: `--split` set to `25%` (clamped minimum)
- `npm run build` → Done; `npm test` → pass 6; `node --check media/editor.js` → ok
- Marketplace prep — `npx vsce package` → `clang-config-editor-0.1.0.vsix (15 files, 87.68 KB)`, no warnings; manifest has `<Icon>extension/images/icon.png</Icon>` and `Public Preview` flag
- Name check — Marketplace search "clang config editor" → no extension with displayName "Clang Config Editor"
- License check — `gh api repos/SchemaStore/schemastore --jq .license.spdx_id` → `Apache-2.0`
- Publisher ID — `npx vsce package` → manifest `Publisher="diegotek"`
- AI rules check — `pdftotext` of Marketplace Terms of Use (Sept 2025) and VS Marketplace Publisher Agreement (June 2021), grep `artificial|AI|generat|machine learning` → no AI clause
- Workflow steps on a clean copy — `npm ci` ok; `npm test` → pass 6; `npx vsce package --out extension.vsix` (no prebuilt dist) → `Packaged: extension.vsix (15 files, 87.69 KB)`
- Publish run 47461029658 (tag v0.1.0) — `gh run view` → install, test, version check, package: success; publish: failure `OIDC token exchange failed with 401 Unauthorized ... publisherName: diegotek`. Not published.
- Publish re-run 47461029658 attempt 2 — all steps success; log `Published diegotek.clang-config-editor v0.1.0.`; `npx vsce show diegotek.clang-config-editor` → `Clang Config Editor`, version `0.1.0`
- Open VSX research — Antigravity and Devin Desktop (formerly Windsurf) install from Open VSX; Open VSX trusted publishing needs the extension to exist first; `npx ovsx@latest publish --help` (1.4.0) lists `--trusted-publishing`
- Workflow YAML parse — `yaml.parse(publish.yml)` → jobs `build, marketplace, openvsx`

## Unverified / Pending
- New workflow structure (separate build/marketplace/openvsx jobs) has not run on GitHub yet.
- Publish workflow has not run on GitHub; the `--oidc` exchange needs the Trusted Publishing policy first.
- Extension not yet run inside a real VS Code window: custom editor activation, WorkspaceEdit round trip, preview message flow and create-file commands are NOT tested.

## Errors & Fixes
| Error | Cause | Fix | Evidence |
|-------|-------|-----|----------|
| `node --test src/` MODULE_NOT_FOUND | directory arg not a test glob | `node --test src/*.test.mts` | `npm test` → pass 6 |
| `Cannot find name 'setTimeout'` | TS 7 does not auto-include `@types` | `"types": ["node","vscode"]` in tsconfig | `npm run build` → Done |
| `vsce package` in scratchpad clone: entrypoint missing, `vsce ls` empty | location-specific to the scratchpad path (same files at another path package fine) | none needed; runner path is normal | copy at `/tmp/claude-1000/vscici` → `Packaged: extension.vsix` |
| Publish 401 `token could not be exchanged for the specified publisher` | no matching Trusted Publishing policy on `diegotek` | user fixed policy, `gh run rerun 47461029658` | attempt 2 → `Published diegotek.clang-config-editor v0.1.0.` |
| Splitter did not move on drag | pointer capture did not receive moves | listen on `window` for pointermove/pointerup | drag → `--split: 25%` |
| Options like AlignConsecutiveAssignments shown as raw text | schema uses `oneOf: [enum, object]` | render the object variant as a group; nested set replaces scalar shorthand | browser screenshot; test "nested set replaces a scalar shorthand" passes |

## Current State
The extension builds, unit tests pass, and a `.vsix` is produced. The webview (restyled, with debounced live inputs, set-count badges, column-limit ruler in the preview, draggable splitter, stacked layout under 760 px) was checked in a browser with mocked VS Code messages. It has not been run in a real VS Code Extension Development Host yet. Marketplace metadata, icon and notices are in place; publisher ID is `diegotek`. v0.1.0 is published on the VS Code Marketplace as `diegotek.clang-config-editor` (preview). Open VSX publishing is wired into the workflow but needs the user's one-time setup and a manual first publish. Next: press F5, open `test-fixtures/.clang-format`, toggle options, and check the file text, undo and preview.
