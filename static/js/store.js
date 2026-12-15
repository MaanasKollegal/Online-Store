/*
 * Storefront JavaScript (progressive enhancement only).
 *
 * Every feature here has a no-JavaScript fallback in the HTML, so the store
 * still works if this file fails to load:
 *   - Gallery: thumbnails are plain links to the full photo.
 *   - Sort dropdown: a <noscript> "Apply" button submits the form.
 *
 * Loaded with `defer` in base.html, so it runs after the HTML is parsed.
 */
(function () {
  "use strict";

  // --- Product photo gallery -----------------------------------------------
  // Clicking a thumbnail swaps the main photo instead of navigating away.
  document.querySelectorAll("[data-gallery]").forEach(function (gallery) {
    var main = gallery.querySelector("[data-gallery-main]");
    if (!main) return;

    gallery.querySelectorAll("[data-gallery-thumb]").forEach(function (thumb) {
      thumb.addEventListener("click", function (event) {
        event.preventDefault();
        main.src = thumb.getAttribute("href");
        main.alt = thumb.dataset.alt || "";
        gallery.querySelectorAll("[data-gallery-thumb]").forEach(function (other) {
          other.removeAttribute("aria-current");
        });
        thumb.setAttribute("aria-current", "true");
      });
    });
  });

  // --- Auto-submitting forms -------------------------------------------------
  // e.g. the "Sort by" dropdown reloads the list as soon as a choice is made.
  document.querySelectorAll("form[data-auto-submit]").forEach(function (form) {
    form.addEventListener("change", function () {
      form.submit();
    });
  });
})();
