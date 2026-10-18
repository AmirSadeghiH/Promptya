/* Promptya — responsive navigation drawer.
   Makes the hamburger functional on tablet/mobile: animated off-canvas panel,
   scroll lock, focus trap, Escape-to-close, scrim click, and RTL-aware motion.
   Degrades to nothing on desktop, where the sidebar is always visible. */
(function () {
  "use strict";

  var BREAKPOINT = 1024; // matches the sidebar's CSS breakpoint
  var FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

  var btn = document.getElementById("menu-btn");
  var closeBtn = document.getElementById("menu-close");
  var drawer = document.getElementById("nav-drawer");
  var scrim = document.getElementById("nav-scrim");
  if (!btn || !drawer || !scrim) return;

  var isOpen = false;
  var lastFocused = null;

  function focusable() {
    return Array.prototype.filter.call(drawer.querySelectorAll(FOCUSABLE), function (el) {
      return el.offsetParent !== null || el === document.activeElement;
    });
  }

  function lockScroll(lock) {
    document.body.classList.toggle("nav-open", lock);
  }

  function open() {
    if (isOpen) return;
    isOpen = true;
    lastFocused = document.activeElement;
    drawer.classList.add("is-open");
    drawer.setAttribute("aria-hidden", "false");
    btn.setAttribute("aria-expanded", "true");
    scrim.hidden = false;
    // Next frame so the transition runs from the off-canvas position.
    requestAnimationFrame(function () {
      scrim.classList.add("is-visible");
    });
    lockScroll(true);
    // `visibility` flips to visible the moment the class lands, so we can try
    // immediately — but frames and timers are both throttled in background or
    // non-compositing pages, so do not depend on any single one of them. Each
    // attempt yields to focus that is already inside the panel.
    focusFirst();
    requestAnimationFrame(focusFirst);
    setTimeout(focusFirst, 0);
  }

  function focusFirst() {
    if (!isOpen) return;
    if (drawer.contains(document.activeElement)) return;
    var first = closeBtn || focusable()[0];
    if (first) first.focus();
  }

  function close(returnFocus) {
    if (!isOpen) return;
    isOpen = false;
    drawer.classList.remove("is-open");
    drawer.setAttribute("aria-hidden", "true");
    btn.setAttribute("aria-expanded", "false");
    scrim.classList.remove("is-visible");
    lockScroll(false);
    window.setTimeout(function () {
      if (!isOpen) scrim.hidden = true;
    }, 260);
    if (returnFocus !== false) {
      var back = lastFocused && document.contains(lastFocused) ? lastFocused : btn;
      back.focus();
    }
  }

  btn.addEventListener("click", function () {
    isOpen ? close() : open();
  });
  if (closeBtn) closeBtn.addEventListener("click", function () { close(); });
  scrim.addEventListener("click", function () { close(); });

  // Tapping a link inside the drawer should close it before navigating.
  drawer.addEventListener("click", function (e) {
    if (e.target.closest("a[href]")) close(false);
  });

  document.addEventListener("keydown", function (e) {
    if (!isOpen) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== "Tab") return;
    // Focus trap: keep Tab inside the open drawer.
    var items = focusable();
    if (!items.length) return;
    var first = items[0];
    var last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  // Leaving the small-screen range must never strand the page with a locked body.
  function onResize() {
    if (window.innerWidth > BREAKPOINT && isOpen) close(false);
  }
  window.addEventListener("resize", onResize);
  var mq = window.matchMedia("(min-width: " + (BREAKPOINT + 1) + "px)");
  if (mq.addEventListener) mq.addEventListener("change", onResize);
  else if (mq.addListener) mq.addListener(onResize);

  window.PromptyaNav = { open: open, close: close, isOpen: function () { return isOpen; } };
})();

/* Promptya — floating dock (mobile / tablet).
   The raised blue action opens a sheet that grows out of the button; choosing a
   format navigates to the composer with ?type=… preselected. The sheet is a
   popover rather than a modal, so it never locks the page, but it does keep
   focus inside itself, closes on Escape or an outside tap, and puts focus back
   on the button when it closes. Runs independently of the drawer above so a
   page missing either control still gets the other. */
(function () {
  "use strict";

  var dock = document.getElementById("site-dock");
  var create = document.getElementById("dock-create");
  var menu = document.getElementById("dock-menu");
  var backdrop = document.getElementById("dock-backdrop");
  var closeBtn = document.getElementById("dock-close");
  var moreBtn = document.getElementById("dock-more");
  if (!dock || !create || !menu) return;

  var options = Array.prototype.slice.call(menu.querySelectorAll(".dock-option"));
  var isOpen = false;
  var backdropTimer = null;

  function open() {
    if (isOpen) return;
    isOpen = true;
    dock.classList.add("is-open");
    create.setAttribute("aria-expanded", "true");
    menu.setAttribute("aria-hidden", "false");
    if (backdrop) {
      window.clearTimeout(backdropTimer);
      backdrop.hidden = false;
      // One frame so the opacity transition starts from 0.
      requestAnimationFrame(function () {
        if (isOpen) backdrop.classList.add("is-visible");
      });
    }
    // Only one navigation surface at a time.
    if (window.PromptyaNav && window.PromptyaNav.isOpen()) {
      window.PromptyaNav.close(false);
    }
    // Give the opening transition a beat before moving focus into the sheet.
    window.setTimeout(function () {
      if (isOpen && options.length) options[0].focus({ preventScroll: true });
    }, 70);
  }

  function close(returnFocus) {
    if (!isOpen) return;
    isOpen = false;
    dock.classList.remove("is-open");
    create.setAttribute("aria-expanded", "false");
    menu.setAttribute("aria-hidden", "true");
    if (backdrop) {
      backdrop.classList.remove("is-visible");
      backdropTimer = window.setTimeout(function () {
        if (!isOpen) backdrop.hidden = true;
      }, 230);
    }
    if (returnFocus === false) return;
    // Focus may already have moved (outside tap); only pull it back when the
    // sheet is what had it, so a click elsewhere never gets hijacked.
    if (menu.contains(document.activeElement) || document.activeElement === document.body) {
      create.focus({ preventScroll: true });
    }
  }

  create.addEventListener("click", function () {
    isOpen ? close() : open();
  });
  if (closeBtn) closeBtn.addEventListener("click", function () { close(); });
  if (backdrop) backdrop.addEventListener("click", function () { close(false); });

  if (moreBtn) {
    moreBtn.addEventListener("click", function () {
      close(false);
      if (window.PromptyaNav) window.PromptyaNav.open();
    });
  }

  // Tapping a dock destination closes the sheet before the page changes.
  dock.querySelectorAll(".dock-bar > a").forEach(function (link) {
    link.addEventListener("click", function () { close(false); });
  });

  document.addEventListener("keydown", function (e) {
    if (!isOpen) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    if (!menu.contains(document.activeElement)) return;
    // Roving focus inside the menu, the expected keyboard model for role=menu.
    var index = options.indexOf(document.activeElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      options[(index + 1) % options.length].focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      options[(index - 1 + options.length) % options.length].focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      options[0].focus();
    } else if (e.key === "End") {
      e.preventDefault();
      options[options.length - 1].focus();
    }
  });

  // Tabbing out of the sheet (or focusing the address bar) dismisses it.
  document.addEventListener("focusin", function (e) {
    if (!isOpen) return;
    if (menu.contains(e.target) || create.contains(e.target)) return;
    close(false);
  });

  // Leaving the tablet range must never strand an invisible open sheet.
  var wide = window.matchMedia("(min-width: 1025px)");
  function onWide(event) {
    if (event.matches) close(false);
  }
  if (wide.addEventListener) wide.addEventListener("change", onWide);
  else if (wide.addListener) wide.addListener(onWide);
})();
