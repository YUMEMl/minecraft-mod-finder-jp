#!/usr/bin/env python3
"""Fetch and rebuild MOD FINDER snapshots (Wiki, Modrinth, CurseForge files).

Uses only the Python 3 standard library so it runs anywhere (Windows, Linux,
macOS, and GitHub Actions) without installing third-party packages.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import hashlib
import html.parser
import json
import pathlib
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

WIKI_API_URL = "https://minecraftjapan.miraheze.org/w/api.php"
WIKI_ORIGIN = "https://minecraftjapan.miraheze.org"
WIKI_PAGE_ID = 4444
WIKI_SOURCE_URL = "https://minecraftjapan.miraheze.org/wiki/MOD%E4%B8%80%E8%A6%A7"

MODRINTH_API_URL = "https://api.modrinth.com/v2"
CFWIDGET_API_URL = "https://api.cfwidget.com/minecraft/mc-mods"
GTRANSLATE_URL = "https://translate.googleapis.com/translate_a/single"

USER_AGENT = "MinecraftModFinderJP/2.0 (+https://github.com/YUMEMl/minecraft-mod-finder-jp)"

LOADER_ORDER = [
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
]

MODRINTH_TO_LOADER = {
    "neoforge": "NeoForge",
    "forge": "Forge",
    "fabric": "Fabric",
    "quilt": "Quilt",
    "liteloader": "LiteLoader",
    "rift": "Rift",
    "modloader": "ModLoader",
    "legacy-fabric": "Legacy Fabric",
    "babric": "Babric",
    "ornithe": "Ornithe",
}

CF_TAG_TO_LOADER = {
    "neoforge": "NeoForge",
    "forge": "Forge",
    "fabric": "Fabric",
    "quilt": "Quilt",
    "liteloader": "LiteLoader",
    "rift": "Rift",
}

VALID_VERSION_COLORS = {"lightgreen", "yellow", "orange", "orangered", "pink", "lightblue"}

NON_PREREQ_MODTAGS = {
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
}

CATEGORY_BASE = "基本となるMOD（前提要求MOD・導入補助MOD・ライブラリ他）"
CATEGORY_SYSTEM = "コンフィグ拡張・システム改善系MOD"
CATEGORY_GAMEPLAY_1 = "既存のゲーム性に変更を加えるMOD（前半）"
CATEGORY_COMPLEX_LARGE = "複合的な要素を追加するMOD（大規模）"
CATEGORY_COMPLEX_MEDIUM = "複合的な要素を追加するMOD（中規模）"
CATEGORY_EQUIPMENT = "新しいアイテムを追加するMOD（ツール・武器・防具・新鉱石）"
CATEGORY_UTILITY = "新しいアイテムを追加するMOD（レシピ・インベントリ・マシン・ユーティリティ）"
CATEGORY_TRANSPORT = "新しいアイテムを追加するMOD（遠距離武器・TNT・乗り物・レッドストーン）"
CATEGORY_DECORATION = "新しいアイテムを追加するMOD（インテリア・デコレーション・その他分類不能）"
CATEGORY_MOBS = "新しいMobを追加するMOD（NPC・動物・モンスター）"
CATEGORY_WORLD = "新しい環境要素を追加するMOD（農耕・牧畜・ペット・料理・新樹木・新建造物・新バイオーム）"

VOID_TAGS = {
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr",
}

RELEASE_MC_RE = re.compile(r"^(?:\d{2}|1)\.\d+(?:\.\d+)?$")
WIKI_VER_TOKEN_RE = re.compile(r"\b(?:\d{2}|1)\.\d+(?:\.(?:\d+|x))?\b", re.IGNORECASE)
BRANCH_PREFIX_RE = re.compile(r"^[\s├└│┌┬─┝┗┣━┕]+")


# ---------------------------------------------------------------------------
# Lightweight stdlib DOM parser
# ---------------------------------------------------------------------------


class Element:
    __slots__ = ("tag", "attrs", "children", "parent")

    def __init__(self, tag: str, attrs: dict[str, str], parent: Element | None = None) -> None:
        self.tag = tag
        self.attrs = attrs
        self.children: list[Element | str] = []
        self.parent = parent

    @property
    def classes(self) -> set[str]:
        raw = self.attrs.get("class", "")
        return set(raw.split()) if raw else set()

    def iter_elements(self) -> Any:
        for child in self.children:
            if isinstance(child, Element):
                yield child
                yield from child.iter_elements()

    def find_all(self, tags: set[str] | None = None, class_name: str | None = None, recursive: bool = True) -> list[Element]:
        results: list[Element] = []
        it = self.iter_elements() if recursive else (c for c in self.children if isinstance(c, Element))
        for el in it:
            if tags and el.tag not in tags:
                continue
            if class_name and class_name not in el.classes:
                continue
            results.append(el)
        return results

    def text(
        self,
        *,
        preserve_lines: bool = False,
        skip_tags: set[str] | None = None,
        skip_classes: set[str] | None = None,
    ) -> str:
        skip_t = skip_tags or {"style", "script", "link"}
        skip_c = skip_classes or {"noprint"}
        parts: list[str] = []

        def walk(node: Element) -> None:
            for child in node.children:
                if isinstance(child, str):
                    parts.append(child)
                elif isinstance(child, Element):
                    if child.tag in skip_t or (skip_c & child.classes):
                        continue
                    if child.tag == "br":
                        parts.append("\n" if preserve_lines else " ")
                        continue
                    walk(child)

        walk(self)
        raw = "".join(parts)
        if not preserve_lines:
            return clean_text(raw)
        lines = [clean_text(line) for line in raw.split("\n")]
        return "\n".join(line for line in lines if line)


class MiniDOMParser(html.parser.HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.root = Element("document", {})
        self.current = self.root

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        # Handle implicit closures in HTML tables
        if t in {"td", "th"} and self.current.tag in {"td", "th"} and self.current.parent:
            self.current = self.current.parent
        elif t == "tr":
            while self.current.tag in {"td", "th", "p"} and self.current.parent:
                self.current = self.current.parent
            if self.current.tag == "tr" and self.current.parent:
                self.current = self.current.parent

        attr_dict = {k.lower(): (v or "") for k, v in attrs}
        el = Element(t, attr_dict, self.current)
        self.current.children.append(el)
        if t not in VOID_TAGS:
            self.current = el

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_dict = {k.lower(): (v or "") for k, v in attrs}
        el = Element(t, attr_dict, self.current)
        self.current.children.append(el)

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in VOID_TAGS:
            return
        node: Element | None = self.current
        while node is not None and node.parent is not None:
            if node.tag == t:
                self.current = node.parent
                return
            # Stop crossing table boundaries on stray closing tags
            if t not in {"table", "tbody", "thead", "tr"} and node.tag in {"td", "th", "table"}:
                return
            node = node.parent

    def handle_data(self, data: str) -> None:
        if data:
            self.current.children.append(data)


def parse_html(markup: str) -> Element:
    parser = MiniDOMParser()
    parser.feed(markup)
    parser.close()
    return parser.root


# ---------------------------------------------------------------------------
# Text & version helpers
# ---------------------------------------------------------------------------


def utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")


def clean_text(value: Any) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def normalize_search(value: Any) -> str:
    return unicodedata.normalize("NFKC", clean_text(value)).lower()


def compact_mod_name(value: Any) -> str:
    s = normalize_search(value)
    return re.sub(r"[^0-9a-z\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]+", "", s)


def mod_name_keys(value: Any) -> set[str]:
    raw = clean_text(value)
    candidates = [
        raw,
        re.sub(r"^\s*[\[(（【][A-Za-z0-9 ._+-]{2,16}[\])）】]\s*", "", raw),
        re.sub(r"\s*[\[(（【][^\])）】]{1,60}[\])）】]\s*$", "", raw),
    ]
    for cand in list(candidates):
        candidates.append(re.sub(r"\s+mod\s*$", "", cand, flags=re.IGNORECASE))
    return {k for k in (compact_mod_name(c) for c in candidates) if len(k) >= 3}


def safe_url(raw: str, base: str = WIKI_ORIGIN) -> str:
    if not raw:
        return ""
    joined = urllib.parse.urljoin(base, raw)
    parsed = urllib.parse.urlparse(joined)
    if parsed.scheme in {"http", "https"} and parsed.netloc:
        return joined
    return ""


def version_parts(value: str) -> list[int]:
    parts: list[int] = []
    for token in str(value or "").lower().split("."):
        if token == "x":
            parts.append(-1)
        else:
            try:
                parts.append(int(token))
            except ValueError:
                parts.append(-2)
    return parts


def version_sort_key(value: str) -> tuple[list[int], str]:
    # Negate parts so sorted() puts newest versions first
    return ([-p for p in version_parts(value)], str(value))


def sort_versions_desc(versions: list[str]) -> list[str]:
    seen: set[str] = set()
    unique: list[str] = []
    for v in versions:
        v_clean = clean_text(v)
        if v_clean and v_clean not in seen:
            seen.add(v_clean)
            unique.append(v_clean)
    return sorted(unique, key=version_sort_key)


def major_series_of(version: str) -> str:
    m = re.match(r"^(\d{2})\.", str(version or ""))
    if m:
        return f"{m.group(1)}.x"
    m1 = re.match(r"^(1\.\d+)(?:\.|$)", str(version or ""))
    if m1:
        return f"{m1.group(1)}.x"
    return ""


def infer_version_color(version: str, active_series: list[str] | None = None) -> str:
    series_order = active_series or ["26.x", "1.21.x", "1.20.x", "1.19.x"]
    s = major_series_of(version)
    if not s:
        return ""
    if len(series_order) >= 1 and s == series_order[0]:
        return "yellow"
    if len(series_order) >= 2 and s == series_order[1]:
        return "orangered"
    if len(series_order) >= 3 and s == series_order[2]:
        return "pink"
    if len(series_order) >= 4 and s == series_order[3]:
        return "lightblue"
    return ""


# ---------------------------------------------------------------------------
# HTTP helper with retry
# ---------------------------------------------------------------------------


def http_get_json(url: str, *, timeout: float = 25.0, retries: int = 3, backoff: float = 1.2) -> Any:
    last_err: Exception | None = None
    for attempt in range(retries):
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                status = getattr(resp, "status", 200)
                body = resp.read().decode("utf-8", errors="replace")
                if status == 202 and attempt + 1 < retries:
                    # CFWidget returns 202 while queuing project refresh
                    time.sleep(backoff * (attempt + 1))
                    continue
                return json.loads(body)
        except urllib.error.HTTPError as exc:
            last_err = exc
            if exc.code in {429, 500, 502, 503, 504} and attempt + 1 < retries:
                retry_after = exc.headers.get("Retry-After")
                wait = float(retry_after) if (retry_after and retry_after.isdigit()) else backoff * (attempt + 1)
                time.sleep(min(wait, 10.0))
                continue
            raise
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(backoff * (attempt + 1))
                continue
            raise
    raise RuntimeError(f"Failed GET {url}: {last_err}")


# ---------------------------------------------------------------------------
# Step 1: Minecraft Japan Wiki fetch & parse
# ---------------------------------------------------------------------------


def extract_loaders_from_text(value: str) -> list[str]:
    # Strip prerequisite mod names that contain "Fabric" or "Forge" but aren't loaders themselves
    sanitized = re.sub(
        r"Forgified\s+Fabric\s+API|Quilted\s+Fabric\s+API|Fabric's\s+Biome\s+Api\s+Reforged|Kotlin\s+for\s+Forge",
        " ",
        value,
        flags=re.IGNORECASE,
    )
    loaders: list[str] = []
    if re.search(r"NeoForge", sanitized, re.IGNORECASE):
        loaders.append("NeoForge")
    without_neoforge = re.sub(r"NeoForge", " ", sanitized, flags=re.IGNORECASE)
    if re.search(r"(?:Minecraft\s*)?Forge", without_neoforge, re.IGNORECASE):
        loaders.append("Forge")
    if re.search(r"Legacy\s*Fabric", sanitized, re.IGNORECASE):
        loaders.append("Legacy Fabric")
    without_legacy_fabric = re.sub(r"Legacy\s*Fabric", " ", sanitized, flags=re.IGNORECASE)
    if re.search(r"Fabric", without_legacy_fabric, re.IGNORECASE):
        loaders.append("Fabric")
    if re.search(r"Quilt", sanitized, re.IGNORECASE):
        loaders.append("Quilt")
    if re.search(r"LiteLoader", sanitized, re.IGNORECASE):
        loaders.append("LiteLoader")
    if re.search(r"Rift", sanitized, re.IGNORECASE):
        loaders.append("Rift")
    without_fml = re.sub(r"ForgeModLoader", " ", sanitized, flags=re.IGNORECASE)
    if re.search(r"ModLoader", without_fml, re.IGNORECASE):
        loaders.append("ModLoader")
    if re.search(r"Babric", sanitized, re.IGNORECASE):
        loaders.append("Babric")
    if re.search(r"Ornithe", sanitized, re.IGNORECASE):
        loaders.append("Ornithe")
    if re.search(r"不要|前提なし|前提無し", sanitized):
        loaders.append("不要")
    seen = set()
    ordered = []
    for l in loaders:
        if l not in seen:
            seen.add(l)
            ordered.append(l)
    ordered.sort(key=lambda x: LOADER_ORDER.index(x) if x in LOADER_ORDER else 99)
    return ordered


def extract_modtags(cell: Element) -> tuple[list[str], list[str], list[str]]:
    """Return (explicit_loaders, prerequisites, explicit_versions) from .modtag badges."""
    loaders: list[str] = []
    prereqs: list[str] = []
    versions: list[str] = []

    for mt in cell.find_all(class_name="modtag"):
        name_nodes = mt.find_all(class_name="modtag-n") + mt.find_all(class_name="modtag-s")
        ver_nodes = mt.find_all(class_name="modtag-v") + mt.find_all(class_name="modtag-sv")
        tag_name = clean_text(name_nodes[0].text() if name_nodes else mt.text())
        tag_ver = clean_text(ver_nodes[0].text() if ver_nodes else "")

        if tag_ver:
            for m in WIKI_VER_TOKEN_RE.finditer(tag_ver):
                v = m.group(0).lower()
                if RELEASE_MC_RE.match(v) or v.endswith(".x"):
                    versions.append(v)

        if not tag_name:
            continue

        low = tag_name.lower()
        if low in {"minecraft forge", "forge"}:
            loaders.append("Forge")
        elif low == "neoforge":
            loaders.append("NeoForge")
        elif low in {"fabric", "fabric api"}:
            loaders.append("Fabric")
            if low == "fabric api" and "Fabric API" not in prereqs:
                prereqs.append("Fabric API")
        elif low == "quilt":
            loaders.append("Quilt")
        elif low == "liteloader":
            loaders.append("LiteLoader")
        elif low == "rift":
            loaders.append("Rift")
        elif low == "modloader":
            loaders.append("ModLoader")
        elif low == "legacy fabric":
            loaders.append("Legacy Fabric")
        elif low == "babric":
            loaders.append("Babric")
        elif low == "ornithe":
            loaders.append("Ornithe")
        elif low in {"不要", "前提なし", "前提無し"}:
            loaders.append("不要")

        if low not in NON_PREREQ_MODTAGS and tag_name not in prereqs:
            prereqs.append(tag_name)

    return loaders, prereqs, versions


def extract_cell_background_color(cell: Element) -> str:
    style = cell.attrs.get("style", "")
    m = re.search(r"background(?:-color)?\s*:\s*([a-zA-Z0-9#]+)", style)
    if not m:
        return ""
    color = m.group(1).strip().lower()
    return color if color in VALID_VERSION_COLORS else ""


def extract_links_from_cell(cell: Element) -> list[dict[str, str]]:
    """Extract mod links while excluding .modtag prerequisite badges."""
    seen: set[str] = set()
    links: list[dict[str, str]] = []

    def walk(node: Element) -> None:
        for child in node.children:
            if not isinstance(child, Element):
                continue
            if "modtag" in child.classes:
                continue
            if child.tag == "a":
                raw_href = child.attrs.get("href", "")
                url = safe_url(raw_href)
                if url and url not in seen and "action=edit" not in url:
                    label = clean_text(child.text()) or "配布ページ"
                    if not (label == "配布ページ" and "/wiki/" in url):
                        seen.add(url)
                        links.append({"label": label, "url": url})
                        if len(links) >= 8:
                            return
                continue
            walk(child)
            if len(links) >= 8:
                return

    walk(cell)
    return links


def parse_wiki_version_guide(root: Element) -> list[dict[str, str]]:
    """Extract the official version color guide rows from the Wiki intro table."""
    guide: list[dict[str, str]] = []
    for table in root.find_all({"table"}):
        header_text = table.text()
        if "バージョン識別色表" not in header_text:
            continue
        for tr in table.find_all({"tr"}):
            cells = [c for c in tr.children if isinstance(c, Element) and c.tag in {"th", "td"}]
            if len(cells) >= 2:
                color = extract_cell_background_color(cells[0])
                series = clean_text(cells[0].text())
                desc = clean_text(cells[1].text())
                if color and series:
                    guide.append({"series": series, "color": color, "description": desc})
        if guide:
            break
    return guide


def deterministic_wiki_id(
    category: str,
    name: str,
    existing_by_cat_name: dict[tuple[str, str], str],
    existing_by_name: dict[str, list[str]],
    used_ids: set[str],
) -> str:
    key = (category, name)
    if key in existing_by_cat_name and existing_by_cat_name[key] not in used_ids:
        chosen = existing_by_cat_name[key]
        used_ids.add(chosen)
        return chosen
    norm = compact_mod_name(name)
    if norm in existing_by_name:
        for cand in existing_by_name[norm]:
            if cand not in used_ids:
                used_ids.add(cand)
                return cand
    base = f"{category}\0{name}"
    salt = 0
    while True:
        payload = base if salt == 0 else f"{base}\0{salt}"
        digest = hashlib.sha1(payload.encode("utf-8")).hexdigest()[:12]
        if digest not in used_ids:
            used_ids.add(digest)
            return digest
        salt += 1


def parse_wiki_html(
    rendered_html: str,
    existing_wiki_mods: list[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    existing_by_cat_name: dict[tuple[str, str], str] = {}
    existing_by_name: dict[str, list[str]] = {}
    for mod in existing_wiki_mods or []:
        mid = str(mod.get("id") or "")
        if not mid or mid.startswith("live-"):
            continue
        existing_by_cat_name[(str(mod.get("category") or ""), str(mod.get("name") or ""))] = mid
        existing_by_name.setdefault(compact_mod_name(mod.get("name")), []).append(mid)

    used_ids: set[str] = set()
    root = parse_html(rendered_html)
    version_guide = parse_wiki_version_guide(root)

    records: list[dict[str, Any]] = []
    category = "MOD一覧"
    source_order = 0

    for el in root.iter_elements():
        if el.tag == "h2":
            heading = re.sub(r"\s*\[(?:編集|ソースを編集|\s*\|)+\]\s*$", "", el.text()).strip()
            heading = re.sub(r"\s*\[編集\]\s*$", "", heading).strip()
            if heading:
                category = heading
            continue

        if el.tag != "table" or "wikitable" not in el.classes:
            continue

        # Collect direct tr rows (under table or tbody/thead)
        rows: list[Element] = []
        for child in el.children:
            if isinstance(child, Element):
                if child.tag == "tr":
                    rows.append(child)
                elif child.tag in {"tbody", "thead"}:
                    rows.extend(c for c in child.children if isinstance(c, Element) and c.tag == "tr")

        if not rows:
            continue

        first_cells = [c for c in rows[0].children if isinstance(c, Element) and c.tag in {"th", "td"}]
        header = " ".join(c.text() for c in first_cells)
        if "MOD名" not in header or "Version" not in header:
            continue

        subcategory = "その他"
        inherited_loaders: list[str] = []

        for row in rows[1:]:
            cells = [c for c in row.children if isinstance(c, Element) and c.tag in {"th", "td"}]
            if len(cells) == 1:
                label = cells[0].text()
                if label.startswith("■"):
                    subcategory = re.sub(r"^■\s*", "", label)
                continue
            if len(cells) < 5:
                continue

            name_cell = cells[0]
            lines_without_modtag = name_cell.text(
                preserve_lines=True,
                skip_tags={"style", "script", "link"},
                skip_classes={"noprint", "modtag"},
            ).split("\n")
            first_line = lines_without_modtag[0] if lines_without_modtag else ""
            has_branch = bool(BRANCH_PREFIX_RE.match(first_line))
            is_child = has_branch or ("HASEI" in name_cell.classes)

            name = clean_text(BRANCH_PREFIX_RE.sub("", first_line)).strip("/｜ ").strip()
            if not name or len(name) > 160:
                for a in name_cell.find_all({"a"}):
                    lbl = clean_text(a.text())
                    if lbl and not re.search(r"Wiki内解説|日本語化|対応版|配布|公式|こちら|編集", lbl):
                        name = clean_text(BRANCH_PREFIX_RE.sub("", lbl))
                        break
            if not name or name in {"MOD名", "名称未取得"}:
                continue

            tag_loaders, prereqs, tag_versions = extract_modtags(name_cell)
            text_loaders = extract_loaders_from_text(name_cell.text())
            explicit_loaders = list(dict.fromkeys([*tag_loaders, *text_loaders]))
            explicit_loaders.sort(key=lambda x: LOADER_ORDER.index(x) if x in LOADER_ORDER else 99)

            if explicit_loaders:
                loaders = explicit_loaders
                loader_source = "explicit"
            elif is_child and inherited_loaders:
                loaders = list(inherited_loaders)
                loader_source = "inherited"
            else:
                loaders = ["Forge"]
                loader_source = "default"

            if not is_child:
                inherited_loaders = list(loaders)

            ver_cell = cells[-1]
            version = ver_cell.text() or "記載なし"
            cell_versions = [m.group(0) for m in WIKI_VER_TOKEN_RE.finditer(version)]
            combined_versions = sort_versions_desc([*cell_versions, *tag_versions])
            version_color = extract_cell_background_color(ver_cell)

            smp_raw = cells[3].text() or "－"
            multiplayer = smp_raw.replace("〇", "○")

            source_order += 1
            mod_id = deterministic_wiki_id(category, name, existing_by_cat_name, existing_by_name, used_ids)

            record: dict[str, Any] = {
                "id": mod_id,
                "name": name,
                "description": cells[1].text(),
                "author": cells[2].text() or "不明",
                "multiplayer": multiplayer,
                "version": version,
                "versionColor": version_color,
                "versions": combined_versions if combined_versions else [version],
                "loaders": loaders,
                "loaderSource": loader_source,
                "category": category,
                "subcategory": subcategory,
                "links": extract_links_from_cell(name_cell),
                "sourceOrder": source_order,
            }
            if prereqs:
                record["prerequisites"] = prereqs
            records.append(record)

    return records, version_guide


def fetch_wiki_snapshot(existing_wiki_mods: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    parse_qs = urllib.parse.urlencode(
        {
            "action": "parse",
            "pageid": str(WIKI_PAGE_ID),
            "prop": "text|revid",
            "format": "json",
            "formatversion": "2",
        }
    )
    rev_qs = urllib.parse.urlencode(
        {
            "action": "query",
            "pageids": str(WIKI_PAGE_ID),
            "prop": "revisions",
            "rvprop": "timestamp|ids",
            "format": "json",
            "formatversion": "2",
        }
    )
    parsed = http_get_json(f"{WIKI_API_URL}?{parse_qs}", timeout=40.0)
    queried = http_get_json(f"{WIKI_API_URL}?{rev_qs}", timeout=25.0)

    rendered_html = parsed.get("parse", {}).get("text", "")
    mods, version_guide = parse_wiki_html(rendered_html, existing_wiki_mods)
    if len(mods) < 400:
        raise RuntimeError(f"Unexpectedly few Wiki mods parsed: {len(mods)}")

    rev = (queried.get("query", {}).get("pages") or [{}])[0].get("revisions", [{}])[0]
    rev_id = rev.get("revid") or parsed.get("parse", {}).get("revid")
    rev_ts = rev.get("timestamp") or utc_now_iso()

    meta: dict[str, Any] = {
        "sourceTitle": "Minecraft Japan Wiki — MOD一覧",
        "sourceUrl": WIKI_SOURCE_URL,
        "pageId": WIKI_PAGE_ID,
        "revisionId": rev_id,
        "revisionTimestamp": rev_ts,
        "fetchedAt": utc_now_iso(),
        "license": "Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)",
        "licenseUrl": "https://creativecommons.org/licenses/by-nc-sa/4.0/deed.ja",
        "notice": "Loader表記がない項目は、Wikiの掲載方針に基づきForgeとして分類しています。",
    }
    if version_guide:
        meta["versionGuide"] = version_guide

    return {"meta": meta, "mods": mods}


# ---------------------------------------------------------------------------
# Step 2: Modrinth fetch, plain-ja-v2 translation, and Wiki enrichment
# ---------------------------------------------------------------------------


def map_modrinth_category(categories: list[str]) -> str:
    cats = {c.lower() for c in categories}
    if "library" in cats:
        return CATEGORY_BASE
    if "optimization" in cats:
        return CATEGORY_SYSTEM
    if "mobs" in cats:
        return CATEGORY_MOBS
    if "worldgen" in cats or "food" in cats:
        return CATEGORY_WORLD
    if "equipment" in cats:
        return CATEGORY_EQUIPMENT
    if "transportation" in cats:
        return CATEGORY_TRANSPORT
    if cats & {"technology", "storage", "utility", "social", "management", "economy"}:
        return CATEGORY_UTILITY
    if "magic" in cats:
        return CATEGORY_COMPLEX_LARGE
    if "adventure" in cats:
        return CATEGORY_COMPLEX_MEDIUM
    if "game-mechanics" in cats:
        return CATEGORY_GAMEPLAY_1
    return CATEGORY_DECORATION


def plain_ja_v2(text: str) -> str:
    """Normalize polite Japanese machine translations into concise Wiki-style plain prose."""
    s = clean_text(text)
    if not s:
        return s

    # Normalize Minecraft terminology
    s = re.sub(r"\b[Mm]ods?\b", "MOD", s)
    s = re.sub(r"モッド", "MOD", s)
    s = re.sub(r"マインクラフト", "Minecraft", s)
    s = re.sub(r"コブルモン", "Cobblemon", s)
    s = re.sub(r"アイリス\s*シェーダー?", "Iris Shaders", s)
    s = re.sub(r"フライホイール", "Flywheel", s)
    s = re.sub(r"リソース\s+パック", "リソースパック", s)
    s = re.sub(r"データ\s+パック", "データパック", s)
    s = re.sub(r"シェーダ(?!ー)", "シェーダー", s)
    s = re.sub(r"ですが、", "だが、", s)

    # Convert polite sentence endings to plain form before 。/！/!/? or end of string
    end = r"(?=[。！!\?？]|$)"
    replacements = [
        (r"ではありません" + end, "ではない"),
        (r"ありません" + end, "ない"),
        (r"できました" + end, "できた"),
        (r"ました" + end, "た"),
        (r"でした" + end, "だった"),
        (r"きません" + end, "かない"),
        (r"ぎません" + end, "がない"),
        (r"しません" + end, "しない"),
        (r"ちません" + end, "たない"),
        (r"びません" + end, "ばない"),
        (r"みません" + end, "まない"),
        (r"りません" + end, "らない"),
        (r"いません" + end, "わない"),
        (r"ません" + end, "ない"),
        (r"できます" + end, "できる"),
        (r"やってきます" + end, "やってくる"),
        (r"てきます" + end, "てくる"),
        (r"いたします" + end, "する"),
        (r"します" + end, "する"),
        (r"しましょう" + end, "しよう"),
        (r"てください" + end, "てほしい"),
        (r"います" + end, "いる"),
        (r"えます" + end, "える"),
        (r"けます" + end, "ける"),
        (r"せます" + end, "せる"),
        (r"てます" + end, "てる"),
        (r"べます" + end, "べる"),
        (r"めます" + end, "める"),
        (r"れます" + end, "れる"),
        (r"きます" + end, "く"),
        (r"ぎます" + end, "ぐ"),
        (r"ちます" + end, "つ"),
        (r"びます" + end, "ぶ"),
        (r"みます" + end, "む"),
        (r"ります" + end, "る"),
        (r"われます" + end, "われる"),
        (r"です" + end, ""),
    ]
    for pattern, repl in replacements:
        s = re.sub(pattern, repl, s)

    s = re.sub(r"!+", "！", s)
    s = re.sub(r"\?+", "？", s)
    s = re.sub(r"\s+([。、！？])", r"\1", s)
    if s and s[-1] not in "。！？!?)）]】」":
        s += "。"
    return s


def translate_en_to_plain_ja(text: str) -> tuple[str, bool]:
    """Translate English mod summary to plain Japanese using Google Translate GTX endpoint."""
    src = clean_text(text)
    if not src:
        return "", True
    # Already contains Japanese kana/kanji
    if re.search(r"[\u3040-\u30ff]", src):
        return plain_ja_v2(src), True

    qs = urllib.parse.urlencode(
        {
            "client": "gtx",
            "sl": "en",
            "tl": "ja",
            "dt": "t",
            "q": src,
        }
    )
    try:
        payload = http_get_json(f"{GTRANSLATE_URL}?{qs}", timeout=15.0, retries=3, backoff=1.0)
        segments = payload[0] if isinstance(payload, list) and payload else []
        translated = "".join(seg[0] for seg in segments if isinstance(seg, list) and seg and seg[0])
        if translated:
            return plain_ja_v2(translated), True
    except Exception as exc:
        print(f"[warn] translation failed for {src[:50]!r}: {exc}", file=sys.stderr)
    return src, False


def fetch_official_mc_releases() -> set[str]:
    payload = http_get_json(f"{MODRINTH_API_URL}/tag/game_version", timeout=25.0)
    releases: set[str] = set()
    for item in payload if isinstance(payload, list) else []:
        if item.get("version_type") == "release":
            v = clean_text(item.get("version"))
            if RELEASE_MC_RE.match(v):
                releases.add(v)
    return releases


def detect_active_major_series(release_versions: set[str], version_guide: list[dict[str, str]]) -> list[str]:
    """Determine the top 4 major Minecraft version series (e.g. ['26.x', '1.21.x', '1.20.x', '1.19.x'])."""
    ordered_releases = sort_versions_desc(list(release_versions))
    seen: list[str] = []
    for v in ordered_releases:
        s = major_series_of(v)
        if s and s not in seen:
            seen.append(s)
        if len(seen) >= 5:
            break

    # If the Wiki's version color guide explicitly names the top series, respect its top 3 ordering
    guide_series: list[str] = []
    for row in version_guide:
        s = clean_text(row.get("series"))
        if s and s not in guide_series:
            guide_series.append(s)
    if len(guide_series) >= 3:
        merged = list(guide_series)
        for s in seen:
            if s not in merged:
                merged.append(s)
        return merged[:4]
    return seen[:4] if seen else ["26.x", "1.21.x", "1.20.x", "1.19.x"]


def modrinth_slug_from_links(links: list[dict[str, str]]) -> str:
    for link in links:
        try:
            parsed = urllib.parse.urlparse(link.get("url", ""))
            if parsed.hostname and parsed.hostname.lower().endswith("modrinth.com"):
                m = re.match(r"^/mod/([^/?#]+)", urllib.parse.unquote(parsed.path), re.IGNORECASE)
                if m:
                    return m.group(1).lower()
        except Exception:
            continue
    return ""


def fetch_modrinth_and_enrich_wiki(
    wiki_mods: list[dict[str, Any]],
    existing_modrinth_mods: list[dict[str, Any]] | None,
    release_versions: set[str],
    active_series: list[str],
    candidate_limit: int = 1000,
) -> dict[str, Any]:
    # Build cache from existing modrinth.json
    prev_by_pid: dict[str, dict[str, Any]] = {}
    prev_trans_by_en: dict[str, str] = {}
    for item in existing_modrinth_mods or []:
        pid = str(item.get("projectId") or "")
        orig = clean_text(item.get("descriptionOriginal"))
        ja = clean_text(item.get("description"))
        if pid:
            prev_by_pid[pid] = item
        if orig and ja and item.get("descriptionLanguage") == "ja":
            prev_trans_by_en[orig] = ja

    # Fetch top candidate_limit mods from Modrinth search API
    hits: list[dict[str, Any]] = []
    facets = json.dumps([["project_type:mod"]])
    for offset in range(0, candidate_limit, 100):
        batch_limit = min(100, candidate_limit - offset)
        qs = urllib.parse.urlencode(
            {
                "limit": str(batch_limit),
                "offset": str(offset),
                "index": "downloads",
                "facets": facets,
            }
        )
        page = http_get_json(f"{MODRINTH_API_URL}/search?{qs}", timeout=30.0)
        batch = page.get("hits") if isinstance(page, dict) else []
        if not batch:
            break
        hits.extend(batch)

    # Index Wiki mods by name keys AND Modrinth slug for deduplication & enrichment
    wiki_by_key: dict[str, list[dict[str, Any]]] = {}
    wiki_by_slug: dict[str, list[dict[str, Any]]] = {}
    seen_wiki_keys: set[str] = set()
    for wmod in wiki_mods:
        for k in mod_name_keys(wmod["name"]):
            seen_wiki_keys.add(k)
            wiki_by_key.setdefault(k, []).append(wmod)
        slug = modrinth_slug_from_links(wmod.get("links") or [])
        if slug:
            wiki_by_slug.setdefault(slug, []).append(wmod)

    added_mods: list[dict[str, Any]] = []
    duplicate_count = 0
    seen_keys = set(seen_wiki_keys)
    to_translate: list[tuple[int, str]] = []

    for hit in hits:
        title = clean_text(hit.get("title") or hit.get("slug") or "")
        slug = clean_text(hit.get("slug") or "").lower()
        project_id = clean_text(hit.get("project_id") or "")
        if not title or not project_id:
            continue

        raw_versions = [clean_text(v) for v in (hit.get("versions") or [])]
        rel_vers = sort_versions_desc([v for v in raw_versions if v in release_versions or RELEASE_MC_RE.match(v)])
        if not rel_vers and raw_versions:
            rel_vers = sort_versions_desc(raw_versions[:5])

        downloads = int(hit.get("downloads") or 0)
        date_modified = clean_text(hit.get("date_modified") or "")

        keys = mod_name_keys(title)
        matched_wiki: list[dict[str, Any]] = []
        if slug and slug in wiki_by_slug:
            matched_wiki.extend(wiki_by_slug[slug])
        for k in keys:
            if k in wiki_by_key:
                for wm in wiki_by_key[k]:
                    if wm not in matched_wiki:
                        matched_wiki.append(wm)

        is_dup = bool(matched_wiki) or any(k in seen_keys for k in keys)
        if is_dup:
            duplicate_count += 1
            # Enrich matched Wiki mods with Modrinth multi-version history, downloads & projectId!
            for wm in matched_wiki:
                merged_vers = sort_versions_desc([*(wm.get("versions") or []), *rel_vers])
                if merged_vers:
                    wm["versions"] = merged_vers
                if downloads > int(wm.get("downloads") or 0):
                    wm["downloads"] = downloads
                if not wm.get("projectId"):
                    wm["projectId"] = project_id
                if date_modified and not wm.get("sourceUpdated"):
                    wm["sourceUpdated"] = date_modified
            continue

        for k in keys:
            seen_keys.add(k)

        cat_tags = [str(c).lower() for c in (hit.get("categories") or []) + (hit.get("display_categories") or [])]
        loaders = [MODRINTH_TO_LOADER[c] for c in cat_tags if c in MODRINTH_TO_LOADER]
        loaders = list(dict.fromkeys(loaders))
        loaders.sort(key=lambda x: LOADER_ORDER.index(x) if x in LOADER_ORDER else 99)
        if not loaders:
            loaders = ["その他"]

        prev = prev_by_pid.get(project_id)
        category = str(prev["category"]) if (prev and prev.get("category")) else map_modrinth_category(cat_tags)

        client_side = str(hit.get("client_side") or "")
        server_side = str(hit.get("server_side") or "")
        multiplayer = (
            "○"
            if client_side in {"required", "optional"} and server_side in {"required", "optional"}
            else "－"
        )

        latest_version = rel_vers[0] if rel_vers else "記載なし"
        version_color = infer_version_color(latest_version, active_series)
        desc_en = clean_text(hit.get("description") or "")

        cached_ja = ""
        if prev and clean_text(prev.get("descriptionOriginal")) == desc_en and prev.get("descriptionLanguage") == "ja":
            cached_ja = clean_text(prev.get("description"))
        elif desc_en in prev_trans_by_en:
            cached_ja = prev_trans_by_en[desc_en]

        idx = len(added_mods)
        source_order = idx + 1
        record: dict[str, Any] = {
            "id": f"modrinth-{project_id.lower()}",
            "name": title,
            "description": cached_ja or desc_en,
            "author": clean_text(hit.get("author") or "不明"),
            "multiplayer": multiplayer,
            "version": latest_version,
            "versionColor": version_color,
            "versions": rel_vers if rel_vers else [latest_version],
            "loaders": loaders,
            "loaderSource": "modrinth",
            "category": category,
            "subcategory": "Modrinth追加MOD",
            "links": [
                {
                    "label": "Modrinth",
                    "url": f"https://modrinth.com/mod/{slug or project_id}",
                }
            ],
            "sourceOrder": source_order,
            "dataSource": "Modrinth",
            "downloads": downloads,
            "projectId": project_id,
            "sourceUpdated": date_modified,
            "descriptionOriginal": desc_en,
            "descriptionLanguage": "ja" if cached_ja else "en",
        }
        added_mods.append(record)
        if not cached_ja and desc_en:
            to_translate.append((idx, desc_en))

    print(
        f"[modrinth] candidates={len(hits)} duplicates={duplicate_count} added={len(added_mods)} "
        f"cached_ja={len(added_mods) - len(to_translate)} need_translate={len(to_translate)}",
        flush=True,
    )

    failed_translations = 0
    if to_translate:
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            future_map = {pool.submit(translate_en_to_plain_ja, en): idx for idx, en in to_translate}
            for fut in concurrent.futures.as_completed(future_map):
                idx = future_map[fut]
                ja_text, ok = fut.result()
                if ok and ja_text:
                    added_mods[idx]["description"] = ja_text
                    added_mods[idx]["descriptionLanguage"] = "ja"
                else:
                    failed_translations += 1

    translated_count = sum(1 for m in added_mods if m.get("descriptionLanguage") == "ja")
    now_iso = utc_now_iso()
    meta = {
        "sourceTitle": "Modrinth — Mods",
        "sourceUrl": "https://modrinth.com/mods",
        "apiUrl": f"{MODRINTH_API_URL}/search",
        "fetchedAt": now_iso,
        "sort": "downloads",
        "candidateLimit": candidate_limit,
        "candidateCount": len(hits),
        "duplicateCount": duplicate_count,
        "addedCount": len(added_mods),
        "notice": "Modrinthのダウンロード数上位候補から、Wiki掲載名との重複を除いて追加しています。",
        "translation": {
            "language": "ja",
            "style": "plain",
            "normalizer": "plain-ja-v2",
            "translatedCount": translated_count,
            "failedCount": failed_translations,
            "translatedAt": now_iso,
        },
    }
    return {"meta": meta, "mods": added_mods}


# ---------------------------------------------------------------------------
# Step 3: CurseForge exact-file snapshot via CFWidget API & Wiki enrichment
# ---------------------------------------------------------------------------


def curseforge_slugs_for_mod(mod: dict[str, Any]) -> list[str]:
    slugs: list[str] = []
    for link in mod.get("links") or []:
        try:
            parsed = urllib.parse.urlparse(link.get("url", ""))
            host = (parsed.hostname or "").lower()
            if host not in {"www.curseforge.com", "legacy.curseforge.com", "curseforge.com"}:
                continue
            m = re.match(r"^/minecraft/mc-mods/([^/?#]+)", parsed.path, re.IGNORECASE)
            if m:
                slug = m.group(1).lower()
                if slug not in slugs:
                    slugs.append(slug)
        except Exception:
            continue
    return slugs


def fetch_cfwidget_project(slug: str) -> tuple[str, dict[str, Any] | None]:
    url = f"{CFWIDGET_API_URL}/{urllib.parse.quote(slug)}"
    try:
        data = http_get_json(url, timeout=20.0, retries=2, backoff=1.2)
        if isinstance(data, dict) and data.get("files") is not None:
            return slug, data
    except Exception:
        pass
    return slug, None


def choose_best_cf_file(candidates: list[dict[str, Any]]) -> dict[str, Any]:
    """Pick the latest release file (preferring release > beta > alpha, then newest uploaded_at)."""
    type_rank = {"release": 3, "beta": 2, "alpha": 1}
    return max(
        candidates,
        key=lambda f: (
            type_rank.get(str(f.get("type") or "").lower(), 0),
            str(f.get("uploaded_at") or ""),
            int(f.get("id") or 0),
        ),
    )


def build_curseforge_snapshot(
    wiki_mods: list[dict[str, Any]],
    release_versions: set[str],
    existing_cf_snapshot: dict[str, Any] | None = None,
    workers: int = 8,
) -> dict[str, Any]:
    mod_slugs: dict[str, list[str]] = {}
    unique_slugs: list[str] = []
    seen_slugs: set[str] = set()

    for mod in wiki_mods:
        slugs = curseforge_slugs_for_mod(mod)
        if slugs:
            mod_slugs[mod["id"]] = slugs
            for s in slugs:
                if s not in seen_slugs:
                    seen_slugs.add(s)
                    unique_slugs.append(s)

    print(f"[curseforge] fetching {len(unique_slugs)} unique CurseForge slugs via CFWidget...", flush=True)
    fetched_projects: dict[str, dict[str, Any]] = {}
    failed_slugs: set[str] = set()

    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(fetch_cfwidget_project, slug): slug for slug in unique_slugs}
        done_count = 0
        for fut in concurrent.futures.as_completed(futures):
            slug, payload = fut.result()
            done_count += 1
            if payload is not None:
                fetched_projects[slug] = payload
            else:
                failed_slugs.add(slug)
            if done_count % 100 == 0 or done_count == len(unique_slugs):
                print(
                    f"[curseforge] progress {done_count}/{len(unique_slugs)} "
                    f"(ok={len(fetched_projects)}, failed={len(failed_slugs)})",
                    flush=True,
                )

    # Index previous snapshot entries by projectSlug so transient CFWidget failures retain prior file IDs
    prev_by_slug: dict[str, tuple[dict[str, Any], list[dict[str, Any]]]] = {}
    prev_mods_map = (existing_cf_snapshot or {}).get("mods") or {}
    if isinstance(prev_mods_map, dict):
        for rec in prev_mods_map.values():
            if not isinstance(rec, dict):
                continue
            projs = {p.get("slug"): p for p in (rec.get("projects") or []) if isinstance(p, dict) and p.get("slug")}
            for f in rec.get("files") or []:
                pslug = f.get("projectSlug")
                if pslug and pslug in projs:
                    entry = prev_by_slug.setdefault(pslug, (projs[pslug], []))
                    entry[1].append(f)

    cf_mods_out: dict[str, Any] = {}
    expected_combos = 0
    exact_combos = 0

    for mod in wiki_mods:
        mid = mod["id"]
        slugs = mod_slugs.get(mid)
        if not slugs:
            continue

        projects_list: list[dict[str, Any]] = []
        # Map (loader, mc_version) -> list of (slug, raw_file)
        combo_candidates: dict[tuple[str, str], list[tuple[str, dict[str, Any]]]] = {}
        fallback_files_by_combo: dict[tuple[str, str], dict[str, Any]] = {}
        cf_release_versions: list[str] = []
        cf_downloads = 0
        cf_explicit_loaders: set[str] = set()

        for slug in slugs:
            payload = fetched_projects.get(slug)
            if payload:
                proj_url = f"https://www.curseforge.com/minecraft/mc-mods/{slug}"
                projects_list.append(
                    {
                        "slug": slug,
                        "id": payload.get("id"),
                        "title": clean_text(payload.get("title") or slug),
                        "url": proj_url,
                    }
                )
                dl_total = int((payload.get("downloads") or {}).get("total") or 0)
                if dl_total > cf_downloads:
                    cf_downloads = dl_total

                for f in payload.get("files") or []:
                    tags = [clean_text(t) for t in (f.get("versions") or [])]
                    file_loaders = [CF_TAG_TO_LOADER[t.lower()] for t in tags if t.lower() in CF_TAG_TO_LOADER]
                    file_vers = [t for t in tags if t in release_versions or RELEASE_MC_RE.match(t)]
                    if not file_vers:
                        continue
                    cf_release_versions.extend(file_vers)
                    # If an older Forge-only CurseForge file didn't tag loader explicitly, infer if single-loader mod
                    if not file_loaders and mod.get("loaders") == ["Forge"]:
                        file_loaders = ["Forge"]
                    else:
                        cf_explicit_loaders.update(file_loaders)

                    for fl in file_loaders:
                        for fv in file_vers:
                            combo_candidates.setdefault((fl, fv), []).append((slug, f))
            elif slug in prev_by_slug:
                pinfo, pfiles = prev_by_slug[slug]
                projects_list.append(pinfo)
                for pf in pfiles:
                    l_name = str(pf.get("loader") or "")
                    v_name = str(pf.get("version") or "")
                    if l_name and v_name:
                        fallback_files_by_combo.setdefault((l_name, v_name), pf)
                        if v_name in release_versions or RELEASE_MC_RE.match(v_name):
                            cf_release_versions.append(v_name)

        if not projects_list:
            continue

        # Enrich Wiki mod versions and downloads from CurseForge metadata too
        if cf_release_versions:
            mod["versions"] = sort_versions_desc([*(mod.get("versions") or []), *cf_release_versions])
        if cf_downloads > int(mod.get("downloads") or 0):
            mod["downloads"] = cf_downloads

        target_loaders = [l for l in (mod.get("loaders") or []) if l not in {"不要", "その他"}]
        for extra_loader in cf_explicit_loaders:
            if extra_loader not in target_loaders and mod.get("loaderSource") == "default":
                target_loaders.append(extra_loader)
        if mod.get("loaderSource") == "default" and len(target_loaders) > 1:
            target_loaders.sort(key=lambda x: LOADER_ORDER.index(x) if x in LOADER_ORDER else 99)
            mod["loaders"] = target_loaders

        target_versions = [v for v in (mod.get("versions") or []) if v and v != "記載なし"]

        selected_files: list[dict[str, Any]] = []
        for loader in target_loaders:
            for ver in target_versions:
                expected_combos += 1
                cands = combo_candidates.get((loader, ver))
                if cands:
                    # Prefer the primary (first) CurseForge slug when multiple links exist
                    primary_slug = cands[0][0]
                    slug_cands = [f for s, f in cands if s == primary_slug]
                    best = choose_best_cf_file(slug_cands)
                    fid = int(best["id"])
                    file_entry: dict[str, Any] = {
                        "loader": loader,
                        "version": ver,
                        "fileId": fid,
                        "filename": clean_text(best.get("name") or ""),
                        "projectSlug": primary_slug,
                    }
                    rel_type = clean_text(best.get("type") or "release").lower()
                    if rel_type and rel_type != "release":
                        file_entry["releaseType"] = rel_type
                    selected_files.append(file_entry)
                    exact_combos += 1
                elif (loader, ver) in fallback_files_by_combo:
                    selected_files.append(fallback_files_by_combo[(loader, ver)])
                    exact_combos += 1

        cf_mods_out[mid] = {
            "projects": projects_list,
            "files": selected_files,
        }

    meta = {
        "source": "CurseForge file-ID snapshot for exact Loader/Version matches",
        "fetchedAt": utc_now_iso(),
        "projectCount": len(unique_slugs),
        "failedProjectCount": len(failed_slugs),
        "modCount": len(cf_mods_out),
        "expectedCombinationCount": expected_combos,
        "exactCombinationCount": exact_combos,
    }
    return {"meta": meta, "mods": cf_mods_out}


# ---------------------------------------------------------------------------
# Output writers
# ---------------------------------------------------------------------------


def load_existing_json(path: pathlib.Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}


def write_snapshot_pair(json_path: pathlib.Path, js_path: pathlib.Path, global_var: str, payload: dict[str, Any]) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    json_path.write_text(serialized + "\n", encoding="utf-8")
    js_path.write_text(f"window.{global_var}={serialized};\n", encoding="utf-8")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Update Wiki, Modrinth, and CurseForge snapshots for MOD FINDER")
    parser.add_argument("--candidate-limit", type=int, default=1000, help="Modrinth top download candidates (default: 1000)")
    parser.add_argument("--cf-workers", type=int, default=8, help="Concurrent CFWidget workers (default: 8)")
    parser.add_argument("--skip-curseforge", action="store_true", help="Keep existing CurseForge snapshot")
    parser.add_argument("--dry-run", action="store_true", help="Fetch and validate without writing data/ files")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    existing_wiki = load_existing_json(DATA_DIR / "mods.json")
    existing_modrinth = load_existing_json(DATA_DIR / "modrinth.json")
    existing_cf = load_existing_json(DATA_DIR / "curseforge-files.json")

    print("[1/3] Fetching Minecraft Japan Wiki MOD list...", flush=True)
    wiki_snapshot = fetch_wiki_snapshot(existing_wiki.get("mods"))
    wiki_mods = wiki_snapshot["mods"]
    version_guide = wiki_snapshot["meta"].get("versionGuide") or []
    print(
        f"[wiki] revision={wiki_snapshot['meta'].get('revisionId')} mods={len(wiki_mods)}",
        flush=True,
    )

    print("[2/3] Fetching Modrinth release tags & top mods...", flush=True)
    release_versions = fetch_official_mc_releases()
    active_series = detect_active_major_series(release_versions, version_guide)
    wiki_snapshot["meta"]["activeVersionSeries"] = active_series
    print(f"[versions] release_count={len(release_versions)} active_series={active_series}", flush=True)

    modrinth_snapshot = fetch_modrinth_and_enrich_wiki(
        wiki_mods=wiki_mods,
        existing_modrinth_mods=existing_modrinth.get("mods"),
        release_versions=release_versions,
        active_series=active_series,
        candidate_limit=args.candidate_limit,
    )

    if args.skip_curseforge and existing_cf:
        print("[3/3] Skipping CurseForge refresh (--skip-curseforge).", flush=True)
        cf_snapshot = existing_cf
    else:
        print("[3/3] Fetching CurseForge exact-file snapshot...", flush=True)
        cf_snapshot = build_curseforge_snapshot(
            wiki_mods=wiki_mods,
            release_versions=release_versions,
            existing_cf_snapshot=existing_cf,
            workers=args.cf_workers,
        )

    total_records = len(wiki_mods) + len(modrinth_snapshot["mods"])
    print(
        f"[done] total={total_records} (wiki={len(wiki_mods)} + modrinth={len(modrinth_snapshot['mods'])}), "
        f"cf_mods={cf_snapshot['meta'].get('modCount')} cf_exact={cf_snapshot['meta'].get('exactCombinationCount')}",
        flush=True,
    )

    if args.dry_run:
        print("[dry-run] Skipping file writes.", flush=True)
        return 0

    write_snapshot_pair(DATA_DIR / "mods.json", DATA_DIR / "mods-data.js", "__MOD_SNAPSHOT__", wiki_snapshot)
    write_snapshot_pair(
        DATA_DIR / "modrinth.json",
        DATA_DIR / "modrinth-data.js",
        "__MODRINTH_SNAPSHOT__",
        modrinth_snapshot,
    )
    write_snapshot_pair(
        DATA_DIR / "curseforge-files.json",
        DATA_DIR / "curseforge-files-data.js",
        "__CURSEFORGE_FILES__",
        cf_snapshot,
    )
    print("[saved] Updated data/mods.*, data/modrinth.*, and data/curseforge-files.*", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
