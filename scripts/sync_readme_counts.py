#!/usr/bin/env python3
"""Synchronize record counts in README.md with current data/*.json snapshots."""

from __future__ import annotations

import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
README_PATH = ROOT / "README.md"


def main() -> int:
    mods_data = json.loads((DATA_DIR / "mods.json").read_text(encoding="utf-8"))
    mr_data = json.loads((DATA_DIR / "modrinth.json").read_text(encoding="utf-8"))
    cf_data = json.loads((DATA_DIR / "curseforge-files.json").read_text(encoding="utf-8"))

    wiki_count = len(mods_data.get("mods") or [])
    mr_mods = mr_data.get("mods") or []
    mr_count = len(mr_mods)
    total_count = wiki_count + mr_count

    mr_meta = mr_data.get("meta") or {}
    cand_count = int(mr_meta.get("candidateCount") or 1000)
    dup_count = int(mr_meta.get("duplicateCount") or 0)
    cf_exact = int((cf_data.get("meta") or {}).get("exactCombinationCount") or 0)

    if wiki_count < 400 or mr_count < 500:
        raise SystemExit(f"Validation failed: wiki={wiki_count}, modrinth={mr_count}")

    readme = README_PATH.read_text(encoding="utf-8")
    readme = re.sub(
        r"- 掲載件数: 合計[\d,]+件（Wiki [\d,]+件＋Modrinth追加[\d,]+件）",
        f"- 掲載件数: 合計{total_count:,}件（Wiki {wiki_count:,}件＋Modrinth追加{mr_count:,}件）",
        readme,
    )
    readme = re.sub(
        r"- Modrinth追加分: ダウンロード数上位[\d,]+件からWiki掲載分など[\d,]+件を重複除外",
        f"- Modrinth追加分: ダウンロード数上位{cand_count:,}件からWiki掲載分など{dup_count:,}件を重複除外",
        readme,
    )
    readme = re.sub(
        r"- Modrinth追加[\d,]+件の説明は、簡潔な日本語へ変換",
        f"- Modrinth追加{mr_count:,}件の説明は、簡潔な日本語へ変換",
        readme,
    )
    README_PATH.write_text(readme, encoding="utf-8")
    print(
        f"[validated] total={total_count:,} (wiki={wiki_count:,} + modrinth={mr_count:,}), "
        f"duplicates={dup_count:,}, cf_exact={cf_exact:,}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
