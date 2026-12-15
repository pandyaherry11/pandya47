(() => {
  "use strict";

  // Static frontend hosted on GitHub Pages: talk to the Mac backend over Tailscale.
  const API_BASE = (window.FACESWAP_API_BASE || "").replace(/\/$/, "");
  const apiUrl = (path) =>
    typeof path === "string" && path.startsWith("/") ? `${API_BASE}${path}` : path;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const state = {
    config: null,
    sourceId: null,
    mode: "hero",
    heroTargetId: null,
    selections: new Map(),
    jobStatus: "idle",
    outputUrl: null,
    pollTimer: null,
    toastTimer: null,
    lastLog: "",
    uploading: false,
    addingIdentity: false,
    char: {
      uploaded: null,
      target: "default",
      status: "idle",
      pollTimer: null,
      outputUrl: null,
    },
  };

  const els = {
    sourceGrid: $("#sourceGrid"),
    sourceCount: $("#sourceCount"),
    photoUpload: $("#photoUpload"),
    videoUpload: $("#videoUpload"),
    clearDonors: $("#clearDonors"),
    uploadStatus: $("#uploadStatus"),
    sourcePreview: $("#sourcePreview"),
    previewFallback: $("#previewFallback"),
    sourcePreviewName: $("#sourcePreviewName"),
    modeGrid: $("#modeGrid"),
    modeNote: $("#modeNote"),
    heroTargetBlock: $("#heroTargetBlock"),
    heroTargetGrid: $("#heroTargetGrid"),
    addIdentity: $("#addIdentity"),
    removeIdentity: $("#removeIdentity"),
    identityOverlay: $("#identityOverlay"),
    identityClose: $("#identityClose"),
    identityGrid: $("#identityGrid"),
    summaryTarget: $("#summaryTarget"),
    pickerPanel: $("#pickerPanel"),
    frameGrid: $("#frameGrid"),
    selectionCount: $("#selectionCount"),
    selectionList: $("#selectionList"),
    clearSelections: $("#clearSelections"),
    summaryMode: $("#summaryMode"),
    summaryWindows: $("#summaryWindows"),
    renderButton: $("#renderButton"),
    renderButtonText: $("#renderButtonText"),
    statusPill: $("#statusPill"),
    statusText: $("#statusText"),
    progressBar: $("#progressBar"),
    progressPercent: $("#progressPercent"),
    progressLabel: $("#progressLabel"),
    progressDetail: $("#progressDetail"),
    videoResult: $("#videoResult"),
    outputVideo: $("#outputVideo"),
    outputDownload: $("#outputDownload"),
    outputOpen: $("#outputOpen"),
    outputName: $("#outputName"),
    previewLinks: $("#previewLinks"),
    previewLinkRow: $("#previewLinkRow"),
    logToggle: $("#logToggle"),
    logOutput: $("#logOutput"),
    videoMeta: $("#videoMeta"),
    helpButton: $("#helpButton"),
    helpOverlay: $("#helpOverlay"),
    helpClose: $("#helpClose"),
    toast: $("#toast"),
    charUpload: $("#charUpload"),
    charPreviewWrap: $("#charPreviewWrap"),
    charPreview: $("#charPreview"),
    charUploadStatus: $("#charUploadStatus"),
    charTargetSelect: $("#charTargetSelect"),
    charTargetUpload: $("#charTargetUpload"),
    charTargetStatus: $("#charTargetStatus"),
    charProgressLabel: $("#charProgressLabel"),
    charProgressPercent: $("#charProgressPercent"),
    charProgressBar: $("#charProgressBar"),
    charProgressDetail: $("#charProgressDetail"),
    charRenderButton: $("#charRenderButton"),
    charRenderButtonText: $("#charRenderButtonText"),
    charResult: $("#charResult"),
    charOutputVideo: $("#charOutputVideo"),
    charDownload: $("#charDownload"),
    charPublicLink: $("#charPublicLink"),
    charPublicUrl: $("#charPublicUrl"),
    charCopyLink: $("#charCopyLink"),
    charOutputName: $("#charOutputName"),
  };

  const MODE_LABELS = {
    hero: "One hero",
    selected: "Selected windows",
    all: "Every face",
  };

  const MODE_NOTES = {
    hero:
      "<strong>One hero:</strong> the selected person below seeds the identity. Matching faces are followed and swapped through the full clip; other people stay untouched.",
    selected:
      "<strong>Selective:</strong> only the windows and face numbers you mark are changed. Pick at least one window below to enable the render.",
    all:
      "<strong>Every face:</strong> every detectable face gets the same donor identity, including background people. Use this for a no-original-face export; it can look unnatural in crowds.",
  };

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function formatInt(value) {
    return new Intl.NumberFormat("en-US").format(Math.round(Number(value) || 0));
  }

  function formatArea(value) {
    const area = Number(value) || 0;
    if (area >= 1000000) return `${(area / 1000000).toFixed(1)}m`;
    if (area >= 1000) return `${(area / 1000).toFixed(area >= 100000 ? 0 : 1)}k`;
    return String(Math.round(area));
  }

  function formatDuration(seconds) {
    const total = Number(seconds) || 0;
    const mins = Math.floor(total / 60);
    const secs = (total % 60).toFixed(1).padStart(4, "0");
    return `${String(mins).padStart(2, "0")}:${secs}`;
  }

  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
    if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(value / 1024))} KB`;
  }

  function toast(message, isError = false) {
    if (!els.toast) return;
    clearTimeout(state.toastTimer);
    els.toast.textContent = message;
    els.toast.classList.toggle("is-error", isError);
    els.toast.classList.add("is-visible");
    state.toastTimer = setTimeout(() => els.toast.classList.remove("is-visible"), 3800);
  }

  function getSource(id) {
    return state.config?.sources.find((source) => source.id === id) || null;
  }

  function currentSourceLabel() {
    return getSource(state.sourceId)?.label || "No source";
  }

  function renderSources() {
    const sources = state.config?.sources || [];
    els.sourceCount.textContent = sources.length ? `${sources.length} options` : "no donor yet";
    if (els.clearDonors) els.clearDonors.hidden = !sources.length;
    els.sourceGrid.innerHTML = "";

    if (!sources.length) {
      state.sourceId = null;
      els.sourcePreview.classList.remove("is-loaded");
      els.sourcePreview.removeAttribute("src");
      els.previewFallback.hidden = false;
      els.previewFallback.textContent = "Upload a donor to begin";
      els.sourcePreviewName.textContent = "No donor yet";
      els.sourceGrid.innerHTML =
        '<p class="empty-selection">No donor loaded. Upload a donor video to see its face frames, or add a photo.</p>';
      syncControls();
      return;
    }

    sources.forEach((source, index) => {
      const parts = source.label.split(" · ");
      const main = parts[0] || source.label;
      const detail = parts[1] || (source.id === "photo" ? "still" : "");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "source-card";
      button.dataset.source = source.id;
      if (source.kind) button.dataset.kind = source.kind;
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", "false");
      button.innerHTML = `
        <span class="source-thumb">
          <img src="${escapeHtml(apiUrl(source.url))}" alt="${escapeHtml(source.label)}" loading="lazy">
          <span class="source-rank">${String(index + 1).padStart(2, "0")}</span>
          ${source.kind === "rotate" ? '<span class="source-rotate" aria-hidden="true">⟳</span>' : ""}
          <span class="source-check" aria-hidden="true">✓</span>
        </span>
        <span class="source-info">
          <strong>${escapeHtml(main)}</strong>
          <small>${escapeHtml(detail)}</small>
        </span>`;
      button.addEventListener("click", () => selectSource(source.id));
      els.sourceGrid.appendChild(button);
    });

    const preferred =
      state.sourceId && sources.some((source) => source.id === state.sourceId)
        ? state.sourceId
        : state.config?.default_source &&
            sources.some((source) => source.id === state.config.default_source)
          ? state.config.default_source
          : sources[0]?.id;
    if (preferred) selectSource(preferred);
  }

  function selectSource(sourceId) {
    const source = getSource(sourceId);
    if (!source) return;
    state.sourceId = sourceId;

    $$(".source-card", els.sourceGrid).forEach((card) => {
      const selected = card.dataset.source === sourceId;
      card.classList.toggle("is-selected", selected);
      card.setAttribute("aria-selected", String(selected));
    });

    els.sourcePreview.classList.remove("is-loaded");
    els.previewFallback.hidden = false;
    els.previewFallback.textContent = "Loading source…";
    els.sourcePreviewName.textContent = source.label;

    const image = new Image();
    image.onload = () => {
      if (state.sourceId !== sourceId) return;
      els.sourcePreview.src = image.src;
      els.sourcePreview.classList.add("is-loaded");
      els.previewFallback.hidden = true;
    };
    image.onerror = () => {
      if (state.sourceId !== sourceId) return;
      els.previewFallback.hidden = false;
      els.previewFallback.textContent = "Preview unavailable";
    };
    image.src = apiUrl(source.url);
    syncControls();
  }

  function setUploadStatus(text, tone = "") {
    els.uploadStatus.textContent = text;
    els.uploadStatus.classList.toggle("is-ok", tone === "ok");
    els.uploadStatus.classList.toggle("is-error", tone === "error");
  }

  function setUploadBusy(busy) {
    state.uploading = busy;
    [els.photoUpload, els.videoUpload].forEach((input) => {
      if (!input) return;
      input.disabled = busy;
      input.closest(".upload-btn")?.classList.toggle("is-busy", busy);
    });
    syncControls();
  }

  async function clearDonors() {
    if (state.uploading) return;
    try {
      const response = await fetch(apiUrl("/api/donors/clear"), { method: "POST" });
      if (!response.ok) throw new Error(`Clear failed (${response.status})`);
      state.config.sources = [];
      state.sourceId = null;
      renderSources();
      setUploadStatus("Donor faces cleared. Upload a fresh donor when ready.", "ok");
      toast("Donor faces cleared.");
    } catch (error) {
      toast(error.message, true);
    }
  }

  async function handleDonorUpload(file, kind) {
    if (!file || state.uploading) return;
    const isVideo = kind === "video";
    setUploadBusy(true);
    setUploadStatus(
      isVideo ? "Scanning video for the best faces…" : "Scanning photo for a face…",
    );
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch(apiUrl(`/api/donor/${kind}`), { method: "POST", body });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Upload failed (${response.status})`);
      const incoming = data.sources || [];
      if (!incoming.length) throw new Error("No face frame was returned.");

      // The server keeps only this upload, so mirror that locally.
      state.config.sources = incoming;
      renderSources();
      const pick = incoming.find((source) => source.kind !== "rotate") || incoming[0];
      selectSource(pick.id);
      els.sourceGrid
        .querySelector(`[data-source="${CSS.escape(pick.id)}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });

      if (isVideo) {
        const frameCount = incoming.filter((source) => source.kind !== "rotate").length;
        setUploadStatus(
          `${frameCount} face frames found — pick one, or choose “Changing donors” to rotate them.`,
          "ok",
        );
        toast(`${frameCount} faces found. Pick one or rotate them.`);
      } else {
        setUploadStatus("Photo added and selected as the donor.", "ok");
        toast("Photo added as donor face.");
      }
    } catch (error) {
      setUploadStatus(error.message, "error");
      toast(error.message, true);
    } finally {
      setUploadBusy(false);
    }
  }

  function getHeroTarget(id) {
    return state.config?.hero_targets?.find((target) => target.id === id) || null;
  }

  function renderHeroTargets() {
    const targets = state.config?.hero_targets || [];
    els.heroTargetGrid.innerHTML = "";
    targets.forEach((target) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "hero-target-card";
      button.dataset.target = target.id;
      button.setAttribute("role", "radio");
      button.setAttribute("aria-checked", "false");
      button.innerHTML = `
        <span class="hero-target-thumb">
          <img src="${escapeHtml(apiUrl(target.url))}" alt="${escapeHtml(target.label)} target" loading="lazy">
        </span>
        <span class="hero-target-copy">
          <strong>${escapeHtml(target.label)}</strong>
          <small>${escapeHtml(target.detail)}</small>
        </span>`;
      button.addEventListener("click", () => selectHeroTarget(target.id));
      els.heroTargetGrid.appendChild(button);
    });

    if (targets.length) {
      const defaultId = state.config?.default_hero_target;
      const preferred =
        state.heroTargetId && targets.some((target) => target.id === state.heroTargetId)
          ? state.heroTargetId
          : getHeroTarget(defaultId)
            ? defaultId
            : targets[0].id;
      selectHeroTarget(preferred);
    } else {
      els.heroTargetGrid.innerHTML =
        '<p class="empty-selection hero-target-empty">No tracked identity yet. Use <strong>+ Add identity</strong> to pick a face from the clip.</p>';
      selectHeroTarget(null);
    }
  }

  async function removeTrackedIdentity() {
    const target = getHeroTarget(state.heroTargetId);
    if (!target?.custom) return;
    try {
      const response = await fetch(apiUrl(`/api/targets/${encodeURIComponent(target.id)}`), {
        method: "DELETE",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Remove failed (${response.status})`);
      state.config.hero_targets = (state.config.hero_targets || []).filter(
        (item) => item.id !== target.id,
      );
      state.heroTargetId = null;
      renderHeroTargets();
      toast(`${target.label} removed.`);
    } catch (error) {
      toast(error.message, true);
    }
  }

  function buildIdentityGrid() {
    const frames = state.config?.frames || [];
    els.identityGrid.innerHTML = "";
    frames.forEach((frame) => {
      if (!frame.faces.length) return;
      const card = document.createElement("article");
      card.className = "frame-card";
      card.dataset.t = String(frame.t);
      card.innerHTML = `
        <div class="frame-media identity-media">
          <img src="${apiUrl(`/frames/${encodeURIComponent(frame.file)}`)}" alt="Frame at ${frame.t} seconds" loading="lazy">
          <span class="frame-time">${String(frame.t).padStart(2, "0")}s</span>
          <span class="frame-count">${frame.faces.length} face${frame.faces.length === 1 ? "" : "s"}</span>
        </div>
        <div class="face-chips">
          ${frame.faces
            .map(
              (face) => `
                <button class="face-chip identity-face" type="button"
                  data-t="${frame.t}" data-face="${face.n}"
                  title="Use face ${face.n} at ${frame.t}s as the tracked identity">
                  F${face.n} · ${formatArea(face.area)}
                </button>`
            )
            .join("")}
        </div>`;
      els.identityGrid.appendChild(card);
    });
  }

  function openIdentityPicker() {
    if (!state.config?.frames?.length) {
      toast("Target frames are still loading.", true);
      return;
    }
    buildIdentityGrid();
    els.identityOverlay.hidden = false;
    document.body.style.overflow = "hidden";
    els.identityClose.focus();
  }

  function closeIdentityPicker() {
    els.identityOverlay.hidden = true;
    document.body.style.overflow = "";
    els.addIdentity.focus();
  }

  async function addTrackedIdentity(t, face) {
    if (state.addingIdentity || !Number.isFinite(t) || !Number.isFinite(face)) return;
    state.addingIdentity = true;
    els.identityGrid.classList.add("is-busy");
    try {
      const response = await fetch(apiUrl("/api/targets"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ t, face }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Could not add identity (${response.status})`);
      const target = data.target;
      if (!target) throw new Error("Identity was not returned.");
      if (!state.config.hero_targets) state.config.hero_targets = [];
      if (!state.config.hero_targets.some((item) => item.id === target.id)) {
        state.config.hero_targets.push(target);
      }
      state.heroTargetId = target.id;
      renderHeroTargets();
      selectHeroTarget(target.id);
      closeIdentityPicker();
      if (state.mode !== "hero") setMode("hero");
      toast(`${target.label} added — ${target.detail}.`);
    } catch (error) {
      toast(error.message, true);
    } finally {
      state.addingIdentity = false;
      els.identityGrid.classList.remove("is-busy");
    }
  }

  function selectHeroTarget(targetId) {
    state.heroTargetId = targetId;
    $$(".hero-target-card", els.heroTargetGrid).forEach((card) => {
      const active = card.dataset.target === targetId;
      card.classList.toggle("is-active", active);
      card.setAttribute("aria-checked", String(active));
    });
    const target = getHeroTarget(targetId);
    els.summaryTarget.textContent = target?.label || "Not selected";
    if (els.removeIdentity) els.removeIdentity.hidden = !target?.custom;
    els.modeNote.innerHTML = MODE_NOTES.hero;
    syncControls();
  }

  function setMode(mode) {
    if (!MODE_LABELS[mode]) return;
    state.mode = mode;
    $$(".mode-card", els.modeGrid).forEach((card) => {
      const active = card.dataset.mode === mode;
      card.classList.toggle("is-active", active);
      card.setAttribute("aria-checked", String(active));
    });
    els.modeNote.innerHTML = MODE_NOTES[mode];
    els.pickerPanel.hidden = mode !== "selected";
    els.heroTargetBlock.hidden = mode !== "hero";
    els.summaryMode.textContent = MODE_LABELS[mode];
    els.summaryTarget.textContent =
      mode === "hero"
        ? getHeroTarget(state.heroTargetId)?.label || "Not selected"
        : mode === "selected"
          ? "Picked faces"
          : "All detected";
    updateSelectionUI();
    syncControls();
  }

  function buildFrameGrid() {
    const frames = state.config?.frames || [];
    els.frameGrid.innerHTML = "";

    frames.forEach((frame) => {
      const card = document.createElement("article");
      card.className = "frame-card";
      card.dataset.t = String(frame.t);
      const hasFaces = frame.faces.length > 0;
      const faceButtons = frame.faces
        .map(
          (face) => `
            <button class="face-chip" type="button" data-t="${frame.t}" data-face="${face.n}"
              title="Face ${face.n} · ${formatInt(face.area)} px²">
              F${face.n} · ${formatArea(face.area)}
            </button>`
        )
        .join("");

      card.innerHTML = `
        <button class="frame-media" type="button" data-default-face="${hasFaces ? frame.faces[0].n : ""}"
          ${hasFaces ? "" : "disabled"} aria-label="${hasFaces ? `Select face ${frame.faces[0].n} at ${frame.t} seconds` : `No face at ${frame.t} seconds`}">
          <img src="${apiUrl(`/frames/${encodeURIComponent(frame.file)}`)}" alt="Frame at ${frame.t} seconds, ${frame.faces.length} detected face${frame.faces.length === 1 ? "" : "s"}" loading="lazy">
          <span class="frame-time">${String(frame.t).padStart(2, "0")}s</span>
          <span class="frame-count">${frame.faces.length} face${frame.faces.length === 1 ? "" : "s"}</span>
          <span class="frame-selected-mark">FACE —</span>
        </button>
        <div class="face-chips">
          ${faceButtons || '<span class="no-face">no detection</span>'}
        </div>`;
      els.frameGrid.appendChild(card);
    });

    els.frameGrid.addEventListener("click", (event) => {
      const chip = event.target.closest(".face-chip");
      if (chip) {
        toggleSelection(Number(chip.dataset.t), Number(chip.dataset.face));
        return;
      }
      const media = event.target.closest(".frame-media");
      if (media && !media.disabled) {
        const face = Number(media.dataset.defaultFace);
        if (face) toggleSelection(Number(media.closest(".frame-card").dataset.t), face);
      }
    });
  }

  function toggleSelection(t, face) {
    if (!Number.isFinite(t) || !Number.isFinite(face)) return;
    if (state.selections.get(t) === face) {
      state.selections.delete(t);
    } else {
      state.selections.set(t, face);
    }
    updateSelectionUI();
    syncControls();
  }

  function updateSelectionUI() {
    const entries = [...state.selections.entries()].sort((a, b) => a[0] - b[0]);
    const count = entries.length;
    els.selectionCount.textContent = `${count} selected`;
    els.summaryWindows.textContent =
      state.mode === "selected" ? (count ? `${count} × 1s window${count === 1 ? "" : "s"}` : "None yet") : "Full clip";

    if (!count) {
      els.selectionList.innerHTML = '<span class="empty-selection">No windows selected yet.</span>';
    } else {
      els.selectionList.innerHTML = entries
        .map(
          ([t, face]) => `
            <span class="selection-tag">
              ${String(t).padStart(2, "0")}s · face ${face}
              <button type="button" data-remove-t="${t}" aria-label="Remove ${t} seconds, face ${face}">×</button>
            </span>`
        )
        .join("");
    }

    $$(".frame-card", els.frameGrid).forEach((card) => {
      const t = Number(card.dataset.t);
      const selectedFace = state.selections.get(t);
      card.classList.toggle("has-selection", selectedFace !== undefined);
      const mark = $(".frame-selected-mark", card);
      if (mark) mark.textContent = selectedFace ? `FACE ${selectedFace}` : "FACE —";
      $$(".face-chip", card).forEach((chip) => {
        chip.classList.toggle("is-active", Number(chip.dataset.face) === selectedFace);
      });
    });
  }

  function clearSelections() {
    if (!state.selections.size) return;
    state.selections.clear();
    updateSelectionUI();
    syncControls();
    toast("Target windows cleared.");
  }

  function syncControls() {
    const busy = state.jobStatus === "queued" || state.jobStatus === "running";
    const missingSelection = state.mode === "selected" && state.selections.size === 0;
    const missingTarget = state.mode === "hero" && !state.heroTargetId;
    const missingSource = !state.sourceId;
    els.renderButton.disabled =
      busy || state.uploading || missingSelection || missingTarget || missingSource;
    els.renderButton.classList.toggle("is-busy", busy || state.uploading);
    els.renderButtonText.textContent = busy
      ? "Rendering…"
      : state.uploading
        ? "Scanning donor…"
        : state.mode === "selected"
          ? "Render selected windows"
          : state.mode === "all"
            ? "Render every face"
            : "Start hero render";
    els.clearSelections.disabled = !state.selections.size;

    if (!busy && !state.uploading && state.jobStatus === "idle") {
      els.progressDetail.textContent = missingSource
        ? "Upload a donor video or photo to enable the render."
        : missingSelection
          ? "Choose at least one window below to enable the render."
          : missingTarget
            ? "Choose which person to track."
            : "Runs locally with CoreML. Nothing is uploaded.";
    }
  }

  function setStatusView(status, message = "") {
    state.jobStatus = status;
    const labels = {
      idle: "ready",
      queued: "queued",
      running: "rendering",
      done: "complete",
      error: "failed",
    };
    els.statusPill.className = "status-pill";
    if (status !== "idle") els.statusPill.classList.add(`is-${status}`);
    els.statusText.textContent = labels[status] || status;
    els.summaryWindows.textContent =
      state.mode === "selected"
        ? state.selections.size
          ? `${state.selections.size} × 1s window${state.selections.size === 1 ? "" : "s"}`
          : "None yet"
        : "Full clip";

    if (message) {
      els.progressDetail.textContent = message;
    }
    syncControls();
  }

  function applyStatus(job) {
    const status = job.status || "idle";
    const total = Number(job.total) || 0;
    const progress = Number(job.progress) || 0;
    const percent = status === "done" ? 100 : total ? Math.min(100, Math.round((progress / total) * 100)) : 0;

    els.progressBar.style.width = `${percent}%`;
    els.progressPercent.textContent = `${percent}%`;

    if (status === "queued") {
      els.progressLabel.textContent = "Queued for worker";
      setStatusView("queued", "Waiting for the local Python worker to start…");
    } else if (status === "running") {
      const match = String(job.message || "").match(/frame\s+(\d+)\/(\d+)\s+swapped=(\d+)/i);
      els.progressLabel.textContent = match
        ? `Frame ${formatInt(match[1])} / ${formatInt(match[2])} · ${formatInt(match[3])} swapped`
        : "Rendering frames";
      setStatusView("running", "CoreML is working. Keep this tab open; audio is preserved in the output.");
    } else if (status === "done") {
      els.progressLabel.textContent = "Render complete";
      setStatusView("done", "Output is ready below.");
      if (job.output_url) showOutput(job.output_url);
    } else if (status === "error") {
      els.progressLabel.textContent = "Render failed";
      setStatusView("error", job.message || "The render worker stopped. Open the console for details.");
    } else {
      els.progressLabel.textContent = "Ready to render";
      els.progressPercent.textContent = "0%";
      els.progressBar.style.width = "0%";
      setStatusView("idle", "Runs locally with CoreML. Nothing is uploaded.");
    }

    const log = (job.log || []).join("\n") || "Waiting for a render…";
    if (log !== state.lastLog) {
      state.lastLog = log;
      els.logOutput.textContent = log;
      els.logOutput.scrollTop = els.logOutput.scrollHeight;
    }
  }

  function showOutput(url) {
    if (!url) return;
    const fileName = url.split("/").pop() || "render.mp4";
    const isNew = state.outputUrl !== url;
    state.outputUrl = url;
    els.outputVideo.src = apiUrl(url);
    els.outputDownload.href = apiUrl(url);
    els.outputDownload.setAttribute("download", fileName);
    els.outputOpen.href = apiUrl(url);
    els.outputName.textContent = fileName;
    els.videoResult.hidden = false;
    if (isNew) {
      els.outputVideo.load();
    }
  }

  async function pollStatus() {
    try {
      const response = await fetch(apiUrl("/api/status"), { cache: "no-store" });
      if (!response.ok) throw new Error(`status ${response.status}`);
      const job = await response.json();
      applyStatus(job);
      if (job.status === "queued" || job.status === "running") {
        startPolling();
      } else {
        stopPolling();
      }
    } catch (error) {
      console.error("status polling failed", error);
    }
  }

  function startPolling() {
    if (state.pollTimer) return;
    state.pollTimer = setInterval(pollStatus, 950);
  }

  function stopPolling() {
    if (!state.pollTimer) return;
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }

  async function startRender() {
    if (state.renderButton?.disabled) return;
    if (!state.sourceId) {
      toast("Choose a donor face first.", true);
      return;
    }
    if (state.mode === "selected" && state.selections.size === 0) {
      toast("Choose at least one target window first.", true);
      return;
    }

    const selections = [...state.selections.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([t, face]) => ({ t, face }));

    els.renderButton.disabled = true;
    els.videoResult.hidden = true;
    els.progressBar.style.width = "0%";
    els.progressPercent.textContent = "0%";
    els.progressLabel.textContent = "Submitting render";
    setStatusView("queued", "Sending the job to the local worker…");

    try {
      const response = await fetch(apiUrl("/api/render"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: state.mode,
          source: state.sourceId,
          hero_target: state.heroTargetId,
          selections,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error || `Render request failed (${response.status})`);
      }
      toast("Render queued. You can follow progress here.");
      startPolling();
      pollStatus();
    } catch (error) {
      setStatusView("error", error.message);
      els.progressLabel.textContent = "Render failed";
      toast(error.message, true);
      syncControls();
    }
  }

  // --- Full character replacement (SCAIL-2) ---

  function setCharUploadStatus(text, tone = "") {
    if (!els.charUploadStatus) return;
    els.charUploadStatus.textContent = text;
    els.charUploadStatus.classList.toggle("is-ok", tone === "ok");
    els.charUploadStatus.classList.toggle("is-error", tone === "error");
  }

  function setCharTargetStatus(text, tone = "") {
    if (!els.charTargetStatus) return;
    els.charTargetStatus.textContent = text;
    els.charTargetStatus.classList.toggle("is-ok", tone === "ok");
    els.charTargetStatus.classList.toggle("is-error", tone === "error");
  }

  async function loadCharTargets() {
    if (!els.charTargetSelect) return;
    try {
      const response = await fetch(apiUrl("/api/character/targets"), { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      els.charTargetSelect.innerHTML = (data.targets || [])
        .map((target) => `<option value="${escapeHtml(target.id)}">${escapeHtml(target.label)}</option>`)
        .join("");
      state.char.target = els.charTargetSelect.value || "default";
    } catch (error) {
      console.error("character targets failed", error);
    }
  }

  async function handleCharUpload(file) {
    if (!file) return;
    const busy = state.char.status === "queued" || state.char.status === "running";
    if (busy) return;
    setCharUploadStatus("Uploading character photo…");
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch(apiUrl("/api/character/upload"), { method: "POST", body });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Upload failed (${response.status})`);
      state.char.uploaded = data.character;
      els.charPreview.src = apiUrl(data.character.url);
      els.charPreviewWrap.hidden = false;
      setCharUploadStatus(`Photo ready · ${data.character.label}`, "ok");
      toast("Character photo ready.");
      syncCharControls();
    } catch (error) {
      setCharUploadStatus(error.message, "error");
      toast(error.message, true);
    }
  }

  async function handleCharTargetUpload(file) {
    if (!file) return;
    const busy = state.char.status === "queued" || state.char.status === "running";
    if (busy) return;
    setCharTargetStatus("Converting target video…");
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch(apiUrl("/api/character/target"), { method: "POST", body });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Upload failed (${response.status})`);
      await loadCharTargets();
      if (els.charTargetSelect) els.charTargetSelect.value = data.target.id;
      state.char.target = data.target.id;
      const seconds = data.target.seconds || Math.round((data.target.frames || 0) / 16);
      setCharTargetStatus(
        `Target ready · ${data.target.width}×${data.target.height} · ${data.target.frames} frames (~${seconds}s)`,
        "ok",
      );
      toast("Target clip ready.");
    } catch (error) {
      setCharTargetStatus(error.message, "error");
      toast(error.message, true);
    }
  }

  function syncCharControls() {
    if (!els.charRenderButton) return;
    const busy = state.char.status === "queued" || state.char.status === "running";
    els.charRenderButton.disabled = busy || !state.char.uploaded;
    els.charRenderButton.classList.toggle("is-busy", busy);
    if (els.charRenderButtonText) {
      els.charRenderButtonText.textContent = busy ? "Replacing…" : "Replace character";
    }
    if (els.charUpload) els.charUpload.disabled = busy;
    if (els.charTargetUpload) els.charTargetUpload.disabled = busy;
  }

  function showCharOutput(job) {
    const url = job.output_url;
    if (!url || !els.charResult) return;
    const fileName = url.split("/").pop() || "character.mp4";
    const isNew = state.char.outputUrl !== url;
    state.char.outputUrl = url;
    els.charOutputVideo.src = apiUrl(url);
    els.charDownload.href = apiUrl(url);
    els.charDownload.setAttribute("download", fileName);
    const publicUrl = job.public_url || `${API_BASE || location.origin}${url}`;
    els.charPublicLink.href = job.public_url || apiUrl(url);
    els.charPublicUrl.value = publicUrl;
    els.charOutputName.textContent = fileName;
    els.charResult.hidden = false;
    if (isNew) {
      els.charOutputVideo.load();
    }
  }

  function applyCharStatus(job) {
    if (!els.charProgressBar) return;
    const status = job.status || "idle";
    state.char.status = status;
    const total = Number(job.total) || 100;
    const progress = Number(job.progress) || 0;
    const percent = status === "done" ? 100 : Math.min(100, Math.round((progress / total) * 100));
    els.charProgressBar.style.width = `${percent}%`;
    els.charProgressPercent.textContent = `${percent}%`;

    if (status === "queued") {
      els.charProgressLabel.textContent = "Queued";
      els.charProgressDetail.textContent = "Waiting for the SCAIL-2 engine to pick up the job…";
    } else if (status === "running") {
      els.charProgressLabel.textContent = job.message || "Replacing character";
      els.charProgressDetail.textContent =
        "SCAIL-2 renders on this Mac (MPS). Keep this tab open — long clips render chunk by chunk.";
    } else if (status === "done") {
      els.charProgressLabel.textContent = "Render complete";
      els.charProgressDetail.textContent = "Character replaced. Public link is ready below.";
      showCharOutput(job);
    } else if (status === "error") {
      els.charProgressLabel.textContent = "Render failed";
      els.charProgressDetail.textContent = job.message || "Open the render console for details.";
    } else {
      els.charProgressLabel.textContent = "Ready to replace";
      els.charProgressPercent.textContent = "0%";
      els.charProgressBar.style.width = "0%";
    }
    syncCharControls();
  }

  async function pollCharStatus() {
    try {
      const response = await fetch(apiUrl("/api/character/status"), { cache: "no-store" });
      if (!response.ok) return;
      const job = await response.json();
      applyCharStatus(job);
      if (job.status === "queued" || job.status === "running") {
        startCharPolling();
      } else {
        stopCharPolling();
      }
    } catch (error) {
      console.error("character status polling failed", error);
    }
  }

  function startCharPolling() {
    if (state.char.pollTimer) return;
    state.char.pollTimer = setInterval(pollCharStatus, 1500);
  }

  function stopCharPolling() {
    if (!state.char.pollTimer) return;
    clearInterval(state.char.pollTimer);
    state.char.pollTimer = null;
  }

  async function startCharacterRender() {
    if (!state.char.uploaded) {
      toast("Upload a character photo first.", true);
      return;
    }
    els.charRenderButton.disabled = true;
    els.charResult.hidden = true;
    els.charProgressBar.style.width = "0%";
    els.charProgressPercent.textContent = "0%";
    els.charProgressLabel.textContent = "Submitting…";
    els.charProgressDetail.textContent = "Sending the job to the SCAIL-2 engine…";
    try {
      const response = await fetch(apiUrl("/api/character/replace"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          character: state.char.uploaded.id,
          target: els.charTargetSelect?.value || "default",
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error || `Render request failed (${response.status})`);
      }
      toast("Character replacement queued.");
      startCharPolling();
      pollCharStatus();
    } catch (error) {
      els.charProgressLabel.textContent = "Render failed";
      els.charProgressDetail.textContent = error.message;
      toast(error.message, true);
      syncCharControls();
    }
  }

  async function copyCharLink() {
    const value = els.charPublicUrl?.value;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast("Public link copied.");
    } catch {
      els.charPublicUrl.select();
      document.execCommand("copy");
      toast("Public link copied.");
    }
  }

  function renderPreviewLinks() {
    const previews = state.config?.previews || [];
    if (!previews.length) {
      els.previewLinks.hidden = true;
      return;
    }
    els.previewLinkRow.innerHTML = previews
      .map(
        (preview) =>
          `<a href="${escapeHtml(apiUrl(preview.url))}" target="_blank" rel="noreferrer">▶ ${escapeHtml(preview.label)}</a>`
      )
      .join("");
    els.previewLinks.hidden = false;
  }

  function openHelp() {
    els.helpOverlay.hidden = false;
    document.body.style.overflow = "hidden";
    els.helpClose.focus();
  }

  function closeHelp() {
    els.helpOverlay.hidden = true;
    document.body.style.overflow = "";
    els.helpButton.focus();
  }

  function bindEvents() {
    els.modeGrid.addEventListener("click", (event) => {
      const card = event.target.closest(".mode-card");
      if (card) setMode(card.dataset.mode);
    });

    els.renderButton.addEventListener("click", startRender);

    const wireUpload = (input, kind) => {
      input?.addEventListener("change", () => {
        const file = input.files?.[0];
        input.value = "";
        if (file) handleDonorUpload(file, kind);
      });
    };
    wireUpload(els.photoUpload, "photo");
    wireUpload(els.videoUpload, "video");
    els.clearDonors?.addEventListener("click", clearDonors);

    els.clearSelections.addEventListener("click", clearSelections);
    els.selectionList.addEventListener("click", (event) => {
      const button = event.target.closest("[data-remove-t]");
      if (!button) return;
      state.selections.delete(Number(button.dataset.removeT));
      updateSelectionUI();
      syncControls();
    });

    els.logToggle.addEventListener("click", () => {
      const open = els.logToggle.getAttribute("aria-expanded") === "true";
      els.logToggle.setAttribute("aria-expanded", String(!open));
      els.logOutput.hidden = open;
    });

    els.addIdentity.addEventListener("click", openIdentityPicker);
    els.removeIdentity.addEventListener("click", removeTrackedIdentity);
    els.identityClose.addEventListener("click", closeIdentityPicker);
    els.identityOverlay.addEventListener("click", (event) => {
      if (event.target === els.identityOverlay) closeIdentityPicker();
    });
    els.identityGrid.addEventListener("click", (event) => {
      const chip = event.target.closest(".identity-face");
      if (!chip) return;
      addTrackedIdentity(Number(chip.dataset.t), Number(chip.dataset.face));
    });

    els.charUpload?.addEventListener("change", () => {
      const file = els.charUpload.files?.[0];
      els.charUpload.value = "";
      if (file) handleCharUpload(file);
    });
    els.charTargetUpload?.addEventListener("change", () => {
      const file = els.charTargetUpload.files?.[0];
      els.charTargetUpload.value = "";
      if (file) handleCharTargetUpload(file);
    });
    els.charTargetSelect?.addEventListener("change", () => {
      state.char.target = els.charTargetSelect.value || "default";
    });
    els.charRenderButton?.addEventListener("click", startCharacterRender);
    els.charCopyLink?.addEventListener("click", copyCharLink);

    els.helpButton.addEventListener("click", openHelp);
    els.helpClose.addEventListener("click", closeHelp);
    els.helpOverlay.addEventListener("click", (event) => {
      if (event.target === els.helpOverlay) closeHelp();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (!els.identityOverlay.hidden) {
        closeIdentityPicker();
        return;
      }
      if (!els.helpOverlay.hidden) closeHelp();
    });
  }

  async function init() {
    bindEvents();
    try {
      const response = await fetch(apiUrl("/api/config"), { cache: "no-store" });
      if (!response.ok) throw new Error(`Config failed (${response.status})`);
      state.config = await response.json();
      const lan = state.config.lan_url || `https://${location.host}`;
      const mdns = state.config.mdns_url || lan;
      const footerUrl = document.getElementById("footerUrl");
      if (footerUrl) footerUrl.textContent = `Secure · ${mdns.replace(/^https?:\/\//, "")}`;
      const helpLanUrl = document.getElementById("helpLanUrl");
      if (helpLanUrl) {
        helpLanUrl.textContent = mdns;
        helpLanUrl.title = `If .local does not open, use ${lan}`;
      }
      const helpSetupUrl = document.getElementById("helpSetupUrl");
      if (helpSetupUrl && state.config.setup_url) {
        helpSetupUrl.href = apiUrl(state.config.setup_url);
        helpSetupUrl.textContent = state.config.setup_url;
      }
      els.videoMeta.textContent = `${formatDuration(state.config.duration)} · 1280×720 · 24fps`;
      renderSources();
      renderHeroTargets();
      setMode("hero");
      buildFrameGrid();
      updateSelectionUI();
      renderPreviewLinks();
      syncControls();
      await pollStatus();
      await loadCharTargets();
      await pollCharStatus();
    } catch (error) {
      console.error(error);
      els.sourceCount.textContent = "config error";
      els.sourceGrid.innerHTML =
        '<p class="empty-selection">Could not load app config. Check the terminal and reload.</p>';
      toast(`App could not load: ${error.message}`, true);
    }
  }

  init();

  if (!API_BASE && "serviceWorker" in navigator && window.isSecureContext) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    });
  }
})();
