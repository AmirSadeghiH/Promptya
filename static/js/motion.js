/* ==========================================================================
   Promptya — motion layer (GSAP 3 + ScrollTrigger)
   --------------------------------------------------------------------------
   Loaded with `defer` after gsap + ScrollTrigger. It only adds motion; every
   page is complete and usable without it. All effects respect
   `prefers-reduced-motion`. Selectors are contract hooks, not new markup:
     .hero-title / .hero-badge / .hero-sub / .hero-ctas / .hero-marquee
     .post-card / .section / .category-card / .prompt-card / .challenge-card
     .profile-head / .detail-body / .studio-composer / .studio-wallet
     .create-form / .auth-panel / .suggest-card
   ========================================================================== */
(function () {
  "use strict";

  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var hasGsap = !!(window.gsap && window.ScrollTrigger);
  if (hasGsap) {
    window.gsap.registerPlugin(window.ScrollTrigger);
  }

  /* ---- Cursor spotlight (pure CSS var, cheap) --------------------------- */
  var glow = document.querySelector(".cursor-glow");
  if (glow && window.matchMedia && window.matchMedia("(pointer: fine)").matches && !reduce) {
    var gx = 0, gy = 0, cx = 0, cy = 0, raf = null;
    var tick = function () {
      cx += (gx - cx) * 0.12;
      cy += (gy - cy) * 0.12;
      glow.style.transform = "translate3d(" + cx + "px," + cy + "px,0)";
      raf = Math.abs(gx - cx) > 0.5 || Math.abs(gy - cy) > 0.5 ? requestAnimationFrame(tick) : null;
    };
    window.addEventListener("pointermove", function (e) {
      gx = e.clientX; gy = e.clientY;
      document.body.classList.add("has-pointer");
      if (!raf) raf = requestAnimationFrame(tick);
    }, { passive: true });
    document.addEventListener("pointerleave", function () {
      document.body.classList.remove("has-pointer");
    });
  }

  /* ---- Card spotlight follows the pointer ------------------------------- */
  if (window.matchMedia && window.matchMedia("(pointer: fine)").matches && !reduce) {
    document.addEventListener("pointermove", function (e) {
      var card = e.target && e.target.closest ? e.target.closest(".post-card") : null;
      if (!card) return;
      var r = card.getBoundingClientRect();
      card.style.setProperty("--mx", ((e.clientX - r.left) / r.width) * 100 + "%");
      card.style.setProperty("--my", ((e.clientY - r.top) / r.height) * 100 + "%");
    }, { passive: true });
  }

  if (!hasGsap || reduce) return;

  var gsap = window.gsap;
  var ScrollTrigger = window.ScrollTrigger;
  document.documentElement.classList.add("has-motion");

  /* ---- Scroll progress bar ---------------------------------------------- */
  var progress = document.querySelector(".scroll-progress");
  if (progress) {
    gsap.to(progress, {
      scaleX: 1,
      ease: "none",
      scrollTrigger: { trigger: document.documentElement, start: "top top", end: "bottom bottom", scrub: 0.3 }
    });
  }

  /* ---- Page entrance: chrome (once per load) ---------------------------- */
  var topbar = document.querySelector(".topbar");
  var sidebar = document.querySelector(".sidebar");
  var main = document.querySelector(".main");
  if (topbar) {
    gsap.from(topbar, { y: -26, autoAlpha: 0, duration: 0.8, ease: "power3.out" });
  }
  if (sidebar) {
    gsap.from(sidebar, { x: -24, autoAlpha: 0, duration: 0.9, ease: "power3.out", delay: 0.08 });
  }

  /* ---- Hero: word-by-word title reveal, then supporting copy ------------ */
  var heroTitle = document.querySelector(".hero-title");
  if (heroTitle) {
    var words = (heroTitle.textContent || "").trim().split(/\s+/);
    heroTitle.textContent = "";
    words.forEach(function (w, i) {
      var outer = document.createElement("span");
      outer.className = "word";
      var inner = document.createElement("span");
      inner.textContent = w;
      outer.appendChild(inner);
      heroTitle.appendChild(outer);
      if (i < words.length - 1) heroTitle.appendChild(document.createTextNode(" "));
    });
    var innerWords = heroTitle.querySelectorAll(".word > span");
    var tl = gsap.timeline({ defaults: { ease: "power4.out" }, delay: 0.15 });
    tl.from(innerWords, { yPercent: 118, rotate: 4, duration: 1.05, stagger: 0.07 })
      .from(".hero-badge", { y: 18, autoAlpha: 0, duration: 0.7 }, 0.05)
      .from(".hero-sub", { y: 20, autoAlpha: 0, duration: 0.8 }, "-=0.65")
      .from(".hero-ctas .btn", { y: 18, autoAlpha: 0, duration: 0.7, stagger: 0.09 }, "-=0.55")
      .from(".hero-marquee", { autoAlpha: 0, duration: 0.9 }, "-=0.45")
      .from(".hero-spotlight", { y: 34, autoAlpha: 0, duration: 1 }, "-=0.7");

    /* Parallax the hero glow on scroll */
    gsap.to(".hero::before", {});
    if (document.querySelector(".hero")) {
      gsap.to(".hero", {
        yPercent: -6,
        ease: "none",
        scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true }
      });
    }
  } else if (main) {
    gsap.from(main, { y: 22, autoAlpha: 0, duration: 0.8, ease: "power3.out", clearProps: "all" });
  }

  /* ---- Page titles on every other page ---------------------------------- */
  var pageTitle = document.querySelector(".page-title");
  if (pageTitle && !heroTitle) {
    gsap.from(pageTitle, { y: 20, autoAlpha: 0, duration: 0.8, ease: "power3.out", delay: 0.05 });
  }

  /* ---- Scroll reveals ---------------------------------------------------- */
  var revealSelectors = [
    ".section",
    ".category-card",
    ".creator-row",
    ".suggest-card",
    ".post-card",
    ".profile-head",
    ".detail-body",
    ".detail-media",
    ".studio-composer",
    ".studio-wallet",
    ".studio-canvas",
    ".challenge-card",
    ".prompt-card",
    ".create-form",
    ".auth-panel",
    ".notif-row",
    ".notification-row",
    ".notif-item",
    ".empty-state"
  ];
  var seen = new Set();
  var targets = [];
  revealSelectors.forEach(function (sel) {
    document.querySelectorAll(sel).forEach(function (el) {
      if (seen.has(el) || el.closest(".hero")) return;
      if (el.closest("[data-no-reveal]")) return;
      seen.add(el);
      el.setAttribute("data-reveal", "");
      targets.push(el);
    });
  });
  if (targets.length) {
    /* Reveal with IntersectionObserver instead of scroll-triggered GSAP tweens.
       A missed ScrollTrigger left every card at autoAlpha 0, which made the feed
       look empty. Content is visible by default in CSS; only elements that are
       actually observed get the hidden state, and a safety timer reveals all. */
    if ("IntersectionObserver" in window) {
      targets.forEach(function (el) { el.classList.add("reveal-ready"); });
      var revealAll = function (batch) {
        batch.forEach(function (el) { el.classList.add("is-revealed"); });
      };
      var io = new IntersectionObserver(function (entries) {
        var shown = [];
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            shown.push(entry.target);
            io.unobserve(entry.target);
          }
        });
        if (shown.length) revealAll(shown);
      }, { rootMargin: "0px 0px -6% 0px", threshold: 0.01 });
      targets.forEach(function (el) { io.observe(el); });
      window.setTimeout(function () { revealAll(targets); }, 1600);
    }
  }

  /* ---- Magnetic primary buttons ----------------------------------------- */
  if (window.matchMedia("(pointer: fine)").matches) {
    document.querySelectorAll(".btn-primary, .mh-studio, .dock-create").forEach(function (el) {
      var xTo = gsap.quickTo(el, "x", { duration: 0.45, ease: "power3.out" });
      var yTo = gsap.quickTo(el, "y", { duration: 0.45, ease: "power3.out" });
      el.addEventListener("pointermove", function (e) {
        var r = el.getBoundingClientRect();
        var mx = e.clientX - r.left - r.width / 2;
        var my = e.clientY - r.top - r.height / 2;
        xTo(mx * 0.22);
        yTo(my * 0.3);
      });
      el.addEventListener("pointerleave", function () {
        xTo(0); yTo(0);
      });
    });
  }

  /* ---- Number count-up for profile stats and wallet --------------------- */
  var counters = document.querySelectorAll(".wallet-figure, .profile-stats strong");
  counters.forEach(function (el) {
    var raw = (el.textContent || "").trim();
    if (!/^\d[\d,]*$/.test(raw)) return;
    var end = parseInt(raw.replace(/,/g, ""), 10);
    if (!isFinite(end) || end <= 0) return;
    var obj = { v: 0 };
    ScrollTrigger.create({
      trigger: el,
      start: "top 92%",
      once: true,
      onEnter: function () {
        gsap.to(obj, {
          v: end,
          duration: 1.2,
          ease: "power2.out",
          onUpdate: function () {
            el.textContent = Math.round(obj.v).toLocaleString(
              window.PROMPTYA_LANG === "fa" ? "fa-IR" : "en-US"
            );
          }
        });
      }
    });
  });

  /* ---- Card media: gentle image parallax inside the frame --------------- */
  document.querySelectorAll(".post-card-media img").forEach(function (img) {
    gsap.fromTo(img, { yPercent: -3 }, {
      yPercent: 3,
      ease: "none",
      scrollTrigger: { trigger: img, start: "top bottom", end: "bottom top", scrub: true }
    });
  });

  /* ---- Recalculate after late media or language swaps ------------------- */
  window.addEventListener("promptya:content-changed", function () {
    ScrollTrigger.refresh();
  });
})();
