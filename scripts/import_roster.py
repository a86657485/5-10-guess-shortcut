#!/usr/bin/env python3
"""零依赖五年级 Excel 名单导入脚本（不覆盖已有 private/roster.json，除非显式传 --force）。"""
from __future__ import annotations

import argparse
import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = ROOT / "private" / "roster.json"
ALLOWED_CLASSES = ("501", "502", "503", "504")
NS = {"main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def _col_index(cell_ref: str) -> int:
    letters = "".join(ch for ch in cell_ref if ch.isalpha()).upper()
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return max(0, idx - 1)


def _read_xlsx_rows(xlsx_path: Path) -> list[tuple[str, list[list[str]]]]:
    """Minimal stdlib-only XLSX reader supporting sharedStrings & inlineStr."""
    sheets_out: list[tuple[str, list[list[str]]]] = []
    with zipfile.ZipFile(xlsx_path, "r") as zf:
        shared: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root_ss = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root_ss.findall("main:si", NS):
                parts = [t.text or "" for t in si.findall(".//main:t", NS)]
                shared.append("".join(parts))

        wb = ET.fromstring(zf.read("xl/workbook.xml"))
        rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        rel_map = {r.attrib.get("Id", ""): r.attrib.get("Target", "") for r in rels}

        for sh in wb.findall(".//main:sheet", NS):
            sh_name = sh.attrib.get("name", "")
            rid = sh.attrib.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id", "")
            target = rel_map.get(rid, "")
            if not target:
                continue
            target_path = target.lstrip("/")
            if not target_path.startswith("xl/"):
                target_path = "xl/" + target_path
            if target_path not in zf.namelist():
                continue
            s_root = ET.fromstring(zf.read(target_path))
            rows: list[list[str]] = []
            for row in s_root.findall(".//main:sheetData/main:row", NS):
                vals: dict[int, str] = {}
                max_c = 0
                for c in row.findall("main:c", NS):
                    ci = _col_index(c.attrib.get("r", "A1"))
                    max_c = max(max_c, ci)
                    ctype = c.attrib.get("t", "")
                    text = ""
                    if ctype == "s":
                        v = c.find("main:v", NS)
                        if v is not None and (v.text or "").isdigit():
                            si_idx = int(v.text)
                            text = shared[si_idx] if 0 <= si_idx < len(shared) else ""
                    elif ctype == "inlineStr":
                        text = "".join(t.text or "" for t in c.findall(".//main:t", NS))
                    else:
                        v = c.find("main:v", NS)
                        text = (v.text or "") if v is not None else ""
                    vals[ci] = text.strip()
                if vals:
                    rows.append([vals.get(i, "") for i in range(max_c + 1)])
            sheets_out.append((sh_name, rows))
    return sheets_out


def _norm_class(text: str) -> str:
    m = re.search(r"(50[1-4])", text or "")
    if m:
        return m.group(1)
    m2 = re.search(r"五[（(]?([1-4])[)）]?班?", text or "")
    if m2:
        return "50" + m2.group(1)
    return ""


def parse_roster_xlsx(xlsx_path: Path) -> list[dict[str, str]]:
    sheets = _read_xlsx_rows(xlsx_path)
    students: list[dict[str, str]] = []
    seen_per_class: dict[str, set[str]] = {c: set() for c in ALLOWED_CLASSES}

    for sh_name, rows in sheets:
        sheet_cls = _norm_class(sh_name)
        header_cls_col = -1
        header_name_col = -1
        for r in rows[:3]:
            for idx, cell in enumerate(r):
                if "班" in cell and header_cls_col < 0:
                    header_cls_col = idx
                if "姓名" in cell or cell == "名字":
                    header_name_col = idx

        for r in rows:
            if not any(x.strip() for x in r):
                continue
            cls = sheet_cls
            name = ""
            if header_cls_col >= 0 and header_cls_col < len(r):
                c_try = _norm_class(r[header_cls_col])
                if c_try:
                    cls = c_try
            if not cls:
                for cell in r:
                    c_try = _norm_class(cell)
                    if c_try:
                        cls = c_try
                        break
            if header_name_col >= 0 and header_name_col < len(r):
                name = r[header_name_col].strip()
            else:
                for cell in r:
                    s = cell.strip()
                    if re.fullmatch(r"[\u4e00-\u9fff·]{2,5}", s) and "姓名" not in s and "班级" not in s:
                        name = s
                        break
            if cls in ALLOWED_CLASSES and name and name not in ("姓名", "学生姓名", "名字"):
                if name not in seen_per_class[cls]:
                    seen_per_class[cls].add(name)
                    seq = len(seen_per_class[cls])
                    students.append({"id": f"{cls}-{seq:02d}", "classId": cls, "name": name})
    students.sort(key=lambda x: (x["classId"], x["id"]))
    return students


def import_roster(xlsx_path: Path, out_path: Path = DEFAULT_OUT, force: bool = False) -> tuple[bool, str]:
    if out_path.is_file() and not force:
        return False, f"已有正式名单 {out_path}，按安全规则不覆盖（如需强制覆盖请传 --force）。"
    if not xlsx_path.is_file():
        return False, f"未找到名单表格：{xlsx_path}"
    students = parse_roster_xlsx(xlsx_path)
    if not students:
        return False, f"未从 {xlsx_path} 解析出有效 501–504 学生名单。"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps({"students": students}, ensure_ascii=False, indent=2), encoding="utf-8")
    return True, f"成功导入 {len(students)} 名学生至 {out_path}"


def main() -> int:
    ap = argparse.ArgumentParser(description="导入五年级班级姓名名单 (.xlsx -> private/roster.json)")
    ap.add_argument("xlsx", help="Excel 名单路径")
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    ap.add_argument("--force", action="store_true", help="强制覆盖已有名单")
    args = ap.parse_args()
    ok, msg = import_roster(Path(args.xlsx), Path(args.out), force=args.force)
    print("[import_roster]", msg)
    return 0 if ok or (not args.force and Path(args.out).is_file()) else 1


if __name__ == "__main__":
    sys.exit(main())
