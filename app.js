(() => {
  "use strict";

  const API_URL = "https://minecraftjapan.miraheze.org/w/api.php";
  const MODRINTH_API_URL = "https://api.modrinth.com/v2";
  const SOURCE_ORIGIN = "https://minecraftjapan.miraheze.org";
  const PAGE_ID = "4444";
  const SOURCE_WIKI = "Minecraft Japan Wiki";
  const SOURCE_MODRINTH = "Modrinth";

  const LOADER_ORDER = ["NeoForge", "Forge", "Fabric", "Quilt", "LiteLoader", "Rift", "ModLoader", "Legacy Fabric", "Babric", "Ornithe", "不要", "その他"];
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

  const snapshot = window.__MOD_SNAPSHOT__ || { meta: {}, mods: [] };
  const modrinthSnapshot = window.__MODRINTH_SNAPSHOT__ || { meta: {}, mods: [] };
  const curseForgeSnapshot = window.__CURSEFORGE_FILES__ || { meta: {}, mods: {} };
  let wikiMods = Array.isArray(snapshot.mods) ? snapshot.mods : [];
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
  let mods = mergeMods(wikiMods, externalMods);
  let metadata = snapshot.meta || {};
  const externalMetadata = modrinthSnapshot.meta || {};
  let syncInFlight = false;
  let toastTimer = 0;
  let inputTimer = 0;
  const modrinthExactFileCache = new Map();

  const state = {
    query: "",
    loaders: new Set(),
    version: "",
    category: "",
    source: "",
    sort: "source",
  };

  const elements = {
    searchInput: document.querySelector("#searchInput"),
    loaderFilters: document.querySelector("#loaderFilters"),
    versionSelect: document.querySelector("#versionSelect"),
    categorySelect: document.querySelector("#categorySelect"),
    sourceSelect: document.querySelector("#sourceSelect"),
    categoryToc: document.querySelector("#categoryToc"),
    tocToggle: document.querySelector("#tocToggle"),
    sortSelect: document.querySelector("#sortSelect"),
    resetButton: document.querySelector("#resetButton"),
    emptyResetButton: document.querySelector("#emptyResetButton"),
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
    updatedStat: document.querySelector("#updatedStat"),
    platformStat: document.querySelector("#platformStat"),
    revisionText: document.querySelector("#revisionText"),
    resultCount: document.querySelector("#resultCount"),
    activeFilters: document.querySelector("#activeFilters"),
    downloadHint: document.querySelector("#downloadHint"),
    modGrid: document.querySelector("#modGrid"),
    emptyState: document.querySelector("#emptyState"),
    resultsAnnouncement: document.querySelector("#resultsAnnouncement"),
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

  function mergeMods(wikiRecords, modrinthRecords) {
    const seen = new Set();
    const mergedWiki = wikiRecords.map((mod, index) => {
      for (const key of modNameKeys(mod.name)) seen.add(key);
      return {
        ...mod,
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
      state.sort = ["source", "name", "version"].includes(params.get("sort")) ? params.get("sort") : "source";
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
      if (state.version) params.set("ver", state.version);
      if (state.category) params.set("cat", state.category);
      if (state.source) params.set("src", state.source);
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
    const query = normalizeSearch(state.query);
    const categories = allCategories();
    const categoryCounts = Object.fromEntries(categories.map((category) => [category, 0]));

    for (const mod of mods) {
      if (!modMatchesFilters(mod, { ignoreCategory: true, query })) continue;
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

  function updateOverview() {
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

    const revision = metadata.revisionId ? `REV ${metadata.revisionId}` : "REVISION UNKNOWN";
    const updated = formatDate(externalMetadata.fetchedAt || metadata.revisionTimestamp || metadata.fetchedAt);
    elements.revisionText.textContent = `WIKI ${revision} / MODRINTH ${externalMods.length.toLocaleString("ja-JP")} ADDITIONS / UPDATED ${updated} / ${mods.length.toLocaleString("ja-JP")} RECORDS`;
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
            <span>${escapeHtml(loader)}</span>
            <small>${(loaderCounts[loader] || 0).toLocaleString("ja-JP")}</small>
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
    if (!versions.includes(state.version)) state.version = "";
    elements.versionSelect.innerHTML = [
      '<option value="">すべてのVersion</option>',
      ...versions.map((version) => `<option value="${escapeHtml(version)}">${escapeHtml(version)}</option>`),
    ].join("");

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
    elements.versionSelect.value = state.version;
    elements.categorySelect.value = state.category;
    elements.sourceSelect.value = state.source;
    elements.sortSelect.value = state.sort;
    for (const button of elements.loaderFilters.querySelectorAll("[data-loader]")) {
      button.setAttribute("aria-pressed", String(state.loaders.has(button.dataset.loader)));
    }
    for (const button of elements.categoryToc.querySelectorAll("[data-category]")) {
      if (button.dataset.category === state.category) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    }
    elements.resetButton.disabled = !hasFilters();
  }

  function hasFilters() {
    return Boolean(state.query || state.loaders.size || state.version || state.category || state.source || state.sort !== "source");
  }

  function modMatchesFilters(mod, { ignoreCategory = false, query = normalizeSearch(state.query) } = {}) {
    if (state.loaders.size && !(mod.loaders || []).some((loader) => state.loaders.has(loader))) return false;
    if (state.version && !(mod.versions || []).includes(state.version)) return false;
    if (!ignoreCategory && state.category && mod.category !== state.category) return false;
    if (state.source && mod.dataSource !== state.source) return false;
    if (!query) return true;
    const haystack = normalizeSearch([
      mod.name,
      mod.description,
      mod.descriptionOriginal,
      mod.author,
      mod.category,
      mod.subcategory,
      mod.version,
      mod.dataSource,
      ...(mod.loaders || []),
    ].join(" "));
    return haystack.includes(query);
  }

  function filteredMods() {
    const query = normalizeSearch(state.query);
    const result = mods.filter((mod) => modMatchesFilters(mod, { query }));

    if (state.sort === "name") {
      result.sort((a, b) => a.name.localeCompare(b.name, "ja", { sensitivity: "base" }));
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

  function hasExactDownloadFilters() {
    const loader = selectedLoader();
    return Boolean(loader && !["不要", "その他"].includes(loader) && state.version && state.version !== "記載なし");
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

  function modrinthExactFileKey(identifier, loaderKey, version) {
    return `${identifier}\u0000${loaderKey}\u0000${version}`;
  }

  function downloadAvailability(mod) {
    const loader = selectedLoader();
    const version = state.version;
    if (!hasExactDownloadFilters()) {
      return { provider: "", match: "filters-required", loader, version };
    }

    const curseForgeFile = curseForgeExactFile(mod);
    if (curseForgeFile) {
      return {
        provider: "curseforge",
        match: "verified",
        loader,
        version,
        file: curseForgeFile,
      };
    }

    const identifier = modrinthIdentifier(mod);
    const loaderKey = MODRINTH_LOADER_KEYS[loader];
    if (!identifier || !loaderKey) {
      return { provider: "", match: "unavailable", loader, version };
    }

    const cacheKey = modrinthExactFileKey(identifier, loaderKey, version);
    if (modrinthExactFileCache.has(cacheKey)) {
      const file = modrinthExactFileCache.get(cacheKey);
      return file
        ? { provider: "modrinth", match: "verified", loader, version, identifier, loaderKey, cacheKey, file }
        : { provider: "", match: "unavailable", loader, version, identifier, loaderKey, cacheKey };
    }

    return {
      provider: "modrinth",
      match: "pending",
      loader,
      version,
      identifier,
      loaderKey,
      cacheKey,
    };
  }

  function downloadPresentation(availability) {
    if (availability.match === "filters-required") {
      return {
        disabled: true,
        label: "↓ 直接DL",
        title: "Loaderを1つとVersionを選ぶと利用できます",
      };
    }
    if (availability.match === "pending") {
      return {
        disabled: false,
        label: "↓ 確認してDL",
        title: `Modrinth公式APIで${availability.loader}・${availability.version}の完全一致を確認してからダウンロードします`,
      };
    }
    if (availability.match === "verified") {
      return {
        disabled: false,
        label: "↓ 直接DL",
        title: `選択中の${availability.loader}・${availability.version}に完全一致する確認済みファイルをダウンロード`,
      };
    }
    return {
      disabled: true,
      label: "一致なし",
      title: "一致する公式ファイルを確認できません。配布ページから選んでください",
    };
  }

  function updateDownloadButton(button, availability) {
    const presentation = downloadPresentation(availability);
    button.disabled = presentation.disabled;
    button.textContent = presentation.label;
    button.title = presentation.title;
    button.dataset.downloadProvider = availability.provider;
    button.dataset.downloadMatch = availability.match;
    button.classList.toggle("provider-modrinth", availability.provider === "modrinth");
    button.classList.toggle("provider-curseforge", availability.provider === "curseforge");
    button.classList.toggle("provider-unavailable", !availability.provider);
  }

  function downloadActionHtml(mod, primaryLink) {
    const availability = downloadAvailability(mod);
    const presentation = downloadPresentation(availability);
    const distributionUrl = primaryLink?.url
      || modrinthProjectUrl(mod)
      || curseForgeProjectUrl(mod)
      || (githubReleaseRepository(mod) ? `https://github.com/${githubReleaseRepository(mod)}/releases` : "")
      || `${SOURCE_ORIGIN}/wiki/MOD一覧`;
    const providerClass = availability.provider ? ` provider-${availability.provider}` : " provider-unavailable";
    const fileAttributes = availability.provider === "curseforge" && availability.file
      ? ` data-file-id="${escapeHtml(availability.file.fileId)}" data-exact-loader="${escapeHtml(availability.file.loader)}" data-exact-version="${escapeHtml(availability.file.version)}"`
      : "";
    return [
      `<button class="download-action direct-download${providerClass}" type="button" data-download-mod="${escapeHtml(mod.id)}" data-download-provider="${availability.provider}" data-download-match="${availability.match}" title="${escapeHtml(presentation.title)}"${fileAttributes}${presentation.disabled ? " disabled" : ""}>${presentation.label}</button>`,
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
    const availability = downloadAvailability(mod);
    if (!availability.provider || button.disabled) return;
    button.disabled = true;
    button.textContent = availability.match === "pending" ? "一致確認中…" : "取得中…";

    try {
      if (availability.provider === "curseforge") {
        const exactFile = availability.file;
        if (!exactFile?.downloadUrl) throw new Error("No exact CurseForge file");
        const fileUrl = new URL(exactFile.downloadUrl);
        const expectedPath = `/minecraft/mc-mods/${exactFile.projectSlug}/download/${exactFile.fileId}`;
        if (fileUrl.protocol !== "https:" || fileUrl.hostname !== "www.curseforge.com" || fileUrl.pathname !== expectedPath) {
          throw new Error("Unexpected CurseForge download URL");
        }
        triggerDownload(fileUrl.href, exactFile.filename || "");
        showToast(`${mod.name}（${exactFile.loader}・${exactFile.version}）のダウンロードを開始しました。`);
        return;
      }

      let file = availability.file;
      if (!file) {
        const params = new URLSearchParams({ include_changelog: "false" });
        params.set("loaders", JSON.stringify([availability.loaderKey]));
        params.set("game_versions", JSON.stringify([availability.version]));
        const response = await fetch(`${MODRINTH_API_URL}/project/${encodeURIComponent(availability.identifier)}/version?${params}`);
        if (!response.ok) throw new Error(`Modrinth API returned ${response.status}`);
        const payload = await response.json();
        const versions = Array.isArray(payload)
          ? payload.filter((item) => (item.loaders || []).includes(availability.loaderKey) && (item.game_versions || []).includes(availability.version))
          : [];
        if (!versions.length) {
          modrinthExactFileCache.set(availability.cacheKey, null);
          throw new Error("No exact Loader/Version match");
        }

        const candidates = [...versions].sort((left, right) => {
          return new Date(right.date_published || 0).getTime() - new Date(left.date_published || 0).getTime();
        });
        const version = candidates.find((item) => item.status === "listed" && item.version_type === "release")
          || candidates.find((item) => item.status === "listed")
          || candidates[0];
        const files = Array.isArray(version.files) ? version.files : [];
        file = files.find((item) => item.primary)
          || files.find((item) => /\.(?:jar|zip|mrpack)$/i.test(item.filename || ""))
          || files[0];
        if (!file?.url) {
          modrinthExactFileCache.set(availability.cacheKey, null);
          throw new Error("No downloadable file");
        }
      }

      const fileUrl = new URL(file.url);
      if (fileUrl.protocol !== "https:" || fileUrl.hostname !== "cdn.modrinth.com") {
        throw new Error("Unexpected download host");
      }
      modrinthExactFileCache.set(availability.cacheKey, {
        filename: file.filename || "",
        url: fileUrl.href,
      });
      triggerDownload(fileUrl.href, file.filename || "");
      showToast(`${mod.name}（${availability.loader}・${availability.version}）のダウンロードを開始しました。`);
    } catch (error) {
      console.info("Direct download unavailable; opening the distribution page.", error);
      const fallback = availability.provider === "modrinth" ? modrinthVersionsUrl(mod) : curseForgeProjectUrl(mod);
      if (fallback) triggerDownload(fallback);
      showToast("一致するファイルを直接取得できないため、配布ページを開きます。");
    } finally {
      if (button.isConnected) updateDownloadButton(button, downloadAvailability(mod));
    }
  }

  function versionClass(mod) {
    const color = String(mod.versionColor || "").toLocaleLowerCase();
    if (["lightgreen", "yellow", "orange", "orangered", "pink"].includes(color)) {
      return `version-${color}`;
    }
    const value = String(mod.version || "");
    if (/^26\./.test(value)) return "version-yellow";
    if (/^1\.21(?:\.|$)/.test(value)) return "version-orangered";
    if (/^1\.20(?:\.|$)/.test(value)) return "version-pink";
    return "version-legacy";
  }

  function cardHtml(mod) {
    const sourceName = mod.dataSource === SOURCE_MODRINTH ? "Modrinth" : "Wiki";
    const sourceClass = mod.dataSource === SOURCE_MODRINTH ? "source-modrinth" : "source-wiki";
    const sourceBadge = `<span class="source-badge ${sourceClass}" title="掲載元：${escapeHtml(mod.dataSource)}">${sourceName}</span>`;
    const loaderBadges = (mod.loaders || [])
      .map(
        (loader) => `<span class="loader-badge" style="--loader-color:${loaderColor(loader)}"${
          mod.loaderSource === "explicit" ? "" : ' title="Wikiの記載方針に基づく分類"'
        }>${escapeHtml(loader)}</span>`,
      )
      .join("");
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

    return `
      <tr class="mod-row${mod.loaderSource === "inherited" ? " is-related" : ""}">
        <td class="mod-name-cell">
          ${nameHtml}
          <div class="loader-badges">${sourceBadge}${loaderBadges}</div>
          ${galleryHtml}
          <div class="mod-actions">${downloadAction}</div>
        </td>
        <td class="description-cell">${escapeHtml(mod.description || "説明は掲載されていません。")}</td>
        <td class="author-cell">${authorHtml}</td>
        <td class="smp-cell">${escapeHtml(mod.multiplayer || "－")}</td>
        <td class="version-cell ${versionClass(mod)}">${escapeHtml(mod.version || "記載なし")}</td>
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

  function renderActiveFilters() {
    const filters = [];
    if (state.query) filters.push({ type: "query", value: "", label: `検索：${state.query}` });
    for (const loader of state.loaders) filters.push({ type: "loader", value: loader, label: `Loader：${loader}` });
    if (state.version) filters.push({ type: "version", value: "", label: `Version：${state.version}` });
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

  function render(announce = false) {
    const result = filteredMods();

    elements.resultCount.textContent = result.length.toLocaleString("ja-JP");
    elements.modGrid.innerHTML = result.length ? tableHtml(result) : "";
    elements.emptyState.hidden = result.length !== 0;
    elements.modGrid.hidden = result.length === 0;
    elements.downloadHint.hidden = result.length === 0;
    elements.resetButton.disabled = !hasFilters();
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
    state.version = "";
    state.category = "";
    state.source = "";
    state.sort = "source";
    syncControlValues();
    render(true);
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

  function nodeText(node, preserveLines = false) {
    const clone = node.cloneNode(true);
    clone.querySelectorAll("style, script, link, .noprint").forEach((item) => item.remove());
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
    const loaders = [];
    // MediaWiki's inline loader badges can concatenate adjacent text nodes
    // (for example "NeoForge1.20.2"), so trailing word boundaries are unsafe.
    if (/NeoForge/i.test(value)) loaders.push("NeoForge");
    if (/(?:Minecraft\s*)?Forge/i.test(value.replace(/NeoForge/gi, ""))) loaders.push("Forge");
    if (/Fabric/i.test(value)) loaders.push("Fabric");
    if (/Quilt/i.test(value)) loaders.push("Quilt");
    if (/LiteLoader/i.test(value)) loaders.push("LiteLoader");
    if (/Rift/i.test(value)) loaders.push("Rift");
    if (/ModLoader/i.test(value.replace(/ForgeModLoader/gi, ""))) loaders.push("ModLoader");
    if (/不要|前提なし|前提無し/.test(value)) loaders.push("不要");
    return [...new Set(loaders)].sort((a, b) => LOADER_ORDER.indexOf(a) - LOADER_ORDER.indexOf(b));
  }

  function extractVersions(value) {
    return [...new Set([...String(value).matchAll(/\b(?:\d{2}|1)\.\d+(?:\.(?:\d+|x))?\b/gi)].map((match) => match[0]))];
  }

  function extractVersionColor(cell) {
    const color = String(cell?.style?.backgroundColor || "").toLocaleLowerCase();
    return ["lightgreen", "yellow", "orange", "orangered", "pink"].includes(color) ? color : "";
  }

  function linksFromCell(cell) {
    const seen = new Set();
    const links = [];
    for (const anchor of cell.querySelectorAll("a")) {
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

  function parseWikiHtml(renderedHtml) {
    const documentFromWiki = new DOMParser().parseFromString(renderedHtml, "text/html");
    const records = [];
    let category = "MOD一覧";
    let sourceOrder = 0;

    for (const element of documentFromWiki.querySelectorAll("h2, table.wikitable")) {
      if (element.tagName === "H2") {
        category = nodeText(element).replace(/\s*\[編集\]\s*$/, "") || category;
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

        const firstCellLines = nodeText(cells[0], true).split("\n").filter(Boolean);
        const firstLine = firstCellLines[0] || "";
        const isChild = /^[\s├└│┌┬─┝┗┣━┕]+/.test(firstLine);
        let name = cleanText(firstLine.replace(/^[\s├└│┌┬─┝┗┣━┕]+/, "")).replace(/^[\/｜]+|[\/｜]+$/g, "").trim();
        if (!name || name.length > 160) {
          const anchor = [...cells[0].querySelectorAll("a")].find((item) => {
            const label = cleanText(item.textContent);
            return label && !/Wiki内解説|日本語化|対応版|配布|公式|こちら|編集/.test(label);
          });
          name = cleanText(anchor?.textContent || "名称未取得").replace(/^[\s├└│┌┬─┝┗┣━┕]+/, "");
        }
        if (name === "MOD名" || name === "名称未取得") continue;

        const firstCellText = nodeText(cells[0]);
        const explicitLoaders = extractLoaders(firstCellText);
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
        const versions = extractVersions(version);
        const versionColor = extractVersionColor(cells.at(-1));
        sourceOrder += 1;
        records.push({
          id: `live-${sourceOrder}-${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 24)}`,
          name,
          description: nodeText(cells[1]),
          author: nodeText(cells[2]) || "不明",
          multiplayer: nodeText(cells[3]) || "－",
          version,
          versionColor,
          versions: versions.length ? versions : [version],
          loaders,
          loaderSource,
          category,
          subcategory,
          links: linksFromCell(cells[0]),
          sourceOrder,
        });
      }
    }
    return records;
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
    const value = window.location.href;
    try {
      await navigator.clipboard.writeText(value);
      showToast("現在の検索条件をURLとしてコピーしました。");
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.append(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      textarea.remove();
      showToast(copied ? "現在の検索条件をコピーしました。" : "URLのコピーに失敗しました。");
    }
  }

  function bindEvents() {
    elements.searchInput.addEventListener("input", (event) => {
      window.clearTimeout(inputTimer);
      inputTimer = window.setTimeout(() => {
        state.query = event.target.value;
        render(true);
        elements.resetButton.disabled = !hasFilters();
      }, 90);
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
      elements.resetButton.disabled = !hasFilters();
    });

    elements.modGrid.addEventListener("click", (event) => {
      const button = event.target.closest?.("[data-download-mod]");
      if (!button) return;
      const mod = mods.find((item) => item.id === button.dataset.downloadMod);
      if (mod) void downloadMod(mod, button);
    });

    elements.resetButton.addEventListener("click", resetFilters);
    elements.emptyResetButton.addEventListener("click", resetFilters);
    elements.tocToggle.addEventListener("click", () => {
      const expanded = elements.tocToggle.getAttribute("aria-expanded") === "true";
      elements.tocToggle.setAttribute("aria-expanded", String(!expanded));
      elements.tocToggle.textContent = expanded ? "[表示]" : "[非表示]";
      elements.categoryToc.hidden = expanded;
    });
    elements.shareButton.addEventListener("click", shareFilters);
    elements.syncButton.addEventListener("click", () => syncWiki({ manual: true }));
    elements.themeToggle.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      setTheme(next, true);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) {
        event.preventDefault();
        elements.searchInput.focus();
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
