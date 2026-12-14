#!/usr/bin/env python3
"""白名单便携打包脚本：硬断言绝不含真实名单、数据库、缓存或敏感目录。"""
from __future__ import annotations

import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_ZIP = ROOT / "dist" / "g5l10_station_v2_portable.zip"

WHITELIST_FILES = [
    "README.md",
    "launch.py",
    "server.py",
    "bank.py",
    "stations.py",
    "store.py",
    "roster_loader.py",
    "双击试教.command",
    "双击试教.bat",
    "双击上课.command",
    "双击上课.bat",
    "data/lesson_config.json",
    "data/assessment/questions.json",
    "scripts/import_roster.py",
    "scripts/static_audit.py",
    "scripts/load_55.py",
]

WHITELIST_DIRS = [
    "static",
    "intro",
    "teacher",
]

FORBIDDEN_SUFFIXES = {".xlsx", ".xls", ".sqlite3", ".db", ".wal", ".shm", ".pyc", ".bak"}
FORBIDDEN_PARTS = {"private", "__pycache__", ".git", ".venv-e2e", "dist"}


def _is_forbidden(rel: Path) -> bool:
    if rel.name == ".DS_Store" or rel.name.startswith("._"):
        return True
    if rel.suffix.lower() in FORBIDDEN_SUFFIXES:
        return True
    if any(part in FORBIDDEN_PARTS for part in rel.parts):
        return True
    return False


def build_package(out_path: Path = OUT_ZIP) -> Path:
    files: list[Path] = []
    for f in WHITELIST_FILES:
        p = ROOT / f
        if not p.is_file():
            raise FileNotFoundError(f"白名单必需文件缺失: {f}")
        files.append(p)
    for d in WHITELIST_DIRS:
        dp = ROOT / d
        if not dp.is_dir():
            raise FileNotFoundError(f"白名单必需目录缺失: {d}")
        for p in sorted(dp.rglob("*")):
            if p.is_file():
                rel = p.relative_to(ROOT)
                if not _is_forbidden(rel):
                    files.append(p)

    # Deduplicate preserving order
    unique_files = list(dict.fromkeys(files))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    prefix = "g5l10_station_v2"
    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for p in unique_files:
            rel = p.relative_to(ROOT)
            assert not _is_forbidden(rel), f"禁止打包敏感/运行期文件: {rel}"
            zf.write(p, arcname=f"{prefix}/{rel.as_posix()}")

    # Hard verification pass on generated archive
    with zipfile.ZipFile(out_path, "r") as zf:
        names = zf.namelist()
        for nm in names:
            low = nm.lower()
            assert "private/" not in low, f"硬断言失败：包含 private 目录: {nm}"
            assert not low.endswith((".xlsx", ".sqlite3", ".db", ".bak")), f"硬断言失败：包含名单或数据库: {nm}"
            assert "roster.json" not in low, f"硬断言失败：包含 roster.json: {nm}"

    size_mb = out_path.stat().st_size / (1024 * 1024)
    print(f"[package_portable] PASS -> {out_path} ({len(unique_files)} 文件, {size_mb:.2f} MB)")
    return out_path


if __name__ == "__main__":
    build_package()
    sys.exit(0)
