import json
import os
import pathlib
import re
import sys
import time
import urllib.request

SUB_URL = os.environ.get("IDJ_SUB_URL", "").strip()
RAW_BASE = os.environ.get("RAW_BASE", "").rstrip("/")
RAW_TOKEN = os.environ.get("RAW_TOKEN", "").strip()
PURGE_LIST = os.environ.get("PURGE_LIST", "/tmp/purge-list.txt")
ROOT = pathlib.Path("subs/idj")
PLUGINS = ROOT / "plugins"
UA = {"User-Agent": "idj-sub-mirror/1.0", "Accept": "*/*"}


def fetch(url, retries=3, timeout=40):
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except Exception as exc:
            last = exc
            time.sleep(2 * (i + 1))
    raise last


def raw_url(path):
    base = RAW_BASE.replace("https://", f"https://{RAW_TOKEN}@", 1) if RAW_TOKEN else RAW_BASE
    return f"{base}/{path}"


def version_key(value):
    parts = re.findall(r"\d+", str(value or ""))
    return tuple(int(p) for p in parts) if parts else (0,)


def write_if_changed(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.read_bytes() == data:
        return False
    path.write_bytes(data)
    return True


def main():
    if not SUB_URL or not RAW_BASE:
        print("::warning::缺少 IDJ_SUB_URL 或 RAW_BASE，跳过")
        return 0

    try:
        sub = json.loads(fetch(SUB_URL).decode("utf-8"))
    except Exception as exc:
        print(f"::warning::订阅拉取失败（{exc}），本次跳过，仓库现有内容保持不变")
        return 0

    source = sub.get("plugins") or []
    best = {}
    for item in source:
        pid = str(item.get("id") or "").strip()
        if not pid:
            continue
        current = best.get(pid)
        if current is None or version_key(item.get("version")) >= version_key(current.get("version")):
            best[pid] = item

    order, seen = [], set()
    for item in source:
        pid = str(item.get("id") or "").strip()
        if pid and pid not in seen:
            seen.add(pid)
            order.append(pid)

    merged = len(source) - len(order)
    if merged:
        print(f"同一 id 出现多条，已合并 {merged} 条（保留版本号最高的一条）")

    changed, unchanged, skipped = [], 0, []
    for pid in order:
        entry = best[pid]
        manifest_url = str(entry.get("manifest") or "").strip()
        if not manifest_url:
            skipped.append(pid)
            continue
        rel_dir = f"plugins/{pid}"
        try:
            manifest = json.loads(fetch(manifest_url).decode("utf-8"))
        except Exception as exc:
            existing = PLUGINS / pid / "manifest.json"
            if existing.exists():
                print(f"  保留旧版（manifest 拉取失败）：{pid} {exc}")
            else:
                print(f"::warning::manifest 拉取失败，跳过：{pid} {exc}")
                skipped.append(pid)
            continue

        files = {"manifest.json": None}
        main_file = str(manifest.get("entry") or "").strip()
        if main_file and "://" not in main_file:
            files[main_file] = None

        payload = {}
        for name in list(files):
            target = f"{manifest_url.rsplit('/', 1)[0]}/{name}" if name != "manifest.json" else manifest_url
            try:
                payload[name] = fetch(target) if name != "manifest.json" else None
            except Exception as exc:
                print(f"::warning::文件拉取失败，跳过：{pid}/{name} {exc}")
                payload = {}
                break
        if not payload and files:
            skipped.append(pid)
            continue

        manifest.setdefault("update", {})
        if isinstance(manifest.get("update"), dict):
            manifest["update"]["url"] = raw_url(f"{rel_dir}/manifest.json")
        serialized = json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True).encode("utf-8")
        if write_if_changed(PLUGINS / pid / "manifest.json", serialized):
            changed.append(f"subs/idj/{rel_dir}/manifest.json")
        else:
            unchanged += 1
        for name, data in payload.items():
            if data is None:
                continue
            if write_if_changed(PLUGINS / pid / name, data):
                changed.append(f"subs/idj/{rel_dir}/{name}")
            else:
                unchanged += 1

        entry = dict(entry)
        entry["manifest"] = raw_url(f"{rel_dir}/manifest.json")
        entry["version"] = manifest.get("version") or entry.get("version")
        if manifest.get("name"):
            entry["name"] = manifest["name"]
        best[pid] = entry

    mirrored = []
    for pid in order:
        if pid in best and (RAW_BASE in str(best[pid].get("manifest") or "")):
            mirrored.append(best[pid])

    index = {
        "name": sub.get("name") or "iDuanJu",
        "count": len(mirrored),
        "plugins": mirrored,
        "cms": sub.get("cms") or [],
    }
    body = json.dumps(index, ensure_ascii=False, indent=2, sort_keys=False).encode("utf-8")
    if write_if_changed(ROOT / "sub.json", body):
        changed.append("subs/idj/sub.json")

    if changed:
        pathlib.Path(PURGE_LIST).write_text("\n".join(changed) + "\n", encoding="utf-8")
    elif pathlib.Path(PURGE_LIST).exists():
        pathlib.Path(PURGE_LIST).unlink()

    print(f"镜像插件 {len(mirrored)} 个（源订阅 {len(source)} 条），本次变更 {len(changed)} 个文件，未变 {unchanged} 个，跳过 {len(skipped)} 个")
    if skipped:
        print("跳过清单：" + ", ".join(skipped[:20]))
    return 0


if __name__ == "__main__":
    sys.exit(main())