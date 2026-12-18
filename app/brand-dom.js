// Puts the app's name, credit and licence on screen. Everything it shows comes
// from brand-data.js, which scripts/brand.js writes from brand.json.
(function () {
  const brand = window.BRAND;
  if (!brand || typeof document === "undefined") return;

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
      if (!/Jiwa|Opensky/.test(node.data)) return;
      const parent = node.parentElement;
      if (parent && parent.closest("script, style, pre, code")) return;
      node.data = node.data.replaceAll("Opensky", brand.name).replaceAll("Jiwa", brand.name);
      return;
    }
    if (node.nodeType !== 1) return;
    for (const attr of ["title", "aria-label", "placeholder", "alt"])
      if (node.hasAttribute(attr) && /Jiwa|Opensky/.test(node.getAttribute(attr)))
        node.setAttribute(
          attr,
          node.getAttribute(attr).replaceAll("Opensky", brand.name).replaceAll("Jiwa", brand.name),
        );
    for (const child of node.childNodes) rename(child);
  }

  function place() {
    document.title = brand.name;
    rename(document.body);
    for (const input of document.querySelectorAll(
      'input[placeholder*="Jiwa"], input[placeholder*="Opensky"]',
    ))
      input.placeholder = input.placeholder
        .replaceAll("Opensky", brand.name)
        .replaceAll("Jiwa", brand.name);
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

  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", place);
  else place();
})();
