# iDuanJu 插件订阅（自持有镜像）

把上游 idj 插件订阅镜像到本仓库，App 只需读取本仓库地址，不再依赖上游服务器是否在线。

## 订阅地址

```
https://cdn.jsdelivr.net/gh/mentarisaga/iDuanJu@main/subs/idj/sub.json
```

备用（GitHub 原生直链，jsDelivr 不可达时换用，内容相同）：

```
https://raw.githubusercontent.com/mentarisaga/iDuanJu/main/subs/idj/sub.json
```

镜像目录结构：

```
subs/idj/
├── sub.json                   # 订阅入口，131 个插件，manifest 已改写为本仓库地址
└── plugins/<插件 id>/
    ├── manifest.json          # 插件清单，update.url 已改写为本仓库地址
    └── <entry>.js             # 入口脚本，与上游原文件字节一致
```

## 同步机制

- 工作流：`.github/workflows/sync-idj-sub.yml`，每 6 小时一次（UTC 分钟 13，北京时间 02:13 / 08:13 / 14:13 / 20:13），也可手动 Run workflow
- 源订阅地址（含 token）只存放在仓库 Secret `IDJ_SUB_URL`，不写入仓库任何文件
- 脚本：`scripts/sync-idj-sub.py`
- 清单与脚本地址默认改写为 jsDelivr 前缀（`RAW_BASE`）；换 CDN 只需改这一个环境变量再跑一次

| 情况 | 行为 |
| --- | --- |
| 上游插件有新版本 | 更新 manifest 与入口脚本，改写地址后提交 |
| 同一 id 出现多条 | 合并为一条，保留版本号最高的一条 |
| 内容与本地完全一致 | 不产生任何提交 |
| 上游下架某个插件 | 本地目录保留，App 仍可读取 |
| 订阅地址或插件服务器不可访问 | 整轮跳过，仓库保持最后一次同步的完整内容 |

## 说明

- 入口脚本内部的接口地址指向插件自己的站点，这部分无法改写；镜像保证的是「订阅与插件清单、入口代码不会因为上游删库而消失」。
- jsDelivr 对 `@main` 分支的文件有缓存（最长约 12 小时），订阅更新后 App 可能延迟一段时间才看到新版本；需要立刻生效时改用上面的 raw 备用地址，或把 `RAW_BASE` 改回 raw 前缀重跑一次。