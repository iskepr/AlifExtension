# Developing the Alif extension

Notes for whoever works on this folder. The listing README is `README.md`; this file is not packaged.

## One file, CommonJS, on purpose

`src/web.js` is a single CommonJS file and that is not a style choice. In the browser the
extension host runs in a worker that loads the entry file like this
(`src/vs/workbench/api/worker/extHostExtensionService.ts` in VS Code):

```js
initFn = new Function('module', 'exports', 'require', fullSource);
```

`require` there only resolves the built-in modules (`vscode` and a few node shims) through a
fake module registry, and `_loadESMModule()` throws
`ESM modules are not supported in the web worker extension host`. So a sibling-file
`require('./hover')` fails with `Cannot load module`, and `import` does not work at all —
the extension would sit in "Activating..." forever. Everything therefore lives in one file
with one `require('vscode')`.

**No Node APIs.** No `child_process`, `fs`, `path`, `os`, `process`. Anything that needs a
file goes through `vscode.workspace`. A desktop-only API is only allowed behind an
`isWeb()` guard, and the guard has to leave the feature working on desktop and saying why
in the browser.

## What changed from the desktop extension

| Desktop (`main: src/extension.js`) | Here (`browser: src/web.js`) |
| --- | --- |
| `RTL.js` appended `direction: rtl` CSS to `workbench.desktop.main.css` with `fs` and `sudo-prompt` | the RTL command toggles the editor setting `editor.rtlAutoDetect`, which this VS Code build patches in; `configurationDefaults` turns it on for `[alif]`, and `alif.previewRtl` is the answer for a stock editor |
| `runAlif.js` spawned `alif <file>` through `child_process` | the run command opens a terminal and runs `alif <file>` on desktop; in the browser it says why it cannot |
| hover, formatter, completions, auto-import, diagnostics | same logic, in the same file |
| `sudo-prompt` dependency | dropped, nothing in a browser can use it |

Two fixes while porting:

- `diagnostics.js` called `checkTemplateSyntax()`, whose definition is commented out in the
  original, so the first diagnostics run would have thrown. The call is gone.
- `hoverProvider.js` now returns early when the cursor is not on a word, instead of calling
  `document.getText(undefined)` and reading the whole document.

## Trying it

```
npx @vscode/vsce@4.1.1 package --no-dependencies
code --install-extension aliflang-*.vsix
```

For the browser build the extension is bundled, not installed: it is picked up by the web
build because the manifest has a `browser` entry.

## Tests

```
node --test test/*.test.mjs
```

The tests load `src/web.js` the way VS Code's web host does (`new Function('module',
'exports', 'require', source)`) against a stand-in for the `vscode` module in
`test/vscode-stub.mjs`, then check that every command, provider and contribution the manifest
promises is actually registered. They also package nothing and touch nothing outside this
folder, so they run on plain Node with no dependencies. `.github/workflows/extension-ci.yml`
runs them on every change to the files the extension ships (its `paths` filter lists them),
and `extension-release.yml` runs them again before any release.
