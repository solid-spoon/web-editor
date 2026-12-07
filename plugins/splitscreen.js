/**
 * Web Editor — Split Screen plugin.
 *
 * Contract:
 *   export const meta = { id, name, description }
 *   export function activate(api)
 *   export function deactivate(api)
 *
 * The module is imported lazily by the core the first time one of its
 * commands or shortcuts is used. It only relies on the public EditorAPI.
 */

export const meta = {
  id: "splitscreen",
  name: "Split Screen",
  description: "Resizable editor panes, shared sessions, and keyboard split navigation.",
};

let state = null;

export function activate(api) {
  if (state) return;

  const workspace = api.ui.slots.workspace;
  if (!workspace) throw new Error("[splitscreen] Workspace UI slot is missing.");

  let resizeFrame = 0;
  let dragCleanup = null;

  const status = api.ui.addStatusItem("splitscreen.panes", "1 pane", {
    title: "Editor panes",
    align: "right",
    accent: false,
  });

  function getPanes() {
    return [...workspace.querySelectorAll(".pane")];
  }

  function paneForEditor(editor) {
    if (!editor || !editor.container || typeof editor.container.closest !== "function") return null;
    return editor.container.closest(".pane");
  }

  function editorForPane(pane) {
    if (!pane) return null;
    const host = pane.querySelector(".editor-host");
    if (!host) return null;
    return api.getAllEditors().find((editor) => editor.container === host) || null;
  }

  function getGroupChildren(group) {
    return [...group.children].filter((child) => child.classList.contains("pane") || child.classList.contains("split-group"));
  }

  function createPane() {
    const pane = document.createElement("div");
    pane.className = "pane";
    const host = document.createElement("div");
    host.className = "editor-host";
    pane.appendChild(host);
    return { pane, host };
  }

  function updateStatus() {
    const count = getPanes().length;
    if (status) status.update(count + (count === 1 ? " pane" : " panes"));
  }

  function resizeAll() {
    for (const editor of api.getAllEditors()) {
      try {
        editor.resize();
      } catch {
        // A destroyed editor may still be in the middle of its destroy event.
      }
    }
  }

  function scheduleResize() {
    if (resizeFrame) return;
    resizeFrame = window.requestAnimationFrame(() => {
      resizeFrame = 0;
      resizeAll();
    });
  }

  function focusPane(pane) {
    const editor = editorForPane(pane);
    if (!editor) return false;
    api.setActiveEditor(editor);
    editor.focus();
    editor.resize();
    return true;
  }

  function setGroupRatio(group, ratio) {
    const children = getGroupChildren(group);
    if (children.length !== 2) return;
    const clamped = Math.min(0.92, Math.max(0.08, ratio));
    const [first, second] = children;
    for (const child of children) {
      child.style.flexBasis = "0";
      child.style.flexShrink = "1";
      child.style.minWidth = "0";
      child.style.minHeight = "0";
    }
    first.style.flexGrow = String(clamped);
    second.style.flexGrow = String(1 - clamped);
    const splitter = group.querySelector(":scope > .splitter");
    if (splitter) splitter.setAttribute("aria-valuenow", String(Math.round(clamped * 100)));
  }

  function nudgeGroup(group, delta) {
    if (!group) return;
    const children = getGroupChildren(group);
    if (children.length !== 2) return;
    const direction = group.dataset.direction;
    const rect = group.getBoundingClientRect();
    const total = direction === "row" ? rect.width : rect.height;
    if (total <= 0) return;
    const firstSize = direction === "row"
      ? children[0].getBoundingClientRect().width
      : children[0].getBoundingClientRect().height;
    setGroupRatio(group, firstSize / total + delta);
    scheduleResize();
  }

  function createSplitter(group, direction) {
    const splitter = document.createElement("div");
    splitter.className = "splitter";
    splitter.dataset.direction = direction;
    splitter.tabIndex = 0;
    splitter.setAttribute("role", "separator");
    splitter.setAttribute("aria-orientation", direction === "row" ? "vertical" : "horizontal");
    splitter.setAttribute("aria-label", direction === "row" ? "Resize panes horizontally" : "Resize panes vertically");

    splitter.addEventListener("keydown", (event) => {
      const forward = direction === "row" ? event.key === "ArrowRight" : event.key === "ArrowDown";
      const backward = direction === "row" ? event.key === "ArrowLeft" : event.key === "ArrowUp";
      if (!forward && !backward) return;
      event.preventDefault();
      event.stopPropagation();
      nudgeGroup(group, forward ? 0.04 : -0.04);
    });

    splitter.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const directionNow = group.dataset.direction;
      const children = getGroupChildren(group);
      if (children.length !== 2) return;

      const rect = group.getBoundingClientRect();
      const total = directionNow === "row" ? rect.width : rect.height;
      if (total <= 0) return;

      const firstSize = directionNow === "row"
        ? children[0].getBoundingClientRect().width
        : children[0].getBoundingClientRect().height;
      const secondSize = directionNow === "row"
        ? children[1].getBoundingClientRect().width
        : children[1].getBoundingClientRect().height;
      const available = firstSize + secondSize;
      if (available <= 0) return;

      event.preventDefault();
      event.stopPropagation();
      const start = directionNow === "row" ? event.clientX : event.clientY;
      const minimum = Math.min(140, Math.max(32, available / 2 - 1));
      const previousUserSelect = document.body.style.userSelect;
      const previousCursor = document.body.style.cursor;
      document.body.style.userSelect = "none";
      document.body.style.cursor = directionNow === "row" ? "col-resize" : "row-resize";
      splitter.classList.add("is-dragging");

      const pointerId = event.pointerId;
      try {
        splitter.setPointerCapture(pointerId);
      } catch {
        // Pointer capture is a progressive enhancement.
      }

      function cleanup() {
        splitter.classList.remove("is-dragging");
        document.body.style.userSelect = previousUserSelect;
        document.body.style.cursor = previousCursor;
        window.removeEventListener("pointermove", onPointerMove, true);
        window.removeEventListener("pointerup", onPointerUp, true);
        window.removeEventListener("pointercancel", onPointerUp, true);
        if (typeof splitter.releasePointerCapture === "function") {
          try {
            if (splitter.hasPointerCapture && splitter.hasPointerCapture(pointerId)) {
              splitter.releasePointerCapture(pointerId);
            }
          } catch {
            // Ignore stale pointer capture.
          }
        }
        if (dragCleanup === cleanup) dragCleanup = null;
        scheduleResize();
      }

      function onPointerMove(moveEvent) {
        const position = directionNow === "row" ? moveEvent.clientX : moveEvent.clientY;
        const delta = position - start;
        const nextFirst = Math.max(minimum, Math.min(available - minimum, firstSize + delta));
        setGroupRatio(group, nextFirst / available);
        scheduleResize();
      }

      function onPointerUp() {
        cleanup();
      }

      dragCleanup = cleanup;
      window.addEventListener("pointermove", onPointerMove, true);
      window.addEventListener("pointerup", onPointerUp, true);
      window.addEventListener("pointercancel", onPointerUp, true);
    });

    return splitter;
  }

  function split(direction, cloneBuffer) {
    const sourceEditor = api.getActiveEditor();
    if (!sourceEditor) return;
    const sourcePane = paneForEditor(sourceEditor);
    if (!sourcePane || !workspace.contains(sourcePane)) return;
    const parent = sourcePane.parentElement;
    if (!parent) return;

    const sourceSession = sourceEditor.getSession();
    const previousGrow = sourcePane.style.flexGrow;

    const group = document.createElement("div");
    group.className = "split-group";
    group.dataset.direction = direction;
    group.style.flex = "1 1 0";
    if (previousGrow) group.style.flexGrow = previousGrow;

    parent.insertBefore(group, sourcePane);
    group.appendChild(sourcePane);
    sourcePane.style.flex = "1 1 0";

    const splitter = createSplitter(group, direction);
    group.appendChild(splitter);

    const created = createPane();
    created.pane.style.flex = "1 1 0";
    group.appendChild(created.pane);

    let newEditor;
    try {
      newEditor = api.createEditorInstance(created.host, cloneBuffer ? sourceSession : undefined);
    } catch (error) {
      parent.insertBefore(sourcePane, group);
      if (previousGrow) sourcePane.style.flexGrow = previousGrow;
      group.remove();
      throw error;
    }

    if (cloneBuffer) {
      try {
        const cursor = sourceEditor.getCursorPosition();
        newEditor.moveCursorToPosition(cursor);
        newEditor.clearSelection();
        newEditor.scrollToLine(cursor.row, false, false);
      } catch {
        // Cursor propagation is cosmetic; the shared session is the core feature.
      }
    }

    api.setActiveEditor(newEditor);
    newEditor.focus();
    setGroupRatio(group, 0.5);
    scheduleResize();
    updateStatus();

    window.requestAnimationFrame(() => {
      if (!state) return;
      resizeAll();
      newEditor.focus();
    });
  }

  function closeActive() {
    const panes = getPanes();
    if (panes.length <= 1) return;

    const activeEditor = api.getActiveEditor();
    const activePane = paneForEditor(activeEditor);
    if (!activePane) return;

    const paneIndex = panes.indexOf(activePane);
    const group = activePane.parentElement && activePane.parentElement.classList.contains("split-group")
      ? activePane.parentElement
      : null;

    api.destroyEditorInstance(activeEditor);
    activePane.remove();

    if (group) {
      const grandparent = group.parentElement;
      if (grandparent) {
        const remaining = getGroupChildren(group);
        const inheritedGrow = group.style.flexGrow;
        const isRoot = grandparent === workspace;

        for (const child of remaining) {
          grandparent.insertBefore(child, group);
          if (isRoot) {
            child.style.flex = "1 1 0";
          } else {
            child.style.flexGrow = inheritedGrow || "1";
            child.style.flexBasis = "0";
            child.style.flexShrink = "1";
          }
        }
        group.remove();
      } else {
        group.remove();
      }
    }

    const remainingPanes = getPanes();
    const targetPane = remainingPanes[Math.min(paneIndex, remainingPanes.length - 1)] || remainingPanes[0];
    if (targetPane) focusPane(targetPane);
    scheduleResize();
    updateStatus();
  }

  function focusRelative(step) {
    const panes = getPanes();
    if (panes.length < 2) return;
    const activePane = paneForEditor(api.getActiveEditor());
    const current = activePane ? panes.indexOf(activePane) : -1;
    const next = (current + step + panes.length) % panes.length;
    focusPane(panes[next]);
  }

  const onWindowResize = () => scheduleResize();
  window.addEventListener("resize", onWindowResize);

  api.registerCommand({
    id: "splitscreen.splitVertical",
    title: "Split Vertically",
    category: "Split Screen",
    shortcut: "Alt+\\",
    description: "Create a new pane to the right with an empty buffer.",
    run: () => split("row", false),
  });

  api.registerCommand({
    id: "splitscreen.splitHorizontal",
    title: "Split Horizontally",
    category: "Split Screen",
    shortcut: "Alt+-",
    description: "Create a new pane below with an empty buffer.",
    run: () => split("column", false),
  });

  api.registerCommand({
    id: "splitscreen.cloneBuffer",
    title: "Clone Active Buffer in Split",
    category: "Split Screen",
    shortcut: "Alt+Shift+\\",
    description: "Open a new pane sharing the active EditSession.",
    run: () => split("row", true),
  });

  api.registerCommand({
    id: "splitscreen.closeActive",
    title: "Close Active Split",
    category: "Split Screen",
    shortcut: "Alt+W",
    description: "Close the focused pane and focus its neighbour.",
    run: closeActive,
  });

  api.registerCommand({
    id: "splitscreen.focusNext",
    title: "Focus Next Split",
    category: "Split Screen",
    shortcut: "Alt+Right",
    description: "Move focus to the next pane.",
    run: () => focusRelative(1),
  });

  api.registerCommand({
    id: "splitscreen.focusPrevious",
    title: "Focus Previous Split",
    category: "Split Screen",
    shortcut: "Alt+Left",
    description: "Move focus to the previous pane.",
    run: () => focusRelative(-1),
  });

  state = {
    workspace,
    status,
    cleanup() {
      window.removeEventListener("resize", onWindowResize);
      if (resizeFrame) {
        window.cancelAnimationFrame(resizeFrame);
        resizeFrame = 0;
      }
      if (dragCleanup) {
        dragCleanup();
        dragCleanup = null;
      }
    },
  };

  updateStatus();
}

export function deactivate() {
  if (!state) return;
  const { workspace, cleanup } = state;
  cleanup();

  const panes = [...workspace.querySelectorAll(".pane")];
  const keepPane = panes[0] || null;
  const keepEditor = keepPane
    ? (() => {
        const host = keepPane.querySelector(".editor-host");
        return host ? (window.EditorAPI ? window.EditorAPI.getAllEditors().find((editor) => editor.container === host) : null) : null;
      })()
    : null;

  for (const pane of panes) {
    if (pane === keepPane) continue;
    const host = pane.querySelector(".editor-host");
    const editor = host && window.EditorAPI
      ? window.EditorAPI.getAllEditors().find((candidate) => candidate.container === host)
      : null;
    if (editor) window.EditorAPI.destroyEditorInstance(editor);
    pane.remove();
  }

  if (keepPane) {
    workspace.appendChild(keepPane);
    for (const key of ["flex", "flex-grow", "flex-shrink", "flex-basis"]) {
      keepPane.style.removeProperty(key);
    }
    for (const child of [...workspace.children]) {
      if (child !== keepPane) child.remove();
    }
    if (keepEditor && window.EditorAPI) {
      window.EditorAPI.setActiveEditor(keepEditor);
      keepEditor.focus();
      keepEditor.resize();
    }
  }

  state = null;
}
