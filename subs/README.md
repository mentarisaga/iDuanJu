# iDuanJu 插件订阅（自持有镜像）

把上游 idj 插件订阅镜像到本仓库，App 只需读取本仓库地址，不再依赖上游服务器是否在线。

## 订阅地址（长期主用）

```
https://cdn.jsdelivr.net/gh/mentarisaga/iDuanJu@main/subs/idj/sub.json
```

备用（GitHub 原生直链，内容相同，jsDelivr 不可达时换用）：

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

| 情况 | 行为 |
| --- | --- |
| 上游插件有新版本 | 更新 manifest 与入口脚本，改写地址后提交，并刷新 CDN 缓存 |
| 同一 id 出现多条 | 合并为一条，保留版本号最高的一条 |
| 内容与本地完全一致 | 不产生任何提交，只刷新一次订阅入口缓存 |
| 上游下架某个插件 | 本地目录保留，App 仍可读取 |
| 订阅地址或插件服务器不可访问 | 整轮跳过，仓库保持最后一次同步的完整内容 |

## 长期运行的几个关键点

1. **缓存不再是问题**：每次提交后工作流会调用 `purge.jsdelivr.net` 刷新被改动文件的边缘缓存，正常情况下几十秒内全局生效，不需要再等 `@main` 的 12 小时缓存自然过期。刷新失败只会记一条 warning，下次同步会重刷。
2. **不依赖会过期的凭据**：提交与推送只用仓库自带的 `GITHUB_TOKEN`（每次运行自动签发、自动过期），没有任何个人令牌参与；唯一的人工凭据是 Secret `IDJ_SUB_URL`，它不会过期，除非上游换了订阅地址，否则不用再动。
3. **GitHub 会暂停长期闲置仓库的定时任务**：如果 60 天内仓库完全没有新提交（上游和订阅都不再变化），schedule 会被暂停。此时进 Actions 页面点一次 `Sync iDuanJu plugin subscription` 的 **Run workflow** 即可恢复；也可以随便改一下本文件触发一次提交。
4. **换 CDN 只改一处**：把工作流里的 `RAW_BASE` 换成别的前缀（如 raw 直链）重跑一次，262 个文件与订阅入口会一起改写，不需要手工替换。
5. **无人维护时的兜底**：内容都已经在仓库里，即使上游订阅、上游插件服务器、GitHub Actions 全部不可用，`subs/idj` 仍然是完整可读的一份快照，照原样挂到任何静态托管上都能用。

## 插件包的完整性

- 上游插件规范（`docs/plugins/SPEC_ZH.md`）规定插件是**单文件 JS**：`manifest.json` + `entry` 指向的入口脚本，不支持 import，同目录可选 `icon.png`。
- 对 131 个插件实测：入口脚本全部存在，`icon.png` 全部返回 404（上游本就没有图标文件），清单内也没有 `integrity` / `signature` / `assets` / `files` 等额外文件字段。
- 因此 `subs/idj/plugins/<id>/` 下的两个文件就是插件本体。全量核验：131/131 个入口脚本与上游 sha256 一致，清单除被改写的 `update.url` 外全字段一致，入口脚本合计 4.4 MB。
- App 安装插件时会对脚本计算并固定 SHA-256 指纹；因为字节一致，从本仓库安装与从上游安装行为相同。
- 唯一不在插件包内、也无法镜像的：插件运行时请求的片源站点数据（外部域名的实时业务内容）。

## 说明

- 入口脚本内部的接口地址指向插件自己的站点，这部分无法改写；镜像保证的是「订阅与插件清单、入口代码不会因为上游删库而消失」。
- jsDelivr 会对仓库内容做常规审核，若被误判为滥用可能限流；出现问题时用上面的 raw 备用地址即可，必要时把 `RAW_BASE` 改回 raw 并重跑。