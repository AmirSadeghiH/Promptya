/* Promptya — frontend app JS */
(function () {
  "use strict";

  /* The visitor may land on a page that never rendered a form — `/`,
     the feed, the studio — and those pages do not call `{% csrf_token %}`,
     so no `csrftoken` cookie is set. The Like / Save / Create / Studio
     POSTs would be rejected at the CSRF layer (403) before they ever reached
     the auth check (401).

     The auth pages *do* render `{% csrf_token %}` and set the cookie, so when
     a reader lands there and later visits a feed page the token is already in
     the jar. But that is not the common path for a new visitor, and it is not
     the path the Like flow needs.

     The page set `csrftoken` in a `<meta name="csrf-token">` tag in the head, so
     even the first interaction always has a token. Falls back to the cookie so
     pages that do set it through a form keep using it directly, and so the
     studio's multi-step flow keeps a cookie copy it already relies on. */
  const CSRF = (function () {
    var meta = document.getElementById("csrf-meta");
    if (meta) return meta.content;
    return document.cookie
      .split("; ")
      .find(function (row) { return row.startsWith("csrftoken="); })
      ?.split("=")[1];
  })();

  /* The reader's own username, when signed in. Used to decide whether a UGC
     control (delete a comment, report a comment) belongs on a rendered item. */
  const CURRENT_USER = window.PROMPTYA_USER || "";

  /* Resolve a fetch response the way every caller here expects: the parsed
     body on success, and on failure the parsed body *plus* the HTTP status.

     The status lives on the Response, never inside the body — Django returns
     `{"error": "Authentication required."}` with no status field — so rejecting
     with the body alone left `err.status` undefined and made the
     "log in to like" branch unreachable: a signed-out visitor got "Something
     went wrong" instead of being sent to log in. Statuses are now attached to
     the same object rather than wrapped in `{status, data}`, because callers
     read `.errors` / `.detail` off the top of the rejection.

     A non-JSON body (Django's CSRF failure page is HTML) rejects with the
     status alone instead of throwing a SyntaxError at the caller. */
  function settle(r) {
    if (r.ok) return r.json();
    return r.json().then(
      (body) =>
        Promise.reject(
          body && typeof body === "object"
            ? Object.assign(body, { status: r.status })
            : { status: r.status, detail: body }
        ),
      () => Promise.reject({ status: r.status })
    );
  }

  function post(url, body) {
    return fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": CSRF,
      },
      credentials: "same-origin",
      body: JSON.stringify(body || {}),
    }).then(settle);
  }

  /* ---------------- Toast ---------------- */
  const toastEl = document.getElementById("toast");
  let toastTimer = null;
  function toast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2200);
  }

  /* ---------------- i18n helper ---------------- */
  function t(key, params) {
    return window.PromptyaI18n ? window.PromptyaI18n.t(key, params) : key;
  }

  /* ---------------- Language-aware page paths ---------------- */
  /* Every page URL is /en/… or /fa/…. Client-side code that builds a link has to
     land on the same language version the reader is on: an unprefixed /post/12/
     still resolves (the unprefixed paths are kept as aliases) but drops the
     reader onto a page whose canonical points elsewhere, which is both a worse
     experience and a weaker internal link. */
  const LANG = window.PROMPTYA_LANG === "fa" ? "fa" : "en";
  function pagePath(path) {
    return "/" + LANG + (path.startsWith("/") ? path : "/" + path);
  }
  /* The same prefix stripped back off, for matching the current location against
     known routes. */
  function neutralPath(pathname) {
    const stripped = pathname.replace(/^\/(en|fa)(?=\/|$)/, "");
    return stripped || "/";
  }

  /* ---------------- Like / Save toggles ---------------- */
  document.addEventListener("click", function (e) {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const postId = btn.dataset.postId;

    if (action === "like" || action === "save") {
      e.preventDefault();
      post(`/api/posts/${postId}/${action}/`)
        .then((data) => {
          const countEl = btn.querySelector("[data-count]");
          if (countEl) countEl.textContent = action === "like" ? data.like_count : data.save_count;
          const active = action === "like" ? data.liked : data.saved;
          btn.classList.toggle("is-active", active);
          /* Only the transition *into* the active state celebrates; un-liking
             is not an event. The class is cleared first so a rapid toggle can
             replay the same animation. */
          btn.classList.remove("is-popping");
          if (active) {
            void btn.offsetWidth; // let the browser see the class leave, so it replays
            btn.classList.add("is-popping");
          }
          if (action === "save") toast(data.saved ? t("saved_toast") : t("removed_from_saved"));
        })
        .catch((err) => {
          /* 401 is what the API returns for an anonymous session — 403 is a
             genuine permission failure (or a bad CSRF token), which is *not*
             something logging in would fix. studio.js already branches on 401
             for the same reason. `/login/` stays unprefixed deliberately:
             /en/login/ and /fa/login/ are 404s, auth lives outside the
             language prefixes. */
          if (err && err.status === 401) {
            toast(t("login_to_do_that"));
            setTimeout(() => {
              const loginUrl = "/login/";
              window.location.href = loginUrl;
            }, 900);
          } else {
            toast(t("something_wrong"));
          }
        });
    }

    if (action === "follow") {
      e.preventDefault();
      post(`/api/posts/users/${btn.dataset.username}/follow/`)
        .then((data) => {
          btn.classList.toggle("is-active", data.following);
          btn.textContent = data.following ? t("following_btn") : t("follow");
        })
        .catch(() => toast(t("follow_error")));
    }

    if (action === "block") {
      e.preventDefault();
      const username = btn.dataset.username;
      const blocked = btn.classList.contains("is-active");
      fetch(`/api/blocks/${encodeURIComponent(username)}/`, {
        method: blocked ? "DELETE" : "POST",
        headers: { "X-CSRFToken": CSRF },
        credentials: "same-origin",
      })
        .then(settle)
        .then((data) => {
          /* Blocking changes what the feed and profile may show, so the page
             is reloaded rather than patched: the posts of a blocked creator
             have to disappear from wherever the reader happens to be. */
          toast(data.blocked ? t("block_toast") : t("unblock_toast"));
          window.location.reload();
        })
        .catch((err) => {
          if (err && err.status === 401) toast(t("login_to_do_that"));
          else toast(t("block_error"));
        });
    }

    if (action === "report") {
      e.preventDefault();
      openReport({
        target_type: btn.dataset.targetType,
        target_id: parseInt(btn.dataset.targetId, 10),
      });
    }

    if (action === "copy") {
      e.preventDefault();
      const pre = document.querySelector(".prompt-box pre");
      const text = pre ? pre.textContent.trim() : "";
      if (!text) return;
      /* The copy control is an icon-only button, so feedback must not touch
         textContent — that would wipe the SVG and leave an empty square.
         Swap the whole icon to a check, then restore it. */
      const CHECK_SVG =
        '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
      const originalHtml = btn.innerHTML;
      copyText(text).then(() => {
        btn.innerHTML = CHECK_SVG;
        toast(t("copy_toast"));
        post(`/api/posts/${postId}/copy/`).catch(() => {});
        setTimeout(() => {
          btn.innerHTML = originalHtml;
        }, 1500);
      });
    }
  });

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise((resolve) => {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      resolve();
    });
  }

  /* ---------------- Post action menus: Share & "Use with AI" ----------------
     Two menus on the post page (and only there), each a native <details>
     disclosure: the summary opens it with or without JavaScript, so every
     destination inside stays reachable when JS is off. This block adds only
     what the disclosure cannot know about — one open menu at a time, closing
     on an outside click or Escape, "copy link", the native share sheet, and
     the trip to an AI service. Each AI row carries its own URL, Android
     package and copy-first flag in the markup, so the services are configured
     in the template rather than in here. */
  function closeActionMenus(except) {
    document.querySelectorAll("details.post-action-menu").forEach(function (root) {
      if (root === except) return;
      root.open = false;
    });
  }

  /* The native sheet is only worth offering where the browser has one; the
     entry is rendered hidden so a JS-off reader never sees a dead button. */
  document.querySelectorAll("[data-share-native]").forEach(function (btn) {
    if (navigator.share) btn.hidden = false;
  });

  document.addEventListener("click", function (e) {
    const trigger = e.target.closest(".action-trigger");
    if (trigger) {
      // This one flips natively (the summary's own default action); everything
      // else open has to be shut before it happens.
      closeActionMenus(trigger.closest("details.post-action-menu"));
      return;
    }

    const copyBtn = e.target.closest("[data-share-copy]");
    if (copyBtn) {
      const root = copyBtn.closest(".post-action-menu");
      const url = root && root.dataset.shareUrl;
      closeActionMenus(null);
      if (url) copyText(url).then(() => toast(t("link_copied")));
      return;
    }

    const nativeBtn = e.target.closest("[data-share-native]");
    if (nativeBtn) {
      const root = nativeBtn.closest(".post-action-menu");
      closeActionMenus(null);
      if (root && navigator.share) {
        navigator
          .share({ title: root.dataset.shareTitle, url: root.dataset.shareUrl })
          .catch(() => {});
      }
      return;
    }

    const aiLink = e.target.closest("[data-ai-service]");
    if (aiLink) {
      e.preventDefault();
      openInAI(aiLink);
      return;
    }

    if (e.target.closest(".action-menu-item")) {
      // A plain share target (WhatsApp, X, Telegram, mail) opening its own
      // tab: the menu should not stay stretched across the page behind it.
      closeActionMenus(null);
      return;
    }

    if (!e.target.closest(".post-action-menu")) closeActionMenus(null);
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeActionMenus(null);
  });

  /* The prompt as the reader sees it on this page — the prompt box first, then
     the description, then the title: the same fallback order the links are
     rendered with in the template, so server and client agree on what travels. */
  function pagePrompt() {
    const text = (selector) => {
      const el = document.querySelector(selector);
      return (el && el.textContent.trim()) || "";
    };
    return text(".prompt-box pre") || text(".detail-desc") || text(".detail-title");
  }

  /* Past this many characters the prompt no longer fits comfortably in a URL,
     so the URL gets a truncated copy and the *whole* prompt goes to the
     clipboard with a toast — nothing is ever silently cut. */
  const AI_PROMPT_MAX = 1200;

  function openInAI(link) {
    const prompt = pagePrompt();
    const label = link.lastElementChild;
    const name = (label && label.textContent.trim()) || "AI";
    let url = link.href;

    try {
      const target = new URL(url);
      if (target.searchParams.has("q")) {
        const truncated = prompt.length > AI_PROMPT_MAX;
        target.searchParams.set("q", truncated ? prompt.slice(0, AI_PROMPT_MAX) : prompt);
        url = target.toString();
        if (truncated) {
          copyText(prompt).catch(() => {});
          toast(t("prompt_copied_paste", { service: name }));
        }
      }
    } catch (err) {
      /* A URL the parser rejects still opens — just exactly as rendered. */
    }

    /* Gemini and DeepSeek have no documented prefill URL: the prompt is
       copied instead, and the toast says where to paste it. */
    if (link.hasAttribute("data-ai-copy")) {
      copyText(prompt).catch(() => {});
      toast(t("prompt_copied_paste", { service: name }));
    }

    closeActionMenus(null);
    goToAI(url, link.dataset.androidPackage);
  }

  /* Open the service. On Android, the services with a verified app link name
     their package in an ``intent:`` URL so an installed app opens directly,
     with the https URL as the browser-side fallback; if the hand-off never
     happens the page is still visible when the timer fires and the plain URL
     is loaded instead. Everywhere else the plain https URL does the work —
     iOS Universal Links open the installed app from it, and a desktop opens a
     new tab so the post stays put. */
  function goToAI(url, packageName) {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const android = /Android/i.test(navigator.userAgent) && !/Firefox/i.test(navigator.userAgent);

    if (packageName && android) {
      let leftPage = false;
      const markHidden = () => {
        if (document.visibilityState === "hidden") leftPage = true;
      };
      const markLeft = () => {
        leftPage = true;
      };
      document.addEventListener("visibilitychange", markHidden);
      window.addEventListener("pagehide", markLeft);
      window.location.href =
        "intent://" +
        url.replace(/^https:\/\//, "") +
        "#Intent;scheme=https;package=" +
        packageName +
        ";S.browser_fallback_url=" +
        encodeURIComponent(url) +
        ";end";
      setTimeout(() => {
        document.removeEventListener("visibilitychange", markHidden);
        window.removeEventListener("pagehide", markLeft);
        if (!leftPage) window.location.href = url;
      }, 1500);
      return;
    }

    if (touch || !window.open) window.location.href = url;
    else window.open(url, "_blank", "noopener");
  }

  /* ---------------- View tracking on post detail ---------------- */
  const detail = document.querySelector(".post-detail");
  if (detail) {
    fetch(`/api/posts/${detail.dataset.postId}/view/`, {
      method: "POST",
      headers: { "X-CSRFToken": CSRF },
      credentials: "same-origin",
    }).catch(() => {});
  }

  /* ---------------- Shared avatar builder (mirrors partials/avatar.html) ---------------- */
  function buildAvatar(user, cls) {
    const shell = document.createElement("span");
    shell.className = "avatar-shell " + cls;
    const initial = document.createElement("span");
    initial.className = "avatar-initial";
    initial.setAttribute("aria-hidden", "true");
    initial.textContent = ((user.display_name || user.username || "?").charAt(0) || "?").toUpperCase();
    shell.appendChild(initial);
    if (user.profile_picture) {
      const img = document.createElement("img");
      img.className = "avatar-img";
      img.src = user.profile_picture;
      img.alt = "";
      img.loading = "lazy";
      img.addEventListener("error", () => (img.style.display = "none"));
      shell.appendChild(img);
    }
    return shell;
  }

  /* ---------------- Comments ---------------- */
  const commentList = document.querySelector(".comment-list");
  if (commentList) {
    const postId = detail ? detail.dataset.postId : null;
    const endpoint = commentList.dataset.endpoint;

    function renderComment(c) {
      const el = document.createElement("div");
      el.className = "comment";
      const row = document.createElement("div");
      row.className = "comment-row";
      row.appendChild(buildAvatar(c.user, "comment-avatar comment-avatar-fallback"));
      const main = document.createElement("div");
      main.className = "comment-main";
      const isOwn = c.user.username === CURRENT_USER;
      main.innerHTML =
        '<div class="comment-head"><span class="creator-name">@' +
        escapeHtml(c.user.username) +
        "</span><span>" +
        '<span class="comment-time">' + new Date(c.created_at).toLocaleString(PromptyaI18n.dateLocale()) + "</span>" +
        (isOwn
          ? ' <button class="comment-delete" data-comment-id="' + c.id + '">' + t("delete") + '</button>'
          : CURRENT_USER
            ? ' <button class="comment-report" data-action="report" data-target-type="comment" data-target-id="' +
              c.id + '" aria-label="' + t("report") + '">' + t("report") + '</button>'
            : "") +
        "</span></div><p>" +
        escapeHtml(c.content) +
        "</p>";
      row.appendChild(main);
      el.appendChild(row);
      return el;
    }

    function escapeHtml(str) {
      return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    fetch(endpoint, { credentials: "same-origin" })
      .then((r) => r.json())
      .then((data) => {
        (data.results || []).forEach((c) => commentList.appendChild(renderComment(c)));
        commentList.dataset.loaded = "true";
      })
      .catch(() => {});

    const form = document.querySelector(".comment-form");
    if (form) {
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        const textarea = form.querySelector("textarea");
        const content = textarea.value.trim();
        if (!content) return;
        post(`/api/posts/${postId}/comments/create/`, { content })
          .then((c) => {
            commentList.insertBefore(renderComment(c), commentList.firstChild);
            textarea.value = "";
            toast(t("comment_posted"));
          })
          .catch(() => toast(t("comment_error")));
      });
    }

    commentList.addEventListener("click", function (e) {
      const del = e.target.closest(".comment-delete");
      if (!del) return;
      fetch(`/api/posts/comments/${del.dataset.commentId}/delete/`, {
        method: "DELETE",
        headers: { "X-CSRFToken": CSRF },
        credentials: "same-origin",
      }).then((r) => {
        if (r.ok) del.closest(".comment").remove();
      });
    });
  }

  /* ---------------- Create post form ---------------- */
  const createForm = document.getElementById("create-form");
  if (createForm) {
    const postTypeSelect = document.getElementById("id_post_type");
    const mediaFields = document.getElementById("media-upload-fields");
    const imageField = document.getElementById("image-field");
    const videoField = document.getElementById("video-field");
    const audioField = document.getElementById("audio-field");

    function updateMediaFields() {
      const type = postTypeSelect?.value;
      if (type === "image" || type === "video" || type === "audio") {
        mediaFields.hidden = false;
        imageField.hidden = type !== "image";
        videoField.hidden = type !== "video";
        audioField.hidden = type !== "audio";
      } else {
        mediaFields.hidden = true;
        imageField.hidden = true;
        videoField.hidden = true;
        audioField.hidden = true;
      }
    }

    if (postTypeSelect) {
      postTypeSelect.addEventListener("change", updateMediaFields);
      updateMediaFields();
    }

    createForm.addEventListener("submit", function (e) {
      e.preventDefault();
      const fd = new FormData(createForm);
      fd.set("category_id", parseInt(fd.get("category_id"), 10));
      const errorBox = document.getElementById("create-error");

      fetch("/api/posts/create/", {
        method: "POST",
        headers: { "X-CSRFToken": CSRF },
        credentials: "same-origin",
        body: fd,
      })
        .then(settle)
        .then((data) => {
          toast(t("published_toast"));
          setTimeout(() => (window.location.href = `/post/${encodeURIComponent(data.post.slug)}/`), 700);
        })
        .catch((err) => {
          if (errorBox) {
            errorBox.hidden = false;
            errorBox.textContent = err && err.errors
              ? Object.values(err.errors).join(" ")
              : t("publish_error");
          }
        });
    });
  }

  /* ---------------- Notifications page ---------------- */
  const markAll = document.getElementById("mark-all-read");
  if (markAll) {
    markAll.addEventListener("click", function () {
      post("/api/notifications/read-all/").then(() => {
        document.querySelectorAll(".notification.unread").forEach((el) => el.classList.remove("unread"));
        const list = document.querySelector(".notification-list");
        if (list) list.dataset.unreadCount = "0";
        /* Clears every badge on the page and stops the 3-second pulse in the
           header module above — on this page and until the next navigation,
           where the server reports zero unread anyway. */
        document.dispatchEvent(
          new CustomEvent("promptya:notifications-read", { detail: { unread: 0 } })
        );
        toast(t("caught_up_toast"));
      });
    });
  }

  /* ---------------- Infinite scroll ---------------- */
  const grid = document.querySelector(".post-grid");
  const loadMore = document.querySelector(".load-more");
  if (grid && loadMore && loadMore.dataset.nextCursor) {
    /* Matched against the *neutral* path: with the site now served at /en/… and
       /fa/…, comparing the raw location meant every prefixed feed fell through
       to the trending endpoint and "For You" paged in trending results. */
    const feedPath = neutralPath(window.location.pathname);
    let apiUrl;
    if (feedPath === "/") {
      apiUrl = "/api/posts/feed/recommended/";
    } else if (feedPath.startsWith("/feed/")) {
      apiUrl = `/api/posts/feed/${feedPath.split("/")[2]}/`;
    } else if (feedPath.startsWith("/category/")) {
      apiUrl = `/api/posts/categories/${feedPath.split("/")[2]}/`;
    } else if (feedPath === "/search/") {
      apiUrl = `/api/posts/search/?q=${encodeURIComponent(
        new URLSearchParams(window.location.search).get("q") || ""
      )}`;
    } else {
      apiUrl = "/api/posts/feed/trending/";
    }

    let loading = false;
    let cursor = loadMore.dataset.nextCursor;

    /* Skeleton cards hold the masonry's height while the next page is in
       flight, so the sentinel (and therefore the reader's scroll position)
       does not jump. They are replaced by the real cards when the response
       lands. */
    function skeletonCard() {
      const article = document.createElement("article");
      article.className = "post-card is-skeleton";
      article.setAttribute("aria-hidden", "true");

      const media = document.createElement("div");
      media.className = "post-card-skel-media";
      const mediaPulse = document.createElement("span");
      mediaPulse.className = "card-skel-pulse skel-pulse";
      media.appendChild(mediaPulse);
      article.appendChild(media);

      const body = document.createElement("div");
      body.className = "post-card-skel-body";
      [["82%", false], ["56%", false], ["40%", true]].forEach(function (row) {
        const line = document.createElement("span");
        line.className = "post-card-skel-line skel-pulse" + (row[1] ? " is-short" : "");
        line.style.setProperty("--w", row[0]);
        body.appendChild(line);
      });
      article.appendChild(body);
      return article;
    }

    const observer = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting || loading || !cursor) return;
      loading = true;
      const placeholders = [skeletonCard(), skeletonCard(), skeletonCard()];
      placeholders.forEach((card) => grid.appendChild(card));
      const sep = apiUrl.includes("?") ? "&" : "?";
      fetch(`${apiUrl}${sep}cursor=${encodeURIComponent(cursor)}&page_size=12`, {
        credentials: "same-origin",
      })
        .then((r) => r.json())
        .then((data) => {
          placeholders.forEach((card) => card.remove());
          cursor = data.next_cursor;
          if (!data.results || !data.results.length) {
            observer.disconnect();
            loading = false;
            return;
          }
          data.results.forEach((p) => {
            const card = buildCard(p);
            card.classList.add("is-arriving");
            grid.appendChild(card);
          });
          initCardSkeletons(grid);
          softMedia(grid);
          if (!cursor) observer.disconnect();
          loading = false;
        })
        .catch(() => {
          placeholders.forEach((card) => card.remove());
          loading = false;
        });
    }, { rootMargin: "400px" });
    observer.observe(loadMore);

    /* Infinite scroll appends cards client-side, so this builder has to
       produce the *same* markup as partials/post_grid.html — otherwise page 2
       of the feed stops looking like page 1. It previously did not: it reached
       for "♥" and "🔖" emoji where the server renders SVG icons, skipped the
       media-type badge, the verified mark and every aria-label, and forced
       dir="ltr" on the creator link. Everything user-authored still goes in via
       textContent; only the fixed icon shell is markup.

       It also has to match on the *link* targets: server-rendered cards point at
       /en/post/12/, so cards built here have to point at the same address rather
       than the unprefixed alias. */
    const SVG = {
      like: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M19 14c1.5-1.6 2-3.3 2-5a5 5 0 0 0-9.6-1.8A5 5 0 0 0 3 9c0 1.7.5 3.4 2 5l7 7z"/></svg>',
      save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M19 21 12 16 5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>',
      play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m7 4 13 8-13 8z"/></svg>',
      music: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
      frame: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2"/><path d="M8 12h8"/></svg>',
      sparkle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3.5 13.9 9l5.6 1.9-5.6 2L12 18.5l-1.9-5.6L4.5 11 10.1 9z"/><path d="M18.5 3.5v3M20 5h-3"/></svg>',
      verified: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m7.5 12.4 2.9 2.9 6-6.4" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    };

    // Mirrors the waveform in partials/post_grid.html so audio previews match.
    const WAVEFORM =
      '<svg class="audio-wave" viewBox="0 0 128 34" preserveAspectRatio="none" aria-hidden="true">' +
      '<g fill="currentColor">' +
      [13, 9, 4, 11, 2, 14, 7, 12, 1, 10, 15, 5, 12, 8, 14, 11]
        .map((y, i) => '<rect x="' + i * 8 + '" y="' + y + '" width="4" height="' + (34 - y * 2) + '" rx="2"/>')
        .join("") +
      "</g></svg>";

    function svgEl(markup, cls) {
      const holder = document.createElement("span");
      holder.innerHTML = markup;
      const node = holder.firstChild;
      if (cls) node.setAttribute("class", cls);
      return node;
    }

    function badge(markup, label) {
      const el = document.createElement("span");
      el.className = "media-badge";
      el.appendChild(svgEl(markup, "icon"));
      el.appendChild(document.createTextNode(" " + label));
      return el;
    }

    function statButton(action, iconMarkup, postId, count, active) {
      const btn = document.createElement("button");
      btn.className = "stat-btn " + action + "-btn" + (active ? " is-active" : "");
      btn.dataset.action = action;
      btn.dataset.postId = postId;
      const label = t(action === "like" ? "like_action" : "save_action");
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label);
      btn.appendChild(svgEl(iconMarkup, "icon"));
      const value = document.createElement("span");
      value.dataset.count = action;
      value.textContent = count;
      btn.appendChild(value);
      return btn;
    }

    function buildCard(post) {
      const article = document.createElement("article");
      article.className = "post-card";
      article.dataset.postId = post.id;

      const media = document.createElement("a");
      media.className = "post-card-media " + (post.image || post.video ? "has-media" : "is-prompt");
      media.href = pagePath(`/post/${encodeURIComponent(post.slug)}/`);
      // The card body already prints the title as its own link; naming it here
      // too is what makes the media area a usable target for a screen reader.
      media.setAttribute("aria-label", post.title);

      if (post.image) {
        // Same skeleton-reveal slot as the server-rendered cards: the pulsing
        // frame holds the space while the bitmap decodes.
        media.dataset.cardSkel = "";
        const skel = document.createElement("span");
        skel.className = "card-skel";
        skel.setAttribute("aria-hidden", "true");
        const skelPulse = document.createElement("span");
        skelPulse.className = "card-skel-pulse";
        skel.appendChild(skelPulse);
        media.appendChild(skel);

        const img = document.createElement("img");
        // Prefer the WebP derivative, exactly as the server-rendered card does.
        img.src = post.image_webp || post.image;
        img.alt = post.title;
        /* Cards appended by infinite scroll are never the LCP candidate — the
           server-rendered ones above already are — so everything here defers.
           The intrinsic size still matters: it is what stops the masonry from
           reflowing as the image arrives. */
        if (post.image_width) img.width = post.image_width;
        if (post.image_height) img.height = post.image_height;
        img.loading = "lazy";
        img.decoding = "async";
        media.appendChild(img);
      } else if (post.video) {
        const video = document.createElement("video");
        video.src = post.video + "#t=0.1";
        video.muted = true;
        video.preload = "none";
        video.playsInline = true;
        media.appendChild(video);
        media.appendChild(badge(SVG.play, t("video")));
      } else if (post.audio) {
        const preview = document.createElement("div");
        preview.className = "prompt-preview audio-preview";
        preview.appendChild(svgEl(WAVEFORM));
        preview.appendChild(badge(SVG.music, t("audio")));
        media.appendChild(preview);
      } else {
        const preview = document.createElement("div");
        preview.className = "prompt-preview";
        preview.appendChild(svgEl(SVG.frame, "icon"));
        const p = document.createElement("p");
        p.textContent = (post.prompt || post.title).slice(0, 180);
        preview.appendChild(p);
        preview.appendChild(badge(SVG.frame, t("prompt")));
        media.appendChild(preview);
      }

      const body = document.createElement("div");
      body.className = "post-card-body";
      const title = document.createElement("a");
      title.className = "post-card-title";
      title.href = pagePath(`/post/${encodeURIComponent(post.slug)}/`);
      title.textContent = post.title;
      body.appendChild(title);

      const meta = document.createElement("div");
      meta.className = "post-card-meta";
      const creator = document.createElement("a");
      creator.className = "creator";
      creator.href = pagePath(`/profile/${encodeURIComponent(post.author.username)}/`);
      creator.appendChild(buildAvatar(post.author, "creator-avatar"));
      const creatorName = document.createElement("span");
      creatorName.className = "creator-name";
      creatorName.textContent = "@" + post.author.username;
      creator.appendChild(creatorName);
      if (post.author.is_verified) {
        const tick = svgEl(SVG.verified);
        tick.className = "verified";
        creator.appendChild(tick);
      }
      const stats = document.createElement("div");
      stats.className = "stats";
      stats.appendChild(statButton("like", SVG.like, post.id, post.like_count, post.is_liked));
      stats.appendChild(statButton("save", SVG.save, post.id, post.save_count, post.is_saved));
      meta.appendChild(creator);
      meta.appendChild(stats);
      body.appendChild(meta);

      // Image posts carry their prompt into the studio (mirrors post_grid.html).
      if (post.post_type === "image" && post.prompt) {
        const use = document.createElement("a");
        use.className = "use-prompt-btn";
        use.href = pagePath("/studio/?source=" + post.id);
        use.title = t("studio_use_prompt_title");
        use.appendChild(svgEl(SVG.sparkle, "icon"));
        const label = document.createElement("span");
        label.textContent = t("studio_use_prompt");
        use.appendChild(label);
        body.appendChild(use);
      }

      article.appendChild(media);
      article.appendChild(body);
      return article;
    }
  }

  /* ---------------- Report modal ---------------- */
  /* One dialog, many entry points: a post, a profile or a comment only set the
     target, and this submits it. Reporting requires an account, so the markup
     is only rendered for a signed-in reader — openReport bails out otherwise. */
  const reportModal = document.getElementById("report-modal");
  const reportForm = document.getElementById("report-form");
  let reportTarget = null;

  function openReport(target) {
    if (!reportModal || !target || !target.target_id) {
      if (!CURRENT_USER) toast(t("login_to_do_that"));
      return;
    }
    reportTarget = target;
    reportForm.reset();
    reportModal.hidden = false;
    document.body.classList.add("modal-open");
    const first = reportForm.querySelector("select");
    if (first) first.focus();
  }

  function closeReport() {
    if (!reportModal) return;
    reportModal.hidden = true;
    document.body.classList.remove("modal-open");
    reportTarget = null;
  }

  if (reportModal) {
    reportModal.querySelectorAll("[data-report-close]").forEach((el) =>
      el.addEventListener("click", closeReport)
    );
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !reportModal.hidden) closeReport();
    });
    reportForm.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!reportTarget) return;
      const submit = document.getElementById("report-submit");
      if (submit) submit.disabled = true;
      post("/api/reports/", {
        target_type: reportTarget.target_type,
        target_id: reportTarget.target_id,
        reason: reportForm.querySelector("#report-reason").value,
        details: reportForm.querySelector("#report-details").value,
      })
        .then(() => {
          closeReport();
          toast(t("report_thanks"));
        })
        .catch((err) => {
          if (err && err.error_code === "already_reported") toast(t("report_duplicate"));
          else if (err && err.status === 401) toast(t("login_to_do_that"));
          else toast(t("report_error"));
        })
        .finally(() => {
          if (submit) submit.disabled = false;
        });
    });
  }

  /* ---------------- Soft media reveal ----------------
     Images paint the frame they finish decoding in, so a fast cache flashes a
     picture into place. Every image below gets a short settle instead — but
     only because this script adds `.media-fade`, which means a reader without
     JavaScript (or with this file blocked) still sees all of them.

     `load` does not bubble, though it does capture, so one listener on the
     document covers the server-rendered grid and every card infinite scroll
     appends later. A failed image is marked loaded too, so its alt text and
     broken-icon state are never left invisible. */
  const SOFT_MEDIA_SELECTOR =
    ".post-card-media img, .detail-media img, .prompt-card-media img";

  function softMedia(root) {
    (root || document).querySelectorAll(SOFT_MEDIA_SELECTOR).forEach((img) => {
      if (img.classList.contains("media-fade")) return;
      // Card images already have the stronger skeleton-reveal treatment (a
      // pulsing placeholder plus a blur-in). Adding `.media-fade` on top would
      // stack a second opacity/scale transition on the same element.
      if (img.closest("[data-card-skel]")) return;
      img.classList.add("media-fade");
      // Already decoded before this ran: show it without a fade rather than
      // blinking it out and back in.
      if (img.complete) img.classList.add("is-loaded");
    });
  }

  /* Card frames wait on this same capture listener: `load` does not bubble, so
     one document-level listener covers server-rendered and appended cards. A
     failed image is revealed too, so its alt text/broken state is never stuck
     behind a pulsing placeholder. */
  function settleMedia(target) {
    if (target.tagName !== "IMG") return;
    if (target.classList.contains("media-fade")) target.classList.add("is-loaded");
    const frame = target.closest("[data-card-skel]");
    if (frame) frame.classList.add("is-loaded");
  }

  document.addEventListener("load", (e) => settleMedia(e.target), true);
  document.addEventListener("error", (e) => settleMedia(e.target), true);

  softMedia();

  /* ---------------- Skeleton reveal (VibeFarsi `skeleton-reveal`) ----------------
     The profile header renders both layers at once: a pulsing skeleton and the
     real content, stacked in one grid cell. This waits for the header's avatar
     to decode, holds the skeleton for a short floor so the transition is
     perceptible, and gives up after 2 s so a slow image can never trap the
     page behind a placeholder. `inert` keeps the hidden controls out of the
     tab order until the real layer is visible.

     A reader without JavaScript never matches this selector (`html.js` is set
     by the inline theme script), so no skeleton is ever shown to them. */
  function revealSkeleton(box) {
    var minDelay = Number(box.dataset.minDelay || 420);
    var started = performance.now();
    var content = box.querySelector(".skel-reveal-content");
    var avatar = content && content.querySelector("img");
    var done = false;

    function finish() {
      if (done) return;
      done = true;
      var wait = Math.max(0, minDelay - (performance.now() - started));
      setTimeout(function () {
        if (content) content.removeAttribute("inert");
        box.dataset.loading = "false";
        box.setAttribute("aria-busy", "false");
      }, wait);
    }

    if (avatar && !avatar.complete) {
      avatar.addEventListener("load", finish, { once: true });
      avatar.addEventListener("error", finish, { once: true });
      setTimeout(finish, 2000);
    } else {
      finish();
    }
  }

  function initSkeletonReveals(root) {
    (root || document)
      .querySelectorAll('[data-skeleton-reveal][data-loading="true"]')
      .forEach(revealSkeleton);
  }

  initSkeletonReveals();

  /* ---------------- Card skeletons ----------------
     Server-rendered cards carry `data-card-skel` plus a pulsing layer; the
     image is hidden by CSS until its frame is marked loaded. A cached image
     can be complete before this runs, so check once here as well. */
  function initCardSkeletons(root) {
    (root || document)
      .querySelectorAll("[data-card-skel]")
      .forEach(function (frame) {
        var img = frame.querySelector("img");
        if (!img || img.complete) frame.classList.add("is-loaded");
      });
  }

  initCardSkeletons();

  /* ---------------- Announcement banner ----------------
     The banner is server-rendered from the admin-managed singleton. The
     inline script in the partial removes an already-dismissed announcement
     before first paint; this only handles the close button. The key changes
     when an editor edits the banner, so a new announcement is never hidden by
     a dismissal of the previous one. */
  const banner = document.querySelector("[data-banner]");
  if (banner) {
    const closeBanner = banner.querySelector("[data-banner-close]");
    if (closeBanner) {
      closeBanner.addEventListener("click", function () {
        banner.classList.add("is-dismissed");
        try {
          localStorage.setItem("promptya-banner:" + banner.dataset.bannerKey, "1");
        } catch (e) {
          /* private mode — the dismissal simply does not persist */
        }
        setTimeout(function () { banner.remove(); }, 300);
      });
    }
  }

  /* ---------------- Notification bell (VibeFarsi `notification-badge`) ----------------
     The real unread count from the server rides in the badge; the badge slides
     in and the bell rings every 3 seconds while there is anything unread. The
     loop stops for good when the reader marks everything as read (the
     notifications page dispatches `promptya:notifications-read`). */
  const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
  function localizedNumber(value) {
    const text = String(value);
    return LANG === "fa" ? text.replace(/\d/g, (d) => FA_DIGITS[Number(d)]) : text;
  }

  const notifBell = document.querySelector("[data-notif-bell]");
  if (notifBell) {
    const notifCount = notifBell.querySelector("[data-notif-count]");
    const notifLabel = notifBell.dataset.label || t("notifications");
    const dockBadge = document.querySelector(".dock-more .dock-badge");
    const dockMore = dockBadge && dockBadge.closest(".dock-more");
    const drawerCount = document.querySelector(".drawer-link .drawer-count");
    let unread = Math.max(0, Number(notifBell.dataset.unread) || 0);
    let pulseTimer = null;

    function renderUnread() {
      const has = unread > 0;
      const badgeText = has ? (unread > 99 ? "99+" : localizedNumber(unread)) : "";
      notifBell.classList.toggle("show-badge", has);
      notifBell.dataset.unread = String(unread);
      notifBell.setAttribute(
        "aria-label",
        has ? notifLabel + " (" + localizedNumber(unread) + ")" : notifLabel
      );
      if (notifCount) notifCount.textContent = badgeText;
      if (dockBadge) dockBadge.textContent = badgeText;
      if (dockMore) dockMore.classList.toggle("show-badge", has);
      if (drawerCount) {
        drawerCount.textContent = badgeText;
        drawerCount.hidden = !has;
      }
    }

    function pulseBadge() {
      if (unread <= 0) return;
      // Clear first, force a style flush, then re-add: without the reflow the
      // browser coalesces the class change and the animation never replays.
      notifBell.classList.remove("is-ringing", "is-popping");
      void notifBell.offsetWidth;
      notifBell.classList.add("is-ringing", "is-popping");
    }

    function stop(unreadNow) {
      unread = Math.max(0, Number(unreadNow) || 0);
      clearInterval(pulseTimer);
      pulseTimer = null;
      renderUnread();
      notifBell.classList.remove("is-ringing", "is-popping");
    }

    renderUnread();
    if (unread > 0) {
      // One beat after load, then every 3 s until everything is read.
      setTimeout(pulseBadge, 900);
      pulseTimer = setInterval(pulseBadge, 3000);
    }
    document.addEventListener("promptya:notifications-read", function (event) {
      stop(event && event.detail ? event.detail.unread : 0);
    });
  }

  /* ---------------- Top bar elevation ----------------
     The bar is translucent and sits over the page; a shadow that only appears
     once content is underneath tells the reader it is floating. One passive
     listener, one rAF, and a class change only when the threshold is crossed. */
  const topbar = document.querySelector(".topbar");
  if (topbar) {
    let elevationQueued = false;
    const syncElevation = () => {
      topbar.classList.toggle("is-scrolled", window.scrollY > 8);
      elevationQueued = false;
    };
    window.addEventListener(
      "scroll",
      () => {
        if (elevationQueued) return;
        elevationQueued = true;
        requestAnimationFrame(syncElevation);
      },
      { passive: true }
    );
    syncElevation();
  }

  /* ---------------- Keyboard shortcut ---------------- */
  document.addEventListener("keydown", function (e) {
    if (e.key === "/" && document.activeElement.tagName !== "INPUT" &&
        document.activeElement.tagName !== "TEXTAREA") {
      const searchInput = document.querySelector(".search input");
      if (searchInput) {
        e.preventDefault();
        searchInput.focus();
      }
    }
  });

  /* ---------------- Collections ---------------- */
  /* Add / remove a post in one of the reader's own collections, and create /
     delete collections on the /collections/ page. Server-side ownership checks
     are the authority; this only reflects the result. */
  document.addEventListener("click", function (e) {
    const addBtn = e.target.closest("[data-collection-add]");
    if (addBtn) {
      e.preventDefault();
      const inCollection = addBtn.classList.contains("is-active");
      fetch(`/api/collections/${addBtn.dataset.collectionId}/posts/${addBtn.dataset.postId}/`, {
        method: inCollection ? "DELETE" : "POST",
        headers: { "X-CSRFToken": CSRF },
        credentials: "same-origin",
      })
        .then(settle)
        .then((data) => {
          addBtn.classList.toggle("is-active", Boolean(data.in_collection));
          const check = addBtn.querySelector(".collection-check");
          if (check) check.textContent = data.in_collection ? "\u2713" : "";
          toast(t(data.in_collection ? "saved_to_collection" : "removed_from_collection"));
        })
        .catch((err) => {
          if (err && err.status === 401) {
            toast(t("login_to_do_that"));
            setTimeout(() => { window.location.href = "/login/"; }, 900);
          } else {
            toast(t("something_wrong"));
          }
        });
      return;
    }

    const delBtn = e.target.closest("[data-collection-delete]");
    if (delBtn) {
      e.preventDefault();
      if (!window.confirm(t("collection_delete_confirm"))) return;
      fetch(`/api/collections/${delBtn.dataset.collectionDelete}/delete/`, {
        method: "DELETE",
        headers: { "X-CSRFToken": CSRF },
        credentials: "same-origin",
      })
        .then(settle)
        .then(() => {
          const card = delBtn.closest(".collection-card");
          if (card) card.remove();
          toast(t("removed_from_collection"));
        })
        .catch(() => toast(t("something_wrong")));
    }
  });

  const collectionCreateForm = document.getElementById("collection-create-form");
  if (collectionCreateForm) {
    collectionCreateForm.addEventListener("submit", function (e) {
      e.preventDefault();
      const name = (collectionCreateForm.elements.name.value || "").trim();
      if (!name) {
        toast(t("collection_create_error"));
        collectionCreateForm.elements.name.focus();
        return;
      }
      const publicBox = collectionCreateForm.querySelector("[name=is_public]");
      post("/api/collections/", {
        name: name,
        description: collectionCreateForm.elements.description.value || "",
        is_public: publicBox ? publicBox.checked : true,
      })
        .then(() => window.location.reload())
        .catch((err) => {
          if (err && err.status === 401) {
            window.location.href = "/login/";
          } else {
            toast(t("collection_create_error"));
          }
        });
    });
  }

  /* ---------------- Onboarding guide (anonymous home) ---------------- */
  var onboarding = document.querySelector("[data-onboarding]");
  if (onboarding) {
    var onboardKey = "promptya-onboarding-dismissed";
    var onboardDismissed = false;
    try {
      onboardDismissed = localStorage.getItem(onboardKey) === "1";
    } catch (e) {}
    if (!onboardDismissed) onboarding.hidden = false;
    var onboardClose = onboarding.querySelector("[data-onboarding-dismiss]");
    if (onboardClose) {
      onboardClose.addEventListener("click", function () {
        onboarding.hidden = true;
        try { localStorage.setItem(onboardKey, "1"); } catch (e) {}
      });
    }
  }

  /* ---------------- Live search suggestions ---------------- */
  var searchForm = document.querySelector("form.search[data-suggest-url]");
  var searchInput = document.getElementById("site-search");
  var searchBox = document.getElementById("search-suggest");
  if (searchForm && searchInput && searchBox) {
    var suggestTimer = null;
    var hideSuggest = function () {
      searchBox.hidden = true;
      searchBox.textContent = "";
    };
    var addGroup = function (label, items) {
      if (!items || !items.length) return false;
      var group = document.createElement("div");
      group.className = "suggest-group";
      var heading = document.createElement("span");
      heading.className = "suggest-heading";
      heading.textContent = label;
      group.appendChild(heading);
      items.forEach(function (item) {
        var link = document.createElement("a");
        link.className = "suggest-item";
        link.setAttribute("role", "option");
        link.href = item.url;
        var main = document.createElement("span");
        main.className = "suggest-main";
        main.textContent = item.name || item.title || "";
        link.appendChild(main);
        if (item.author) {
          var sub = document.createElement("span");
          sub.className = "suggest-sub";
          sub.textContent = "@" + item.author;
          link.appendChild(sub);
        }
        group.appendChild(link);
      });
      searchBox.appendChild(group);
      return true;
    };
    var renderSuggest = function (data) {
      searchBox.textContent = "";
      var any = false;
      any = addGroup(t("search_suggest_posts"), data.posts) || any;
      any = addGroup(t("search_suggest_categories"), data.categories) || any;
      any = addGroup(t("search_suggest_tags"), data.tags) || any;
      searchBox.hidden = !any;
      searchForm.classList.toggle("has-suggest", any);
    };
    searchInput.addEventListener("input", function () {
      var q = searchInput.value.trim();
      window.clearTimeout(suggestTimer);
      if (q.length < 2) {
        hideSuggest();
        searchForm.classList.remove("has-suggest");
        return;
      }
      suggestTimer = window.setTimeout(function () {
        fetch(searchForm.dataset.suggestUrl + "?q=" + encodeURIComponent(q), {
          headers: { Accept: "application/json" },
        })
          .then(function (response) { return response.ok ? response.json() : null; })
          .then(function (data) {
            if (!data || searchInput.value.trim() !== q) return;
            renderSuggest(data);
          })
          .catch(function () {});
      }, 180);
    });
    searchInput.addEventListener("keydown", function (event) {
      if (event.key === "Escape") hideSuggest();
    });
    document.addEventListener("click", function (event) {
      if (!searchForm.contains(event.target)) hideSuggest();
    });
  }

  /* ---------------- PWA ---------------- */
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      /* Registered from the site root with scope "/" so the worker can
         intercept page navigations and serve the offline fallback. A worker
         served from /static/ could only ever see /static/ requests. */
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    });
  }
})();
