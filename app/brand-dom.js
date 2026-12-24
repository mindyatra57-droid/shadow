// Puts the app's name, credit and licence on screen. Everything it shows comes
// from brand-data.js, which scripts/brand.js writes from brand.json.
(function () {
  const brand = window.BRAND;
  if (!brand || typeof document === "undefined") return;
  // Every name it has carried, from brand-data.js.
  const oldNames = (brand.legacyNames || []).filter(Boolean);
  const renamed = (text) =>
    oldNames.reduce((words, old) => words.replaceAll(old, brand.name), text);
  // Text a page writes after it has loaded (a card title, a button) is not in
  // the document when the rename runs, so it comes through here instead.
  window.brandText = renamed;

  function credit() {
    const line = document.createElement("div");
    line.className = "brandCredit";
    const made = document.createElement("strong");
    made.textContent = brand.about.madeBy;
    const links = document.createElement("p");
    links.textContent =
      "@" + brand.instagram + " · " + brand.website;
    line.append(made, links);
    return line;
  }

  function about() {
    const dialog = document.createElement("dialog");
    dialog.id = "aboutBrand";
    dialog.style.cssText =
      "max-width:min(560px,92vw);max-height:80vh;overflow:auto;border:1px solid #8884;border-radius:16px;padding:22px;background:var(--color-surface-solid,#fff);color:inherit;font:14px/1.5 system-ui,sans-serif";
    const title = document.createElement("h2");
    title.style.cssText = "margin:0 0 4px;font-size:20px";
    title.textContent = brand.name;
    const tagline = document.createElement("p");
    tagline.style.cssText = "margin:0 0 14px;opacity:.8";
    tagline.textContent = brand.tagline;
    const version = document.createElement("p");
    version.style.cssText = "margin:0 0 14px;opacity:.7;font-size:12px";
    version.textContent = brand.description;
    const licenceTitle = document.createElement("h3");
    licenceTitle.style.cssText = "margin:18px 0 6px;font-size:13px";
    // The credit names the work this app was built from. It is the one place
    // the old name must stay, so the rename below is told to leave it alone;
    // without that the dialog reads "Based on Shadow", which is not true.
    licenceTitle.dataset.brandKeep = "";
    licenceTitle.textContent = brand.about.basedOn;
    const licence = document.createElement("pre");
    licence.style.cssText =
      "white-space:pre-wrap;font:11px/1.45 ui-monospace,monospace;opacity:.75;margin:0";
    licence.textContent = brand.license;
    const close = document.createElement("button");
    close.textContent = "Close";
    close.style.cssText =
      "margin-top:16px;padding:8px 16px;border-radius:10px;border:1px solid #8886;background:transparent;color:inherit;cursor:pointer";
    close.addEventListener("click", () => dialog.close());
    dialog.tabIndex = -1;
    dialog.append(title, tagline, version, credit(), licenceTitle, licence, close);
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    document.body.append(dialog);
    return dialog;
  }

  // The original names appear in static markup and in translated tables.
  // Rewrite the text once, here, so no page keeps the old name.
  function rename(node) {
    if (node.nodeType === 3) {
      if (!oldNames.some((old) => node.data.includes(old))) return;
      // Chrome only. What he typed, what the AI said, a file path or a
      // remembered line is his own text and stays exactly as it is.
      const parent = node.parentElement;
      if (parent && parent.closest("script, style, pre, code, textarea, [data-brand-keep]"))
        return;
      node.data = renamed(node.data);
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.closest("[data-brand-keep]")) return;
    for (const attr of ["title", "aria-label", "placeholder", "alt"])
      if (
        node.hasAttribute(attr) &&
        oldNames.some((old) => node.getAttribute(attr).includes(old))
      )
        node.setAttribute(attr, renamed(node.getAttribute(attr)));
    for (const child of node.childNodes) rename(child);
  }

  // Panels, cards and dialogs write their words after the page has loaded, so
  // the same rule runs again on whatever appears later. A renamed word leaves
  // nothing to rename, so this settles after one pass over each new node.
  function watch() {
    if (typeof MutationObserver !== "function") return;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "characterData") rename(record.target);
        else if (record.type === "attributes") {
          const { target, attributeName } = record;
          if (target.closest("[data-brand-keep]")) continue;
          if (
            target.hasAttribute(attributeName) &&
            oldNames.some((old) => target.getAttribute(attributeName).includes(old))
          )
            target.setAttribute(attributeName, renamed(target.getAttribute(attributeName)));
        } else for (const node of record.addedNodes) {
          rename(node);
          if (node.nodeType === 1) fill(node);
        }
      }
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["title", "aria-label", "placeholder", "alt"],
    });
  }

  // The window title keeps the page's own word: the editor reads "Shadow
  // Editor", not just "Shadow", and a page that only carried the old name reads
  // the name alone. The old line set every window to the bare name.
  function windowTitle() {
    const current = renamed(String(document.title || "").trim()).replace(/\s+/g, " ");
    if (!current) return brand.name;
    if (current === brand.name || current.startsWith(brand.name + " ")) return current;
    return brand.name + " " + current;
  }

  // The app's name where a page's own markup asks for it:
  // <span data-brand="name"></span>. brand-data.js holds the only copy.
  function fill(root) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    for (const node of root.querySelectorAll("[data-brand]")) {
      const value = brand[node.dataset.brand];
      if (typeof value === "string") node.textContent = value;
    }
  }

  function place() {
    document.title = windowTitle();
    fill(document);
    rename(document.body);
    for (const input of document.querySelectorAll("input[placeholder]"))
      if (oldNames.some((old) => input.placeholder.includes(old)))
        input.placeholder = renamed(input.placeholder);
    const aside = document.querySelector("aside");
    if (!aside || aside.querySelector("[data-brand-about]")) return;
    const dialog = about();
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.brandAbout = "";
    button.style.cssText = "text-align:left";
    button.textContent = "About " + brand.name;
    button.addEventListener("click", () => {
      dialog.showModal();
      dialog.scrollTop = 0;
      dialog.focus();
    });
    const theme = aside.querySelector(".theme");
    aside.insertBefore(button, theme || null);
  }

  const start = () => {
    place();
    watch();
  };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start);
  else start();
})();
