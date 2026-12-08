/**
 * Web Editor — Local File Access plugin.
 *
 * Adds a resizable file explorer on the left of the workspace and binds the
 * File System Access API to the active Ace EditSession:
 *
 *   export const meta = { id, name, description }
 *   export function activate(api)
 *   export function deactivate(api)
 *
 * The module is loaded lazily by the core. It has no external dependencies and
 * only uses the public EditorAPI plus native DOM/CSS.
 */

export const meta = {
  id: "fileaccess",
  name: "File Access",
  description: "Open local files and folders, browse a directory tree, and save changes in place.",
};

const STYLE_ID = "fileaccess-styles";
const IGNORED_NAMES = new Set([".git", "node_modules", ".DS_Store", ".hg", ".svn"]);
const DEFAULT_WIDTH = 250;
const MIN_WIDTH = 160;
const MAX_WIDTH = 500;
const MAX_SCAN_ENTRIES = 5000;

let state = null;

export function activate(api) {
  if (state) return;

  const workspace = api.ui.slots.workspace;
  if (!workspace || !workspace.parentElement) {
    throw new Error("[fileaccess] Workspace UI slot is missing.");
  }

  const hasOpenPicker = typeof window.showOpenFilePicker === "function";
  const hasSavePicker = typeof window.showSaveFilePicker === "function";
  const hasDirectoryPicker = typeof window.showDirectoryPicker === "function";

  const sessionMeta = new WeakMap();
  const trackedMetas = new Set();
  const trackedSessions = new Set();
  const expandedDirs = new Set();
  const dirRecords = new Map();
  const fileRecords = new Map();

  let disposed = false;
  let status = null;
  let shell = null;
  let sidebar = null;
  let resizer = null;
  let styleEl = null;
  let treeEl = null;
  let emptyEl = null;
  let rootNameEl = null;
  let refreshButton = null;
  let createButton = null;
  let collapseButton = null;
  let closeButton = null;
  let sidebarVisible = false;
  let sidebarWidth = DEFAULT_WIDTH;
  let resizeFrame = 0;
  let uiFrame = 0;
  let dragCleanup = null;
  let renderToken = 0;
  let rootHandle = null;
  let rootName = "";
  let selectedDirHandle = null;
  let selectedDirPath = "";
  let dirtyPaths = new Set();

  const STYLES = `
.fa-shell {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: #181825;
}

.fa-sidebar {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  width: 250px;
  min-width: 160px;
  max-width: 500px;
  overflow: hidden;
  background: #11111b;
  border-right: 1px solid #313244;
  color: #cdd6f4;
  font-family: inherit;
  font-size: 12px;
  user-select: none;
}

.fa-header {
  display: flex;
  flex: 0 0 32px;
  align-items: center;
  gap: 2px;
  min-width: 0;
  padding: 0 5px 0 10px;
  background: #11111b;
  border-bottom: 1px solid #313244;
}

.fa-root-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  color: #a6adc8;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-overflow: ellipsis;
  text-transform: uppercase;
  white-space: nowrap;
}

.fa-tools {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 1px;
}

.fa-icon-button {
  display: grid;
  flex: 0 0 20px;
  place-items: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #6c7086;
  cursor: pointer;
  font-family: inherit;
  font-size: 13px;
  line-height: 1;
}

.fa-icon-button:hover:not(:disabled),
.fa-icon-button:focus-visible {
  background: #313244;
  color: #cdd6f4;
  outline: none;
}

.fa-icon-button:disabled {
  opacity: 0.35;
  cursor: default;
}

.fa-body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.fa-tree {
  flex: 1 1 auto;
  padding: 4px 0 14px;
  overflow: auto;
  scrollbar-color: #313244 transparent;
  scrollbar-width: thin;
}

.fa-empty-state {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 18px;
  color: #6c7086;
  font-size: 11px;
  line-height: 1.5;
  text-align: center;
}

.fa-empty-title {
  color: #a6adc8;
  font-size: 12px;
}

.fa-empty-hint {
  color: #585b70;
  font-size: 10px;
}

.fa-open-button {
  padding: 6px 11px;
  border: 1px solid #313244;
  border-radius: 5px;
  background: #181825;
  color: #cdd6f4;
  cursor: pointer;
  font-family: inherit;
  font-size: 11px;
}

.fa-open-button:hover,
.fa-open-button:focus-visible {
  border-color: #cba6f7;
  color: #cba6f7;
  outline: none;
}

.fa-row {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding-right: 8px;
  border-left: 2px solid transparent;
  color: #cdd6f4;
  white-space: nowrap;
  cursor: pointer;
}

.fa-row:hover {
  background: #313244;
}

.fa-row:focus-visible {
  outline: 1px solid #cba6f7;
  outline-offset: -1px;
}

.fa-row.is-selected {
  background: rgba(49, 50, 68, 0.55);
}

.fa-file.is-active {
  border-left-color: #cba6f7;
  background: rgba(203, 166, 247, 0.1);
  color: #cba6f7;
}

.fa-arrow {
  display: inline-block;
  flex: 0 0 12px;
  color: #6c7086;
  font-size: 10px;
  text-align: center;
}

.fa-dir.is-open .fa-arrow {
  color: #cba6f7;
}

.fa-name {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.fa-dir > .fa-name {
  color: #bac2de;
}

.fa-dir.is-open > .fa-name {
  color: #cdd6f4;
  font-weight: 600;
}

.fa-dirty-dot {
  flex: 0 0 auto;
  margin-left: auto;
  color: #f9e2af;
  font-size: 9px;
  line-height: 1;
  visibility: hidden;
}

.fa-file.is-dirty .fa-dirty-dot {
  visibility: visible;
}

.fa-children[hidden] {
  display: none;
}

.fa-tree-message {
  padding: 6px 10px 6px 28px;
  color: #585b70;
  font-size: 10px;
  white-space: nowrap;
}

.fa-tree-message.is-error {
  color: #f38ba8;
}

.fa-resizer {
  position: relative;
  z-index: 10;
  flex: 0 0 3px;
  background: #313244;
  cursor: col-resize;
  touch-action: none;
  transition: background 100ms ease;
}

.fa-resizer::before {
  content: "";
  position: absolute;
  inset: -3px;
}

.fa-resizer:hover,
.fa-resizer:focus-visible,
.fa-resizer.is-dragging {
  background: #cba6f7;
  outline: none;
}

.status-item.fa-status-dirty {
  color: #f9e2af;
}

.status-item.fa-status-saved {
  color: #a6e3a1;
}
`;

  function createEl(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function iconButton(glyph, title, onClick) {
    const button = createEl("button", "fa-icon-button", glyph);
    button.type = "button";
    button.title = title;
    button.setAttribute("aria-label", title);
    button.addEventListener("click", onClick);
    return button;
  }

  function isAbortError(error) {
    return !!error && (error.name === "AbortError" || error.name === "NotAllowedError" && /abort/i.test(error.message || ""));
  }

  function notifyFailure(error) {
    if (disposed) return;
    if (isAbortError(error)) return;
    console.warn("[fileaccess]", error);
    api.notifyError(error);
  }

  function resizeAll() {
    for (const editor of api.getAllEditors()) {
      try {
        editor.resize();
      } catch {
        // An editor can disappear while a split is being destroyed.
      }
    }
  }

  function scheduleResize() {
    if (disposed || resizeFrame) return;
    resizeFrame = window.requestAnimationFrame(() => {
      resizeFrame = 0;
      if (disposed) return;
      resizeAll();
    });
  }

  // Register cleanup before touching the DOM so a failed activation cannot
  // leave a stray sidebar, stylesheet, or status item behind.
  api.onCleanup(cleanup);

  styleEl = document.createElement("style");
  styleEl.id = STYLE_ID;
  styleEl.textContent = STYLES;
  document.head.appendChild(styleEl);

  shell = createEl("div", "fa-shell");
  workspace.parentElement.insertBefore(shell, workspace);
  shell.appendChild(workspace);

  sidebar = createEl("aside", "fa-sidebar");
  sidebar.setAttribute("aria-label", "File Explorer");
  sidebar.hidden = true;

  resizer = createEl("div", "fa-resizer");
  resizer.tabIndex = 0;
  resizer.hidden = true;
  resizer.setAttribute("role", "separator");
  resizer.setAttribute("aria-orientation", "vertical");
  resizer.setAttribute("aria-label", "Resize File Explorer");
  resizer.setAttribute("aria-valuemin", String(MIN_WIDTH));
  resizer.setAttribute("aria-valuemax", String(MAX_WIDTH));
  resizer.setAttribute("aria-valuenow", String(sidebarWidth));

  shell.insertBefore(resizer, workspace);
  shell.insertBefore(sidebar, resizer);

  status = api.ui.addStatusItem("fileaccess.current", "No file", {
    title: "Current file — click to toggle File Explorer",
    onClick: () => toggleSidebar(),
  });

  const header = createEl("div", "fa-header");
  rootNameEl = createEl("span", "fa-root-name", "Explorer");
  const tools = createEl("div", "fa-tools");
  refreshButton = iconButton("↻", "Refresh Explorer", () => void refreshTree(true));
  createButton = iconButton("+", "Create file in selected folder", () => void createFile());
  collapseButton = iconButton("⊟", "Collapse all folders", () => collapseAll());
  closeButton = iconButton("×", "Close File Explorer", () => hideSidebar());
  refreshButton.disabled = true;
  createButton.disabled = true;
  collapseButton.disabled = true;
  tools.append(refreshButton, createButton, collapseButton, closeButton);
  header.append(rootNameEl, tools);

  const body = createEl("div", "fa-body");
  emptyEl = createEl("div", "fa-empty-state");
  const emptyTitle = createEl("div", "fa-empty-title", "No folder open");
  const emptyText = createEl("div", "", "Browse a local project without uploading it.");
  const openFolderButton = createEl("button", "fa-open-button", "Open Folder");
  openFolderButton.type = "button";
  openFolderButton.addEventListener("click", () => void openFolder());
  const emptyHint = createEl("div", "fa-empty-hint", "Ctrl+Shift+O");
  emptyEl.append(emptyTitle, emptyText, openFolderButton, emptyHint);

  treeEl = createEl("div", "fa-tree");
  treeEl.setAttribute("role", "tree");
  treeEl.setAttribute("aria-label", "Project files");
  treeEl.hidden = true;
  body.append(emptyEl, treeEl);
  sidebar.append(header, body);

  function setSidebarWidth(nextWidth) {
    const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(nextWidth)));
    sidebarWidth = width;
    if (sidebar) sidebar.style.width = width + "px";
    if (resizer) resizer.setAttribute("aria-valuenow", String(width));
    scheduleResize();
  }

  function setSidebarVisible(visible) {
    sidebarVisible = !!visible;
    if (sidebar) sidebar.hidden = !sidebarVisible;
    if (resizer) resizer.hidden = !sidebarVisible;
    scheduleResize();
  }

  function showSidebar() {
    setSidebarVisible(true);
  }

  function hideSidebar() {
    setSidebarVisible(false);
  }

  function toggleSidebar() {
    setSidebarVisible(!sidebarVisible);
  }

  function updateHeader() {
    const label = rootHandle ? rootName : "Explorer";
    if (rootNameEl) {
      rootNameEl.textContent = label.toLocaleUpperCase();
      rootNameEl.title = rootHandle ? rootName : "No folder open";
    }
    const enabled = !!rootHandle;
    if (refreshButton) refreshButton.disabled = !enabled;
    if (createButton) createButton.disabled = !enabled;
    if (collapseButton) collapseButton.disabled = !enabled;
    if (emptyEl) emptyEl.hidden = enabled;
    if (treeEl) treeEl.hidden = !enabled;
  }

  function currentMeta() {
    const editor = api.getActiveEditor();
    if (!editor) return null;
    try {
      return sessionMeta.get(editor.getSession()) || null;
    } catch {
      return null;
    }
  }

  function updateActiveFileRow() {
    const meta = currentMeta();
    const activePath = meta && meta.path ? meta.path : "";
    for (const [path, record] of fileRecords) {
      record.row.classList.toggle("is-active", !!activePath && path === activePath);
    }
  }

  function recomputeDirtyPaths() {
    const next = new Set();
    for (const meta of trackedMetas) {
      if (meta.dirty && meta.path) next.add(meta.path);
    }
    dirtyPaths = next;
    for (const [path, record] of fileRecords) {
      record.row.classList.toggle("is-dirty", dirtyPaths.has(path));
    }
  }

  function updateStatus() {
    if (!status || !status.element) return;
    const meta = currentMeta();
    const element = status.element;
    element.classList.remove("fa-status-dirty", "fa-status-saved");
    if (!meta) {
      status.update("No file");
      element.title = "No file bound to the active editor — click to toggle File Explorer";
      return;
    }
    const dirty = !!meta.dirty;
    status.update((dirty ? "● " : "✓ ") + meta.name);
    element.classList.toggle("fa-status-dirty", dirty);
    element.classList.toggle("fa-status-saved", !dirty);
    const location = meta.path || meta.name;
    element.title = location + (dirty ? " — unsaved changes" : " — saved") + " — click to toggle File Explorer";
  }

  function scheduleUiRefresh() {
    if (disposed || uiFrame) return;
    uiFrame = window.requestAnimationFrame(() => {
      uiFrame = 0;
      if (disposed) return;
      recomputeDirtyPaths();
      updateActiveFileRow();
      updateStatus();
    });
  }

  function syncTreeDecorations() {
    recomputeDirtyPaths();
    updateActiveFileRow();
    updateStatus();
  }

  resizer.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = sidebar.getBoundingClientRect().width || sidebarWidth;
    const pointerId = event.pointerId;
    const previousUserSelect = document.body.style.userSelect;
    const previousCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    resizer.classList.add("is-dragging");
    try {
      resizer.setPointerCapture(pointerId);
    } catch {
      // Pointer capture is a progressive enhancement.
    }

    function cleanup() {
      resizer.classList.remove("is-dragging");
      document.body.style.userSelect = previousUserSelect;
      document.body.style.cursor = previousCursor;
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", cleanup, true);
      window.removeEventListener("pointercancel", cleanup, true);
      if (typeof resizer.releasePointerCapture === "function") {
        try {
          if (resizer.hasPointerCapture && resizer.hasPointerCapture(pointerId)) {
            resizer.releasePointerCapture(pointerId);
          }
        } catch {
          // Ignore stale pointer capture.
        }
      }
      if (dragCleanup === cleanup) dragCleanup = null;
      scheduleResize();
    }

    function onPointerMove(moveEvent) {
      setSidebarWidth(startWidth + moveEvent.clientX - startX);
    }

    dragCleanup = cleanup;
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", cleanup, true);
    window.addEventListener("pointercancel", cleanup, true);
  });

  resizer.addEventListener("keydown", (event) => {
    const delta = event.key === "ArrowLeft" ? -16 : event.key === "ArrowRight" ? 16 : 0;
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    setSidebarWidth(sidebarWidth + delta);
  });

  async function readDirectory(handle) {
    const entries = [];
    for await (const entry of handle.values()) {
      if (!entry || IGNORED_NAMES.has(entry.name)) continue;
      entries.push({ name: entry.name, kind: entry.kind, handle: entry });
    }
    entries.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    });
    return entries;
  }

  function treeMessage(text, isError) {
    return createEl("div", "fa-tree-message" + (isError ? " is-error" : ""), text);
  }

  function updateSelectedFolder() {
    for (const [path, record] of dirRecords) {
      record.row.classList.toggle("is-selected", path === selectedDirPath);
    }
  }

  function createDirectoryRecord(handle, name, path, depth, container) {
    const row = createEl("div", "fa-row fa-dir");
    row.style.paddingLeft = "calc(10px + " + depth * 14 + "px)";
    row.tabIndex = 0;
    row.dataset.path = path;
    row.dataset.kind = "directory";
    row.setAttribute("role", "treeitem");
    row.setAttribute("aria-expanded", "false");
    row.title = path;
    const arrow = createEl("span", "fa-arrow", "▸");
    const label = createEl("span", "fa-name", name);
    row.append(arrow, label);
    const children = createEl("div", "fa-children");
    children.hidden = true;
    container.append(row, children);

    const record = {
      handle,
      name,
      path,
      depth,
      row,
      arrow,
      children,
      expanded: false,
      loaded: false,
      loading: false,
    };

    row.addEventListener("click", () => {
      selectedDirHandle = handle;
      selectedDirPath = path;
      updateSelectedFolder();
      if (record.expanded) collapseDirectory(record);
      else void expandDirectory(record);
    });
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      row.click();
    });
    return record;
  }

  function createFileRecord(handle, name, path, depth, container) {
    const row = createEl("div", "fa-row fa-file");
    row.style.paddingLeft = "calc(10px + " + depth * 14 + "px)";
    row.tabIndex = 0;
    row.dataset.path = path;
    row.dataset.kind = "file";
    row.setAttribute("role", "treeitem");
    row.title = path;
    const spacer = createEl("span", "fa-arrow", "");
    const label = createEl("span", "fa-name", name);
    const dot = createEl("span", "fa-dirty-dot", "●");
    dot.setAttribute("aria-label", "Unsaved changes");
    row.append(spacer, label, dot);
    container.appendChild(row);

    const record = { handle, name, path, row };
    row.classList.toggle("is-dirty", dirtyPaths.has(path));
    row.addEventListener("click", () => {
      void openFileAtHandle(handle, path).catch(notifyFailure);
    });
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      row.click();
    });
    return record;
  }

  function renderEntries(parentPath, entries, depth, container, token) {
    for (const entry of entries) {
      const path = parentPath ? parentPath + "/" + entry.name : entry.name;
      if (entry.kind === "directory") {
        const record = createDirectoryRecord(entry.handle, entry.name, path, depth, container);
        dirRecords.set(path, record);
        if (expandedDirs.has(path)) void expandDirectory(record, { auto: true, token });
      } else {
        fileRecords.set(path, createFileRecord(entry.handle, entry.name, path, depth, container));
      }
    }
    if (!entries.length && depth > 0) {
      container.appendChild(treeMessage("Empty folder"));
    }
  }

  async function expandDirectory(record, options = {}) {
    if (!record || record.expanded) return;
    record.expanded = true;
    expandedDirs.add(record.path);
    record.row.classList.add("is-open");
    record.row.setAttribute("aria-expanded", "true");
    record.arrow.textContent = "▾";
    record.children.hidden = false;
    if (record.loaded || record.loading) return;

    const token = options.token !== undefined ? options.token : renderToken;
    record.loading = true;
    record.children.replaceChildren(treeMessage("Loading…"));
    let entries;
    try {
      entries = await readDirectory(record.handle);
    } catch (error) {
      record.loading = false;
      if (!disposed && token === renderToken && dirRecords.get(record.path) === record) {
        record.children.replaceChildren(treeMessage("Unable to read folder", true));
      }
      return;
    }
    record.loading = false;
    if (disposed || token !== renderToken || dirRecords.get(record.path) !== record) return;
    record.loaded = true;
    record.children.replaceChildren();
    renderEntries(record.path, entries, record.depth + 1, record.children, token);
    updateActiveFileRow();
  }

  function collapseDirectory(record) {
    if (!record) return;
    record.expanded = false;
    expandedDirs.delete(record.path);
    record.row.classList.remove("is-open");
    record.row.setAttribute("aria-expanded", "false");
    record.arrow.textContent = "▸";
    record.children.hidden = true;
  }

  function collapseAll() {
    expandedDirs.clear();
    for (const record of dirRecords.values()) {
      if (record.expanded) collapseDirectory(record);
    }
  }

  async function renderTree() {
    if (!rootHandle || disposed) return;
    const token = ++renderToken;
    dirRecords.clear();
    fileRecords.clear();
    treeEl.replaceChildren(treeMessage("Loading…"));
    let entries;
    try {
      entries = await readDirectory(rootHandle);
    } catch (error) {
      if (!disposed && token === renderToken) {
        treeEl.replaceChildren(treeMessage("Unable to read folder", true));
        updateStatus();
      }
      return;
    }
    if (disposed || token !== renderToken) return;
    treeEl.replaceChildren();
    if (!entries.length) {
      treeEl.appendChild(treeMessage("Empty folder"));
    } else {
      renderEntries("", entries, 0, treeEl, token);
    }
    syncTreeDecorations();
  }

  async function refreshTree(showNotice) {
    if (!rootHandle) {
      api.notify("Open a folder first to refresh the explorer.", "error", 2200);
      return;
    }
    await renderTree();
    if (showNotice && !disposed) api.notify("Explorer refreshed.", "info", 1400);
  }

  function expandAncestors(path) {
    if (!path) return;
    const parts = path.split("/");
    let prefix = "";
    for (let index = 0; index < parts.length - 1; index += 1) {
      prefix = prefix ? prefix + "/" + parts[index] : parts[index];
      expandedDirs.add(prefix);
    }
  }

  async function createFile() {
    if (!rootHandle) {
      api.notify("Open a folder first.", "error", 2200);
      return;
    }
    const name = window.prompt("New file name", "untitled.txt");
    if (name === null) return;
    const clean = name.trim();
    if (!clean) return;
    if (clean.includes("/") || clean.includes("\\")) {
      api.notify("Use a single file name (no slashes).", "error", 2600);
      return;
    }
    const target = selectedDirHandle || rootHandle;
    try {
      await target.getFileHandle(clean, { create: true });
      if (selectedDirPath) expandedDirs.add(selectedDirPath);
      await renderTree();
      if (!disposed) api.notify("Created " + clean, "success", 1600);
    } catch (error) {
      notifyFailure(error);
    }
  }

  function findEditorForSession(session) {
    if (!session) return null;
    for (const editor of api.getAllEditors()) {
      try {
        if (editor.getSession() === session) return editor;
      } catch {
        // An editor can be torn down while it is being inspected.
      }
    }
    return null;
  }

  // Publish a stable, serialisable snapshot for other plugins (notably
  // breadcrumbs). The session field is the public, cross-plugin contract.
  function publishSessionState(session, meta, editor) {
    if (!session) return;
    let snapshot = null;
    if (meta) {
      snapshot = {
        name: meta.name || "untitled.txt",
        path: meta.path || null,
        dirty: !!meta.dirty,
      };
      session.__webeditorFile = snapshot;
    } else if ("__webeditorFile" in session) {
      delete session.__webeditorFile;
    }
    const owner = editor || findEditorForSession(session);
    void api.runHooks("file:state", {
      session,
      editor: owner,
      meta: session.__webeditorFile || null,
    });
  }

  function clearSessionState() {
    const sessions = new Set(trackedSessions);
    for (const editor of api.getAllEditors()) {
      try {
        const session = editor.getSession();
        if (session) sessions.add(session);
      } catch {
        // Ignore editors that are being destroyed with their pane.
      }
    }
    for (const session of sessions) {
      try {
        delete session.__webeditorFile;
      } catch {
        // A destroyed session may reject property access.
      }
      // Let other plugins (for example breadcrumbs) reset immediately instead
      // of waiting for the next focus or buffer event.
      void api.runHooks("file:state", {
        session,
        editor: findEditorForSession(session),
        meta: null,
      });
    }
    trackedSessions.clear();
  }

  function assignMeta(session, meta, editor) {
    const previous = sessionMeta.get(session);
    if (previous) trackedMetas.delete(previous);
    sessionMeta.set(session, meta);
    trackedMetas.add(meta);
    trackedSessions.add(session);
    publishSessionState(session, meta, editor);
  }

  function loadTextIntoEditor(editor, text, options) {
    const meta = {
      handle: options.handle || null,
      fallbackFile: options.fallbackFile || null,
      name: options.name || "untitled.txt",
      path: options.path || null,
      savedText: text,
      dirty: false,
    };
    assignMeta(editor.getSession(), meta, editor);
    editor.setValue(text, -1);
    editor.clearSelection();
    api.setActiveEditor(editor);
    editor.focus();
    syncTreeDecorations();
  }

  function confirmDiscard(editor) {
    const meta = sessionMeta.get(editor.getSession());
    if (!meta || !meta.dirty) return true;
    return window.confirm('Discard unsaved changes to "' + meta.name + '"?');
  }

  async function openFileAtHandle(handle, path) {
    const editor = api.getActiveEditor();
    if (!editor) {
      api.notify("No active editor.", "error", 2200);
      return;
    }
    if (!confirmDiscard(editor)) return;
    let text;
    try {
      const file = await handle.getFile();
      text = await file.text();
    } catch (error) {
      notifyFailure(error);
      return;
    }
    if (disposed || !api.getAllEditors().includes(editor)) return;
    loadTextIntoEditor(editor, text, { handle, name: handle.name, path });
  }

  async function resolvePathForHandle(handle) {
    if (!rootHandle || !handle) return null;
    for (const [path, record] of fileRecords) {
      try {
        if (record.handle === handle) return path;
        if (typeof handle.isSameEntry === "function" && await handle.isSameEntry(record.handle)) return path;
      } catch {
        // Handles from different file systems cannot be compared.
      }
    }
    const queue = [{ dir: rootHandle, path: "" }];
    let scanned = 0;
    while (queue.length) {
      const current = queue.shift();
      let entries;
      try {
        entries = await readDirectory(current.dir);
      } catch {
        continue;
      }
      for (const entry of entries) {
        scanned += 1;
        if (scanned > MAX_SCAN_ENTRIES) return null;
        const entryPath = current.path ? current.path + "/" + entry.name : entry.name;
        if (entry.kind === "directory") {
          queue.push({ dir: entry.handle, path: entryPath });
          continue;
        }
        try {
          const same = entry.handle === handle
            || (typeof handle.isSameEntry === "function" && await handle.isSameEntry(entry.handle));
          if (same) return entryPath;
        } catch {
          // Ignore handles that cannot be compared.
        }
      }
    }
    return null;
  }

  async function locateFileInTree(editor, meta) {
    if (!rootHandle || !meta || !meta.handle || disposed) return;
    const path = await resolvePathForHandle(meta.handle);
    if (disposed || sessionMeta.get(editor.getSession()) !== meta) return;
    meta.path = path || null;
    publishSessionState(editor.getSession(), meta, editor);
    if (path) {
      expandAncestors(path);
      await renderTree();
    } else {
      syncTreeDecorations();
    }
  }

  function openFileFallback(editor) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "text/*,.md,.markdown,.json,.jsonc,.js,.mjs,.cjs,.ts,.tsx,.jsx,.css,.scss,.html,.htm,.xml,.svg,.yaml,.yml,.toml,.ini,.conf,.env,.log,.sql,.py,.rb,.go,.rs,.java,.c,.h,.cpp,.hpp,.cs,.sh,.bash,.zsh";
    input.style.position = "fixed";
    input.style.left = "-9999px";
    input.style.width = "1px";
    input.style.height = "1px";
    input.style.opacity = "0";
    let settled = false;
    const cleanup = () => {
      if (settled) return;
      settled = true;
      input.remove();
    };
    input.addEventListener("cancel", cleanup);
    input.addEventListener("change", () => {
      const file = input.files && input.files[0];
      cleanup();
      if (!file || disposed) return;
      if (!confirmDiscard(editor)) return;
      void file.text().then((text) => {
        if (disposed || !api.getAllEditors().includes(editor)) return;
        loadTextIntoEditor(editor, text, { handle: null, fallbackFile: file, name: file.name, path: null });
        api.notify("Loaded " + file.name + " (read-only fallback).", "info", 2600);
      }).catch(notifyFailure);
    });
    document.body.appendChild(input);
    input.click();
  }

  function openFile() {
    const editor = api.getActiveEditor();
    if (!editor) {
      api.notify("No active editor.", "error", 2200);
      return;
    }
    if (!hasOpenPicker) {
      openFileFallback(editor);
      return;
    }
    return (async () => {
      let handles;
      try {
        handles = await window.showOpenFilePicker({ multiple: false });
      } catch (error) {
        if (isAbortError(error)) return;
        throw error;
      }
      if (disposed) return;
      const handle = handles && handles[0];
      if (!handle) return;
      if (!confirmDiscard(editor)) return;
      let text;
      try {
        const file = await handle.getFile();
        text = await file.text();
      } catch (error) {
        notifyFailure(error);
        return;
      }
      if (disposed || !api.getAllEditors().includes(editor)) return;
      loadTextIntoEditor(editor, text, { handle, name: handle.name, path: null });
      const meta = sessionMeta.get(editor.getSession());
      if (rootHandle) {
        void locateFileInTree(editor, meta).catch(notifyFailure);
      }
    })().catch(notifyFailure);
  }

  function downloadText(name, text) {
    const fileName = name || "untitled.txt";
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function writeTextToHandle(handle, text) {
    const writable = await handle.createWritable();
    try {
      await writable.write(text);
    } catch (error) {
      try {
        await writable.abort();
      } catch {
        // The writable may already be closed.
      }
      throw error;
    }
    await writable.close();
  }

  function afterSave(editor, meta, text) {
    meta.savedText = text;
    let current = text;
    try {
      current = editor.getValue();
    } catch {
      current = text;
    }
    meta.dirty = current !== text;
    publishSessionState(editor.getSession(), meta, editor);
    scheduleUiRefresh();
  }

  function save() {
    const editor = api.getActiveEditor();
    if (!editor) {
      api.notify("No active editor.", "error", 2200);
      return;
    }
    const meta = sessionMeta.get(editor.getSession());
    if (!meta) {
      return saveAs();
    }
    const text = editor.getValue();
    if (meta.handle && typeof meta.handle.createWritable === "function") {
      return (async () => {
        await writeTextToHandle(meta.handle, text);
        if (disposed) return;
        afterSave(editor, meta, text);
        api.notify("Saved " + meta.name + ".", "success", 1500);
      })().catch(notifyFailure);
    }
    if (hasSavePicker) return saveAs();
    downloadText(meta.name, text);
    afterSave(editor, meta, text);
    api.notify("Downloaded " + meta.name + ".", "success", 1800);
  }

  function saveAs() {
    const editor = api.getActiveEditor();
    if (!editor) {
      api.notify("No active editor.", "error", 2200);
      return;
    }
    const meta = sessionMeta.get(editor.getSession());
    const suggestedName = meta && meta.name ? meta.name : "untitled.txt";
    if (!hasSavePicker) {
      const answer = window.prompt("Save file as", suggestedName);
      if (answer === null) return;
      const name = answer.trim() || suggestedName;
      const text = editor.getValue();
      downloadText(name, text);
      const next = {
        handle: null,
        fallbackFile: null,
        name,
        path: null,
        savedText: text,
        dirty: false,
      };
      assignMeta(editor.getSession(), next, editor);
      scheduleUiRefresh();
      api.notify("Downloaded " + name + ".", "success", 1800);
      return;
    }
    return (async () => {
      let handle;
      try {
        handle = await window.showSaveFilePicker({ suggestedName });
      } catch (error) {
        if (isAbortError(error)) return;
        throw error;
      }
      if (disposed || !api.getAllEditors().includes(editor)) return;
      const text = editor.getValue();
      try {
        await writeTextToHandle(handle, text);
      } catch (error) {
        notifyFailure(error);
        return;
      }
      if (disposed || !api.getAllEditors().includes(editor)) return;
      const next = {
        handle,
        fallbackFile: null,
        name: handle.name,
        path: null,
        savedText: text,
        dirty: editor.getValue() !== text,
      };
      assignMeta(editor.getSession(), next, editor);
      scheduleUiRefresh();
      api.notify("Saved " + handle.name + ".", "success", 1600);
      if (rootHandle) {
        const path = await resolvePathForHandle(handle);
        if (disposed || sessionMeta.get(editor.getSession()) !== next) return;
        next.path = path || null;
        publishSessionState(editor.getSession(), next, editor);
        if (path) {
          expandAncestors(path);
          await renderTree();
        } else {
          syncTreeDecorations();
        }
      }
    })().catch(notifyFailure);
  }

  function openFolder() {
    if (!hasDirectoryPicker) {
      api.notify("Folder Explorer requires a Chromium-based browser (Chrome, Edge, Brave).", "error", 5200);
      return;
    }
    return (async () => {
      let handle;
      try {
        handle = await window.showDirectoryPicker({ mode: "readwrite" });
      } catch (error) {
        if (isAbortError(error)) return;
        throw error;
      }
      if (disposed) return;
      rootHandle = handle;
      rootName = handle.name;
      expandedDirs.clear();
      selectedDirHandle = handle;
      selectedDirPath = "";
      updateHeader();
      showSidebar();
      await renderTree();
      scheduleResize();
      if (!disposed) api.notify("Opened " + handle.name + ".", "success", 1600);
    })().catch(notifyFailure);
  }

  api.addHook("buffer:changed", ({ session, editor }) => {
    if (disposed) return;
    const meta = session ? sessionMeta.get(session) : null;
    if (meta) {
      const wasDirty = !!meta.dirty;
      let value = meta.savedText;
      try {
        value = session.getValue();
      } catch {
        // A destroyed session can still deliver a trailing change event.
      }
      const dirty = value !== meta.savedText;
      if (dirty !== wasDirty) {
        meta.dirty = dirty;
        publishSessionState(session, meta, editor);
      }
    }
    scheduleUiRefresh();
  });

  api.addHook("editor:focus", () => scheduleUiRefresh());
  api.addHook("editor:created", () => scheduleUiRefresh());
  api.addHook("editor:destroyed", () => scheduleUiRefresh());

  api.registerCommand({
    id: "fileaccess.openFile",
    title: "File: Open File…",
    category: "File",
    shortcut: "Ctrl+O",
    description: "Open a local file into the active editor.",
    run: openFile,
  });

  api.registerCommand({
    id: "fileaccess.openFolder",
    title: "File: Open Folder (Explorer)…",
    category: "File",
    shortcut: "Ctrl+Shift+O",
    description: "Open a local folder and browse it in the left sidebar.",
    run: openFolder,
  });

  api.registerCommand({
    id: "fileaccess.save",
    title: "File: Save",
    category: "File",
    shortcut: "Ctrl+S",
    description: "Write the active editor back to its local file.",
    run: save,
  });

  api.registerCommand({
    id: "fileaccess.saveAs",
    title: "File: Save As…",
    category: "File",
    shortcut: "Ctrl+Shift+S",
    description: "Save the active editor to a new local file.",
    run: saveAs,
  });

  api.registerCommand({
    id: "fileaccess.toggleSidebar",
    title: "File: Toggle File Explorer",
    category: "File",
    shortcut: "Ctrl+B",
    description: "Show or hide the left File Explorer sidebar.",
    run: toggleSidebar,
  });

  api.registerCommand({
    id: "fileaccess.refreshTree",
    title: "File: Refresh Explorer",
    category: "File",
    description: "Re-read the open folder and refresh the file tree.",
    run: () => refreshTree(true),
  });

  function cleanup() {
    if (disposed) return;
    disposed = true;
    clearSessionState();
    renderToken += 1;
    if (resizeFrame) {
      window.cancelAnimationFrame(resizeFrame);
      resizeFrame = 0;
    }
    if (uiFrame) {
      window.cancelAnimationFrame(uiFrame);
      uiFrame = 0;
    }
    if (dragCleanup) {
      const cancelDrag = dragCleanup;
      dragCleanup = null;
      try {
        cancelDrag();
      } catch {
        // Drag cleanup is best effort during teardown.
      }
    }
    if (status) {
      try {
        status.remove();
      } catch {
        // The status item may already have been disposed by the core.
      }
      status = null;
    }
    try {
      api.ui.removeStatusItem("fileaccess.current");
    } catch {
      // Ignore a status bar that is already being torn down.
    }
    if (shell) {
      if (workspace.parentNode === shell && shell.parentNode) {
        shell.parentNode.insertBefore(workspace, shell);
      }
      shell.remove();
      shell = null;
    }
    sidebar = null;
    resizer = null;
    treeEl = null;
    emptyEl = null;
    rootNameEl = null;
    refreshButton = null;
    createButton = null;
    collapseButton = null;
    closeButton = null;
    if (styleEl) {
      styleEl.remove();
      styleEl = null;
    }
    for (const editor of api.getAllEditors()) {
      try {
        editor.resize();
      } catch {
        // Ignore editors that are being destroyed with their pane.
      }
    }
    if (state && state.cleanup === cleanup) state = null;
  }

  updateHeader();
  updateStatus();
  scheduleResize();
  state = { cleanup };
}

export function deactivate() {
  const current = state;
  if (!current) return;
  state = null;
  try {
    current.cleanup();
  } catch (error) {
    console.warn("[fileaccess] cleanup failed", error);
  }
}
