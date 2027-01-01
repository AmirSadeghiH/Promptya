/* Promptya — AI studio.
   Renders four things from one source of truth: the credit wallet, the result
   canvas, the shelf of the user's own generations, and the reward challenges.
   The server seeds all of them as JSON, so nothing here duplicates a number. */
(function () {
  "use strict";

  var config = window.PROMPTYA_STUDIO;
  if (!config) return;

  var state = readSeed();

  var form = document.getElementById("studio-form");
  var promptEl = document.getElementById("studio-prompt");
  var countEl = document.getElementById("studio-count");
  var submitBtn = document.getElementById("studio-submit");
  var errorEl = document.getElementById("studio-error");
  var canvas = document.getElementById("studio-canvas");
  var grid = document.getElementById("studio-generations");
  var refBox = document.getElementById("studio-ref");
  var refMedia = document.getElementById("studio-ref-media");
  var refText = document.getElementById("studio-ref-text");
  var refClear = document.getElementById("studio-ref-clear");
  var balanceEl = document.getElementById("studio-balance");
  var costEl = document.getElementById("studio-cost-value");
  var submitCostEl = document.getElementById("studio-submit-cost");
  var shortfallEl = document.getElementById("studio-shortfall");
  var walletNoteEl = document.getElementById("studio-wallet-note");
  var sourceInput = document.querySelector(".studio-source input[type='file']");
  var promptBox = document.getElementById("vf-prompt");
  var attachBtn = document.getElementById("studio-attach");
  var attachPanel = document.querySelector(".vf-prompt-attach");
  var attachThumb = document.getElementById("vf-prompt-attach-thumb");
  var attachName = document.getElementById("vf-prompt-attach-name");
  var attachRemove = document.getElementById("vf-prompt-attach-remove");
  var attachError = document.getElementById("vf-prompt-attach-error");

  // Object URL of the thumbnail currently shown in the attachment chip.
  var attachUrl = null;

  var activeSource = null;
  var activeRemix = null;
  var selectedTier = "standard";
  var busy = false;

  function readSeed() {
    var node = document.getElementById(config.dataId);
    if (!node) return { credits: null, generations: [], challenges: [] };
    try {
      var parsed = JSON.parse(node.textContent);
      return {
        credits: parsed.credits || null,
        generations: parsed.generations || [],
        challenges: parsed.challenges || [],
      };
    } catch (e) {
      return { credits: null, generations: [], challenges: [] };
    }
  }

  function t(key, params) {
    return window.PromptyaI18n ? window.PromptyaI18n.t(key, params) : key;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function toast(message) {
    var box = document.getElementById("toast");
    if (!box) return;
    box.textContent = message;
    box.classList.add("show");
    setTimeout(function () { box.classList.remove("show"); }, 2200);
  }

  /* Read any cookie by name, with the same caveat the rest of the app carries:
     a reader may land on a page that never rendered a form, so the relevant cookie
     (csrftoken) may not exist yet. That function is used for CSRF by the caller, so
     it falls back to the `<meta id="csrf-meta">` in the head, which every page
     sets.
     
     The page always sets that meta, which is emitted from the same heading the page
     uses for its title and canonical — a single place that is on every page the
     reader can start on. */
  function getCookie(name) {
    if (name === "csrftoken") {
      var meta = document.getElementById("csrf-meta");
      if (meta) return meta.content;
    }
    var row = document.cookie.split("; ").find(function (part) {
      return part.indexOf(name + "=") === 0;
    });
    return row ? row.split("=")[1] : "";
  }

  /* ---------------- Credit wallet ---------------- */

  function renderCredits(credits) {
    if (!credits) return;
    state.credits = credits;

    if (balanceEl) {
      var previous = balanceEl.textContent;
      balanceEl.textContent = credits.balance;
      // The wallet is a live ledger; a number that silently changes is easy to
      // miss. Skip the very first paint ("" → balance) so a fresh load is still.
      if (previous && previous !== String(credits.balance)) {
        balanceEl.classList.remove("is-bumped");
        // A forced reflow, not a rAF: the class has to be re-added after the
        // browser has seen it removed or the animation never restarts, and a
        // frame callback is throttled in a background tab.
        void balanceEl.offsetWidth;
        balanceEl.classList.add("is-bumped");
      }
    }
    if (costEl) costEl.textContent = credits.cost;
    if (submitCostEl) {
      submitCostEl.innerHTML = credits.cost + " " + t("studio_credits_unit");
    }

    if (shortfallEl) {
      if (credits.can_afford) {
        shortfallEl.hidden = true;
        shortfallEl.textContent = "";
      } else {
        shortfallEl.hidden = false;
        shortfallEl.textContent = t("studio_insufficient", { n: credits.shortfall });
      }
    }

    if (submitBtn) {
      syncSendState();
    }
    updateTierUI(credits);
  }

  function updateTierUI(credits) {
    document.querySelectorAll("[data-tier]").forEach(function (btn) {
      btn.classList.toggle("is-active", btn.dataset.tier === selectedTier);
    });
    if (!submitCostEl || !credits) return;
    var cost = selectedTier === "premium" ? (credits.premium_cost || credits.cost) : credits.cost;
    submitCostEl.innerHTML = cost + " " + t("studio_credits_unit");
  }

  function noteRemaining(credits) {
    if (!walletNoteEl || !credits) return;
    walletNoteEl.hidden = false;
    walletNoteEl.textContent = t("studio_balance_after", { n: credits.balance });
  }

  /* ---------------- Canvas ---------------- */

  /* The installed VibeFarsi component (components/backgrounds/flicker.tsx): a
     cell grid where every cell pulses on its own schedule, masked to a soft
     ellipse so the edges dissolve into the plate. It is re-created here in
     plain DOM because this page is server-rendered vanilla JS, not React — the
     geometry and the stagger are the component's own, not an approximation.

     Each cell keeps its timing in CSS custom properties (--vf-dur/--vf-delay)
     so the whole loop lives in the stylesheet and the 72 nodes carry no
     per-frame JavaScript.

     cols*rows matches the component's defaults (12×6). The grid's cell colour
     is a theme token, so dark and light each get a grid that reads against
     their own surface. */
  var FLICKER_COLS = 12;
  var FLICKER_ROWS = 6;

  function flickerGrid() {
    var grid = el("div", "vf-flicker");
    grid.setAttribute("aria-hidden", "true");
    var cells = document.createDocumentFragment();
    var total = FLICKER_COLS * FLICKER_ROWS;
    for (var i = 0; i < total; i += 1) {
      var cell = document.createElement("span");
      // 1.6s…3.4s pulse, each cell offset into the cycle by a negative delay,
      // exactly as the component computes it from the cell index.
      cell.style.setProperty("--vf-dur", (1.6 + ((i * 13) % 7) * 0.3).toFixed(2) + "s");
      cell.style.setProperty("--vf-delay", (((i * 37) % 24) * -0.1).toFixed(2) + "s");
      cells.appendChild(cell);
    }
    grid.appendChild(cells);
    return grid;
  }

  function latentPlate(promptText) {
    var wrap = el("div", "studio-latent");
    var plate = el("div", "studio-latent-plate" + (promptText ? " is-generating" : ""));
    plate.appendChild(flickerGrid());
    if (promptText) plate.appendChild(el("p", "studio-latent-prompt", promptText));
    wrap.appendChild(plate);

    var foot = el("div", "studio-latent-foot");
    if (promptText) {
      foot.appendChild(el("span", "studio-latent-status", t("studio_generating")));
      foot.appendChild(el("span", "studio-latent-elapsed", t("studio_elapsed", { n: 0 })));
    } else {
      foot.appendChild(el("span", "studio-latent-hint", t("studio_canvas_empty")));
    }
    wrap.appendChild(foot);
    return wrap;
  }

  /* `entering` is what sets a freshly-arrived result apart from a card being
     re-rendered by boot or by a language switch: only the former animates in. */
  function resultCard(generation, hero, entering) {
    var card = el(
      "article",
      "generation-card" + (hero ? " generation-card-hero" : "") + (entering ? " is-arriving" : "")
    );
    card.dataset.id = generation.id;

    var frame = el("div", "generation-frame");
    var img = el("img", "generation-img");
    img.src = generation.image;
    img.alt = generation.prompt;
    img.loading = "lazy";
    img.decoding = "async";
    /* The provider hands back a finished image, but dropping it in at full
       contrast reads as a flash. It settles out of a blur instead. The listener
       is attached before the src is fetched from cache; `complete` covers the
       case where the bitmap was already decoded before this node existed. */
    var develop = function () {
      img.classList.add("is-loaded");
      frame.classList.add("is-developed");
    };
    img.addEventListener("load", develop, { once: true });
    img.addEventListener("error", develop, { once: true });
    frame.appendChild(img);
    frame.appendChild(el("span", "generation-status is-ready", t("studio_ready")));
    card.appendChild(frame);
    if (img.complete) {
      // Decoded before this node existed, so no `load` will fire. The timeout
      // is the fallback for a frame callback that is throttled in a tab the
      // reader has not looked at yet.
      requestAnimationFrame(develop);
      window.setTimeout(develop, 80);
    }

    var body = el("div", "generation-body");
    var prompt = el("p", "generation-prompt", generation.prompt);
    prompt.dir = "auto";
    body.appendChild(prompt);

    var chain = generation.remix_chain || [];
    if (chain.length) {
      var lineage = el("div", "generation-lineage");
      lineage.appendChild(el("span", "generation-lineage-label", t("studio_remix_chain")));
      chain.forEach(function (parent) {
        var chip = el("button", "generation-lineage-chip");
        chip.type = "button";
        chip.title = parent.prompt;
        if (parent.image) {
          var thumb = el("img");
          thumb.src = parent.image;
          thumb.alt = "";
          chip.appendChild(thumb);
        } else {
          chip.appendChild(el("span", "generation-lineage-index", "#" + parent.id));
        }
        chip.addEventListener("click", function () {
          applyPrompt(parent.prompt, {
            post_id: generation.source_post_id,
            image: parent.image,
            text: parent.prompt,
            remixId: parent.id,
          });
        });
        lineage.appendChild(chip);
      });
      body.appendChild(lineage);
    }

    var foot = el("div", "generation-foot");
    foot.appendChild(el("time", "generation-time", generation.label || ""));

    var actions = el("div", "generation-actions");
    var download = el("a", "btn btn-ghost btn-sm");
    download.href = generation.image;
    download.setAttribute("download", "");
    download.textContent = t("studio_download");
    actions.appendChild(download);

    var reuse = el("button", "btn btn-outline btn-sm");
    reuse.type = "button";
    reuse.textContent = t("studio_use_again");
    reuse.addEventListener("click", function () { applyPrompt(generation.prompt, null); });
    actions.appendChild(reuse);

    // Remix this result: the next generation records its parent so the
    // lineage stays readable, and the prompt is carried over.
    if (generation.status === "ready" && generation.image) {
      var remixBtn = el("button", "btn btn-outline btn-sm generation-remix");
      remixBtn.type = "button";
      remixBtn.textContent = t("studio_remix_action");
      remixBtn.addEventListener("click", function () {
        applyPrompt(generation.prompt, {
          post_id: generation.source_post_id,
          image: generation.image,
          text: generation.prompt,
          remixId: generation.id,
        });
      });
      actions.appendChild(remixBtn);
    }

    // A remix keeps its provenance: link back to the prompt it came from.
    if (generation.source_post_id) {
      var origin = el("a", "btn btn-ghost btn-sm generation-source");
      origin.href = "/post/" + generation.source_post_id + "/";
      origin.textContent = t("studio_reference");
      actions.appendChild(origin);
    }

    foot.appendChild(actions);
    body.appendChild(foot);
    card.appendChild(body);
    return card;
  }

  function failedCard(generation) {
    var card = el("article", "generation-card is-failed");
    card.dataset.id = generation.id;

    var frame = el("div", "generation-frame generation-frame-error");
    frame.appendChild(el("span", "generation-status is-failed", t("studio_failed")));
    card.appendChild(frame);

    var body = el("div", "generation-body");
    var prompt = el("p", "generation-prompt", generation.prompt);
    prompt.dir = "auto";
    body.appendChild(prompt);
    if (generation.error) body.appendChild(el("p", "generation-error", generation.error));
    card.appendChild(body);
    return card;
  }

  function paintCanvas(generation) {
    if (!canvas) return;
    canvas.textContent = "";
    if (generation && generation.status === "ready" && generation.image) {
      canvas.appendChild(resultCard(generation, true, true));
    } else if (generation && generation.status === "failed") {
      canvas.appendChild(failedCard(generation));
    } else {
      canvas.appendChild(latentPlate(null));
    }
  }

  /* When a result lands, the flicker plate is allowed to finish its exit before
     the image is mounted — the two never occupy the canvas at once, and the
     hand-off reads as the photo developing out of the plate rather than the
     plate being yanked away. `reveal` is false for boot and language switches,
     where there is nothing in flight to hand over from. */
  function renderCanvas(generation, reveal) {
    if (!canvas) return;
    var plate = canvas.querySelector(".studio-latent");
    if (!reveal || !plate) {
      paintCanvas(generation);
      return;
    }

    var swapped = false;
    var swap = function () {
      if (swapped) return;
      swapped = true;
      paintCanvas(generation);
    };
    plate.classList.add("is-leaving");
    plate.addEventListener("animationend", swap, { once: true });
    // A reduced-motion client never runs the keyframes, so the timer is what
    // guarantees the result still appears.
    window.setTimeout(swap, 260);
  }

  /* ---------------- My generations shelf ---------------- */

  function generationNode(generation, entering) {
    return generation.status === "ready" && generation.image
      ? resultCard(generation, false, entering)
      : failedCard(generation);
  }

  function renderGenerations(list) {
    if (!grid) return;
    grid.textContent = "";
    if (!list || !list.length) {
      grid.appendChild(el("p", "muted studio-empty", t("studio_no_generations")));
      return;
    }
    list.forEach(function (generation) {
      grid.appendChild(generationNode(generation));
    });
  }

  function prependGeneration(generation) {
    if (!grid) return;
    var empty = grid.querySelector(".studio-empty");
    if (empty) empty.remove();
    grid.insertBefore(generationNode(generation, true), grid.firstChild);
  }

  /* ---------------- Prompt input ---------------- */

  /* The box grows with its content and stops at 200px, then scrolls — the
     same behaviour as VibeFarsi's prompt-input. */
  function autoGrow() {
    if (!promptEl) return;
    promptEl.style.height = "auto";
    promptEl.style.height = Math.min(promptEl.scrollHeight, 200) + "px";
  }

  /* One place decides whether the send button works. The prompt must not be
     empty (VibeFarsi's prompt-input disables send on an empty box), the
     wallet must cover the price, and nothing may be in flight. */
  function syncSendState() {
    if (!submitBtn) return;
    var canAfford = !state.credits || (selectedTier === "premium" ? state.credits.can_afford_premium : state.credits.can_afford);
    var hasPrompt = Boolean(promptEl && promptEl.value.trim());
    submitBtn.disabled = busy || !config.canGenerate || !canAfford || !hasPrompt;
  }

  function updateCount() {
    if (!countEl || !promptEl) return;
    var length = promptEl.value.trim().length;
    countEl.textContent = length;
    // The cap is enforced on submit; show the overflow before it is refused.
    countEl.parentNode.classList.toggle("is-over", length > config.maxLength);
    syncSendState();
  }

  /* The reference-image chip only appears once a file is attached. */
  function syncAttachPanel() {
    if (!attachPanel) return;
    var file = sourceInput && sourceInput.files && sourceInput.files[0];
    attachPanel.hidden = !file;
    if (!file) {
      releaseAttachUrl();
      if (attachThumb) attachThumb.textContent = "";
      if (attachName) attachName.textContent = "";
      return;
    }
    if (attachThumb) {
      attachThumb.textContent = "";
      releaseAttachUrl();
      attachUrl = URL.createObjectURL(file);
      var img = document.createElement("img");
      img.src = attachUrl;
      img.alt = "";
      attachThumb.appendChild(img);
    }
    if (attachName) attachName.textContent = file.name;
  }

  function releaseAttachUrl() {
    if (!attachUrl) return;
    URL.revokeObjectURL(attachUrl);
    attachUrl = null;
  }

  function clearAttachError() {
    if (!attachError) return;
    attachError.hidden = true;
    attachError.textContent = "";
  }

  function showAttachError(message) {
    if (!attachError) return;
    attachError.textContent = message;
    attachError.hidden = false;
  }

  /* The extensions the picker accepts, read from the same table the shared
     upload component validates against. */
  function allowedImageFormats() {
    var rule = window.PromptyaUpload && window.PromptyaUpload.RULES
      ? window.PromptyaUpload.RULES.image
      : null;
    if (!rule) return "JPG · PNG · WebP · GIF";
    var map = { jpg: "JPG", jpeg: "JPG", png: "PNG", webp: "WebP", gif: "GIF" };
    var seen = [];
    rule.extensions.forEach(function (ext) {
      var label = map[ext];
      if (label && seen.indexOf(label) === -1) seen.push(label);
    });
    return seen.join(" · ");
  }

  /* Client mirror of posts/validation.py, so a refused file never reaches
     the form. The server re-validates the real bytes regardless. */
  function checkAttachFile(file) {
    var uploader = window.PromptyaUpload;
    var problem = uploader ? uploader.validate(file, "image") : null;
    if (problem === "bad_type") {
      showAttachError(t("upload_bad_type") + " · " + allowedImageFormats());
      return false;
    }
    if (problem === "too_large") {
      showAttachError(t("upload_too_large") + " · " + t("upload_max_image"));
      return false;
    }
    return true;
  }

  function clearAttachment() {
    if (sourceInput) sourceInput.value = "";
    syncAttachPanel();
  }

  function clearReference() {
    activeSource = null;
    if (refBox) refBox.hidden = true;
    if (refMedia) {
      refMedia.textContent = "";
      refMedia.classList.remove("is-text");
    }
    if (refText) refText.textContent = "";
  }

  function showReference(source) {
    if (!refBox) return;
    refMedia.textContent = "";
    if (source && source.image) {
      refMedia.classList.remove("is-text");
      var thumb = el("img");
      thumb.src = source.image;
      thumb.alt = "";
      refMedia.appendChild(thumb);
    } else {
      refMedia.classList.add("is-text");
      refMedia.textContent = "¶";
    }
    if (refText) refText.textContent = source && source.text ? source.text : "";
    refBox.hidden = false;
  }

  function applyPrompt(text, source) {
    if (!promptEl) return;
    promptEl.value = text || "";
    autoGrow();
    updateCount();
    activeSource = source && source.post_id ? parseInt(source.post_id, 10) || null : null;
    activeRemix = source && source.remixId ? parseInt(source.remixId, 10) || null : null;
    if (source) {
      showReference({ image: source.image, text: source.remixId ? t("studio_remix_of") + " — " + text : text });
    } else {
      clearReference();
    }
    if (form) {
      form.scrollIntoView({ block: "center", behavior: "smooth" });
      promptEl.focus();
    }
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve) {
      var area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
      resolve();
    });
  }

  /* ---------------- Errors ---------------- */

  function clearError() {
    if (!errorEl) return;
    errorEl.hidden = true;
    errorEl.textContent = "";
  }

  function showError(message, detail, actionLabel, actionHref) {
    if (!errorEl) return;
    errorEl.hidden = false;
    errorEl.textContent = message;
    if (detail) errorEl.appendChild(el("span", "studio-error-detail", detail));
    if (actionLabel && actionHref) {
      var link = el("a", "studio-error-action", actionLabel);
      link.href = actionHref;
      errorEl.appendChild(link);
    }
  }

  function setBusy(next) {
    busy = next;
    if (!submitBtn) return;
    syncSendState();
    submitBtn.classList.toggle("is-loading", next);
    if (canvas) canvas.setAttribute("aria-busy", next ? "true" : "false");
  }

  /* ---------------- Request ---------------- */

  function request(prompt) {
    var file = sourceInput && sourceInput.files && sourceInput.files[0];
    var init = {
      method: "POST",
      headers: { "X-CSRFToken": getCookie("csrftoken") },
      credentials: "same-origin",
    };

    if (file) {
      // A reference image makes this a multipart (image-to-image) request.
      var body = new FormData();
      body.append("prompt", prompt);
      if (activeSource) body.append("source_post_id", activeSource);
      if (activeRemix) body.append("remix_of", activeRemix);
      body.append("tier", selectedTier);
      body.append("source_image", file);
      init.body = body;
    } else {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify({
        prompt: prompt,
        source_post_id: activeSource,
        remix_of: activeRemix,
        tier: selectedTier,
      });
    }

    return fetch(config.endpoint, init).then(function (response) {
      return response
        .json()
        .catch(function () { return {}; })
        .then(function (body) { return { status: response.status, body: body }; });
    });
  }

  function handleResult(status, body) {
    if (body && body.credits) renderCredits(body.credits);

    if (status === 201 && body.generation) {
      renderCanvas(body.generation, true);
      prependGeneration(body.generation);
      state.generations.unshift(body.generation);
      clearReference();
      noteRemaining(body.credits);
      toast(t("studio_done_toast"));
      return;
    }

    var code = body && body.error_code;

    if (status === 401) {
      renderCanvas(null);
      showError(t("studio_login_required"));
      setTimeout(function () { window.location.href = config.loginUrl; }, 900);
      return;
    }
    if (code === "insufficient_credits") {
      renderCanvas(null);
      showError(
        t("studio_insufficient", { n: body.shortfall || 0 }),
        null,
        t("studio_insufficient_cta"),
        "#studio-earn"
      );
      return;
    }
    if (code === "invalid_prompt") {
      renderCanvas(null);
      showError(t("studio_prompt_required"));
      return;
    }
    if (code === "invalid_image") {
      renderCanvas(null);
      showError(t("upload_bad_type"), body.error);
      return;
    }

    renderCanvas(null);
    showError(t("studio_provider_error"), body && body.error);
  }

  /* Style presets: fill an empty composer with the sample + style suffix, or
     extend whatever is already there. The request itself is unchanged. */
  document.addEventListener("click", function (event) {
    var chip = event.target.closest("[data-preset-key]");
    if (!chip || !promptEl) return;
    var sample = chip.dataset.presetSample || "";
    var suffix = chip.dataset.presetSuffix || "";
    var current = promptEl.value.trim();
    promptEl.value = current ? current + suffix : sample + suffix;
    document.querySelectorAll("[data-preset-key]").forEach(function (other) {
      other.classList.toggle("is-active", other === chip);
    });
    autoGrow();
    updateCount();
    promptEl.focus();
  });

  if (form && promptEl) {
    promptEl.addEventListener("input", function () {
      autoGrow();
      updateCount();
    });

    /* Enter sends, Shift+Enter breaks a line — the VibeFarsi prompt-input's
       contract. isComposing keeps an in-flight Persian/Arabic IME keystroke
       from being swallowed as a send. */
    promptEl.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" || event.shiftKey) return;
      if (event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (!busy && form.requestSubmit) form.requestSubmit();
    });

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (busy) return;

      if (!config.canGenerate) {
        showError(t("studio_login_required"));
        return;
      }

      var prompt = promptEl.value.trim();
      if (!prompt) {
        showError(t("studio_prompt_required"));
        promptEl.focus();
        return;
      }
      if (prompt.length > config.maxLength) {
        showError(t("studio_max_length", { n: config.maxLength }));
        return;
      }

      clearError();
      setBusy(true);
      if (walletNoteEl) walletNoteEl.hidden = true;
      if (canvas) {
        canvas.textContent = "";
        canvas.appendChild(latentPlate(prompt));
      }

      var elapsed = 0;
      var timer = setInterval(function () {
        elapsed += 1;
        if (!canvas) return;
        var node = canvas.querySelector(".studio-latent-elapsed");
        if (node) node.textContent = t("studio_elapsed", { n: elapsed });
      }, 1000);

      request(prompt)
        .then(function (result) { handleResult(result.status, result.body); })
        .catch(function () {
          renderCanvas(null);
          showError(t("studio_provider_error"));
        })
        .then(function () {
          clearInterval(timer);
          setBusy(false);
        });
    });
  }

  if (refClear) {
    refClear.addEventListener("click", function () {
      clearReference();
      if (promptEl) promptEl.focus();
    });
  }

  // Tier selector: standard (watermarked) vs premium (no watermark).
  document.addEventListener("click", function (event) {
    var btn = event.target.closest("[data-tier]");
    if (!btn) return;
    selectedTier = btn.dataset.tier === "premium" ? "premium" : "standard";
    updateTierUI(state.credits);
    syncSendState();
  });

  /* ---------------- Attachment ---------------- */

  /* The paperclip opens the same file picker the drop target uses, so the
     reference image can be attached without aiming at the small zone. */
  if (attachBtn && sourceInput) {
    attachBtn.addEventListener("click", function () {
      sourceInput.click();
      if (promptEl) promptEl.focus();
    });
  }

  if (sourceInput) {
    sourceInput.addEventListener("change", function () {
      var file = sourceInput.files && sourceInput.files[0];
      if (!file) {
        clearAttachError();
        syncAttachPanel();
        return;
      }
      if (!checkAttachFile(file)) {
        clearAttachment();
        return;
      }
      clearAttachError();
      syncAttachPanel();
    });
  }

  if (attachRemove) {
    attachRemove.addEventListener("click", function () {
      clearAttachError();
      clearAttachment();
      if (promptEl) promptEl.focus();
    });
  }

  /* The whole prompt box is a drop target for a reference image. */
  if (promptBox && sourceInput) {
    ["dragenter", "dragover"].forEach(function (evt) {
      promptBox.addEventListener(evt, function (event) {
        event.preventDefault();
        promptBox.classList.add("is-dragging");
      });
    });
    promptBox.addEventListener("dragleave", function (event) {
      event.preventDefault();
      // Moving between children of the box must not clear the highlight.
      if (event.relatedTarget && promptBox.contains(event.relatedTarget)) return;
      promptBox.classList.remove("is-dragging");
    });
    promptBox.addEventListener("drop", function (event) {
      event.preventDefault();
      promptBox.classList.remove("is-dragging");
      var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (!file) return;
      if (!checkAttachFile(file)) {
        clearAttachment();
        return;
      }
      clearAttachError();
      try {
        var transfer = new DataTransfer();
        transfer.items.add(file);
        sourceInput.files = transfer.files;
      } catch (err) {
        // Older browsers cannot set input.files; the picker still works.
      }
      syncAttachPanel();
    });
  }

  /* ---------------- Library: copy or send into the composer ---------------- */

  document.addEventListener("click", function (event) {
    var copyBtn = event.target.closest("[data-studio-copy]");
    if (copyBtn) {
      var copyCard = copyBtn.closest("[data-prompt]");
      if (copyCard) {
        copyText(copyCard.dataset.prompt || "").then(function () { toast(t("copy_toast")); });
      }
      return;
    }

    var useBtn = event.target.closest("[data-studio-use]");
    if (useBtn) {
      var card = useBtn.closest("[data-prompt]");
      if (!card) return;
      var image = card.querySelector(".prompt-card-media img");
      applyPrompt(card.dataset.prompt || "", {
        image: image ? image.src : null,
        text: card.dataset.prompt || "",
        post_id: card.dataset.postId,
      });
    }
  });

  /* ---------------- Reward challenges ---------------- */

  function markChallengeComplete(slug) {
    var card = document.querySelector('[data-challenge="' + slug + '"]');
    if (!card) return;
    var foot = card.querySelector(".challenge-foot");
    var button = foot && foot.querySelector("[data-challenge-claim]");
    if (button) button.replaceWith(el("span", "challenge-done", t("studio_challenge_done")));
  }

  function claimChallenge(slug, evidence) {
    var url = config.challengeEndpoint.replace("__slug__", slug);
    return fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": getCookie("csrftoken"),
      },
      credentials: "same-origin",
      body: JSON.stringify({ evidence: evidence }),
    }).then(function (response) {
      return response
        .json()
        .catch(function () { return {}; })
        .then(function (body) { return { status: response.status, body: body }; });
    });
  }

  document.addEventListener("click", function (event) {
    var btn = event.target.closest("[data-challenge-claim]");
    if (!btn) return;

    var slug = btn.dataset.challengeClaim;
    var card = btn.closest("[data-challenge]");
    var needsEvidence = card && card.dataset.needsEvidence === "1";
    var evidence = "";

    if (needsEvidence) {
      evidence = window.prompt(t("studio_challenge_evidence_prompt"), "");
      if (!evidence) return;
    }

    btn.disabled = true;
    claimChallenge(slug, evidence)
      .then(function (result) {
        if (result.body && result.body.credits) renderCredits(result.body.credits);
        if (result.status === 201) {
          markChallengeComplete(slug);
          if (walletNoteEl) walletNoteEl.hidden = true;
          toast(t("studio_challenge_done_toast", { n: result.body.reward || 0 }));
        } else {
          showError(t("studio_challenge_error"), result.body && result.body.error);
          btn.disabled = false;
        }
      })
      .catch(function () {
        showError(t("studio_challenge_error"));
        btn.disabled = false;
      });
  });

  var referralCopy = document.getElementById("referral-copy");
  var referralInput = document.getElementById("referral-url");
  if (referralCopy && referralInput) {
    referralCopy.addEventListener("click", function () {
      copyText(referralInput.value).then(function () { toast(t("studio_referral_copied")); });
    });
  }

  /* i18n.js asks pages to re-apply their own strings after a language switch. */
  window.promptyaApplyPageI18n = function () {
    renderCredits(state.credits);
    renderGenerations(state.generations);
    renderCanvas(state.generations[0] || null);
    if (submitBtn) {
      var label = submitBtn.querySelector("span[data-i18n]");
      if (label) label.textContent = t("studio_generate");
    }
  };

  /* ---------------- Boot ---------------- */

  renderCredits(state.credits);
  renderGenerations(state.generations);
  renderCanvas(state.generations[0] || null);
  updateCount();

  // A post's "Use prompt" action lands here with the prompt already filled in
  // and the source post remembered, so the result links back to it.
  if (config.prefill && (config.prefill.sourcePostId || config.prefill.remixId) && promptEl) {
    activeSource = parseInt(config.prefill.sourcePostId, 10) || null;
    activeRemix = parseInt(config.prefill.remixId, 10) || null;
    var label = config.prefill.sourceTitle || "";
    if (config.prefill.sourceAuthor) label += " · @" + config.prefill.sourceAuthor;
    if (refText && label) refText.textContent = label;
    promptEl.focus();
  }
})();
