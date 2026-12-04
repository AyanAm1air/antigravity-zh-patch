#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Google Antigravity 纯源码安全汉化补丁引擎 (patcher.py)
====================================================
安全声明：
- 100% 仅使用 Python 官方内置标准库（os, sys, json, struct, hashlib, shutil, subprocess, argparse），
  无需 pip 安装任何第三方依赖，无任何联网下载行为，彻底杜绝供应链投毒与木马病毒风险。
- 绝不修改 Antigravity.exe 与 language_server.exe 等任何可执行二进制文件，保留官方数字签名完整。
- 自动创建 SHA-256 校验备份（app.asar.orig.bak），支持跨版本升级自动更新备份与一键无损还原。
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
DICT_FILE = os.path.join(SCRIPT_DIR, "locales", "zh-CN.json")
MAIN_INJECT_FILE = os.path.join(SCRIPT_DIR, "inject", "main-i18n.js")
PRELOAD_INJECT_FILE = os.path.join(SCRIPT_DIR, "inject", "preload-i18n.js")
BACKUP_DIR = os.path.join(SCRIPT_DIR, "backups")

PATCH_MARKER_PRELOAD_START = "/* === AGY_ZH_PATCH_START === */"
PATCH_MARKER_MAIN = 'require("./ag-zh-main");'
BLOCK_SIZE = 4 * 1024 * 1024  # Electron ASAR 标准 4MB 完整性分块大小


def sha256_file(path: str) -> str:
    """计算文件的 SHA-256 哈希值"""
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def compute_asar_integrity(data: bytes) -> Dict[str, Any]:
    """计算单个文件内容对应的 Electron ASAR SHA-256 integrity 元数据"""
    full_hash = hashlib.sha256(data).hexdigest()
    blocks: List[str] = []
    if len(data) == 0:
        blocks.append(full_hash)
    else:
        for i in range(0, len(data), BLOCK_SIZE):
            blocks.append(hashlib.sha256(data[i : i + BLOCK_SIZE]).hexdigest())
    return {
        "algorithm": "SHA256",
        "hash": full_hash,
        "blockSize": BLOCK_SIZE,
        "blocks": blocks,
    }


class AsarArchive:
    """零依赖 Chromium Pickle / Electron ASAR 归档读写器"""

    def __init__(self, asar_path: str):
        self.asar_path = asar_path
        with open(asar_path, "rb") as f:
            raw_head = f.read(16)
            if len(raw_head) < 16:
                raise ValueError(f"无效的 ASAR 文件（头部过短）: {asar_path}")
            data_size, header_size, header_obj_size, str_size = struct.unpack("<IIII", raw_head)
            if data_size != 4:
                raise ValueError(f"不支持的 ASAR Pickle 头标识 (data_size={data_size})")
            json_bytes = f.read(str_size)
            self.header: Dict[str, Any] = json.loads(json_bytes.decode("utf-8"))
            self.base_offset = 8 + header_size

    def has_file(self, rel_path: str) -> bool:
        parts = [p for p in rel_path.strip("/").split("/") if p]
        node = self.header
        for p in parts:
            files = node.get("files")
            if not isinstance(files, dict) or p not in files:
                return False
            node = files[p]
        return "files" not in node

    def read_bytes(self, rel_path: str) -> bytes:
        parts = [p for p in rel_path.strip("/").split("/") if p]
        node = self.header
        for p in parts:
            node = node["files"][p]
        if node.get("unpacked"):
            unpacked_path = self.asar_path + ".unpacked"
            disk_file = os.path.join(unpacked_path, *parts)
            with open(disk_file, "rb") as f:
                return f.read()
        offset = int(node["offset"])
        size = int(node["size"])
        with open(self.asar_path, "rb") as f:
            f.seek(self.base_offset + offset)
            return f.read(size)

    def read_text(self, rel_path: str) -> str:
        return self.read_bytes(rel_path).decode("utf-8")

    def is_patched(self) -> bool:
        if self.has_file("dist/ag-zh-main.js"):
            return True
        if self.has_file("dist/preload.js"):
            txt = self.read_bytes("dist/preload.js").decode("utf-8", errors="ignore")
            if PATCH_MARKER_PRELOAD_START in txt:
                return True
        return False

    def get_app_version(self) -> str:
        try:
            pkg = json.loads(self.read_text("package.json"))
            return str(pkg.get("version", "unknown"))
        except Exception:
            return "unknown"

    def write_repacked(self, output_path: str, overrides: Dict[str, bytes]) -> None:
        """
        将原归档与 overrides（新增或修改的相对路径 -> 字节内容）流式重打包写入 output_path。
        未修改的文件直接从源 ASAR 按块复制并保留原始元数据，极速且零失真。
        """
        new_header = copy.deepcopy(self.header)

        # 先确保所有新增或覆盖的文件节点挂载到目录树中
        for rel_path in overrides:
            parts = [p for p in rel_path.strip("/").split("/") if p]
            cur = new_header
            for p in parts[:-1]:
                files = cur.setdefault("files", {})
                cur = files.setdefault(p, {"files": {}})
            cur.setdefault("files", {})[parts[-1]] = {"size": len(overrides[rel_path]), "offset": "0"}

        # 遍历目录树，计算新的连续偏移量并收集写入计划
        # 写入计划项: ("orig", orig_offset, size) 或 ("bytes", data_bytes)
        write_plan: List[Tuple[str, Any, int]] = []
        current_offset = 0

        def walk_and_assign(node: Dict[str, Any], prefix: str = "") -> None:
            nonlocal current_offset
            files = node.get("files")
            if not isinstance(files, dict):
                return
            for name, entry in files.items():
                cur_path = f"{prefix}/{name}" if prefix else name
                if "files" in entry:
                    walk_and_assign(entry, cur_path)
                elif entry.get("unpacked"):
                    # unpacked 文件不在 asar 数据流中占偏移量
                    continue
                elif cur_path in overrides:
                    raw = overrides[cur_path]
                    entry["size"] = len(raw)
                    entry["offset"] = str(current_offset)
                    entry["integrity"] = compute_asar_integrity(raw)
                    entry.pop("unpacked", None)
                    write_plan.append(("bytes", raw, len(raw)))
                    current_offset += len(raw)
                else:
                    orig_off = int(entry["offset"])
                    sz = int(entry["size"])
                    entry["offset"] = str(current_offset)
                    write_plan.append(("orig", orig_off, sz))
                    current_offset += sz

        walk_and_assign(new_header)

        # 构造标准 Chromium Pickle 二进制头部（4字节对齐）
        header_json_bytes = json.dumps(new_header, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        str_size = len(header_json_bytes)
        aligned_str_size = (str_size + 3) & ~3
        padding_len = aligned_str_size - str_size
        header_obj_size = 4 + aligned_str_size
        header_size = 8 + aligned_str_size
        pickle_prefix = struct.pack("<IIII", 4, header_size, header_obj_size, str_size)

        tmp_path = output_path + ".agy_tmp"
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)

        with open(self.asar_path, "rb") as src_f, open(tmp_path, "wb") as dst_f:
            dst_f.write(pickle_prefix)
            dst_f.write(header_json_bytes)
            if padding_len > 0:
                dst_f.write(b"\x00" * padding_len)

            for kind, payload, sz in write_plan:
                if sz == 0:
                    continue
                if kind == "bytes":
                    dst_f.write(payload)
                else:
                    src_f.seek(self.base_offset + int(payload))
                    remaining = sz
                    while remaining > 0:
                        chunk = src_f.read(min(1024 * 1024, remaining))
                        if not chunk:
                            raise IOError(f"读取源 ASAR 数据流意外提前结束 (剩余 {remaining} 字节)")
                        dst_f.write(chunk)
                        remaining -= len(chunk)

        # 回读自检：验证新生成的 ASAR 头部能够被正常解析
        verify_arc = AsarArchive(tmp_path)
        if not verify_arc.is_patched():
            os.remove(tmp_path)
            raise RuntimeError("重打包自检未通过：未检测到注入标记")

        os.replace(tmp_path, output_path)


def detect_asar_path(custom_path: Optional[str] = None) -> str:
    """自动探测本机 Google Antigravity 的 app.asar 路径"""
    if custom_path:
        p = os.path.abspath(custom_path)
        if os.path.isdir(p):
            cand = os.path.join(p, "resources", "app.asar")
            if os.path.isfile(cand):
                return cand
            cand2 = os.path.join(p, "app.asar")
            if os.path.isfile(cand2):
                return cand2
        if os.path.isfile(p):
            return p
        raise FileNotFoundError(f"未在指定路径找到 app.asar: {custom_path}")

    candidates: List[str] = []
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    prog_files = os.environ.get("ProgramFiles", "")
    prog_files_x86 = os.environ.get("ProgramFiles(x86)", "")
    user_profile = os.path.expanduser("~")

    for base in [local_app_data, prog_files, prog_files_x86, os.path.join(user_profile, "AppData", "Local")]:
        if not base:
            continue
        candidates.append(os.path.join(base, "Programs", "antigravity", "resources", "app.asar"))
        candidates.append(os.path.join(base, "Programs", "Antigravity", "resources", "app.asar"))
        candidates.append(os.path.join(base, "Antigravity", "resources", "app.asar"))

    # macOS / Linux 兼容路径
    candidates.append("/Applications/Antigravity.app/Contents/Resources/app.asar")
    candidates.append("/opt/Antigravity/resources/app.asar")

    for c in candidates:
        if os.path.isfile(c):
            return os.path.abspath(c)

    raise FileNotFoundError(
        "未能自动找到 Antigravity 安装目录。请使用 --asar 参数手动指定 resources/app.asar 路径。"
    )


def is_antigravity_running(asar_path: Optional[str] = None) -> bool:
    """使用 Win32 原生进程快照 + 文件句柄锁双重极速检测 Antigravity.exe 是否正在运行"""
    if os.name != "nt":
        return False
    # 第一重：检测 app.asar 是否被运行中的 Electron 进程持有文件句柄锁（不修改任何字节）
    if asar_path and os.path.isfile(asar_path):
        try:
            with open(asar_path, "r+b"):
                pass
        except PermissionError:
            return True
        except OSError:
            pass
    # 第二重：Win32 Toolhelp32 进程名快照检查
    try:
        import ctypes
        from ctypes import wintypes

        TH32CS_SNAPPROCESS = 0x00000002

        class PROCESSENTRY32W(ctypes.Structure):
            _fields_ = [
                ("dwSize", wintypes.DWORD),
                ("cntUsage", wintypes.DWORD),
                ("th32ProcessID", wintypes.DWORD),
                ("th32DefaultHeapID", ctypes.c_size_t),
                ("th32ModuleID", wintypes.DWORD),
                ("cntThreads", wintypes.DWORD),
                ("th32ParentProcessID", wintypes.DWORD),
                ("pcPriClassBase", ctypes.c_long),
                ("dwFlags", wintypes.DWORD),
                ("szExeFile", wintypes.WCHAR * 260),
            ]

        kernel32 = ctypes.windll.kernel32
        snap = kernel32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
        if snap == ctypes.c_void_p(-1).value:
            return False
        try:
            pe = PROCESSENTRY32W()
            pe.dwSize = ctypes.sizeof(PROCESSENTRY32W)
            if not kernel32.Process32FirstW(snap, ctypes.byref(pe)):
                return False
            while True:
                if pe.szExeFile.lower() == "antigravity.exe":
                    return True
                if not kernel32.Process32NextW(snap, ctypes.byref(pe)):
                    break
        finally:
            kernel32.CloseHandle(snap)
        return False
    except Exception:
        return False


def stop_antigravity_processes() -> bool:
    """温和关闭正在运行的 Antigravity 客户端进程（带超时保护）"""
    if os.name != "nt":
        return False
    try:
        subprocess.run(
            ["taskkill", "/IM", "Antigravity.exe", "/T", "/F"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=8,
            check=False,
        )
        return True
    except Exception:
        return False


def build_patched_files(src_arc: AsarArchive) -> Tuple[Dict[str, bytes], Dict[str, int]]:
    """基于干净的源归档构建需要覆盖/新增的汉化文件字典"""
    for req_file in [DICT_FILE, MAIN_INJECT_FILE, PRELOAD_INJECT_FILE]:
        if not os.path.isfile(req_file):
            raise FileNotFoundError(f"缺少必要的补丁源文件: {req_file}")

    with open(DICT_FILE, "r", encoding="utf-8") as f:
        dict_obj = json.load(f)

    with open(MAIN_INJECT_FILE, "r", encoding="utf-8") as f:
        main_inject_js = f.read()

    with open(PRELOAD_INJECT_FILE, "r", encoding="utf-8") as f:
        preload_template_js = f.read()

    # 1. 构建内联了词典的 preload 注入代码（兼容 Electron sandbox: true）
    renderer_dict_json = json.dumps(
        {
            "exact": dict_obj.get("exact", {}),
            "regex": dict_obj.get("regex", []),
        },
        ensure_ascii=False,
        separators=(",", ":"),
    )
    if "__AGY_ZH_DICT_PLACEHOLDER__" not in preload_template_js:
        raise ValueError("preload-i18n.js 缺少 __AGY_ZH_DICT_PLACEHOLDER__ 占位符")
    preload_inject_js = preload_template_js.replace("__AGY_ZH_DICT_PLACEHOLDER__", renderer_dict_json)

    orig_preload = src_arc.read_text("dist/preload.js")
    if PATCH_MARKER_PRELOAD_START in orig_preload:
        orig_preload = orig_preload.split(PATCH_MARKER_PRELOAD_START)[0].rstrip() + "\n"
    patched_preload = orig_preload.rstrip() + "\n\n" + preload_inject_js.strip() + "\n"

    # 2. 在 dist/main.js 顶部 require("electron") 后注入 require("./ag-zh-main");
    orig_main = src_arc.read_text("dist/main.js")
    if PATCH_MARKER_MAIN not in orig_main:
        anchor = 'const electron_1 = require("electron");'
        if anchor in orig_main:
            patched_main = orig_main.replace(
                anchor,
                anchor + "\n" + PATCH_MARKER_MAIN,
                1,
            )
        else:
            patched_main = PATCH_MARKER_MAIN + "\n" + orig_main
    else:
        patched_main = orig_main

    # 3. 兼容 dist/menu.js 异步插入子菜单（如异步挂载 Connect to WSL 时按英文原名查找 File 菜单）
    overrides: Dict[str, bytes] = {
        "dist/ag-zh-main.js": main_inject_js.encode("utf-8"),
        "dist/ag-zh-dict.json": json.dumps(dict_obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8"),
        "dist/main.js": patched_main.encode("utf-8"),
        "dist/preload.js": patched_preload.encode("utf-8"),
    }

    if src_arc.has_file("dist/menu.js"):
        orig_menu = src_arc.read_text("dist/menu.js")
        patched_menu = orig_menu
        target_find = "const submenuItem = appMenu.items.find((item) => item.label === submenuLabel);"
        compat_find = (
            "const submenuItem = appMenu.items.find((item) => "
            "item.label === submenuLabel || item._agyOrigLabel === submenuLabel);"
        )
        if target_find in patched_menu:
            patched_menu = patched_menu.replace(target_find, compat_find, 1)

        target_view = "const viewMenuItem = appMenu.items?.find((item) => item.label === 'View');"
        compat_view = (
            "const viewMenuItem = appMenu.items?.find((item) => "
            "item.label === 'View' || item._agyOrigLabel === 'View');"
        )
        if target_view in patched_menu:
            patched_menu = patched_menu.replace(target_view, compat_view, 1)

        if patched_menu != orig_menu:
            overrides["dist/menu.js"] = patched_menu.encode("utf-8")

    stats = {
        "menu": len(dict_obj.get("menu", {})),
        "exact": len(dict_obj.get("exact", {})),
        "regex": len(dict_obj.get("regex", [])),
    }
    return overrides, stats


def ensure_clean_backup(asar_path: str) -> Tuple[str, str]:
    """
    确保拥有与当前客户端版本匹配的官方原版备份（app.asar.orig.bak）。
    - 若当前 app.asar 未打过补丁（首次安装，或客户端刚完成官方升级），自动创建/更新原版备份。
    - 若当前 app.asar 已打过补丁，则复用已有的干净备份作为重打包基底，绝不污染原版备份。
    返回: (clean_source_asar_path, app_version)
    """
    cur_arc = AsarArchive(asar_path)
    cur_ver = cur_arc.get_app_version()
    side_bak = asar_path + ".orig.bak"
    os.makedirs(BACKUP_DIR, exist_ok=True)
    ver_bak = os.path.join(BACKUP_DIR, f"app.asar.v{cur_ver}.orig.bak")
    meta_path = os.path.join(BACKUP_DIR, "backup-meta.json")

    if not cur_arc.is_patched():
        print(f"[备份] 检测到官方纯净原版 app.asar (v{cur_ver})，正在创建安全备份...")
        shutil.copy2(asar_path, side_bak)
        shutil.copy2(asar_path, ver_bak)
        orig_hash = sha256_file(side_bak)
        meta = {
            "version": cur_ver,
            "asarPath": asar_path,
            "sideBackupPath": side_bak,
            "localBackupPath": ver_bak,
            "origSize": os.path.getsize(side_bak),
            "origSha256": orig_hash,
            "backupTime": datetime.now().isoformat(timespec="seconds"),
        }
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
        print(f"[备份] 原版备份已保存: {side_bak}")
        print(f"[校验] 原版 SHA-256 : {orig_hash}")
        return side_bak, cur_ver

    # 当前 app.asar 已经打过补丁，优先寻找干净的备份基底
    for candidate in [side_bak, ver_bak]:
        if os.path.isfile(candidate):
            cand_arc = AsarArchive(candidate)
            if not cand_arc.is_patched():
                print(f"[基底] 检测到当前已安装补丁，将基于纯净原版备份 (v{cand_arc.get_app_version()}) 重新构建最新词库...")
                return candidate, cand_arc.get_app_version()

    raise RuntimeError(
        "当前 app.asar 已包含补丁，但未找到原版备份文件 (.orig.bak)。为安全起见已中止操作。"
    )


def cmd_status(asar_path: str) -> int:
    """查看当前客户端版本、补丁状态、词库统计与安全性核验"""
    arc = AsarArchive(asar_path)
    ver = arc.get_app_version()
    patched = arc.is_patched()
    side_bak = asar_path + ".orig.bak"
    running = is_antigravity_running(asar_path)

    print("=" * 64)
    print("  Google Antigravity 中文汉化补丁 · 状态与安全诊断")
    print("=" * 64)
    print(f"  目标客户端路径 : {asar_path}")
    print(f"  客户端版本号   : v{ver}")
    print(f"  客户端运行状态 : {'正在运行（安装/还原前需退出）' if running else '未运行（可直接安装/还原）'}")
    print(f"  当前汉化状态   : {'[已安装中文补丁]' if patched else '[官方英文原版（未打补丁）]'}")
    print(f"  原版备份状态   : {'已存在 (' + side_bak + ')' if os.path.isfile(side_bak) else '尚未生成（首次汉化时自动创建）'}")

    if os.path.isfile(DICT_FILE):
        with open(DICT_FILE, "r", encoding="utf-8") as f:
            d = json.load(f)
        m_cnt = len(d.get("menu", {}))
        e_cnt = len(d.get("exact", {}))
        r_cnt = len(d.get("regex", []))
        print(f"  本地词库规模   : 共 {m_cnt + e_cnt + r_cnt} 条（菜单 {m_cnt} + 精确词条 {e_cnt} + 动态规则 {r_cnt}）")
    print("  安全审计结论   : 纯源码 Python/JS/JSON 架构，0 外部二进制，0 联网请求")
    print("=" * 64)
    return 0


def cmd_apply(asar_path: str, auto_close: bool = False, test_output: Optional[str] = None) -> int:
    """应用中文汉化补丁（若指定 test_output 则仅在沙盒/临时路径演练生成，不改动安装目录）"""
    if test_output:
        print(f"[演练] 正在基于只读源 {asar_path} 构建测试归档 -> {test_output}")
        src_arc = AsarArchive(asar_path)
        overrides, stats = build_patched_files(src_arc)
        src_arc.write_repacked(test_output, overrides)
        print(
            f"[成功] 测试归档构建并通过回读校验！共注入 {sum(stats.values())} 条汉化规则，大小 {os.path.getsize(test_output):,} 字节。"
        )
        return 0

    if is_antigravity_running(asar_path):
        if auto_close:
            print("[提示] 正在关闭运行中的 Antigravity 客户端以释放文件锁...")
            stop_antigravity_processes()
            import time
            time.sleep(2.0)
        else:
            print("[警告] 检测到 Antigravity.exe 正在运行！")
            ans = input("是否自动关闭 Antigravity 客户端并立即应用汉化补丁？[Y/n]: ").strip().lower()
            if ans in ("", "y", "yes"):
                stop_antigravity_processes()
                import time
                time.sleep(2.0)
            else:
                print("[已取消] 请在完全退出 Antigravity（含右下角托盘图标）后重新运行本脚本。")
                return 1

    clean_src_path, ver = ensure_clean_backup(asar_path)
    src_arc = AsarArchive(clean_src_path)
    overrides, stats = build_patched_files(src_arc)

    print(f"[注入] 正在为 Antigravity v{ver} 编译并注入双层中文语言包...")
    src_arc.write_repacked(asar_path, overrides)

    print("\n" + "=" * 64)
    print(f"  [完成] Google Antigravity v{ver} 完整汉化补丁安装成功！")
    print(f"  - 已注入规则总数 : {sum(stats.values())} 条")
    print("  - 中英动态切换键 : Alt + Shift + Z（运行中无需重启一键切换中/英）")
    print("  - 托盘快捷菜单   : 右键右下角托盘图标亦可切换中/英文界面")
    print("  - 一键无损还原   : 随时运行“一键还原英文原版.bat”即可恢复官方原版")
    print("=" * 64)
    return 0


def cmd_restore(asar_path: str, auto_close: bool = False) -> int:
    """从纯净原版备份一键无损恢复官方英文版 app.asar"""
    cur_arc = AsarArchive(asar_path)
    cur_ver = cur_arc.get_app_version()
    side_bak = asar_path + ".orig.bak"
    ver_bak = os.path.join(BACKUP_DIR, f"app.asar.v{cur_ver}.orig.bak")

    restore_src = None
    for cand in [side_bak, ver_bak]:
        if os.path.isfile(cand):
            restore_src = cand
            break

    if not restore_src:
        if not cur_arc.is_patched():
            print("[提示] 当前客户端本就是官方纯净英文原版，无需还原。")
            return 0
        print("[错误] 未找到备份文件 (.orig.bak)，无法自动还原。重新运行官方安装包即可无损修复。")
        return 1

    if is_antigravity_running(asar_path):
        if auto_close:
            stop_antigravity_processes()
            import time
            time.sleep(2.0)
        else:
            print("[警告] 检测到 Antigravity.exe 正在运行！")
            ans = input("是否自动关闭 Antigravity 客户端并立即恢复英文原版？[Y/n]: ").strip().lower()
            if ans in ("", "y", "yes"):
                stop_antigravity_processes()
                import time
                time.sleep(2.0)
            else:
                print("[已取消] 请先退出 Antigravity 后再试。")
                return 1

    tmp_restore = asar_path + ".restore_tmp"
    shutil.copy2(restore_src, tmp_restore)
    os.replace(tmp_restore, asar_path)
    restored_hash = sha256_file(asar_path)
    print("\n" + "=" * 64)
    print(f"  [完成] 已成功无损还原为官方英文原版 (v{cur_ver})！")
    print(f"  - 恢复后 SHA-256 : {restored_hash}")
    print("=" * 64)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Google Antigravity 纯源码中文汉化补丁工具")
    parser.add_argument(
        "action",
        choices=["apply", "restore", "status"],
        nargs="?",
        default="status",
        help="执行操作: apply (安装汉化), restore (还原英文原版), status (查看状态)",
    )
    parser.add_argument("--asar", help="手动指定客户端 resources/app.asar 文件路径", default=None)
    parser.add_argument("--yes", "-y", action="store_true", help="检测到客户端运行时自动关闭并继续")
    parser.add_argument("--test-pack", help="仅在指定路径演练生成汉化后的 ASAR 包（不修改客户端目录）", default=None)

    args = parser.parse_args()
    try:
        asar_path = detect_asar_path(args.asar)
        if args.action == "status":
            return cmd_status(asar_path)
        elif args.action == "apply":
            return cmd_apply(asar_path, auto_close=args.yes, test_output=args.test_pack)
        elif args.action == "restore":
            return cmd_restore(asar_path, auto_close=args.yes)
        return 0
    except PermissionError as e:
        print(f"\n[权限错误] 无法写入目标文件（可能 Antigravity 仍在运行或安装在受保护目录）: {e}")
        print("请完全退出 Antigravity 客户端；若安装在 C:\\Program Files 下，请右键以管理员身份运行脚本。")
        return 2
    except Exception as e:
        print(f"\n[执行出错] {e}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
