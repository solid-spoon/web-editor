<img src="favicon.svg" width="48" height="48" alt="Web Editor Logo">

# Web Editor

A blazing-fast, lightweight, zero-build browser code editor designed for instant scratchpad editing, quick snippet inspection, and universal syntax highlighting.

**Live Editor:** [solid-spoon.github.io/web-editor](https://solid-spoon.github.io/web-editor)

## Why This Exists

Opening a heavy desktop IDE like VS Code just to paste a clipboard snippet, inspect a config, or tweak a piece of code feels like overkill. **Web Editor** opens instantly in any browser tab, requires zero setup, and highlights virtually any syntax out of the box.

## Key Features

* **Instant Startup:** Pure static HTML with inline styles and minified JavaScript. No bundlers, no package installs, no workers, no loading spinners. The first paint needs only `index.html`, `ace.min.js`, and `cst-highlight.min.js`.
* **Spotlight Command Palette:** Press `Ctrl+K`, `Ctrl+P`, or `F1` to search every command with fuzzy matching. Navigate with arrow keys and run with `Enter`.
* **Split Screen, Loaded on Demand:** Split vertically or horizontally, clone a buffer into a shared `EditSession`, drag the resizers, and move focus between panes — all without paying a startup cost.
* **Local File Explorer:** Open a folder with the File System Access API, browse a lazy directory tree, open files into the active split, and save changes in place with `Ctrl+S`. The explorer is resizable, remembers its open folder while toggled, and is also loaded only on demand.
* **Breadcrumb Tab Title & Dirty Favicon:** The browser tab mirrors the active pane as `folder › file.ext`, and the favicon switches from the standard striped icon to a dark square with a Catppuccin dot while the buffer has unsaved changes. Both update instantly when focus moves between splits.
* **Emacs-Style EditorAPI:** A small command and extensibility layer for panes, editors, shortcuts, hooks, storage, and plugins. Commands can exist as lazy stubs and load their plugin the first time they run.
* **Heuristic Syntax Highlighting:** Powered by **cst-highlight v2.0.0** — a dependency-free, context-aware syntax highlighter that builds a Concrete Syntax Tree (CST) on the fly. It automatically highlights standard languages, config files, mixed snippets, and even custom or pseudo-languages without manual language switching.
* **O(n) Iterative Rendering:** Safe against deeply nested structures and large pastes with zero recursion limits and strict HTML escaping.
* **Full Editor Capabilities:** Built on top of the **Ace** editor core for smooth multi-cursor editing, code folding, regex search, and comfortable monospace typography.

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K`, `Ctrl+P`, `F1` | Open Spotlight (command palette) |
| `Esc` | Close Spotlight or the plugin manager |
| `Enter` | Run the selected Spotlight command |
| `Up` / `Down` | Move the Spotlight selection |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / redo (Ace) |
| `Ctrl+F` | Find (Ace) |
| `Ctrl+O` | Open a local file into the active editor |
| `Ctrl+Shift+O` | Open a local folder in the File Explorer |
| `Ctrl+S` | Save the active editor to its local file |
| `Ctrl+Shift+S` | Save the active editor to a new file |
| `Ctrl+B` | Show or hide the File Explorer |
| `Alt+\` | Split vertically |
| `Alt+-` | Split horizontally |
| `Alt+Shift+\` | Clone the active buffer into a split sharing the same session |
| `Alt+W` | Close the focused split |
| `Alt+Left` / `Alt+Right` | Focus the previous / next split |

Spotlight also provides **Toggle Word Wrap**, **Clear Active Buffer**, and **Plugins: Manage** out of the box. The plugin manager can enable or disable plugins and mark them for autoload.

## Project Structure

* `index.html` — Application shell, Catppuccin Mocha theme, inline `EditorAPI`, Spotlight, plugin manager, and lazy plugin manifest.
* `plugins/splitscreen.js` — Lazily imported split-screen plugin.
* `plugins/fileaccess.js` — Lazily imported local file/folder explorer built on the File System Access API.
* `plugins/breadcrumbs.js` — Lazily imported tab-title and dirty-favicon indicator driven by `file:state`.
* `cst-highlight.min.js` — Custom heuristic syntax highlighting engine.
* `ace.min.js` — Core text editing engine.
* `favicon.svg` — Vector icon inspired by syntax-highlighted code blocks.
* `LICENSE` — Apache License 2.0 text.

## Startup and Performance Model

The core never requests a plugin during a cold start. Split Screen, File Access, and Breadcrumbs command definitions are registered as lazy stubs so that Spotlight and their shortcuts work immediately; the first invocation of a stub dynamically imports `./plugins/splitscreen.js`, `./plugins/fileaccess.js`, or `./plugins/breadcrumbs.js`. Plugin URLs are always relative, so the editor keeps working from a GitHub Pages subpath such as `/web-editor/`.

Optional autoload is stored in `localStorage` under `webeditor:autoload_plugins`. After the first render, the core schedules autoload through `requestAnimationFrame` and `requestIdleCallback`, so plugin work never competes with the initial paint.

## EditorAPI Overview

`window.EditorAPI` is the supported extension surface. It includes:

* **Editors and panes:** `createEditorInstance`, `destroyEditorInstance`, `getActiveEditor`, `getAllEditors`, `setActiveEditor`.
* **Commands:** `registerCommand`, `unregisterCommand`, `getCommand`, `getCommands`, `executeCommand`.
* **Shortcuts:** `bindKey`, `unbindKey`, `normalizeShortcut`, `formatShortcut`. `bindKey` returns a disposer.
* **Lifecycle hooks:** `addHook`, `removeHook`, `runHooks` (`editor:focus`, `editor:created`, `editor:destroyed`, `buffer:changed`, `file:state`, `ui:theme-changed`, `plugin:loaded`, `plugin:unloaded`).
* **Plugins:** `registerPlugin`, `loadPlugin`, `unloadPlugin`, `getAvailablePlugins`, `getLoadedPlugins`, `getAutoloadPlugins`, `setAutoloadPlugins`.
* **Services:** `storage` (scoped plugin storage plus global helpers), `ui` (workspace/status bar slots, notifications), `theme`, `spotlight`, `plugins`, and `notify`.

A command definition looks like this:

```js
EditorAPI.registerCommand({
  id: "example.hello",
  title: "Example: Hello",
  category: "Example",
  description: "Show a notification.",
  shortcut: "Ctrl+Alt+H", // optional; bound automatically
  run() {
    EditorAPI.notify("Hello from a command.");
  },
});
```

## Writing a Plugin

A plugin is a plain ES module. No build step and no imports from the core are required.

```js
// plugins/example.js
export const meta = {
  id: "example",
  name: "Example",
  description: "A minimal Web Editor plugin.",
};

let disposers = [];

export function activate(api) {
  disposers.push(api.registerCommand({
    id: "example.hello",
    title: "Example: Hello",
    category: "Example",
    shortcut: "Ctrl+Alt+H",
    run() {
      api.notify(`Hello from ${api.plugin.meta.name}.`);
    },
  }));

  disposers.push(api.addHook("buffer:changed", ({ editor }) => {
    api.storage.set("lastLength", editor.getValue().length);
  }));

  disposers.push(api.bindKey("F4", () => api.notify("F4 pressed.")));
}

export function deactivate(api) {
  for (const dispose of disposers) dispose();
  disposers = [];
}
```

`activate(api)` receives a scoped API: commands, key bindings, hooks, status-bar items, mounted UI, and `onCleanup` handlers registered through it are disposed automatically when the plugin is disabled. `api.storage.get(key)`, `set(key, value)`, `remove(key)`, `keys()`, and `clear()` are namespaced per plugin; the global equivalents are `EditorAPI.storage.get(pluginId, key)` and friends.

### Registering the Plugin

Add an entry to `BUILTIN_PLUGINS` in `index.html`:

```js
{
  meta: {
    id: "example",
    name: "Example",
    description: "A minimal Web Editor plugin.",
  },
  specifier: "./plugins/example.js",
  commands: [
    {
      id: "example.hello",
      title: "Example: Hello",
      category: "Example",
      shortcut: "Ctrl+Alt+H",
      description: "Show a notification.",
    },
  ],
}
```

The core registers each entry from `commands` as a lazy stub. Running the command (from Spotlight or its shortcut) imports the module, calls `activate`, and then re-registers the real command with the same id. `specifier` must stay relative (`./plugins/example.js`); absolute URLs and root-relative paths are rejected because they break subpath hosting.

### File Access Plugin

`plugins/fileaccess.js` is the reference implementation for local files. It follows the same lazy-module pattern as Splitscreen and relies only on native APIs:

* **Pick a file or folder.** `showOpenFilePicker`, `showSaveFilePicker`, and `showDirectoryPicker` are called directly and synchronously from a command `run()` or a bound key, before any other `await`. This preserves the browser's user-gesture requirement.
* **Keep handles per session.** A `WeakMap` associates `{ handle, name, path, dirty }` with the active Ace `EditSession`, so splits and cloned sessions stay independent. `Ctrl+S` writes through `handle.createWritable()`; `Ctrl+Shift+S` binds a new handle and refreshes the tree if the file lands inside the open folder.
* **Browse lazily.** The left sidebar reads only the root folder up front, expands directories on demand, sorts folders before files, and skips `.git`, `node_modules`, `.hg`, `.svn`, and `.DS_Store`. The panel is resizable between 160 px and 500 px, survives toggling, and resizes every Ace pane when opened, closed, or dragged.
* **Track state.** Dirty buffers get a yellow dot in the tree and `●` in the status bar; saved files show `✓` in green. The status item toggles the explorer when clicked.
* **Degrade gracefully.** Chromium gets in-place read/write access. Firefox, Safari, and mobile browsers open a file through a hidden `<input type="file">` and save through a `Blob` download; folder browsing reports that it requires a Chromium-based browser.
* **Clean teardown.** Disabling the plugin removes the sidebar, resizer, injected styles, status item, and listeners, restores `#workspace` to its original place, and calls `resize()` on every open editor.

### Breadcrumbs Plugin

`plugins/breadcrumbs.js` keeps the browser tab in sync with the active pane. It does not import File Access; the two plugins communicate through the public session snapshot and hook system:

* **Public session metadata.** File Access writes `session.__webeditorFile = { name, path, dirty }` whenever a file is opened, saved, saved-as, or its dirty state changes, then calls `api.runHooks("file:state", { session, editor, meta })`. Deactivation clears the field from every tracked session.
* **Tab title.** With a path, the title becomes `folder › file.ext` (for example `zen › index.html`); a single-picked or shortened file shows only its name. Scratchpads fall back to `Web Editor`. The title never contains a `●` prefix because unsaved state lives in the favicon.
* **Dirty favicon.** The plugin remembers the page's original icon `href`, then swaps in a `data:image/svg+xml` icon while the active session is dirty: a 64×64 rounded square (`#181825`) with a centered Catppuccin dot. Saving or focusing a clean split restores the original icon immediately.
* **Reactive updates.** Hooks `editor:focus`, `editor:created`, `editor:destroyed`, `buffer:changed`, and `file:state` keep both the title and icon aligned with the active split, including `Alt+Left` / `Alt+Right` navigation.
* **Commands.** `Breadcrumbs: Toggle Format (folder › file vs filename)` and `Breadcrumbs: Toggle Dirty Dot Color (Red / Yellow)` persist their choices through `api.storage` (`mode`, `dotColor`). The plugin is loaded lazily and has no default shortcuts.
* **Clean teardown.** Disabling it restores `document.title = "Web Editor"` and the original favicon `href`, and unregisters every hook and command.

### Future Plugins

A `plugins/git.js` module would follow the same manifest pattern, but a browser page cannot run `git` directly. Either talk to a user-configured HTTP Git bridge (for example a small local server exposing status/diff/commit endpoints), or use a WASM build of `isomorphic-git` loaded lazily from `./plugins/vendor/`. Keep the remote URL and credentials out of `localStorage`; use `sessionStorage` or an in-memory prompt. Expose `git.status`, `git.diff`, and `git.commit` as commands, render output in a pane, and register a status-bar item through `api.ui.addStatusItem`.

For any new plugin, add the descriptor to `BUILTIN_PLUGINS` and list commands with shortcuts. The core keeps the palette populated and defers the network fetch until first use of the plugin.

## Development

There is nothing to install or build. Serve the repository root over HTTP (the File System Access API and ES modules require a secure context, which `localhost` provides), then open `index.html`:

```sh
python3 -m http.server 8000
# http://localhost:8000/index.html
```

GitHub Pages serves the same files directly. Do not edit `ace.min.js` or `cst-highlight.min.js`; all integration happens through `ace.edit`, `cstHighlight.attachAce`, and the public `EditorAPI`.

## License

* **Web Editor** and **cst-highlight** are licensed under the **Apache License 2.0** (see `LICENSE`).
* **Ace** editor core is distributed under the **BSD 3-Clause License** (see header in `ace.min.js`).
