# Clang Config Editor

A VS Code extension that opens `.clang-format`, `_clang-format`, `.clangd` and `.clang-tidy` in a form-based editor.

## Install

| Editor | Registry |
|---|---|
| VS Code | [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=diegotek.clang-config-editor) |
| VSCodium, Antigravity, Devin Desktop (Windsurf), Cursor, Gitpod and other VS Code-based editors | [Open VSX](https://open-vsx.org/extension/diegotek/clang-config-editor) |

Search for "Clang Config Editor" in the Extensions view, or download the `vsix` artifact from a [Publish workflow run](https://github.com/DCubix/clang-format-editor-vscode/actions/workflows/publish.yml) and install it with **Extensions: Install from VSIX…**.

## Features

- One control per option: dropdowns for enums and booleans, number and text inputs, and a YAML/JSON field for lists and maps.
- Option names, descriptions and allowed values come from the [SchemaStore](https://www.schemastore.org/) schemas in `schemas/`.
- Search box and an "Only set" filter. The `×` button removes a key from the file.
- For `.clang-format`: unset options show the default value of the `BasedOnStyle` style, and a side panel formats sample C++ code with the current config. The sample is editable.
- Edits go to the text document, so undo, save and comments work as normal. "Open as Text" switches to the plain text editor.
- Commands to create a config file in the workspace root: **Clang Config: Create .clang-format**, **Create .clangd**, **Create .clang-tidy**. They are also in the Explorer context menu on the root folder.

## Requirements

`clang-format` on the `PATH` for the preview and defaults. Set `clangConfigEditor.clangFormatPath` to use another binary.

## Limits

- Files with several YAML documents (`---`): only the first document is shown and edited.
- The preview uses the options in the file only. `BasedOnStyle: InheritParentConfig` is not resolved.
- The clang-format schema is for clang-format 21. Options newer than your clang-format binary make the preview report an error.

## License

MIT. Bundled third-party material is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

This extension is not affiliated with or endorsed by the LLVM project. Clang and LLVM are names of the LLVM Foundation.

## Development

```bash
npm install
npm run build
npm test
```

Press F5 in VS Code to start an Extension Development Host with `test-fixtures/` open. `npm run package` builds a minified `.vsix`. `npm run fetch-schemas` downloads the latest schemas.

## Releasing

[.github/workflows/publish.yml](.github/workflows/publish.yml) runs when a `v*` tag is pushed. It tests and packages the `.vsix` once, then publishes it to the VS Code Marketplace and to Open VSX in two separate jobs. Both use trusted publishing (OIDC), so no token is stored in the repository.

### One-time setup

VS Code Marketplace: on the `diegotek` publisher's **Trusted Publishing** page, add a policy with owner `DCubix`, repository `clang-format-editor-vscode`, workflow `publish.yml`, environment `marketplace`.

Open VSX:

1. Sign in at https://open-vsx.org with GitHub, link an Eclipse account, and sign the Publisher Agreement in your profile settings.
2. Create an access token in the profile settings (only needed for steps 3 and 4).
3. Create the namespace. It must match `publisher` in `package.json` exactly, including case:
   ```bash
   npx ovsx create-namespace diegotek -p <token>
   ```
4. Publish the first version by hand. Open VSX trusted publishing only accepts extensions that already exist:
   ```bash
   npx ovsx publish clang-config-editor-0.1.0.vsix -p <token>
   ```
5. Ask for namespace ownership if the registry does not grant it (see the Open VSX wiki page "Namespace Access").
6. In **Settings → Trusted Publishers**, add a GitHub Actions publisher for `diegotek/clang-config-editor`: owner `DCubix`, repository `clang-format-editor-vscode`, workflow `publish.yml`, environment `openvsx`.
7. Delete the access token. Later releases do not need it.

### Each release

1. Set `version` in `package.json` and add a `CHANGELOG.md` entry. Commit and push.
2. Tag and push the tag. The tag must be `v` + the `package.json` version:

```bash
git tag v0.1.1
```

```bash
git push origin v0.1.1
```

If one registry fails, re-run only that job from the Actions page.

The icon source is `images/icon.svg`. Regenerate the PNG with:

```bash
rsvg-convert -w 256 -h 256 images/icon.svg -o images/icon.png
```
