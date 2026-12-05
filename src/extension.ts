import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { readConfig, setValue, Path } from './yamlEdit';

type Kind = 'clang-format' | 'clangd' | 'clang-tidy';

function kindOf(uri: vscode.Uri): Kind {
  const name = uri.path.split('/').pop()!;
  if (name === '.clangd') return 'clangd';
  if (name === '.clang-tidy') return 'clang-tidy';
  return 'clang-format';
}

const TEMPLATES: Record<string, (base?: string) => string> = {
  '.clang-format': (base) => `BasedOnStyle: ${base}\n`,
  '.clangd': () => '# clangd configuration: https://clangd.llvm.org/config.html\n',
  '.clang-tidy': () => "Checks: 'clang-diagnostic-*,clang-analyzer-*'\n",
};

const BASE_STYLES = ['LLVM', 'Google', 'Chromium', 'Mozilla', 'WebKit', 'Microsoft', 'GNU'];

function clangFormatPath(): string {
  return vscode.workspace.getConfiguration('clangConfigEditor').get('clangFormatPath', 'clang-format');
}

function runClangFormat(args: string[], input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(clangFormatPath(), args, { maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr.trim() || err.message));
      else resolve(stdout);
    });
    child.stdin?.end(input ?? '');
  });
}

async function createConfigFile(name: string): Promise<void> {
  const folder =
    vscode.workspace.workspaceFolders?.length === 1
      ? vscode.workspace.workspaceFolders[0]
      : await vscode.window.showWorkspaceFolderPick({ placeHolder: `Folder for ${name}` });
  if (!folder) {
    if (!vscode.workspace.workspaceFolders?.length) vscode.window.showErrorMessage('Open a folder first.');
    return;
  }
  const uri = vscode.Uri.joinPath(folder.uri, name);
  try {
    await vscode.workspace.fs.stat(uri);
    vscode.window.showInformationMessage(`${name} already exists. Opening it.`);
  } catch {
    let base: string | undefined;
    if (name === '.clang-format') {
      base = await vscode.window.showQuickPick(BASE_STYLES, { placeHolder: 'Base style' });
      if (!base) return;
    }
    await vscode.workspace.fs.writeFile(uri, Buffer.from(TEMPLATES[name](base)));
  }
  await vscode.commands.executeCommand('vscode.open', uri);
}

class ConfigEditorProvider implements vscode.CustomTextEditorProvider {
  private schemas = new Map<Kind, unknown>();
  private sample: string;

  constructor(private readonly ctx: vscode.ExtensionContext) {
    this.sample = readFileSync(vscode.Uri.joinPath(ctx.extensionUri, 'media', 'sample.cpp').fsPath, 'utf8');
  }

  private schema(kind: Kind): unknown {
    if (!this.schemas.has(kind)) {
      const file = vscode.Uri.joinPath(this.ctx.extensionUri, 'schemas', `${kind}.json`).fsPath;
      this.schemas.set(kind, JSON.parse(readFileSync(file, 'utf8')));
    }
    return this.schemas.get(kind);
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const kind = kindOf(document.uri);
    const webview = panel.webview;
    const media = vscode.Uri.joinPath(this.ctx.extensionUri, 'media');
    webview.options = { enableScripts: true, localResourceRoots: [media] };
    webview.html = this.html(webview, media);

    let sample = this.sample;
    let previewTimer: NodeJS.Timeout | undefined;
    let defaultsStyle: string | undefined;
    const post = (msg: unknown) => webview.postMessage(msg);

    const sendDefaults = async (style: string) => {
      if (style === defaultsStyle) return;
      defaultsStyle = style;
      try {
        post({ type: 'defaults', value: readConfig(await runClangFormat(['--dump-config', `--style=${style}`])).value });
      } catch {
        post({ type: 'defaults', value: {} });
      }
    };

    const preview = () => {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(async () => {
        const cfg = readConfig(document.getText());
        if (cfg.errors.length) return post({ type: 'preview', error: cfg.errors.join('\n') });
        if (cfg.docCount > 1) return post({ type: 'preview', error: 'Preview supports files with one YAML document only.' });
        try {
          const style = JSON.stringify(cfg.value ?? {});
          post({ type: 'preview', output: await runClangFormat(['--assume-filename=sample.cpp', `--style=${style}`], sample) });
        } catch (e) {
          post({ type: 'preview', error: (e as Error).message });
        }
      }, 300);
    };

    const update = () => {
      const cfg = readConfig(document.getText());
      post({ type: 'update', ...cfg });
      if (kind === 'clang-format') {
        const base = (cfg.value as any)?.BasedOnStyle;
        sendDefaults(typeof base === 'string' && base.toLowerCase() !== 'inheritparentconfig' ? base : 'LLVM');
        preview();
      }
    };

    const applyText = async (text: string) => {
      if (text === document.getText()) return;
      const edit = new vscode.WorkspaceEdit();
      edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
      await vscode.workspace.applyEdit(edit);
    };

    const subs = [
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.toString() === document.uri.toString() && e.contentChanges.length) update();
      }),
      webview.onDidReceiveMessage(async (msg) => {
        try {
          switch (msg.type) {
            case 'ready':
              post({ type: 'init', kind, schema: this.schema(kind), sample });
              update();
              break;
            case 'set': {
              // value === null from the webview means "remove the key".
              let value = msg.value === null ? undefined : msg.value;
              if (msg.raw && value !== undefined) value = parse(value);
              await applyText(setValue(document.getText(), msg.path as Path, value));
              break;
            }
            case 'sample':
              sample = msg.text;
              preview();
              break;
            case 'openText':
              await vscode.commands.executeCommand('vscode.openWith', document.uri, 'default');
              break;
          }
        } catch (e) {
          vscode.window.showErrorMessage(`Clang Config Editor: ${(e as Error).message}`);
          update();
        }
      }),
    ];
    panel.onDidDispose(() => {
      clearTimeout(previewTimer);
      subs.forEach((s) => s.dispose());
    });
  }

  private html(webview: vscode.Webview, media: vscode.Uri): string {
    const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const uri = (f: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, f));
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${uri('editor.css')}">
</head>
<body>
<div id="app"></div>
<script nonce="${nonce}" src="${uri('editor.js')}"></script>
</body>
</html>`;
  }
}

export function activate(ctx: vscode.ExtensionContext): void {
  ctx.subscriptions.push(
    vscode.window.registerCustomEditorProvider('clangConfigEditor.editor', new ConfigEditorProvider(ctx), {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('clangConfigEditor.createClangFormat', () => createConfigFile('.clang-format')),
    vscode.commands.registerCommand('clangConfigEditor.createClangd', () => createConfigFile('.clangd')),
    vscode.commands.registerCommand('clangConfigEditor.createClangTidy', () => createConfigFile('.clang-tidy')),
  );
}

export function deactivate(): void {}
