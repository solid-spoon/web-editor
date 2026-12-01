<img src="favicon.svg" width="48" height="48" alt="Web Editor Logo">

# Web Editor

A blazing-fast, lightweight, zero-build browser code editor designed for instant scratchpad editing, quick snippet inspection, and universal syntax highlighting.

**Live Editor:** [solid-spoon.github.io/web-editor](https://solid-spoon.github.io/web-editor)

## Why This Exists

Opening a heavy desktop IDE like VS Code just to paste a clipboard snippet, inspect a config, or tweak a piece of code feels like overkill. **Web Editor** opens instantly in any browser tab, requires zero setup, and highlights virtually any syntax out of the box.

## Key Features

* **Instant Startup:** Pure static HTML with inline styles and minified JavaScript. No bundlers, no workers, no loading spinners.
* **Heuristic Syntax Highlighting:** Powered by **cst-highlight v2.0.0** — a dependency-free, context-aware syntax highlighter that builds a Concrete Syntax Tree (CST) on the fly. It automatically highlights standard languages, config files, mixed snippets, and even custom or pseudo-languages without manual language switching.
* **O(n) Iterative Rendering:** Safe against deeply nested structures and large pastes with zero recursion limits and strict HTML escaping.
* **Full Editor Capabilities:** Built on top of the **Ace** editor core for smooth multi-cursor editing, code folding, regex search, and comfortable monospace typography.

## Project Structure

* `index.html` — Main entry point with embedded styles and editor initialization.
* `cst-highlight.min.js` — Custom heuristic syntax highlighting engine.
* `ace.min.js` — Core text editing engine.
* `favicon.svg` — Vector icon inspired by syntax-highlighted code blocks.
* `LICENSE` — Apache License 2.0 text.

## License

* **Web Editor** and **cst-highlight** are licensed under the **Apache License 2.0** (see `LICENSE`).
* **Ace** editor core is distributed under the **BSD 3-Clause License** (see header in `ace.min.js`).
