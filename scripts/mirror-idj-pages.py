import json
import os
import pathlib
import re
import sys
import time
import urllib.request

SRC = os.environ.get("PAGES_SRC", "https://my-name-is-alan.github.io/idj-plugins").rstrip("/")
RAW_BASE = os.environ.get("RAW_BASE", "").rstrip("/")
ROOT = pathlib.Path("subs/pages")
PKG = ROOT / "packages"
UA = {"User-Agent": "idj-pages-mirror/1.0", "Accept": "*/*"}


def fetch(url, retries=3, timeout=45):
    last = None
    for i in range(retries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as resp:
                return resp.read()
        except Exception as exc:
            last = exc
            time.sleep(2 * (i + 1))
    raise last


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
    if not RAW_BASE:
        print("::warning::缺少 RAW_BASE，跳过")
        return 0
    try:
        sub = json.loads(fetch(f"{SRC}/subscription.json").decode("utf-8"))
    except Exception as exc:
        print(f"::warning::上游订阅索引拉取失败（{exc}），本次跳过，仓库现有内容保持不变")
        return 0

    source = sub.get("plugins") or []
    best = {}
    for item in source:
        pid = str(item.get("id") or "").strip()
        if not pid:
            continue
        cur = best.get(pid)
        if cur is None or version_key(item.get("version")) >= version_key(cur.get("version")):
            best[pid] = item

    order, seen = [], set()
    for item in source:
        pid = str(item.get("id") or "").strip()
        if pid and pid not in seen:
            seen.add(pid)
            order.append(pid)

    changed, unchanged, skipped = [], 0, []
    mirrored = []
    for pid in order:
        item = dict(best[pid])
        rel = str(item.get("manifest") or "").strip()
        if not rel:
            skipped.append(pid)
            continue
        name = rel.split("/")[-1]
        try:
            data = fetch(f"{SRC}/{rel}")
            json.loads(data.decode("utf-8"))
        except Exception as exc:
            existing = PKG / name
            if existing.exists():
                print(f"  保留旧版（拉取或解析失败）：{pid} {exc}")
                item["manifest"] = f"{RAW_BASE}/packages/{name}"
                mirrored.append(item)
            else:
                print(f"::warning::插件包拉取失败，跳过：{pid} {exc}")
                skipped.append(pid)
            continue
        if write_if_changed(PKG / name, data):
            changed.append(f"subs/pages/packages/{name}")
        else:
            unchanged += 1
        item["manifest"] = f"{RAW_BASE}/packages/{name}"
        mirrored.append(item)

    index = {
        "name": sub.get("name") or "i短剧插件订阅源",
        "count": len(mirrored),
        "plugins": mirrored,
        "cms": sub.get("cms") or [],
    }
    body = json.dumps(index, ensure_ascii=False, indent=2, sort_keys=False).encode("utf-8")
    if write_if_changed(ROOT / "subscription.json", body):
        changed.append("subs/pages/subscription.json")

    print(f"镜像插件包 {len(mirrored)} 个（源 {len(source)} 条），本次变更 {len(changed)} 个文件，未变 {unchanged} 个，跳过 {len(skipped)} 个")
    if skipped:
        print("跳过清单：" + ", ".join(skipped[:20]))
    return 0


if __name__ == "__main__":
    sys.exit(main())