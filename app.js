(() => {
  "use strict";

  const API_URL = "https://minecraftjapan.miraheze.org/w/api.php";
  const MODRINTH_API_URL = "https://api.modrinth.com/v2";
  const SOURCE_ORIGIN = "https://minecraftjapan.miraheze.org";
  const PAGE_ID = "4444";
  const SOURCE_WIKI = "Minecraft Japan Wiki";
  const SOURCE_MODRINTH = "Modrinth";
  const FAVORITES_STORAGE_KEY = "mod-finder-favorites";
  const SERIES_PREFIX = "series:";

  const LOADER_ORDER = [
    "NeoForge",
    "Forge",
    "Fabric",
    "Quilt",
    "LiteLoader",
    "Rift",
    "ModLoader",
    "Legacy Fabric",
    "Babric",
    "Ornithe",
    "不要",
    "その他",
  ];
  const LOADER_COLORS = {
    NeoForge: "#8a65d6",
    Forge: "#668d91",
    Fabric: "#b58d61",
    Quilt: "#b063c4",
    LiteLoader: "#5e91cf",
    Rift: "#dd805f",
    ModLoader: "#7c8781",
    "Legacy Fabric": "#9b7955",
    Babric: "#c89058",
    Ornithe: "#7b9675",
    不要: "#72a954",
    その他: "#718178",
  };
  const LOADER_ICONS = {
    NeoForge: "assets/loaders/neoforge.png",
    Forge: "assets/loaders/forge.png",
    Fabric: "assets/loaders/fabric.png",
    Quilt: "assets/loaders/quilt.svg",
    LiteLoader: "assets/loaders/liteloader.png",
    Rift: "assets/loaders/rift.png",
    ModLoader: "assets/loaders/modloader.svg",
    "Legacy Fabric": "assets/loaders/legacy-fabric.png",
    Babric: "assets/loaders/babric.png",
    Ornithe: "assets/loaders/ornithe.png",
  };
  const MODRINTH_LOADER_KEYS = {
    NeoForge: "neoforge",
    Forge: "forge",
    Fabric: "fabric",
    Quilt: "quilt",
    LiteLoader: "liteloader",
    Rift: "rift",
    ModLoader: "modloader",
    "Legacy Fabric": "legacy-fabric",
    Babric: "babric",
    Ornithe: "ornithe",
  };
  const KNOWN_MODRINTH_PROJECTS = {
    ESSENTIAL: { id: "k2ZPuTBm", slug: "essential" },
    Mekanism: { id: "Ce6I4WUE", slug: "mekanism" },
    Cobblemon: { id: "MdwFAVRL", slug: "cobblemon" },
  };
  const VALID_VERSION_COLORS = ["lightgreen", "yellow", "orange", "orangered", "pink", "lightblue"];
  const NON_PREREQ_MODTAGS = new Set([
    "minecraft forge",
    "forge",
    "neoforge",
    "fabric",
    "quilt",
    "liteloader",
    "rift",
    "modloader",
    "legacy fabric",
    "babric",
    "ornithe",
    "不要",
    "前提なし",
    "前提無し",
    "リソースパック",
    "windows x86_64",
    "x11linux x86_64",
    "nvidia gpu",
    "nvidia rtx gpu",
  ]);

  const snapshot = window.__MOD_SNAPSHOT__ || { meta: {}, mods: [] };
  const modrinthSnapshot = window.__MODRINTH_SNAPSHOT__ || { meta: {}, mods: [] };
  const curseForgeSnapshot = window.__CURSEFORGE_FILES__ || { meta: {}, mods: {} };

  const snapshotWikiMods = Array.isArray(snapshot.mods) ? snapshot.mods : [];
  let wikiMods = snapshotWikiMods;
  const externalMods = Array.isArray(modrinthSnapshot.mods) ? modrinthSnapshot.mods : [];
  const curseForgeFiles = curseForgeSnapshot.mods && typeof curseForgeSnapshot.mods === "object"
    ? curseForgeSnapshot.mods
    : {};
  const curseForgeFileIndex = new Map();
  for (const record of Object.values(curseForgeFiles)) {
    for (const file of Array.isArray(record?.files) ? record.files : []) {
      const key = `${String(file.projectSlug || "").toLocaleLowerCase()}\u0000${file.loader}\u0000${file.version}`;
      if (file.projectSlug && !curseForgeFileIndex.has(key)) curseForgeFileIndex.set(key, file);
    }
  }

  let metadata = snapshot.meta || {};
  const externalMetadata = modrinthSnapshot.meta || {};
  let mods = mergeMods(wikiMods, externalMods);
  let activeVersionSeries = computeActiveVersionSeries();
  let syncInFlight = false;
  let toastTimer = 0;
  let inputTimer = 0;

  const favorites = loadFavorites();

  const state = {
    query: "",
    loaders: new Set(),
    loaderMode: "or",
    version: "",
    category: "",
    source: "",
    smpOnly: false,
    favoritesOnly: false,
    directDlOnly: false,
    sort: "source",
  };

  const elements = {
    searchInput: document.querySelector("#searchInput"),
    searchClearButton: document.querySelector("#searchClearButton"),
    loaderFilters: document.querySelector("#loaderFilters"),
    loaderModeButton: document.querySelector("#loaderModeButton"),
    favFilterButton: document.querySelector("#favFilterButton"),
    favFilterCount: document.querySelector("#favFilterCount"),
    smpFilterButton: document.querySelector("#smpFilterButton"),
    directDlFilterButton: document.querySelector("#directDlFilterButton"),
    versionSelect: document.querySelector("#versionSelect"),
    categorySelect: document.querySelector("#categorySelect"),
    sourceSelect: document.querySelector("#sourceSelect"),
    categoryToc: document.querySelector("#categoryToc"),
    tocToggle: document.querySelector("#tocToggle"),
    sortSelect: document.querySelector("#sortSelect"),
    resetButton: document.querySelector("#resetButton"),
    emptyResetButton: document.querySelector("#emptyResetButton"),
    exportFavButton: document.querySelector("#exportFavButton"),
    clearFavButton: document.querySelector("#clearFavButton"),
    shareButton: document.querySelector("#shareButton"),
    syncButton: document.querySelector("#syncButton"),
    syncLabel: document.querySelector("#syncLabel"),
    themeToggle: document.querySelector("#themeToggle"),
    themeIcon: document.querySelector("#themeIcon"),
    themeLabel: document.querySelector("#themeLabel"),
    totalStat: document.querySelector("#totalStat"),
    sourceStat: document.querySelector("#sourceStat"),
    loaderStat: document.querySelector("#loaderStat"),
    versionStat: document.querySelector("#versionStat"),
    favoriteStat: document.querySelector("#favoriteStat"),
    updatedStat: document.querySelector("#updatedStat"),
    platformStat: document.querySelector("#platformStat"),
    versionGuideBody: document.querySelector("#versionGuideBody"),
    revisionText: document.querySelector("#revisionText"),
    resultCount: document.querySelector("#resultCount"),
    activeFilters: document.querySelector("#activeFilters"),
    downloadHint: document.querySelector("#downloadHint"),
    modGrid: document.querySelector("#modGrid"),
    emptyState: document.querySelector("#emptyState"),
    resultsAnnouncement: document.querySelector("#resultsAnnouncement"),
    backToTopButton: document.querySelector("#backToTopButton"),
    toast: document.querySelector("#toast"),
  };

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function detectPlatform() {
    const userAgent = navigator.userAgent || "";
    const platform = (navigator.userAgentData && navigator.userAgentData.platform)
      || navigator.platform
      || userAgent;
    if (/iPhone|iPad|iPod/i.test(userAgent)) return "iOS";
    if (/Mac/i.test(platform)) return "macOS";
    if (/Win/i.test(platform)) return "Windows";
    if (/Linux/i.test(platform)) return "Linux";
    return "Webブラウザ";
  }

  function cleanText(value) {
    return String(value ?? "").replace(/\s+/g, " ").trim();
  }

  function normalizeSearch(value) {
    return cleanText(value).normalize("NFKC").toLocaleLowerCase("ja-JP");
  }

  function compactModName(value) {
    return normalizeSearch(value).replace(/[^\p{L}\p{N}]+/gu, "");
  }

  function modNameKeys(value) {
    const raw = cleanText(value);
    const values = [
      raw,
      raw.replace(/^\s*[\[(（【][A-Za-z0-9 ._+-]{2,16}[\])）】]\s*/u, ""),
      raw.replace(/\s*[\[(（【][^\])）】]{1,60}[\])）】]\s*$/u, ""),
    ];
    for (const candidate of [...values]) {
      values.push(candidate.replace(/\s+mod\s*$/i, ""));
    }
    return new Set(values.map(compactModName).filter((key) => key.length >= 3));
  }

  function favoriteKey(mod) {
    if (mod.dataSource === SOURCE_MODRINTH && mod.projectId) {
      return `mr:${String(mod.projectId).toLocaleLowerCase()}`;
    }
    if (mod.id && !String(mod.id).startsWith("live-")) {
      return `id:${mod.id}`;
    }
    return `wiki:${compactModName(mod.name)}`;
  }

  function loadFavorites() {
    try {
      const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
    } catch {
      return new Set();
    }
  }

  function saveFavorites() {
    try {
      localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify([...favorites]));
    } catch {
      // Restricted file:// contexts can block localStorage persistence.
    }
  }

  function isFavorited(mod) {
    return favorites.has(favoriteKey(mod));
  }

  function mergeMods(wikiRecords, modrinthRecords) {
    const seen = new Set();
    const mergedWiki = wikiRecords.map((mod, index) => {
      for (const key of modNameKeys(mod.name)) seen.add(key);
      return {
        ...mod,
        multiplayer: String(mod.multiplayer || "－").replace(/〇/g, "○"),
        dataSource: SOURCE_WIKI,
        sourceOrder: mod.sourceOrder || index + 1,
      };
    });

    const mergedExternal = [];
    for (const [index, mod] of modrinthRecords.entries()) {
      const keys = modNameKeys(mod.name);
      if ([...keys].some((key) => seen.has(key))) continue;
      for (const key of keys) seen.add(key);
      mergedExternal.push({
        ...mod,
        multiplayer: String(mod.multiplayer || "－").replace(/〇/g, "○"),
        dataSource: SOURCE_MODRINTH,
        sourceOrder: mod.sourceOrder || index + 1,
      });
    }
    return [...mergedWiki, ...mergedExternal];
  }

  function safeUrl(value) {
    try {
      const url = new URL(value, SOURCE_ORIGIN);
      return ["http:", "https:"].includes(url.protocol) ? url.href : "";
    } catch {
      return "";
    }
  }

  function formatDate(value, short = false) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    const options = short
      ? { month: "2-digit", day: "2-digit", timeZone: "Asia/Tokyo" }
      : { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Tokyo" };
    return new Intl.DateTimeFormat("ja-JP", options).format(date);
  }

  function formatDownloads(count) {
    const num = Number(count || 0);
    if (!Number.isFinite(num) || num <= 0) return "";
    if (num >= 100_000_000) return `${(num / 100_000_000).toFixed(1).replace(/\.0$/, "")}億DL`;
    if (num >= 10_000) return `${Math.round(num / 10_000).toLocaleString("ja-JP")}万DL`;
    return `${num.toLocaleString("ja-JP")}DL`;
  }

  function versionParts(value) {
    return String(value)
      .toLocaleLowerCase()
      .split(".")
      .map((part) => (part === "x" ? -1 : Number.parseInt(part, 10)))
      .map((part) => (Number.isFinite(part) ? part : -2));
  }

  function compareVersions(a, b) {
    const left = versionParts(a);
    const right = versionParts(b);
    const max = Math.max(left.length, right.length);
    for (let index = 0; index < max; index += 1) {
      const difference = (right[index] ?? -2) - (left[index] ?? -2);
      if (difference) return difference;
    }
    return String(a).localeCompare(String(b), "ja");
  }

  function majorSeriesOf(version) {
    const raw = String(version || "").trim();
    const modern = raw.match(/^(\d{2})\.(?:\d+|x)/i);
    if (modern) return `${modern[1]}.x`;
    const legacy = raw.match(/^(1\.\d+)(?:\.|$)/);
    if (legacy) return `${legacy[1]}.x`;
    return "";
  }

  function computeActiveVersionSeries() {
    if (Array.isArray(metadata.activeVersionSeries) && metadata.activeVersionSeries.length >= 3) {
      return metadata.activeVersionSeries;
    }
    const allVers = uniqueInSourceOrder(mods.flatMap((mod) => mod.versions || [])).sort(compareVersions);
    const series = [];
    for (const v of allVers) {
      const s = majorSeriesOf(v);
      if (s && !series.includes(s)) series.push(s);
      if (series.length >= 4) break;
    }
    return series.length >= 3 ? series : ["26.x", "1.21.x", "1.20.x", "1.19.x"];
  }

  function uniqueInSourceOrder(values) {
    const seen = new Set();
    return values.filter((value) => {
      if (!value || seen.has(value)) return false;
      seen.add(value);
      return true;
    });
  }

  function loaderColor(loader) {
    return LOADER_COLORS[loader] || "#718178";
  }

  function loaderIconHtml(loader, size = 15) {
    const src = LOADER_ICONS[loader];
    if (!src) {
      return '<span class="loader-dot" aria-hidden="true"></span>';
    }
    return `<img class="loader-icon" src="${escapeHtml(src)}" width="${size}" height="${size}" alt="" aria-hidden="true" decoding="async" />`;
  }

  function setTheme(theme, persist = false) {
    const resolved = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", resolved === "dark" ? "#141516" : "#f8f9fa");
    elements.themeIcon.textContent = resolved === "dark" ? "◐" : "☀";
    elements.themeLabel.textContent = resolved === "dark" ? "ダーク" : "ライト";
    elements.themeToggle.setAttribute("aria-pressed", String(resolved === "light"));
    elements.themeToggle.setAttribute("aria-label", resolved === "dark" ? "ライトモードに切り替える" : "ダークモードに切り替える");
    elements.themeToggle.title = resolved === "dark" ? "ライトモードに切り替える" : "ダークモードに切り替える";
    if (persist) {
      try { localStorage.setItem("mod-finder-theme", resolved); } catch { /* Storage can be unavailable in restricted file views. */ }
    }
  }

  function loadStateFromUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      state.query = params.get("q") || "";
      state.version = params.get("ver") || "";
      state.category = params.get("cat") || "";
      state.source = params.get("src") || "";
      state.loaderMode = params.get("lmode") === "and" ? "and" : "or";
      state.smpOnly = params.get("smp") === "1";
      state.favoritesOnly = params.get("fav") === "1";
      state.directDlOnly = params.get("dl") === "1";
      const validSorts = ["source", "downloads", "updated", "version", "name"];
      state.sort = validSorts.includes(params.get("sort")) ? params.get("sort") : "source";
      const loaders = (params.get("loader") || "").split(",").filter(Boolean);
      state.loaders = new Set(loaders);
    } catch {
      // A malformed local URL should not prevent the embedded snapshot from loading.
    }
  }

  function writeStateToUrl() {
    try {
      const url = new URL(window.location.href);
      const params = new URLSearchParams();
      if (state.query) params.set("q", state.query);
      if (state.loaders.size) params.set("loader", [...state.loaders].join(","));
      if (state.loaderMode === "and" && state.loaders.size > 1) params.set("lmode", "and");
      if (state.version) params.set("ver", state.version);
      if (state.category) params.set("cat", state.category);
      if (state.source) params.set("src", state.source);
      if (state.smpOnly) params.set("smp", "1");
      if (state.favoritesOnly) params.set("fav", "1");
      if (state.directDlOnly) params.set("dl", "1");
      if (state.sort !== "source") params.set("sort", state.sort);
      url.search = params.toString();
      window.history.replaceState(null, "", url);
    } catch {
      // file:// and restricted embedded browsers can reject history mutation.
    }
  }

  function allLoaders() {
    const values = new Set(mods.flatMap((mod) => mod.loaders || []));
    return [...values].sort((a, b) => {
      const aIndex = LOADER_ORDER.indexOf(a);
      const bIndex = LOADER_ORDER.indexOf(b);
      return (aIndex < 0 ? 99 : aIndex) - (bIndex < 0 ? 99 : bIndex) || a.localeCompare(b, "ja");
    });
  }

  function allVersions() {
    const values = uniqueInSourceOrder(mods.flatMap((mod) => mod.versions || []));
    return values.sort(compareVersions);
  }

  function allCategories() {
    return uniqueInSourceOrder(mods.map((mod) => mod.category));
  }

  function allSources() {
    const values = new Set(mods.map((mod) => mod.dataSource).filter(Boolean));
    return [SOURCE_WIKI, SOURCE_MODRINTH].filter((source) => values.has(source));
  }

  function parseQueryTokens(rawQuery) {
    const normalized = normalizeSearch(rawQuery);
    if (!normalized) return { include: [], exclude: [] };
    const include = [];
    const exclude = [];
    for (const token of normalized.split(/[\s\u3000]+/).filter(Boolean)) {
      if ((token.startsWith("-") || token.startsWith("ー")) && token.length > 1) {
        exclude.push(token.slice(1));
      } else {
        include.push(token);
      }
    }
    return { include, exclude };
  }

  function modMatchesVersionFilter(mod, versionFilter) {
    if (!versionFilter) return true;
    const modVers = mod.versions || [];
    if (versionFilter.startsWith(SERIES_PREFIX)) {
      const targetSeries = versionFilter.slice(SERIES_PREFIX.length);
      return modVers.some((v) => majorSeriesOf(v) === targetSeries) || majorSeriesOf(mod.version) === targetSeries;
    }
    return modVers.includes(versionFilter);
  }

  function buildCategoryToc(categories) {
    elements.categoryToc.innerHTML = categories
      .map(
        (category) => `
          <li>
            <button class="toc-link" type="button" data-category="${escapeHtml(category)}">
              <span>${escapeHtml(category)}</span>
              <small data-toc-count>—件</small>
            </button>
          </li>`,
      )
      .join("");

    for (const button of elements.categoryToc.querySelectorAll("[data-category]")) {
      button.addEventListener("click", () => {
        if (button.disabled) return;
        state.category = state.category === button.dataset.category ? "" : button.dataset.category;
        syncControlValues();
        render(true);
        window.requestAnimationFrame(() => {
          document.querySelector(".results-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      });
    }
    updateCategoryToc();
  }

  function updateCategoryToc() {
    const parsedQuery = parseQueryTokens(state.query);
    const categories = allCategories();
    const categoryCounts = Object.fromEntries(categories.map((category) => [category, 0]));

    for (const mod of mods) {
      if (!modMatchesFilters(mod, { ignoreCategory: true, parsedQuery })) continue;
      categoryCounts[mod.category] = (categoryCounts[mod.category] || 0) + 1;
    }

    for (const button of elements.categoryToc.querySelectorAll("[data-category]")) {
      const category = button.dataset.category;
      const count = categoryCounts[category] || 0;
      const isCurrent = category === state.category;
      const isUnavailable = count === 0 && !isCurrent;
      button.disabled = isUnavailable;
      button.setAttribute("aria-disabled", String(isUnavailable));
      button.title = count
        ? `現在の条件に該当するMOD：${count.toLocaleString("ja-JP")}件`
        : isCurrent
          ? "該当0件。クリックするとカテゴリ条件を解除します。"
          : "現在の条件に該当するMODはありません。";
      if (isCurrent) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
      const countElement = button.querySelector("[data-toc-count]");
      if (countElement) countElement.textContent = `${count.toLocaleString("ja-JP")}件`;

      const option = [...elements.categorySelect.options].find((item) => item.value === category);
      if (option) {
        option.disabled = isUnavailable;
        option.textContent = `${category}（${count.toLocaleString("ja-JP")}件）`;
      }
    }
  }

  function updateVersionGuideSeriesLabels() {
    if (!elements.versionGuideBody) return;
    for (const cell of elements.versionGuideBody.querySelectorAll("[data-series-slot]")) {
      const slot = Number.parseInt(cell.dataset.seriesSlot || "-1", 10);
      if (slot >= 0 && activeVersionSeries[slot]) {
        cell.textContent = activeVersionSeries[slot];
      }
    }
  }

  function updateFavoriteControls() {
    const validFavCount = mods.reduce((sum, mod) => sum + (isFavorited(mod) ? 1 : 0), 0);
    if (elements.favoriteStat) elements.favoriteStat.textContent = validFavCount.toLocaleString("ja-JP");
    if (elements.favFilterCount) elements.favFilterCount.textContent = validFavCount.toLocaleString("ja-JP");
    if (elements.exportFavButton) elements.exportFavButton.hidden = validFavCount === 0;
    if (elements.clearFavButton) elements.clearFavButton.hidden = validFavCount === 0;
  }

  function updateOverview() {
    activeVersionSeries = computeActiveVersionSeries();
    updateVersionGuideSeriesLabels();
    const loaders = allLoaders();
    const versions = allVersions();
    const sources = allSources();
    elements.totalStat.textContent = mods.length.toLocaleString("ja-JP");
    elements.sourceStat.textContent = sources.length.toLocaleString("ja-JP");
    elements.loaderStat.textContent = loaders.length.toLocaleString("ja-JP");
    elements.versionStat.textContent = versions.length.toLocaleString("ja-JP");
    elements.updatedStat.textContent = formatDate(externalMetadata.fetchedAt || metadata.revisionTimestamp || metadata.fetchedAt, true);
    elements.platformStat.dataset.current = detectPlatform();
    elements.platformStat.title = `現在の環境：${detectPlatform()} / macOSはApple Silicon・Intelの両方に対応`;
    updateFavoriteControls();

    const revision = metadata.revisionId ? `REV ${metadata.revisionId}` : "REVISION UNKNOWN";
    const updated = formatDate(externalMetadata.fetchedAt || metadata.revisionTimestamp || metadata.fetchedAt);
    elements.revisionText.textContent = `WIKI ${revision} / MODRINTH ${externalMods.length.toLocaleString("ja-JP")} ADDITIONS / UPDATED ${updated} / ${mods.length.toLocaleString("ja-JP")} RECORDS`;
  }

  function buildVersionSelectOptions(versions) {
    const versionCounts = Object.fromEntries(versions.map((v) => [v, 0]));
    const seriesCounts = {};
    const seriesList = [];
    const grouped = new Map();
    const others = [];

    for (const v of versions) {
      const s = majorSeriesOf(v);
      if (s) {
        if (!seriesList.includes(s)) seriesList.push(s);
        if (!grouped.has(s)) grouped.set(s, []);
        grouped.get(s).push(v);
      } else {
        others.push(v);
      }
    }

    for (const mod of mods) {
      const seenSeries = new Set();
      for (const v of mod.versions || []) {
        if (v in versionCounts) versionCounts[v] += 1;
        const s = majorSeriesOf(v);
        if (s && !seenSeries.has(s)) {
          seenSeries.add(s);
          seriesCounts[s] = (seriesCounts[s] || 0) + 1;
        }
      }
    }

    const validValues = new Set(["", ...versions, ...seriesList.map((s) => `${SERIES_PREFIX}${s}`)]);
    if (!validValues.has(state.version)) state.version = "";

    const htmlParts = ['<option value="">すべてのVersion</option>'];
    const topSeries = seriesList.slice(0, 6);
    if (topSeries.length) {
      htmlParts.push('<optgroup label="シリーズ一括指定">');
      for (const s of topSeries) {
        const val = `${SERIES_PREFIX}${s}`;
        const label = `${s} シリーズすべて（${(seriesCounts[s] || 0).toLocaleString("ja-JP")}件）`;
        htmlParts.push(`<option value="${escapeHtml(val)}">${escapeHtml(label)}</option>`);
      }
      htmlParts.push("</optgroup>");
    }

    for (const s of seriesList) {
      const items = grouped.get(s) || [];
      if (!items.length) continue;
      htmlParts.push(`<optgroup label="${escapeHtml(s)} 系">`);
      for (const v of items) {
        htmlParts.push(`<option value="${escapeHtml(v)}">${escapeHtml(v)}（${(versionCounts[v] || 0).toLocaleString("ja-JP")}件）</option>`);
      }
      htmlParts.push("</optgroup>");
    }

    if (others.length) {
      htmlParts.push('<optgroup label="その他">');
      for (const v of others) {
        htmlParts.push(`<option value="${escapeHtml(v)}">${escapeHtml(v)}（${(versionCounts[v] || 0).toLocaleString("ja-JP")}件）</option>`);
      }
      htmlParts.push("</optgroup>");
    }

    elements.versionSelect.innerHTML = htmlParts.join("");
  }

  function buildFilterControls() {
    const loaders = allLoaders();
    const loaderCounts = Object.fromEntries(loaders.map((loader) => [loader, 0]));
    for (const mod of mods) {
      for (const loader of mod.loaders || []) {
        loaderCounts[loader] = (loaderCounts[loader] || 0) + 1;
      }
    }

    state.loaders = new Set([...state.loaders].filter((loader) => loaders.includes(loader)));
    elements.loaderFilters.innerHTML = loaders
      .map(
        (loader) => `
          <button
            class="loader-chip"
            type="button"
            data-loader="${escapeHtml(loader)}"
            aria-pressed="${state.loaders.has(loader)}"
            style="--loader-color:${loaderColor(loader)}"
          >
            ${loaderIconHtml(loader, 15)}
            <span>${escapeHtml(loader)}</span>
            <small data-loader-count>${(loaderCounts[loader] || 0).toLocaleString("ja-JP")}</small>
          </button>`,
      )
      .join("");

    for (const button of elements.loaderFilters.querySelectorAll("[data-loader]")) {
      button.addEventListener("click", () => {
        const loader = button.dataset.loader;
        if (state.loaders.has(loader)) state.loaders.delete(loader);
        else state.loaders.add(loader);
        syncControlValues();
        render(true);
      });
    }

    const versions = allVersions();
    buildVersionSelectOptions(versions);

    const categories = allCategories();
    if (!categories.includes(state.category)) state.category = "";
    elements.categorySelect.innerHTML = [
      '<option value="">すべてのカテゴリ</option>',
      ...categories.map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`),
    ].join("");

    const sources = allSources();
    if (!sources.includes(state.source)) state.source = "";
    elements.sourceSelect.innerHTML = [
      '<option value="">すべての掲載元</option>',
      ...sources.map((source) => `<option value="${escapeHtml(source)}">${escapeHtml(source)}</option>`),
    ].join("");
    buildCategoryToc(categories);

    updateOverview();
    syncControlValues();
  }

  function syncControlValues() {
    elements.searchInput.value = state.query;
    if (elements.searchClearButton) elements.searchClearButton.hidden = !state.query;
    elements.versionSelect.value = state.version;
    elements.categorySelect.value = state.category;
    elements.sourceSelect.value = state.source;
    elements.sortSelect.value = state.sort;
    for (const button of elements.loaderFilters.querySelectorAll("[data-loader]")) {
      button.setAttribute("aria-pressed", String(state.loaders.has(button.dataset.loader)));
    }
    if (elements.loaderModeButton) {
      const isAnd = state.loaderMode === "and";
      elements.loaderModeButton.setAttribute("aria-pressed", String(isAnd));
      elements.loaderModeButton.textContent = isAnd ? "一致条件：すべて (AND)" : "一致条件：いずれか (OR)";
    }
    if (elements.favFilterButton) {
      elements.favFilterButton.setAttribute("aria-pressed", String(state.favoritesOnly));
    }
    if (elements.smpFilterButton) {
      elements.smpFilterButton.setAttribute("aria-pressed", String(state.smpOnly));
    }
    if (elements.directDlFilterButton) {
      const exactReady = hasExactDownloadFilters();
      elements.directDlFilterButton.disabled = !exactReady && !state.directDlOnly;
      elements.directDlFilterButton.setAttribute("aria-pressed", String(state.directDlOnly));
    }
    for (const button of elements.categoryToc.querySelectorAll("[data-category]")) {
      if (button.dataset.category === state.category) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    }
    elements.resetButton.disabled = !hasFilters();
  }

  function hasFilters() {
    return Boolean(
      state.query
        || state.loaders.size
        || state.version
        || state.category
        || state.source
        || state.smpOnly
        || state.favoritesOnly
        || state.directDlOnly
        || state.sort !== "source",
    );
  }

  function modSearchHaystack(mod) {
    if (!mod._haystack) {
      const base = normalizeSearch([
        mod.name,
        mod.description,
        mod.descriptionOriginal,
        mod.author,
        mod.category,
        mod.subcategory,
        mod.version,
        mod.dataSource,
        ...(mod.loaders || []),
        ...(mod.prerequisites || []),
        ...(mod.versions || []).slice(0, 12),
      ].join(" "));
      const synonyms = [];
      if (/フレームレート|fps|パフォーマンス|最適化|optimization|culling|メモリ使用量|負荷軽減/.test(base)) {
        synonyms.push("軽量化 高速化 重い");
      }
      if (/minimap|world\s*map|ワールドマップ/.test(base)) {
        synonyms.push("ミニマップ 地図");
      }
      if (/shader|iris|oculus|optifine/.test(base)) {
        synonyms.push("シェーダー 影mod 影");
      }
      if (/backpack|storage|chest|inventory|倉庫|チェスト/.test(base)) {
        synonyms.push("バックパック 収納 保管 倉庫");
      }
      mod._haystack = synonyms.length ? `${base} ${synonyms.join(" ")}` : base;
    }
    return mod._haystack;
  }

  function modMatchesFilters(mod, { ignoreCategory = false, parsedQuery = parseQueryTokens(state.query) } = {}) {
    if (state.favoritesOnly && !isFavorited(mod)) return false;
    if (state.smpOnly && !String(mod.multiplayer || "").includes("○")) return false;
    if (state.loaders.size) {
      const modLoaders = mod.loaders || [];
      const matchesLoader = state.loaderMode === "and"
        ? [...state.loaders].every((loader) => modLoaders.includes(loader))
        : [...state.loaders].some((loader) => modLoaders.includes(loader));
      if (!matchesLoader) return false;
    }
    if (state.version && !modMatchesVersionFilter(mod, state.version)) return false;
    if (!ignoreCategory && state.category && mod.category !== state.category) return false;
    if (state.source && mod.dataSource !== state.source) return false;
    if (state.directDlOnly && hasExactDownloadFilters() && !exactDownloadProvider(mod)) return false;

    if (!parsedQuery.include.length && !parsedQuery.exclude.length) return true;
    const haystack = modSearchHaystack(mod);
    for (const term of parsedQuery.exclude) {
      if (haystack.includes(term)) return false;
    }
    for (const term of parsedQuery.include) {
      if (!haystack.includes(term)) return false;
    }
    return true;
  }

  function filteredMods() {
    const parsedQuery = parseQueryTokens(state.query);
    const result = mods.filter((mod) => modMatchesFilters(mod, { parsedQuery }));

    if (state.sort === "name") {
      result.sort((a, b) => a.name.localeCompare(b.name, "ja", { sensitivity: "base" }));
    } else if (state.sort === "downloads") {
      result.sort((a, b) => {
        const diff = Number(b.downloads || 0) - Number(a.downloads || 0);
        if (diff) return diff;
        return a.name.localeCompare(b.name, "ja", { sensitivity: "base" });
      });
    } else if (state.sort === "updated") {
      result.sort((a, b) => {
        const left = a.sourceUpdated ? new Date(a.sourceUpdated).getTime() : 0;
        const right = b.sourceUpdated ? new Date(b.sourceUpdated).getTime() : 0;
        if (right !== left) return right - left;
        return compareVersions(a.versions?.[0] || a.version, b.versions?.[0] || b.version);
      });
    } else if (state.sort === "version") {
      result.sort((a, b) => compareVersions(a.versions?.[0] || a.version, b.versions?.[0] || b.version));
    } else {
      const categoryOrder = new Map(allCategories().map((category, index) => [category, index]));
      result.sort((a, b) => {
        const categoryDifference = (categoryOrder.get(a.category) ?? 99) - (categoryOrder.get(b.category) ?? 99);
        if (categoryDifference) return categoryDifference;
        const sourceDifference = (a.dataSource === SOURCE_MODRINTH ? 1 : 0) - (b.dataSource === SOURCE_MODRINTH ? 1 : 0);
        if (sourceDifference) return sourceDifference;
        return (a.sourceOrder || 0) - (b.sourceOrder || 0);
      });
    }
    return result;
  }

  function choosePrimaryLink(mod) {
    const links = (mod.links || [])
      .map((link) => ({ ...link, url: safeUrl(link.url) }))
      .filter((link) => link.url && !/action=edit/.test(link.url));
    const external = links.find((link) => {
      try {
        return new URL(link.url).hostname !== "minecraftjapan.miraheze.org";
      } catch {
        return false;
      }
    });
    return external || links[0] || null;
  }

  function modrinthIdentifier(mod) {
    if (mod.projectId) return String(mod.projectId);
    const knownProject = KNOWN_MODRINTH_PROJECTS[mod.name];
    if (knownProject) return knownProject.id;
    for (const link of mod.links || []) {
      try {
        const url = new URL(link.url, SOURCE_ORIGIN);
        if (!/(?:^|\.)modrinth\.com$/i.test(url.hostname)) continue;
        const match = decodeURIComponent(url.pathname).match(/^\/mod\/([^/]+)/i);
        if (match) return match[1];
      } catch {
        // Ignore malformed source links.
      }
    }
    return "";
  }

  function modrinthProjectUrl(mod) {
    for (const link of mod.links || []) {
      try {
        const url = new URL(link.url, SOURCE_ORIGIN);
        if (/(?:^|\.)modrinth\.com$/i.test(url.hostname) && /^\/mod\//i.test(url.pathname)) {
          const projectPath = url.pathname.replace(/\/versions\/?$/i, "").replace(/\/$/, "");
          return `${url.origin}${projectPath}`;
        }
      } catch {
        // Ignore malformed source links.
      }
    }
    const knownProject = KNOWN_MODRINTH_PROJECTS[mod.name];
    if (knownProject) return `https://modrinth.com/mod/${knownProject.slug}`;
    const identifier = modrinthIdentifier(mod);
    return identifier ? `https://modrinth.com/mod/${encodeURIComponent(identifier)}` : "";
  }

  function modrinthVersionsUrl(mod) {
    const projectUrl = modrinthProjectUrl(mod);
    return projectUrl ? `${projectUrl}/versions` : "";
  }

  function curseForgeProjectSlugs(mod) {
    const slugs = [];
    for (const link of mod.links || []) {
      try {
        const url = new URL(link.url, SOURCE_ORIGIN);
        if (!["www.curseforge.com", "legacy.curseforge.com"].includes(url.hostname.toLocaleLowerCase())) continue;
        const match = url.pathname.match(/^\/minecraft\/mc-mods\/([^/]+)/i);
        if (match && !slugs.includes(match[1].toLocaleLowerCase())) slugs.push(match[1].toLocaleLowerCase());
      } catch {
        // Ignore malformed source links.
      }
    }
    return slugs;
  }

  function curseForgeProjectUrl(mod) {
    const slug = curseForgeProjectSlugs(mod)[0];
    return slug ? `https://www.curseforge.com/minecraft/mc-mods/${slug}` : "";
  }

  function githubReleaseRepository(mod) {
    for (const link of mod.links || []) {
      try {
        const url = new URL(link.url, SOURCE_ORIGIN);
        if (url.hostname.toLocaleLowerCase() !== "github.com") continue;
        const match = url.pathname.match(/^\/([^/]+)\/([^/]+)\/releases(?:\/|$)/i);
        if (match) return `${match[1]}/${match[2].replace(/\.git$/i, "")}`;
      } catch {
        // Ignore malformed source links.
      }
    }
    return "";
  }

  function galleryUrl(mod) {
    const modrinthUrl = modrinthProjectUrl(mod);
    if (modrinthUrl) return `${modrinthUrl}/gallery`;
    const curseForgeUrl = curseForgeProjectUrl(mod);
    if (curseForgeUrl) return `${curseForgeUrl}/gallery`;
    const query = encodeURIComponent(`Minecraft MOD ${mod.name}`);
    return `https://www.google.com/search?tbm=isch&q=${query}`;
  }

  function selectedLoader() {
    return state.loaders.size === 1 ? [...state.loaders][0] : "";
  }

  function isSeriesVersionSelected() {
    return Boolean(state.version && state.version.startsWith(SERIES_PREFIX));
  }

  function hasExactDownloadFilters() {
    const loader = selectedLoader();
    return Boolean(
      loader
        && !["不要", "その他"].includes(loader)
        && state.version
        && !isSeriesVersionSelected()
        && state.version !== "記載なし",
    );
  }

  function curseForgeExactFile(mod) {
    if (!hasExactDownloadFilters()) return null;
    const record = curseForgeFiles[String(mod.id)];
    const loader = selectedLoader();
    const byId = Array.isArray(record?.files)
      ? record.files.find((file) => file.loader === loader && file.version === state.version)
      : null;
    if (byId) return byId;
    for (const slug of curseForgeProjectSlugs(mod)) {
      const key = `${slug}\u0000${loader}\u0000${state.version}`;
      const indexed = curseForgeFileIndex.get(key);
      if (indexed) return indexed;
    }
    return null;
  }

  function exactDownloadProvider(mod) {
    if (!hasExactDownloadFilters()) return "";
    if (modrinthIdentifier(mod) && MODRINTH_LOADER_KEYS[selectedLoader()]) return "modrinth";
    if (curseForgeExactFile(mod)) return "curseforge";
    return "";
  }

  function distributionUrlFor(mod, primaryLink = choosePrimaryLink(mod)) {
    return primaryLink?.url
      || modrinthProjectUrl(mod)
      || curseForgeProjectUrl(mod)
      || (githubReleaseRepository(mod) ? `https://github.com/${githubReleaseRepository(mod)}/releases` : "")
      || `${SOURCE_ORIGIN}/wiki/MOD一覧`;
  }

  function downloadActionHtml(mod, primaryLink) {
    const provider = exactDownloadProvider(mod);
    const exactFile = provider === "curseforge" ? curseForgeExactFile(mod) : null;
    const distributionUrl = distributionUrlFor(mod, primaryLink);
    const exactFilters = hasExactDownloadFilters();
    const directTitle = !exactFilters
      ? isSeriesVersionSelected()
        ? "シリーズ一括選択中です。直接DLには個別のVersion（例：26.4.1、1.21.1）を選んでください"
        : "Loaderを1つと個別のVersionを選ぶと利用できます"
      : provider
        ? `選択中の${selectedLoader()}・${state.version}に完全一致するファイルをダウンロード`
        : "一致する公式ファイルを確認できません。配布ページから選んでください";
    const providerClass = provider ? ` provider-${provider}` : " provider-unavailable";
    const fileAttributes = exactFile
      ? ` data-file-id="${escapeHtml(exactFile.fileId)}" data-exact-loader="${escapeHtml(exactFile.loader)}" data-exact-version="${escapeHtml(exactFile.version)}"`
      : "";
    return [
      `<button class="download-action direct-download${providerClass}" type="button" data-download-mod="${escapeHtml(mod.id)}" data-download-provider="${provider}" title="${escapeHtml(directTitle)}"${fileAttributes}${provider ? "" : " disabled"}>↓ 直接DL</button>`,
      `<a class="download-action distribution-link" href="${escapeHtml(distributionUrl)}" target="_blank" rel="noopener noreferrer">配布ページ ↗</a>`,
    ].join("");
  }

  function triggerDownload(url, filename = "") {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    if (filename) anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  }

  async function downloadMod(mod, button) {
    const provider = exactDownloadProvider(mod);
    const identifier = modrinthIdentifier(mod);
    if (!provider || button.disabled) return;
    const originalLabel = button.textContent;
    button.disabled = true;
    button.textContent = "取得中…";

    try {
      if (provider === "curseforge") {
        const exactFile = curseForgeExactFile(mod);
        if (!exactFile?.projectSlug || !exactFile?.fileId) throw new Error("No exact CurseForge file");
        const resolvedUrl = exactFile.downloadUrl
          || `https://www.curseforge.com/minecraft/mc-mods/${exactFile.projectSlug}/download/${exactFile.fileId}`;
        const fileUrl = new URL(resolvedUrl);
        const expectedPath = `/minecraft/mc-mods/${exactFile.projectSlug}/download/${exactFile.fileId}`;
        if (fileUrl.protocol !== "https:" || fileUrl.hostname !== "www.curseforge.com" || fileUrl.pathname !== expectedPath) {
          throw new Error("Unexpected CurseForge download URL");
        }
        triggerDownload(fileUrl.href, exactFile.filename || "");
        showToast(`${mod.name}（${exactFile.loader}・${exactFile.version}）のダウンロードを開始しました。`);
        return;
      }

      const loader = selectedLoader();
      const loaderKey = MODRINTH_LOADER_KEYS[loader];
      if (!loaderKey || !state.version) throw new Error("Exact filters are required");
      const params = new URLSearchParams({ include_changelog: "false" });
      params.set("loaders", JSON.stringify([loaderKey]));
      params.set("game_versions", JSON.stringify([state.version]));
      const response = await fetch(`${MODRINTH_API_URL}/project/${encodeURIComponent(identifier)}/version?${params}`);
      if (!response.ok) throw new Error(`Modrinth API returned ${response.status}`);
      const payload = await response.json();
      const versions = Array.isArray(payload)
        ? payload.filter((item) => (item.loaders || []).includes(loaderKey) && (item.game_versions || []).includes(state.version))
        : [];
      if (!versions.length) throw new Error("No exact Loader/Version match");

      const candidates = [...versions].sort((left, right) => {
        return new Date(right.date_published || 0).getTime() - new Date(left.date_published || 0).getTime();
      });
      const version = candidates.find((item) => item.status === "listed" && item.version_type === "release")
        || candidates.find((item) => item.status === "listed")
        || candidates[0];
      const files = Array.isArray(version.files) ? version.files : [];
      const file = files.find((item) => item.primary)
        || files.find((item) => /\.(?:jar|zip|mrpack)$/i.test(item.filename || ""))
        || files[0];
      if (!file?.url) throw new Error("No downloadable file");

      const fileUrl = new URL(file.url);
      if (fileUrl.protocol !== "https:" || fileUrl.hostname !== "cdn.modrinth.com") {
        throw new Error("Unexpected download host");
      }
      triggerDownload(fileUrl.href, file.filename || "");
      showToast(`${mod.name} のダウンロードを開始しました。`);
    } catch (error) {
      console.info("Direct download unavailable; opening the distribution page.", error);
      const fallback = provider === "modrinth" ? modrinthVersionsUrl(mod) : curseForgeProjectUrl(mod);
      if (fallback) triggerDownload(fallback);
      showToast("一致するファイルを直接取得できないため、配布ページを開きます。");
    } finally {
      button.disabled = false;
      button.textContent = originalLabel;
    }
  }

  function versionClass(mod) {
    const color = String(mod.versionColor || "").toLocaleLowerCase();
    if (VALID_VERSION_COLORS.includes(color)) {
      return `version-${color}`;
    }
    const series = majorSeriesOf(mod.version);
    if (!series) return "version-legacy";
    if (series === activeVersionSeries[0]) return "version-yellow";
    if (series === activeVersionSeries[1]) return "version-orangered";
    if (series === activeVersionSeries[2]) return "version-pink";
    if (series === activeVersionSeries[3]) return "version-lightblue";
    return "version-legacy";
  }

  function cardHtml(mod) {
    const favorited = isFavorited(mod);
    const favButton = `<button class="fav-toggle" type="button" data-fav-mod="${escapeHtml(mod.id)}" aria-pressed="${favorited}" aria-label="${escapeHtml(mod.name)}をお気に入り${favorited ? "から解除" : "に保存"}" title="お気に入り${favorited ? "解除" : "保存"}">${favorited ? "★" : "☆"}</button>`;

    const sourceName = mod.dataSource === SOURCE_MODRINTH ? "Modrinth" : "Wiki";
    const sourceClass = mod.dataSource === SOURCE_MODRINTH ? "source-modrinth" : "source-wiki";
    const sourceBadge = `<span class="source-badge ${sourceClass}" title="掲載元：${escapeHtml(mod.dataSource)}">${sourceName}</span>`;
    const loaderBadges = (mod.loaders || [])
      .map(
        (loader) => `<span class="loader-badge" style="--loader-color:${loaderColor(loader)}"${
          mod.loaderSource === "explicit" || mod.loaderSource === "modrinth" ? "" : ' title="Wikiの記載方針に基づく分類"'
        }>${loaderIconHtml(loader, 12)}${escapeHtml(loader)}</span>`,
      )
      .join("");
    const dlLabel = formatDownloads(mod.downloads);
    const dlBadge = dlLabel
      ? `<span class="dl-badge" title="累計ダウンロード数：${Number(mod.downloads).toLocaleString("ja-JP")}">${escapeHtml(dlLabel)}</span>`
      : "";

    const prereqs = Array.isArray(mod.prerequisites) ? mod.prerequisites : [];
    const prereqHtml = prereqs.length
      ? `<div class="prereq-list"><span>前提:</span>${prereqs
        .map(
          (req) => `<button class="prereq-chip" type="button" data-prereq="${escapeHtml(req)}" title="クリックして前提MOD「${escapeHtml(req)}」を検索">${escapeHtml(req)}</button>`,
        )
        .join("")}</div>`
      : "";

    const primaryLink = choosePrimaryLink(mod);
    const projectGallery = galleryUrl(mod);
    const galleryHtml = `<div class="mod-media-links"><a class="gallery-link" href="${escapeHtml(projectGallery)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(mod.name)}の写真ギャラリーを新規タブで開く" title="公式ギャラリーがない場合は画像検索を開きます">▧ 写真ギャラリー</a></div>`;
    const downloadAction = downloadActionHtml(mod, primaryLink);
    const nameHtml = primaryLink
      ? `<a class="mod-name-link" href="${escapeHtml(primaryLink.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(mod.name)}</a>`
      : `<span class="mod-name-text">${escapeHtml(mod.name)}</span>`;
    const authorHtml = String(mod.author || "不明")
      .split(/\s*\/\s*/)
      .map(escapeHtml)
      .join("<br>");

    const descTitle = mod.descriptionOriginal && mod.descriptionOriginal !== mod.description
      ? ` title="原文: ${escapeHtml(mod.descriptionOriginal)}"`
      : "";
    const extraVersionCount = Array.isArray(mod.versions) && mod.versions.length > 1
      ? `<span class="version-subcount" title="対応Version履歴：${escapeHtml(mod.versions.slice(0, 18).join(", "))}${mod.versions.length > 18 ? " ほか" : ""}">他${mod.versions.length - 1}版</span>`
      : "";

    const rowClasses = [
      "mod-row",
      mod.loaderSource === "inherited" ? "is-related" : "",
      favorited ? "is-favorited" : "",
    ].filter(Boolean).join(" ");

    return `
      <tr class="${rowClasses}">
        <td class="mod-name-cell">
          <div class="mod-title-line">${nameHtml}${favButton}</div>
          <div class="loader-badges">${sourceBadge}${loaderBadges}${dlBadge}</div>
          ${prereqHtml}
          ${galleryHtml}
          <div class="mod-actions">${downloadAction}</div>
        </td>
        <td class="description-cell"${descTitle}>${escapeHtml(mod.description || "説明は掲載されていません。")}</td>
        <td class="author-cell">${authorHtml}</td>
        <td class="smp-cell">${escapeHtml(mod.multiplayer || "－")}</td>
        <td class="version-cell ${versionClass(mod)}">${escapeHtml(mod.version || "記載なし")}${extraVersionCount}</td>
      </tr>`;
  }

  function tableHtml(visible) {
    const rows = [];
    let previousCategory = "";
    let previousSubcategory = "";
    const showGroups = state.sort === "source";

    for (const mod of visible) {
      if (showGroups && mod.category !== previousCategory) {
        rows.push(`<tr class="category-row"><th colspan="5">${escapeHtml(mod.category)}</th></tr>`);
        previousCategory = mod.category;
        previousSubcategory = "";
      }
      if (
        showGroups &&
        mod.subcategory &&
        mod.subcategory !== "その他" &&
        mod.subcategory !== previousSubcategory
      ) {
        rows.push(`<tr class="subcategory-row"><th colspan="5">■ ${escapeHtml(mod.subcategory)}</th></tr>`);
        previousSubcategory = mod.subcategory;
      }
      rows.push(cardHtml(mod));
    }

    return `
      <table class="mod-table">
        <colgroup><col><col><col><col><col></colgroup>
        <thead>
          <tr>
            <th scope="col">MOD名 / Loader</th>
            <th scope="col">説明</th>
            <th scope="col">作者</th>
            <th scope="col">SMP</th>
            <th scope="col">Version</th>
          </tr>
        </thead>
        <tbody>${rows.join("")}</tbody>
      </table>`;
  }

  function formatVersionFilterLabel(ver) {
    if (ver.startsWith(SERIES_PREFIX)) {
      return `Version：${ver.slice(SERIES_PREFIX.length)} シリーズすべて`;
    }
    return `Version：${ver}`;
  }

  function renderActiveFilters() {
    const filters = [];
    if (state.favoritesOnly) filters.push({ type: "favorites", value: "", label: "★ お気に入りのみ" });
    if (state.smpOnly) filters.push({ type: "smp", value: "", label: "○ マルチ(SMP)対応のみ" });
    if (state.directDlOnly) filters.push({ type: "directDl", value: "", label: "↓ 直接DL可能のみ" });
    if (state.query) filters.push({ type: "query", value: "", label: `検索：${state.query}` });
    for (const loader of state.loaders) {
      const modeSuffix = state.loaders.size > 1 && state.loaderMode === "and" ? " [AND]" : "";
      filters.push({ type: "loader", value: loader, label: `Loader：${loader}${modeSuffix}` });
    }
    if (state.version) filters.push({ type: "version", value: "", label: formatVersionFilterLabel(state.version) });
    if (state.category) filters.push({ type: "category", value: "", label: state.category });
    if (state.source) filters.push({ type: "source", value: "", label: `掲載元：${state.source}` });

    elements.activeFilters.innerHTML = filters
      .map(
        (filter) => `<button class="active-filter" type="button" data-filter-type="${filter.type}" data-filter-value="${escapeHtml(filter.value)}">${escapeHtml(filter.label)}</button>`,
      )
      .join("");

    for (const button of elements.activeFilters.querySelectorAll("[data-filter-type]")) {
      button.addEventListener("click", () => {
        const type = button.dataset.filterType;
        if (type === "favorites") state.favoritesOnly = false;
        if (type === "smp") state.smpOnly = false;
        if (type === "directDl") state.directDlOnly = false;
        if (type === "query") state.query = "";
        if (type === "loader") state.loaders.delete(button.dataset.filterValue);
        if (type === "version") state.version = "";
        if (type === "category") state.category = "";
        if (type === "source") state.source = "";
        syncControlValues();
        render(true);
      });
    }
  }

  function updateDownloadHintText() {
    if (!elements.downloadHint) return;
    if (isSeriesVersionSelected()) {
      const series = state.version.slice(SERIES_PREFIX.length);
      elements.downloadHint.textContent = `現在「${series} シリーズ一括」で絞り込み中です。「直接DL」を使う場合は個別のVersion（例：26.4.1、1.21.1）を1つ選択してください。`;
    } else if (hasExactDownloadFilters()) {
      elements.downloadHint.textContent = `選択中の「${selectedLoader()} × ${state.version}」に完全一致する公式ファイルが確認できたMODで「↓ 直接DL」が有効になっています。`;
    } else {
      elements.downloadHint.textContent = "「直接DL」はLoaderを1つと個別のVersionを選ぶと有効になります。選択した組み合わせと完全一致するファイルだけを取得し、確認できない場合は無効のままです。";
    }
  }

  function render(announce = false) {
    if (state.directDlOnly && !hasExactDownloadFilters()) {
      state.directDlOnly = false;
    }
    syncControlValues();
    const result = filteredMods();

    elements.resultCount.textContent = result.length.toLocaleString("ja-JP");
    elements.modGrid.innerHTML = result.length ? tableHtml(result) : "";
    elements.emptyState.hidden = result.length !== 0;
    elements.modGrid.hidden = result.length === 0;
    elements.downloadHint.hidden = result.length === 0;
    updateDownloadHintText();
    updateFavoriteControls();
    updateCategoryToc();
    renderActiveFilters();
    writeStateToUrl();

    if (announce) {
      elements.resultsAnnouncement.textContent = `${result.length.toLocaleString("ja-JP")}件のMODが見つかりました。`;
    }
  }

  function resetFilters() {
    window.clearTimeout(inputTimer);
    state.query = "";
    state.loaders.clear();
    state.loaderMode = "or";
    state.version = "";
    state.category = "";
    state.source = "";
    state.smpOnly = false;
    state.favoritesOnly = false;
    state.directDlOnly = false;
    state.sort = "source";
    syncControlValues();
    render(true);
  }

  function toggleFavorite(mod) {
    const key = favoriteKey(mod);
    if (favorites.has(key)) {
      favorites.delete(key);
      saveFavorites();
      showToast(`「${mod.name}」をお気に入りから解除しました。`);
    } else {
      favorites.add(key);
      saveFavorites();
      showToast(`「${mod.name}」をお気に入りに保存しました。`);
    }
    render(false);
  }

  async function copyTextToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.append(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      textarea.remove();
      return copied;
    }
  }

  async function exportFavorites() {
    const favMods = mods.filter((mod) => isFavorited(mod));
    if (!favMods.length) {
      showToast("保存されているお気に入りMODがありません。");
      return;
    }
    const lines = [
      `# お気に入りMOD一覧（${favMods.length}件）`,
      ...favMods.map((mod) => {
        const loaders = (mod.loaders || []).join("/");
        const url = distributionUrlFor(mod);
        return `- [${mod.name}](${url}) [${loaders} | ${mod.version || "記載なし"}] — ${mod.description || ""}`;
      }),
    ];
    const copied = await copyTextToClipboard(lines.join("\n"));
    showToast(
      copied
        ? `お気に入りMOD ${favMods.length}件をMarkdown一覧としてコピーしました。`
        : "クリップボードへのコピーに失敗しました。",
    );
  }

  function clearAllFavorites() {
    if (!favorites.size) return;
    favorites.clear();
    saveFavorites();
    if (state.favoritesOnly) state.favoritesOnly = false;
    render(true);
    showToast("お気に入りをすべて解除しました。");
  }

  function showToast(message) {
    window.clearTimeout(toastTimer);
    elements.toast.textContent = message;
    elements.toast.classList.add("is-visible");
    toastTimer = window.setTimeout(() => elements.toast.classList.remove("is-visible"), 2600);
  }

  function setSyncState(status, label) {
    elements.syncButton.classList.toggle("is-loading", status === "loading");
    elements.syncButton.classList.toggle("is-live", status === "live");
    elements.syncLabel.textContent = label;
  }

  function nodeText(node, preserveLines = false, skipModtag = false) {
    const clone = node.cloneNode(true);
    const selector = skipModtag ? "style, script, link, .noprint, .modtag" : "style, script, link, .noprint";
    clone.querySelectorAll(selector).forEach((item) => item.remove());
    if (preserveLines) clone.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    const value = clone.textContent || "";
    if (!preserveLines) return cleanText(value);
    return value
      .split("\n")
      .map(cleanText)
      .filter(Boolean)
      .join("\n");
  }

  function extractLoaders(value) {
    const sanitized = String(value || "").replace(
      /Forgified\s+Fabric\s+API|Quilted\s+Fabric\s+API|Fabric's\s+Biome\s+Api\s+Reforged|Kotlin\s+for\s+Forge/gi,
      " ",
    );
    const loaders = [];
    if (/NeoForge/i.test(sanitized)) loaders.push("NeoForge");
    if (/(?:Minecraft\s*)?Forge/i.test(sanitized.replace(/NeoForge/gi, ""))) loaders.push("Forge");
    if (/Legacy\s*Fabric/i.test(sanitized)) loaders.push("Legacy Fabric");
    if (/Fabric/i.test(sanitized.replace(/Legacy\s*Fabric/gi, ""))) loaders.push("Fabric");
    if (/Quilt/i.test(sanitized)) loaders.push("Quilt");
    if (/LiteLoader/i.test(sanitized)) loaders.push("LiteLoader");
    if (/Rift/i.test(sanitized)) loaders.push("Rift");
    if (/ModLoader/i.test(sanitized.replace(/ForgeModLoader/gi, ""))) loaders.push("ModLoader");
    if (/Babric/i.test(sanitized)) loaders.push("Babric");
    if (/Ornithe/i.test(sanitized)) loaders.push("Ornithe");
    if (/不要|前提なし|前提無し/.test(sanitized)) loaders.push("不要");
    return [...new Set(loaders)].sort((a, b) => LOADER_ORDER.indexOf(a) - LOADER_ORDER.indexOf(b));
  }

  function extractModtagsFromDom(cell) {
    const loaders = [];
    const prerequisites = [];
    const versions = [];
    for (const tag of cell.querySelectorAll(".modtag")) {
      const nameEl = tag.querySelector(".modtag-n, .modtag-s");
      const verEl = tag.querySelector(".modtag-v, .modtag-sv");
      const tagName = cleanText(nameEl ? nameEl.textContent : tag.textContent);
      const tagVer = cleanText(verEl ? verEl.textContent : "");
      if (tagVer) {
        versions.push(...extractVersions(tagVer));
      }
      if (!tagName) continue;
      const low = tagName.toLocaleLowerCase();
      if (low === "minecraft forge" || low === "forge") loaders.push("Forge");
      else if (low === "neoforge") loaders.push("NeoForge");
      else if (low === "fabric" || low === "fabric api") {
        loaders.push("Fabric");
        if (low === "fabric api" && !prerequisites.includes("Fabric API")) prerequisites.push("Fabric API");
      } else if (low === "quilt") loaders.push("Quilt");
      else if (low === "liteloader") loaders.push("LiteLoader");
      else if (low === "rift") loaders.push("Rift");
      else if (low === "modloader") loaders.push("ModLoader");
      else if (low === "legacy fabric") loaders.push("Legacy Fabric");
      else if (low === "babric") loaders.push("Babric");
      else if (low === "ornithe") loaders.push("Ornithe");
      else if (low === "不要" || low === "前提なし" || low === "前提無し") loaders.push("不要");

      if (!NON_PREREQ_MODTAGS.has(low) && !prerequisites.includes(tagName)) {
        prerequisites.push(tagName);
      }
    }
    return { loaders, prerequisites, versions };
  }

  function extractVersions(value) {
    return [...new Set([...String(value).matchAll(/\b(?:\d{2}|1)\.\d+(?:\.(?:\d+|x))?\b/gi)].map((match) => match[0]))];
  }

  function extractVersionColor(cell) {
    const color = String(cell?.style?.backgroundColor || "").toLocaleLowerCase();
    return VALID_VERSION_COLORS.includes(color) ? color : "";
  }

  function linksFromCell(cell) {
    const clone = cell.cloneNode(true);
    clone.querySelectorAll(".modtag").forEach((item) => item.remove());
    const seen = new Set();
    const links = [];
    for (const anchor of clone.querySelectorAll("a")) {
      const raw = anchor.getAttribute("href") || "";
      const url = safeUrl(raw);
      if (!url || seen.has(url) || /action=edit/.test(url)) continue;
      const label = cleanText(anchor.textContent) || "配布ページ";
      if (label === "配布ページ" && /\/wiki\//.test(url)) continue;
      seen.add(url);
      links.push({ label, url });
      if (links.length >= 8) break;
    }
    return links;
  }

  function reconcileLiveWikiMods(freshMods, baseSnapshotMods) {
    const byCatName = new Map();
    const byNormName = new Map();
    for (const snap of baseSnapshotMods) {
      byCatName.set(`${snap.category}\u0000${snap.name}`, snap);
      const norm = compactModName(snap.name);
      if (norm && !byNormName.has(norm)) byNormName.set(norm, snap);
    }

    const usedIds = new Set();
    return freshMods.map((fresh) => {
      const snap = byCatName.get(`${fresh.category}\u0000${fresh.name}`) || byNormName.get(compactModName(fresh.name));
      if (!snap) return fresh;

      const resolvedId = !usedIds.has(snap.id) ? snap.id : fresh.id;
      usedIds.add(resolvedId);
      const mergedVersions = uniqueInSourceOrder([...(fresh.versions || []), ...(snap.versions || [])]).sort(compareVersions);
      return {
        ...fresh,
        id: resolvedId,
        versions: mergedVersions.length ? mergedVersions : fresh.versions,
        downloads: snap.downloads || fresh.downloads,
        projectId: snap.projectId || fresh.projectId,
        sourceUpdated: snap.sourceUpdated || fresh.sourceUpdated,
      };
    });
  }

  function parseWikiHtml(renderedHtml) {
    const documentFromWiki = new DOMParser().parseFromString(renderedHtml, "text/html");
    const records = [];
    let category = "MOD一覧";
    let sourceOrder = 0;

    for (const element of documentFromWiki.querySelectorAll("h2, table.wikitable")) {
      if (element.tagName === "H2") {
        category = nodeText(element)
          .replace(/\s*\[(?:編集|ソースを編集|\s*\|)+\]\s*$/, "")
          .replace(/\s*\[編集\]\s*$/, "")
          || category;
        continue;
      }

      const rows = [...element.querySelectorAll(":scope > tbody > tr, :scope > tr")];
      if (!rows.length) continue;
      const firstCells = [...rows[0].children].filter((child) => /^(TH|TD)$/.test(child.tagName));
      const header = firstCells.map((cell) => nodeText(cell)).join(" ");
      if (!header.includes("MOD名") || !header.includes("Version")) continue;

      let subcategory = "その他";
      let inheritedLoaders = [];

      for (const row of rows.slice(1)) {
        const cells = [...row.children].filter((child) => /^(TH|TD)$/.test(child.tagName));
        if (cells.length === 1) {
          const label = nodeText(cells[0]);
          if (label.startsWith("■")) subcategory = label.replace(/^■\s*/, "");
          continue;
        }
        if (cells.length < 5) continue;

        const firstCellLines = nodeText(cells[0], true, true).split("\n").filter(Boolean);
        const firstLine = firstCellLines[0] || "";
        const isChild = cells[0].classList.contains("HASEI") || /^[\s├└│┌┬─┝┗┣━┕]+/.test(firstLine);
        let name = cleanText(firstLine.replace(/^[\s├└│┌┬─┝┗┣━┕]+/, "")).replace(/^[\/｜]+|[\/｜]+$/g, "").trim();
        if (!name || name.length > 160) {
          const anchor = [...cells[0].querySelectorAll("a")].find((item) => {
            const label = cleanText(item.textContent);
            return label && !/Wiki内解説|日本語化|対応版|配布|公式|こちら|編集/.test(label);
          });
          name = cleanText(anchor?.textContent || "名称未取得").replace(/^[\s├└│┌┬─┝┗┣━┕]+/, "");
        }
        if (name === "MOD名" || name === "名称未取得") continue;

        const modtagInfo = extractModtagsFromDom(cells[0]);
        const textLoaders = extractLoaders(nodeText(cells[0]));
        const explicitLoaders = [...new Set([...modtagInfo.loaders, ...textLoaders])]
          .sort((a, b) => LOADER_ORDER.indexOf(a) - LOADER_ORDER.indexOf(b));

        let loaders;
        let loaderSource;
        if (explicitLoaders.length) {
          loaders = explicitLoaders;
          loaderSource = "explicit";
        } else if (isChild && inheritedLoaders.length) {
          loaders = [...inheritedLoaders];
          loaderSource = "inherited";
        } else {
          loaders = ["Forge"];
          loaderSource = "default";
        }
        if (!isChild) inheritedLoaders = [...loaders];

        const version = nodeText(cells.at(-1)) || "記載なし";
        const versions = uniqueInSourceOrder([...extractVersions(version), ...modtagInfo.versions]).sort(compareVersions);
        const versionColor = extractVersionColor(cells.at(-1));
        const multiplayer = (nodeText(cells[3]) || "－").replace(/〇/g, "○");
        sourceOrder += 1;

        const record = {
          id: `live-${sourceOrder}-${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 24)}`,
          name,
          description: nodeText(cells[1]),
          author: nodeText(cells[2]) || "不明",
          multiplayer,
          version,
          versionColor,
          versions: versions.length ? versions : [version],
          loaders,
          loaderSource,
          category,
          subcategory,
          links: linksFromCell(cells[0]),
          sourceOrder,
        };
        if (modtagInfo.prerequisites.length) {
          record.prerequisites = modtagInfo.prerequisites;
        }
        records.push(record);
      }
    }
    return reconcileLiveWikiMods(records, snapshotWikiMods);
  }

  async function syncWiki({ manual = false } = {}) {
    if (syncInFlight) return;
    syncInFlight = true;
    setSyncState("loading", "Wikiと同期中");

    const parseParams = new URLSearchParams({
      action: "parse",
      pageid: PAGE_ID,
      prop: "text",
      format: "json",
      formatversion: "2",
      origin: "*",
    });
    const revisionParams = new URLSearchParams({
      action: "query",
      pageids: PAGE_ID,
      prop: "revisions",
      rvprop: "timestamp|ids",
      format: "json",
      formatversion: "2",
      origin: "*",
    });

    try {
      const [parseResponse, revisionResponse] = await Promise.all([
        fetch(`${API_URL}?${parseParams}`),
        fetch(`${API_URL}?${revisionParams}`),
      ]);
      if (!parseResponse.ok || !revisionResponse.ok) throw new Error("Wiki API request failed");
      const [parsed, queried] = await Promise.all([parseResponse.json(), revisionResponse.json()]);
      const freshMods = parseWikiHtml(parsed?.parse?.text || "");
      if (freshMods.length < 400) throw new Error(`Only ${freshMods.length} records were parsed`);

      const revision = queried?.query?.pages?.[0]?.revisions?.[0] || {};
      wikiMods = freshMods;
      mods = mergeMods(wikiMods, externalMods);
      metadata = {
        ...metadata,
        revisionId: revision.revid || parsed?.parse?.revid || metadata.revisionId,
        revisionTimestamp: revision.timestamp || metadata.revisionTimestamp,
        fetchedAt: new Date().toISOString(),
      };
      buildFilterControls();
      render(false);
      setSyncState("live", "Wiki同期済み");
      if (manual) {
        showToast(`Wiki ${wikiMods.length.toLocaleString("ja-JP")}件＋Modrinth追加 ${externalMods.length.toLocaleString("ja-JP")}件を表示しています。`);
      }
    } catch (error) {
      console.info("Live sync unavailable; using the embedded snapshot.", error);
      setSyncState("offline", "内蔵データで表示");
      if (manual) showToast("Wikiへ接続できないため、内蔵データを使用しています。");
    } finally {
      syncInFlight = false;
    }
  }

  async function shareFilters() {
    writeStateToUrl();
    const copied = await copyTextToClipboard(window.location.href);
    showToast(copied ? "現在の検索条件をURLとしてコピーしました。" : "URLのコピーに失敗しました。");
  }

  function bindEvents() {
    elements.searchInput.addEventListener("input", (event) => {
      if (elements.searchClearButton) {
        elements.searchClearButton.hidden = !event.target.value;
      }
      window.clearTimeout(inputTimer);
      inputTimer = window.setTimeout(() => {
        state.query = event.target.value;
        render(true);
      }, 90);
    });

    elements.searchClearButton?.addEventListener("click", () => {
      window.clearTimeout(inputTimer);
      state.query = "";
      syncControlValues();
      render(true);
      elements.searchInput.focus();
    });

    elements.loaderModeButton?.addEventListener("click", () => {
      state.loaderMode = state.loaderMode === "and" ? "or" : "and";
      syncControlValues();
      render(true);
    });

    elements.favFilterButton?.addEventListener("click", () => {
      state.favoritesOnly = !state.favoritesOnly;
      syncControlValues();
      render(true);
    });

    elements.smpFilterButton?.addEventListener("click", () => {
      state.smpOnly = !state.smpOnly;
      syncControlValues();
      render(true);
    });

    elements.directDlFilterButton?.addEventListener("click", () => {
      if (!hasExactDownloadFilters() && !state.directDlOnly) {
        showToast("先にLoaderを1つと個別のVersionを選択してください。");
        return;
      }
      state.directDlOnly = !state.directDlOnly;
      syncControlValues();
      render(true);
    });

    elements.versionSelect.addEventListener("change", (event) => {
      state.version = event.target.value;
      render(true);
    });

    elements.categorySelect.addEventListener("change", (event) => {
      state.category = event.target.value;
      render(true);
    });

    elements.sourceSelect.addEventListener("change", (event) => {
      state.source = event.target.value;
      render(true);
    });

    elements.sortSelect.addEventListener("change", (event) => {
      state.sort = event.target.value;
      render(false);
    });

    elements.modGrid.addEventListener("click", (event) => {
      const favBtn = event.target.closest?.("[data-fav-mod]");
      if (favBtn) {
        const mod = mods.find((item) => item.id === favBtn.dataset.favMod);
        if (mod) toggleFavorite(mod);
        return;
      }

      const prereqBtn = event.target.closest?.("[data-prereq]");
      if (prereqBtn) {
        state.query = prereqBtn.dataset.prereq || "";
        state.category = "";
        syncControlValues();
        render(true);
        elements.searchInput.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }

      const downloadBtn = event.target.closest?.("[data-download-mod]");
      if (downloadBtn) {
        const mod = mods.find((item) => item.id === downloadBtn.dataset.downloadMod);
        if (mod) void downloadMod(mod, downloadBtn);
      }
    });

    elements.resetButton.addEventListener("click", resetFilters);
    elements.emptyResetButton.addEventListener("click", resetFilters);
    elements.exportFavButton?.addEventListener("click", () => void exportFavorites());
    elements.clearFavButton?.addEventListener("click", clearAllFavorites);

    elements.tocToggle.addEventListener("click", () => {
      const expanded = elements.tocToggle.getAttribute("aria-expanded") === "true";
      elements.tocToggle.setAttribute("aria-expanded", String(!expanded));
      elements.tocToggle.textContent = expanded ? "[表示]" : "[非表示]";
      elements.categoryToc.hidden = expanded;
    });

    elements.shareButton.addEventListener("click", () => void shareFilters());
    elements.syncButton.addEventListener("click", () => syncWiki({ manual: true }));
    elements.themeToggle.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      setTheme(next, true);
    });

    elements.backToTopButton?.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    window.addEventListener(
      "scroll",
      () => {
        if (elements.backToTopButton) {
          elements.backToTopButton.hidden = window.scrollY < 450;
        }
      },
      { passive: true },
    );

    document.addEventListener("keydown", (event) => {
      if (event.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) {
        event.preventDefault();
        elements.searchInput.focus();
      } else if (event.key === "Escape" && document.activeElement === elements.searchInput && state.query) {
        window.clearTimeout(inputTimer);
        state.query = "";
        syncControlValues();
        render(true);
      }
    });
  }

  setTheme(document.documentElement.dataset.theme, false);
  loadStateFromUrl();
  buildFilterControls();
  bindEvents();
  render(false);
  setSyncState("loading", "Wikiと同期中");
  syncWiki();
})();
