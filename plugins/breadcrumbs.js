/**
 * Web Editor — Breadcrumbs plugin.
 *
 * Reflects the active editor in the browser tab: a `folder › file` title and a
 * dirty-state favicon. The plugin is intentionally decoupled from File Access:
 * it reads the public `session.__webeditorFile` snapshot and listens to the
 * `file:state` hook, so either plugin can be enabled without the other.
 *
 *   export const meta = { id, name, description }
 *   export function activate(api)
 *   export function deactivate()
 */

export const meta = {
  id: "breadcrumbs",
  name: "Breadcrumbs",
  description: "Show the active file path in the tab title and mark unsaved buffers with a dirty favicon.",
};

const BASE_TITLE = "Web Editor";
const FALLBACK_ICON = "favicon.svg";
const ICON_BACKGROUND = "#181825";
const DOT_COLORS = Object.freeze({
  red: "#f38ba8",
  yellow: "#f9e2af",
});

function buildDirtyIcon(color) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">' +
    '<rect width="64" height="64" rx="14" fill="' + ICON_BACKGROUND + '"/>' +
    '<circle cx="32" cy="32" r="14" fill="' + color + '"/>' +
    "</svg>";
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

const DIRTY_ICONS = Object.freeze({
  red: buildDirtyIcon(DOT_COLORS.red),
  yellow: buildDirtyIcon(DOT_COLORS.yellow),
});

let state = null;

export function activate(api) {
  if (state) return;

  let mode = api.storage.get("mode", "breadcrumbs") === "short" ? "short" : "breadcrumbs";
  let dotColor = api.storage.get("dotColor", "red") === "yellow" ? "yellow" : "red";
  // Scratchpads have no File Access metadata. Tracking them is opt-in because
  // a scratchpad is "dirty" from the moment the user types, which can be noisy.
  const trackScratchpad = api.storage.get("trackScratchpad", false) === true;

  let link = document.querySelector('link[rel~="icon"]');
  let createdLink = false;
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    link.type = "image/svg+xml";
    link.href = FALLBACK_ICON;
    document.head.appendChild(link);
    createdLink = true;
  }
  const originalHrefAttr = link.getAttribute("href");
  const originalHref = originalHrefAttr || FALLBACK_ICON;

  const scratchBaselines = new WeakMap();
  let disposed = false;

  function activeSession() {
    const editor = api.getActiveEditor();
    if (!editor) return null;
    try {
      return editor.getSession();
    } catch {
      return null;
    }
  }

  function scratchpadDirty(session) {
    if (!trackScratchpad || !session) return false;
    try {
      let baseline = scratchBaselines.get(session);
      if (baseline === undefined) {
        baseline = session.getValue();
        scratchBaselines.set(session, baseline);
      }
      return session.getValue() !== baseline;
    } catch {
      return false;
    }
  }

  function activeView() {
    const session = activeSession();
    const fileMeta = session && session.__webeditorFile ? session.__webeditorFile : null;
    let title = BASE_TITLE;
    if (fileMeta) {
      if (mode === "breadcrumbs" && fileMeta.path) {
        const parts = String(fileMeta.path).split("/").filter(Boolean);
        title = parts.length ? parts.join(" › ") : fileMeta.name || BASE_TITLE;
      } else {
        title = fileMeta.name || BASE_TITLE;
      }
    }
    // The dirty marker belongs to the favicon; the title never gets a ● prefix.
    const dirty = fileMeta ? fileMeta.dirty === true : scratchpadDirty(session);
    return { title, dirty };
  }

  function render() {
    if (disposed) return;
    const view = activeView();
    if (document.title !== view.title) document.title = view.title;
    if (!link) return;
    const nextHref = view.dirty ? DIRTY_ICONS[dotColor] : originalHref;
    if (link.getAttribute("href") !== nextHref) link.setAttribute("href", nextHref);
  }

  function toggleMode() {
    mode = mode === "breadcrumbs" ? "short" : "breadcrumbs";
    api.storage.set("mode", mode);
    render();
    api.notify(
      "Tab title format: " + (mode === "breadcrumbs" ? "folder › file" : "filename"),
      "info",
      1600,
    );
  }

  function toggleDotColor() {
    dotColor = dotColor === "red" ? "yellow" : "red";
    api.storage.set("dotColor", dotColor);
    render();
    api.notify(
      "Dirty favicon dot: " + (dotColor === "red" ? "Catppuccin Red" : "Catppuccin Yellow"),
      "info",
      1600,
    );
  }

  function cleanup() {
    if (disposed) return;
    disposed = true;
    document.title = BASE_TITLE;
    if (link) {
      if (createdLink) {
        link.remove();
      } else if (originalHrefAttr === null) {
        link.removeAttribute("href");
      } else {
        link.setAttribute("href", originalHrefAttr);
      }
    }
    if (state && state.cleanup === cleanup) state = null;
  }

  api.onCleanup(cleanup);

  api.addHook("editor:focus", render);
  api.addHook("editor:created", render);
  api.addHook("editor:destroyed", render);
  api.addHook("buffer:changed", render);
  api.addHook("file:state", render);

  api.registerCommand({
    id: "breadcrumbs.toggleMode",
    title: "Breadcrumbs: Toggle Format (folder › file vs filename)",
    category: "Breadcrumbs",
    description: "Switch the browser tab title between the full path and the file name.",
    run: toggleMode,
  });

  api.registerCommand({
    id: "breadcrumbs.toggleDotColor",
    title: "Breadcrumbs: Toggle Dirty Dot Color (Red / Yellow)",
    category: "Breadcrumbs",
    description: "Switch the unsaved-changes favicon dot between Catppuccin Red and Yellow.",
    run: toggleDotColor,
  });

  render();
  state = { cleanup };
}

export function deactivate() {
  const current = state;
  if (!current) return;
  state = null;
  try {
    current.cleanup();
  } catch (error) {
    console.warn("[breadcrumbs] cleanup failed", error);
  }
}
