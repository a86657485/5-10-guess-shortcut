#!/usr/bin/env python3
"""双启动入口：试教模式（127.0.0.1 虚构名单）与正式上课模式（0.0.0.0 局域网 + 自动导入名单不覆盖）。"""
from __future__ import annotations

import argparse
import os
import socket
import sys
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.import_roster import import_roster
from server import Application, CLASSROOM_READY, FORBIDDEN_PORTS, make_server


def detect_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return "127.0.0.1"


def find_free_port(preferred: int) -> int:
    port = preferred
    for _ in range(30):
        if port in FORBIDDEN_PORTS:
            port += 1
            continue
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("0.0.0.0", port))
                return port
            except OSError:
                port += 1
    raise RuntimeError("未找到可用空闲端口")


def try_auto_import_roster() -> None:
    target = ROOT / "private" / "roster.json"
    if target.is_file():
        print(f"[launch] 检测到已有正式名单：{target}（保留现有文件不覆盖）")
        return
    candidates = [
        ROOT / "五年级班级姓名名单.xlsx",
        ROOT.parent / "五年级班级姓名名单.xlsx",
        ROOT.parent.parent / "五年级班级姓名名单.xlsx",
        ROOT.parent.parent.parent / "五年级班级姓名名单.xlsx",
        ROOT.parent.parent.parent.parent / "五年级班级姓名名单.xlsx",
    ]
    for c in candidates:
        if c.is_file():
            ok, msg = import_roster(c, target, force=False)
            print("[launch]", msg)
            if ok:
                return
    print("[launch] 未找到五年级班级姓名名单.xlsx，学生仍可通过「手动登记姓名」或放置名单表后重启。")


def main() -> None:
    ap = argparse.ArgumentParser(description="五年级第10课《第10号智能驿站大追查》启动器")
    ap.add_argument("--classroom", action="store_true", help="正式上课模式（0.0.0.0 局域网开放 + 自动识别名单）")
    ap.add_argument("--port", type=int, default=0, help="指定端口（禁止 8797/8809/8766）")
    ap.add_argument("--no-browser", action="store_true", help="启动后不自动打开浏览器")
    ap.add_argument("--data-dir", default=os.getenv("G5L10_DATA_DIR") or str(ROOT / "data"))
    args = ap.parse_args()

    is_classroom = bool(args.classroom)
    host = "0.0.0.0" if is_classroom else "127.0.0.1"
    default_port = 18958 if is_classroom else 18957
    if args.port:
        if args.port in FORBIDDEN_PORTS:
            raise SystemExit(f"禁止占用保留课堂端口 {args.port}")
        port = args.port
    else:
        port = find_free_port(default_port)

    if is_classroom:
        try_auto_import_roster()

    app = Application(data_dir=args.data_dir, test_mode=not is_classroom, formal=is_classroom)
    httpd = make_server(app, host, port)
    lan_ip = detect_lan_ip()

    print("=" * 66)
    print("  五年级第 10 课《第 10 号智能驿站大追查》课堂服务已启动")
    print("=" * 66)
    if is_classroom:
        print(f"  [学生局域网入口]  http://{lan_ip}:{port}/")
        print(f"  [独立课堂导入]    http://{lan_ip}:{port}/intro")
    else:
        print(f"  [试教学生入口]    http://127.0.0.1:{port}/  （仅本机 · 虚构名单）")
        print(f"  [独立课堂导入]    http://127.0.0.1:{port}/intro")
    print(f"  [教师诊断大屏]    http://127.0.0.1:{port}/teacher  （仅教师电脑可访）")
    print(f"  [全流程测试模式]  http://127.0.0.1:{port}/teacher/test.html")
    print(f"  [数据分库路径]    {app.store.db_path}")
    print(f"  [静态内存池]      {len(app.static_pool.entries)} 个文件已预热 gzip")
    print(f"  [classroomReady]  {CLASSROOM_READY}（按 Ctrl+C 停止服务）")
    print("=" * 66, flush=True)

    if not args.no_browser:
        try:
            webbrowser.open(f"http://127.0.0.1:{port}/teacher" if is_classroom else f"http://127.0.0.1:{port}/")
        except Exception:
            pass

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n[launch] 服务已安全停止。")
    finally:
        httpd.server_close()
        app.store.close()


if __name__ == "__main__":
    main()
