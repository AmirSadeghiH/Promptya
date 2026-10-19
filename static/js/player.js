/* Promptya media player — the platform's own video & audio player.
   The browser's native chrome is never shown: every control, the scrubber,
   the buffered range, the volume, the speed menu and fullscreen are ours.

   Declarative:
     <video src="…" data-media-player>            → video player
     <audio src="…" data-media-player data-title="…"> → audio player card

   Features: RTL-aware seek and progress, flicker-free scrubbing while
   playing, intrinsic aspect ratio (portrait video is not force-letterboxed),
   one-at-a-time playback, buffered range, loading/error states, idle control
   auto-hide, keyboard shortcuts, persisted volume, and Picture-in-Picture. */
(function (global) {
  "use strict";

  var FALLBACK = {
    en: {
      player_play: "Play",
      player_pause: "Pause",
      player_seek: "Seek",
      player_mute: "Mute",
      player_unmute: "Unmute",
      player_volume: "Volume",
      player_fullscreen: "Fullscreen",
      player_pip: "Picture in picture",
      player_speed: "Playback speed",
      player_normal: "Normal",
      player_of: "of",
      player_video: "Video",
      player_back10: "Back 10 seconds",
      player_forward10: "Forward 10 seconds",
      player_captions: "Subtitles",
      player_error: "This media could not be loaded.",
    },
    fa: {
      player_play: "پخش",
      player_pause: "توقف",
      player_seek: "جابه‌جایی",
      player_mute: "بی‌صدا",
      player_unmute: "با صدا",
      player_volume: "صدا",
      player_fullscreen: "تمام‌صفحه",
      player_pip: "تصویر در تصویر",
      player_speed: "سرعت پخش",
      player_normal: "معمولی",
      player_of: "از",
      player_video: "ویدئو",
      player_back10: "۱۰ ثانیه عقب",
      player_forward10: "۱۰ ثانیه جلو",
      player_captions: "زیرنویس",
      player_error: "بارگیری این رسانه ممکن نشد.",
    },
  };

  function t(key) {
    var i18n = global.PromptyaI18n;
    if (i18n) {
      var value = i18n.t(key);
      if (value && value !== key) return value;
    }
    var lang = document.documentElement.getAttribute("lang") === "fa" ? "fa" : "en";
    return FALLBACK[lang][key] || FALLBACK.en[key];
  }

  function fmtTime(seconds) {
    if (!isFinite(seconds) || seconds < 0) seconds = 0;
    seconds = Math.floor(seconds);
    var h = Math.floor(seconds / 3600);
    var m = Math.floor((seconds % 3600) / 60);
    var s = seconds % 60;
    if (h) return h + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
    return m + ":" + String(s).padStart(2, "0");
  }

  var FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

  function isFarsi() {
    return document.documentElement.getAttribute("lang") === "fa";
  }

  /* VibeFarsi shows Persian digits in the player when the page is Persian.
     The timeline itself stays LTR: time flows left→right in every language. */
  function faDigits(text) {
    return String(text).replace(/\d/g, function (d) { return FA_DIGITS[Number(d)]; });
  }

  function fmtLocal(seconds) {
    var text = fmtTime(seconds);
    return isFarsi() ? faDigits(text) : text;
  }

  function faRate(rate) {
    var text = String(rate);
    return (isFarsi() ? faDigits(text).replace(".", "٫") : text) + "×";
  }

  var ICON = {
    play: '<path d="M8 5.5v13l11-6.5z"/>',
    pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>',
    replay: '<path d="M12 5V1L7 6l5 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z"/>',
    volume:
      '<path d="M3 10v4h4l5 4V6L7 10H3z"/><path d="M16 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    muted:
      '<path d="M3 10v4h4l5 4V6L7 10H3z"/><path d="m16 9 5 6M21 9l-5 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    fullscreen:
      '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    exitscreen:
      '<path d="M9 4v5H4M15 4v5h5M15 20v-5h5M9 20v-5H4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    pip: '<path d="M3 5h18v14H3z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 12h7v6h-7z" fill="currentColor"/>',
    /* Lucide rotate-ccw / rotate-cw, used for the ±10 s transport buttons. */
    back10:
      '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 3v5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    forward10:
      '<path d="M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 3v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    captions:
      '<rect x="3" y="4.5" width="18" height="15" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7 11h4M13 11h4M7 15h3M12 15h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  };

  function icon(path, filled) {
    return (
      '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="' +
      (filled ? "currentColor" : "none") +
      '" stroke="none">' +
      path +
      "</svg>"
    );
  }

  function el(tag, className, html) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (html != null) node.innerHTML = html;
    return node;
  }

  /* ---------------------------------------------------------------- volume */
  var VOL_KEY = "promptya-volume";

  function readVolume() {
    try {
      var v = parseFloat(localStorage.getItem(VOL_KEY));
      if (isFinite(v) && v >= 0 && v <= 1) return v;
    } catch (e) {}
    return 1;
  }

  function writeVolume(v) {
    try { localStorage.setItem(VOL_KEY, String(v)); } catch (e) {}
  }

  /* ---------------------------------------------------------------- controls */
  function buildControls(media, kind) {
    var root = el("div", "pl-controls" + (kind === "audio" ? " pl-audio-controls" : ""));

    root.innerHTML =
      '<button class="pl-btn pl-play" type="button" aria-label="' + t("player_play") + '">' +
        icon(ICON.play, true) +
      "</button>" +
      '<span class="pl-time pl-current" aria-hidden="true">0:00</span>' +
      '<div class="pl-progress" role="slider" tabindex="0" aria-label="' + t("player_seek") + '"' +
        ' aria-valuemin="0" aria-valuemax="0" aria-valuenow="0" aria-valuetext="0:00">' +
        '<div class="pl-track"><div class="pl-buffer"></div><div class="pl-fill"></div></div>' +
        '<div class="pl-knob"></div>' +
      "</div>" +
      '<span class="pl-time pl-duration" aria-hidden="true">0:00</span>' +
      (kind === "video"
        ? '<button class="pl-btn pl-speed" type="button" aria-label="' + t("player_speed") +
            '" title="' + t("player_speed") + '">1×</button>'
        : "") +
      (kind === "video" && global.document.pictureInPictureEnabled
        ? '<button class="pl-btn pl-pip" type="button" aria-label="' + t("player_pip") + '" title="' +
            t("player_pip") + '">' + icon(ICON.pip, true) + "</button>"
        : "") +
      '<button class="pl-btn pl-mute" type="button" aria-label="' + t("player_mute") + '">' +
        icon(ICON.volume, true) +
      "</button>" +
      '<input class="pl-volume" type="range" min="0" max="1" step="0.05" value="' + readVolume() +
        '" aria-label="' + t("player_volume") + '">' +
      (kind === "video"
        ? '<button class="pl-btn pl-fs" type="button" aria-label="' + t("player_fullscreen") +
            '" title="' + t("player_fullscreen") + '">' + icon(ICON.fullscreen, true) + "</button>"
        : "");

    var playBtn = root.querySelector(".pl-play");
    var currentEl = root.querySelector(".pl-current");
    var durationEl = root.querySelector(".pl-duration");
    var progress = root.querySelector(".pl-progress");
    var fill = root.querySelector(".pl-fill");
    var buffer = root.querySelector(".pl-buffer");
    var muteBtn = root.querySelector(".pl-mute");
    var volume = root.querySelector(".pl-volume");
    var fsBtn = root.querySelector(".pl-fs");
    var pipBtn = root.querySelector(".pl-pip");
    var speedBtn = root.querySelector(".pl-speed");

    var scrubbing = false;
    var scrubRaf = null;
    var pendingX = null;

    /* ---------- progress ---------- */
    function duration() {
      return isFinite(media.duration) && media.duration > 0 ? media.duration : 0;
    }

    function paint(ratio) {
      ratio = Math.min(Math.max(ratio, 0), 1);
      fill.style.width = (ratio * 100).toFixed(3) + "%";
      knob.style.insetInlineStart = (ratio * 100).toFixed(3) + "%";
    }
    var knob = root.querySelector(".pl-knob");

    function paintBuffer() {
      if (!duration()) return;
      try {
        var end = media.buffered.end(media.buffered.length - 1);
        buffer.style.width = Math.min((end / duration()) * 100, 100).toFixed(2) + "%";
      } catch (e) {}
    }

    function syncAria(ratio) {
      var d = duration();
      progress.setAttribute("aria-valuemax", Math.round(d));
      progress.setAttribute("aria-valuenow", Math.round(media.currentTime || 0));
      progress.setAttribute(
        "aria-valuetext",
        fmtTime(media.currentTime) + " / " + fmtTime(d)
      );
    }

    /* ---------- play / pause ---------- */
    function togglePlay() {
      if (media.paused) {
        var p = media.play();
        if (p && p.catch) p.catch(function () {});
      } else {
        media.pause();
      }
    }

    function markPlaying(playing) {
      if (playing) {
        playBtn.innerHTML = icon(ICON.pause, true);
        playBtn.setAttribute("aria-label", t("player_pause"));
      } else {
        playBtn.innerHTML = icon(ICON.play, true);
        playBtn.setAttribute("aria-label", t("player_play"));
      }
      root.classList.toggle("is-playing", playing);
    }

    media.addEventListener("play", function () {
      markPlaying(true);
      // Social-network behaviour: starting one clip stops everything else.
      document.querySelectorAll("audio, video").forEach(function (other) {
        if (other !== media && !other.paused) other.pause();
      });
    });
    media.addEventListener("pause", function () { markPlaying(false); });
    media.addEventListener("ended", function () {
      playBtn.innerHTML = icon(ICON.replay, true);
      playBtn.setAttribute("aria-label", t("player_play"));
      root.classList.remove("is-playing");
      paint(1);
      currentEl.textContent = fmtTime(duration());
      syncAria(1);
    });

    media.addEventListener("timeupdate", function () {
      if (scrubbing) return;
      var d = duration();
      var ratio = d ? media.currentTime / d : 0;
      paint(ratio);
      currentEl.textContent = fmtTime(media.currentTime);
      syncAria(ratio);
      paintBuffer();
    });
    media.addEventListener("progress", paintBuffer);
    media.addEventListener("durationchange", function () {
      durationEl.textContent = fmtTime(duration());
      syncAria(duration() ? media.currentTime / duration() : 0);
    });
    media.addEventListener("loadedmetadata", function () {
      durationEl.textContent = fmtTime(duration());
      // Adopt the clip's own shape — portrait and square video must not be
      // force-fitted into a 16:9 box.
      if (kind === "video") {
        var w = media.videoWidth;
        var h = media.videoHeight;
        var wrapper = media.closest(".pl-wrapper");
        if (wrapper && w && h) {
          var ratio = Math.min(Math.max(w / h, 0.42), 2.6);
          wrapper.style.setProperty("--pl-ratio", ratio.toFixed(4));
          wrapper.classList.toggle("is-portrait", ratio < 1);
        }
      }
      paint(0);
      syncAria(0);
    });

    playBtn.addEventListener("click", togglePlay);

    /* ---------- scrubbing ----------
       We never pause while dragging: pausing on pointerdown made the clip
       visibly stutter and could drop playback on iOS. */
    function flushSeek() {
      scrubRaf = null;
      if (pendingX == null || !duration()) return;
      var rect = progress.getBoundingClientRect();
      var ratio = (pendingX - rect.left) / rect.width;
      if (document.documentElement.dir === "rtl") ratio = 1 - ratio;
      ratio = Math.min(Math.max(ratio, 0), 1);
      pendingX = null;
      media.currentTime = ratio * duration();
      paint(ratio);
      currentEl.textContent = fmtTime(media.currentTime);
      syncAria(ratio);
    }

    function queueSeek(clientX) {
      pendingX = clientX;
      if (scrubRaf == null) scrubRaf = requestAnimationFrame(flushSeek);
    }

    progress.addEventListener("pointerdown", function (e) {
      scrubbing = true;
      progress.setPointerCapture(e.pointerId);
      progress.classList.add("is-scrubbing");
      queueSeek(e.clientX);
      e.preventDefault();
    });
    progress.addEventListener("pointermove", function (e) {
      if (scrubbing) queueSeek(e.clientX);
    });
    function endScrub() {
      if (!scrubbing) return;
      scrubbing = false;
      progress.classList.remove("is-scrubbing");
      flushSeek();
    }
    progress.addEventListener("pointerup", endScrub);
    progress.addEventListener("pointercancel", endScrub);

    /* ---------- keyboard ---------- */
    progress.addEventListener("keydown", function (e) {
      var d = duration();
      if (!d) return;
      var rtl = document.documentElement.dir === "rtl";
      var step = e.shiftKey ? 30 : 5;
      var delta = 0;
      switch (e.key) {
        case "ArrowRight": delta = rtl ? -step : step; break;
        case "ArrowLeft": delta = rtl ? step : -step; break;
        case "ArrowUp": delta = step; break;
        case "ArrowDown": delta = -step; break;
        case "PageUp": delta = 30; break;
        case "PageDown": delta = -30; break;
        case "Home": delta = -media.currentTime; break;
        case "End": delta = d - media.currentTime; break;
        case " ":
        case "Enter":
          e.preventDefault();
          togglePlay();
          return;
        default:
          return;
      }
      e.preventDefault();
      media.currentTime = Math.min(Math.max(media.currentTime + delta, 0), d);
      paint(media.currentTime / d);
      currentEl.textContent = fmtTime(media.currentTime);
      syncAria(media.currentTime / d);
    });

    /* ---------- volume ---------- */
    function syncMuteUI() {
      var silent = media.muted || media.volume === 0;
      muteBtn.innerHTML = icon(silent ? ICON.muted : ICON.volume, true);
      muteBtn.setAttribute("aria-label", t(silent ? "player_unmute" : "player_mute"));
      volume.value = silent ? 0 : media.volume;
    }
    muteBtn.addEventListener("click", function () {
      media.muted = !media.muted;
      if (!media.muted && media.volume === 0) media.volume = readVolume() || 1;
      syncMuteUI();
    });
    volume.addEventListener("input", function () {
      var v = Number(volume.value);
      media.volume = v;
      media.muted = v === 0;
      writeVolume(v);
      syncMuteUI();
    });
    media.addEventListener("volumechange", syncMuteUI);

    /* ---------- playback speed ---------- */
    /* Cycles on click: a popover would be clipped by the media frame's own
       overflow, and this stays usable with one thumb on a phone. */
    if (speedBtn) {
      var SPEEDS = [1, 1.25, 1.5, 2, 0.5];
      speedBtn.addEventListener("click", function () {
        var index = SPEEDS.indexOf(media.playbackRate);
        var rate = SPEEDS[(index + 1) % SPEEDS.length];
        media.playbackRate = rate;
        speedBtn.textContent = rate + "×";
      });
    }

    /* ---------- picture in picture ---------- */
    if (pipBtn) {
      pipBtn.addEventListener("click", function () {
        try {
          if (document.pictureInPictureElement) document.exitPictureInPicture();
          else if (media.requestPictureInPicture) media.requestPictureInPicture();
        } catch (e) {}
      });
    }

    /* ---------- fullscreen ---------- */
    function fullscreenTarget() {
      return media.closest(".pl-wrapper") || media;
    }
    function syncFsIcon() {
      if (!fsBtn) return;
      var active =
        document.fullscreenElement === fullscreenTarget() || media.webkitDisplayingFullscreen;
      fsBtn.innerHTML = icon(active ? ICON.exitscreen : ICON.fullscreen, true);
      fsBtn.setAttribute("aria-label", t("player_fullscreen"));
    }
    if (fsBtn) {
      fsBtn.addEventListener("click", function () {
        var target = fullscreenTarget();
        if (document.fullscreenElement) {
          (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document);
        } else if (target.requestFullscreen) {
          target.requestFullscreen().catch(function () {});
        } else if (target.webkitRequestFullscreen) {
          target.webkitRequestFullscreen();
        } else if (media.webkitEnterFullscreen) {
          media.webkitEnterFullscreen(); // iOS Safari fallback
        }
      });
      document.addEventListener("fullscreenchange", syncFsIcon);
      media.addEventListener("webkitbeginfullscreen", syncFsIcon);
      media.addEventListener("webkitendfullscreen", syncFsIcon);
    }

    /* ---------- language switch ---------- */
    function refreshLabels() {
      playBtn.setAttribute("aria-label", t(media.paused ? "player_play" : "player_pause"));
      progress.setAttribute("aria-label", t("player_seek"));
      muteBtn.setAttribute("aria-label", t(media.muted || media.volume === 0 ? "player_unmute" : "player_mute"));
      volume.setAttribute("aria-label", t("player_volume"));
      if (speedBtn) {
        speedBtn.setAttribute("aria-label", t("player_speed"));
        speedBtn.setAttribute("title", t("player_speed"));
      }
      if (fsBtn) fsBtn.setAttribute("title", t("player_fullscreen"));
      if (pipBtn) pipBtn.setAttribute("aria-label", t("player_pip"));
    }
    global.addEventListener("promptya:langchange", refreshLabels);

    /* ---------- initial state ---------- */
    markPlaying(!media.paused);
    media.volume = readVolume();
    syncMuteUI();
    durationEl.textContent = fmtTime(duration());
    paint(0);
    syncAria(0);
    syncFsIcon();

    return root;
  }

  /* -------------------------------------------------- video (VibeFarsi design)
     Native <video>, custom chrome. The timeline and transport row are forced
     LTR: media progress follows time, not the direction of the text around it
     (the Material bidi rule). Only the labels are translated, and they use
     Persian digits on the Farsi site. */
  function buildVideoControls(media, wrapper) {
    var root = el("div", "pl-vp-controls");

    var chapters = [];
    try {
      chapters = JSON.parse(media.dataset.chapters || "[]");
    } catch (e) {
      chapters = [];
    }
    chapters = chapters
      .filter(function (chapter) {
        return chapter && isFinite(chapter.start) && chapter.title;
      })
      .sort(function (a, b) { return a.start - b.start; });

    var rates = [0.75, 1, 1.25, 1.5, 2];
    var menuHtml = rates
      .map(function (rate) {
        return (
          '<button type="button" role="menuitemradio" data-rate="' + rate + '" aria-checked="' +
          (rate === 1 ? "true" : "false") +
          '"><span>' +
          (rate === 1 ? t("player_normal") : faRate(rate)) +
          "</span></button>"
        );
      })
      .join("");

    root.innerHTML =
      (chapters.length ? '<p class="pl-vp-chapter"></p>' : "") +
      '<div class="pl-vp-timeline" dir="ltr">' +
        '<div class="pl-vp-track"><div class="pl-vp-buffer"></div><div class="pl-vp-fill"></div></div>' +
        chapters.map(function () { return '<span class="pl-vp-marker" hidden></span>'; }).join("") +
        '<input class="pl-vp-range" type="range" min="0" max="0" step="0.1" value="0" aria-label="' +
          t("player_seek") + '">' +
      "</div>" +
      '<div class="pl-vp-row" dir="ltr">' +
        '<button type="button" class="pl-vp-btn pl-vp-play" aria-label="' + t("player_play") + '">' +
          icon(ICON.play, true) + "</button>" +
        '<button type="button" class="pl-vp-btn pl-vp-skip pl-vp-back" aria-label="' + t("player_back10") + '">' +
          icon(ICON.back10, true) + "</button>" +
        '<button type="button" class="pl-vp-btn pl-vp-skip pl-vp-forward" aria-label="' + t("player_forward10") + '">' +
          icon(ICON.forward10, true) + "</button>" +
        '<button type="button" class="pl-vp-btn pl-vp-mute" aria-label="' + t("player_mute") + '">' +
          icon(ICON.volume, true) + "</button>" +
        '<span class="pl-vp-time"><span class="pl-vp-current">0:00</span> / <span class="pl-vp-duration">0:00</span></span>' +
        '<span class="pl-vp-spacer"></span>' +
        '<div class="pl-vp-rate">' +
          '<button type="button" class="pl-vp-rate-btn" aria-haspopup="menu" aria-expanded="false" aria-label="' +
            t("player_speed") + '">' + faRate(1) + "</button>" +
          '<div class="pl-vp-menu" role="menu" hidden>' + menuHtml + "</div>" +
        "</div>" +
        '<button type="button" class="pl-vp-btn pl-vp-fs" aria-label="' + t("player_fullscreen") + '">' +
          icon(ICON.fullscreen, true) + "</button>" +
      "</div>";

    var playBtn = root.querySelector(".pl-vp-play");
    var backBtn = root.querySelector(".pl-vp-back");
    var forwardBtn = root.querySelector(".pl-vp-forward");
    var muteBtn = root.querySelector(".pl-vp-mute");
    var fsBtn = root.querySelector(".pl-vp-fs");
    var rateWrap = root.querySelector(".pl-vp-rate");
    var rateBtn = root.querySelector(".pl-vp-rate-btn");
    var rateMenu = root.querySelector(".pl-vp-menu");
    var range = root.querySelector(".pl-vp-range");
    var fill = root.querySelector(".pl-vp-fill");
    var buffer = root.querySelector(".pl-vp-buffer");
    var currentEl = root.querySelector(".pl-vp-current");
    var durationEl = root.querySelector(".pl-vp-duration");
    var chapterEl = root.querySelector(".pl-vp-chapter");
    if (chapterEl && chapters.length) chapterEl.textContent = chapters[0].title;

    function duration() {
      return isFinite(media.duration) && media.duration > 0 ? media.duration : 0;
    }

    function chapterAt(time) {
      var found = null;
      chapters.forEach(function (chapter) {
        if (time >= chapter.start) found = chapter;
      });
      return found;
    }

    function paint() {
      var d = duration();
      var ratio = d ? Math.min(Math.max(media.currentTime / d, 0), 1) : 0;
      fill.style.width = (ratio * 100).toFixed(3) + "%";
      range.max = d || 0;
      range.value = media.currentTime || 0;
      range.setAttribute(
        "aria-valuetext",
        fmtLocal(media.currentTime) + " " + t("player_of") + " " + fmtLocal(d)
      );
      currentEl.textContent = fmtLocal(media.currentTime);
      durationEl.textContent = fmtLocal(d);
      if (chapterEl) {
        var chapter = chapterAt(media.currentTime);
        chapterEl.textContent = chapter ? chapter.title : "";
      }
    }

    function paintBuffer() {
      var d = duration();
      if (!d) return;
      try {
        var end = media.buffered.end(media.buffered.length - 1);
        buffer.style.width = Math.min((end / d) * 100, 100).toFixed(2) + "%";
      } catch (e) {}
    }

    function paintMarkers() {
      var d = duration();
      if (!d) return;
      var markers = root.querySelectorAll(".pl-vp-marker");
      chapters.forEach(function (chapter, index) {
        var marker = markers[index];
        if (!marker) return;
        marker.hidden = false;
        marker.style.left = ((chapter.start / d) * 100).toFixed(3) + "%";
      });
    }

    function toggle() {
      if (media.paused) {
        var promise = media.play();
        if (promise && promise.catch) promise.catch(function () {});
      } else {
        media.pause();
      }
    }

    function seek(time) {
      var d = duration();
      media.currentTime = Math.min(Math.max(0, time), d || 0);
      paint();
    }

    function skip(delta) {
      seek((media.currentTime || 0) + delta);
    }

    function syncPlayIcon() {
      var paused = media.paused;
      playBtn.innerHTML = icon(paused ? ICON.play : ICON.pause, true);
      playBtn.setAttribute("aria-label", t(paused ? "player_play" : "player_pause"));
    }

    function syncMute() {
      var silent = media.muted || media.volume === 0;
      muteBtn.innerHTML = icon(silent ? ICON.muted : ICON.volume, true);
      muteBtn.setAttribute("aria-label", t(silent ? "player_unmute" : "player_mute"));
    }

    function syncRate() {
      rateBtn.textContent = faRate(media.playbackRate || 1);
      rateMenu.querySelectorAll(".pl-vp-menu button").forEach(function (button) {
        button.setAttribute(
          "aria-checked",
          Number(button.dataset.rate) === media.playbackRate ? "true" : "false"
        );
      });
    }

    function closeRateMenu() {
      rateMenu.hidden = true;
      rateBtn.setAttribute("aria-expanded", "false");
    }

    playBtn.addEventListener("click", toggle);
    backBtn.addEventListener("click", function () { skip(-10); });
    forwardBtn.addEventListener("click", function () { skip(10); });
    muteBtn.addEventListener("click", function () {
      media.muted = !media.muted;
      if (!media.muted && media.volume === 0) media.volume = readVolume() || 1;
      syncMute();
    });

    range.addEventListener("input", function () {
      seek(Number(range.value));
    });

    rateBtn.addEventListener("click", function () {
      var open = rateMenu.hidden;
      rateMenu.hidden = !open;
      rateBtn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        var checked = rateMenu.querySelector('[aria-checked="true"]');
        if (checked) checked.focus();
      }
    });
    rateMenu.addEventListener("click", function (event) {
      var button = event.target.closest("[data-rate]");
      if (!button) return;
      media.playbackRate = Number(button.dataset.rate);
      syncRate();
      closeRateMenu();
      rateBtn.focus();
    });
    document.addEventListener("pointerdown", function (event) {
      if (rateMenu.hidden) return;
      if (!event.target.closest(".pl-vp-rate")) closeRateMenu();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !rateMenu.hidden) {
        closeRateMenu();
        rateBtn.focus();
      }
    });

    function fullscreenTarget() {
      return wrapper;
    }
    function syncFsIcon() {
      var active =
        document.fullscreenElement === fullscreenTarget() || media.webkitDisplayingFullscreen;
      fsBtn.innerHTML = icon(active ? ICON.exitscreen : ICON.fullscreen, true);
      fsBtn.setAttribute("aria-label", t("player_fullscreen"));
    }
    fsBtn.addEventListener("click", function () {
      var target = fullscreenTarget();
      if (document.fullscreenElement) {
        (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document);
      } else if (target.requestFullscreen) {
        target.requestFullscreen().catch(function () {});
      } else if (target.webkitRequestFullscreen) {
        target.webkitRequestFullscreen();
      } else if (media.webkitEnterFullscreen) {
        media.webkitEnterFullscreen();
      }
    });
    document.addEventListener("fullscreenchange", syncFsIcon);
    media.addEventListener("webkitbeginfullscreen", syncFsIcon);
    media.addEventListener("webkitendfullscreen", syncFsIcon);

    /* Optional WebVTT tracks: a CC toggle only exists when the markup has one. */
    var ccBtn = null;
    if (media.querySelector("track")) {
      ccBtn = el("button", "pl-vp-btn pl-vp-cc", icon(ICON.captions, true));
      ccBtn.type = "button";
      ccBtn.setAttribute("aria-label", t("player_captions"));
      ccBtn.setAttribute("aria-pressed", "false");
      rateWrap.parentNode.insertBefore(ccBtn, rateWrap);
      var captionsOn = false;
      ccBtn.addEventListener("click", function () {
        captionsOn = !captionsOn;
        ccBtn.setAttribute("aria-pressed", captionsOn ? "true" : "false");
        for (var i = 0; i < media.textTracks.length; i += 1) {
          media.textTracks[i].mode = captionsOn ? "showing" : "hidden";
        }
      });
    }

    media.addEventListener("play", syncPlayIcon);
    media.addEventListener("pause", syncPlayIcon);
    media.addEventListener("ended", function () {
      syncPlayIcon();
      paint();
    });
    media.addEventListener("timeupdate", function () {
      paint();
      paintBuffer();
    });
    media.addEventListener("progress", paintBuffer);
    media.addEventListener("durationchange", function () {
      paint();
      paintMarkers();
    });
    media.addEventListener("volumechange", syncMute);
    media.addEventListener("ratechange", syncRate);
    media.addEventListener("loadedmetadata", function () {
      /* Adopt the clip's own shape — portrait video must not be force-fitted
         into a 16:9 box — while the box keeps a 16:9 reservation until then. */
      var width = media.videoWidth;
      var height = media.videoHeight;
      if (width && height) {
        var ratio = Math.min(Math.max(width / height, 0.42), 2.6);
        wrapper.style.setProperty("--pl-ratio", ratio.toFixed(4));
        wrapper.classList.toggle("is-portrait", ratio < 1);
      }
      paint();
      paintBuffer();
      paintMarkers();
    });

    /* Keyboard: Space/K toggle, ←/→ ±5 s, M mute, F fullscreen. The range and
       buttons keep their own native handling. */
    function onKey(event) {
      var tag = event.target.tagName;
      if (tag === "INPUT" && event.key !== "k" && event.key !== "m" && event.key !== "f") return;
      if (tag === "BUTTON" && (event.key === " " || event.key === "Enter")) return;
      var key = event.key.toLowerCase();
      if (event.key === " " || key === "k") toggle();
      else if (event.key === "ArrowRight") skip(5);
      else if (event.key === "ArrowLeft") skip(-5);
      else if (key === "m") {
        media.muted = !media.muted;
        if (!media.muted && media.volume === 0) media.volume = readVolume() || 1;
        syncMute();
      } else if (key === "f") fsBtn.click();
      else return;
      event.preventDefault();
    }
    wrapper.addEventListener("keydown", onKey);

    function refreshLabels() {
      playBtn.setAttribute("aria-label", t(media.paused ? "player_play" : "player_pause"));
      backBtn.setAttribute("aria-label", t("player_back10"));
      forwardBtn.setAttribute("aria-label", t("player_forward10"));
      muteBtn.setAttribute("aria-label", t(media.muted || media.volume === 0 ? "player_unmute" : "player_mute"));
      range.setAttribute("aria-label", t("player_seek"));
      rateBtn.setAttribute("aria-label", t("player_speed"));
      fsBtn.setAttribute("aria-label", t("player_fullscreen"));
      if (ccBtn) ccBtn.setAttribute("aria-label", t("player_captions"));
      syncRate();
      paint();
    }
    global.addEventListener("promptya:langchange", refreshLabels);

    media.volume = readVolume();
    syncPlayIcon();
    syncMute();
    syncRate();
    syncFsIcon();
    paint();

    return root;
  }

  /* ------------------------------------------------------------- wrappers */
  function addStateOverlays(media, wrapper) {
    var spinner = el("div", "pl-spinner");
    spinner.hidden = true;
    spinner.setAttribute("aria-hidden", "true");
    wrapper.appendChild(spinner);

    var errorBox = el("div", "pl-error", t("player_error"));
    errorBox.hidden = true;
    errorBox.setAttribute("role", "alert");
    wrapper.appendChild(errorBox);

    media.addEventListener("waiting", function () { spinner.hidden = false; });
    media.addEventListener("seeking", function () { spinner.hidden = false; });
    ["playing", "canplay", "canplaythrough", "seeked"].forEach(function (evt) {
      media.addEventListener(evt, function () { spinner.hidden = true; });
    });
    media.addEventListener("error", function () {
      spinner.hidden = true;
      if (media.error) errorBox.hidden = false;
    });
    media.addEventListener("loadstart", function () { errorBox.hidden = true; });
    media.addEventListener("emptied", function () { errorBox.hidden = true; });
  }

  function upgrade(media, kind) {
    if (media.dataset.playerReady === "1") return;
    media.dataset.playerReady = "1";
    media.removeAttribute("controls"); // native chrome must never appear
    media.classList.add("pl-media");

    if (kind === "video") {
      media.setAttribute("playsinline", "");
      media.setAttribute("controlslist", "nodownload noplaybackrate noremoteplayback");
      media.setAttribute("disablepictureinpicture", "");
      var wrapper = el("div", "pl-wrapper pl-video");
      wrapper.setAttribute("role", "region");
      var videoLabel = media.dataset.title || "";
      wrapper.setAttribute(
        "aria-label",
        videoLabel ? t("player_video") + ": " + videoLabel : t("player_video")
      );
      media.parentNode.insertBefore(wrapper, media);
      wrapper.appendChild(media);

      /* Big centre play affordance while paused. The button covers the frame,
         so a paused clip can be resumed from anywhere on the surface. */
      var overlay = el("button", "pl-vp-overlay");
      overlay.type = "button";
      overlay.setAttribute("aria-label", t("player_play"));
      overlay.innerHTML =
        '<span class="pl-vp-play-badge">' + icon(ICON.play, true) + "</span>" +
        (videoLabel ? '<span class="pl-vp-title"></span>' : "");
      var overlayTitle = overlay.querySelector(".pl-vp-title");
      if (overlayTitle) overlayTitle.textContent = videoLabel;
      wrapper.appendChild(overlay);

      wrapper.appendChild(buildVideoControls(media, wrapper));
      addStateOverlays(media, wrapper);

      function setOverlay() {
        overlay.hidden = !media.paused;
      }
      media.addEventListener("play", setOverlay);
      media.addEventListener("pause", setOverlay);
      media.addEventListener("ended", setOverlay);
      setOverlay();

      overlay.addEventListener("click", function () {
        var promise = media.play();
        if (promise && promise.catch) promise.catch(function () {});
      });

      wrapper.addEventListener("click", function (e) {
        if (e.target.closest(".pl-vp-controls") || e.target.closest(".pl-vp-overlay")) return;
        if (media.paused) {
          var p = media.play();
          if (p && p.catch) p.catch(function () {});
        } else {
          media.pause();
        }
      });
      wrapper.addEventListener("dblclick", function (e) {
        if (e.target.closest(".pl-vp-controls")) return;
        var fs = wrapper.querySelector(".pl-vp-fs");
        if (fs) fs.click();
      });

      // Auto-hide the controls (and cursor) while the clip plays.
      var hideTimer = null;
      function poke() {
        wrapper.classList.remove("pl-idle");
        clearTimeout(hideTimer);
        hideTimer = setTimeout(function () {
          if (!media.paused) wrapper.classList.add("pl-idle");
        }, 2600);
      }
      ["pointermove", "pointerdown", "focusin"].forEach(function (evt) {
        wrapper.addEventListener(evt, poke, { passive: true });
      });
      wrapper.addEventListener("pointerleave", function () {
        if (!media.paused) wrapper.classList.add("pl-idle");
      });
      media.addEventListener("play", poke);
      media.addEventListener("pause", function () {
        clearTimeout(hideTimer);
        wrapper.classList.remove("pl-idle");
      });
    } else {
      var card = el("div", "pl-wrapper pl-audio");
      var title = media.dataset.title || "";
      var subtitle = media.dataset.subtitle || "";
      var head = el(
        "div",
        "pl-audio-head",
        '<span class="pl-audio-meta">' +
          (title ? '<span class="pl-audio-title"></span>' : "") +
          (subtitle ? '<span class="pl-audio-sub"></span>' : "") +
          "</span>" +
          '<span class="pl-eq" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>'
      );
      // Set text via textContent so a post title can never inject markup.
      var titleEl = head.querySelector(".pl-audio-title");
      if (titleEl) titleEl.textContent = title;
      var subEl = head.querySelector(".pl-audio-sub");
      if (subEl) subEl.textContent = subtitle;
      card.appendChild(head);
      media.parentNode.insertBefore(card, media);
      card.appendChild(media);
      card.appendChild(buildControls(media, "audio"));
      addStateOverlays(media, card);
    }
  }

  function init() {
    document.querySelectorAll("audio[data-media-player]").forEach(function (node) {
      upgrade(node, "audio");
    });
    document
      .querySelectorAll("video[data-media-player], video[controls]")
      .forEach(function (node) {
        upgrade(node, "video");
      });
  }

  /* Deferred scripts execute before DOMContentLoaded, so binding there lets
     i18n.js initialise first and guarantees correct labels on first paint. */
  if (document.readyState === "loading" || document.readyState === "interactive") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  global.PromptyaPlayer = { init: init };
})(window);
