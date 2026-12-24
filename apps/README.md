# apps · 已合并的上游项目

这 8 个项目已从各自独立的 Git 仓库合并进本仓库（嵌套 `.git` 已移除），归属同一根仓库管理。
合并前各自的上游地址、commit 与许可证如下，便于回溯升级：

| 目录 | 项目 | 上游地址 | 合并前 commit | 合并前日期 | 许可证 |
|---|---|---|---|---|---|
| `playedu/` | PlayEdu | https://gitee.com/playeduxyz/playedu | `1d4b22d` | 2026-10-11 | Apache-2.0 |
| `surveyking/` | SurveyKing 卷王 | https://gitee.com/surveyking/surveyking | `d7f3b00` | 2026-08-26 | MIT |
| `kkfileview/` | kkFileView | https://gitee.com/kekingcn/file-online-preview | `3b82689` | 2026-10-08 | Apache-2.0 |
| `srs/` | SRS | https://gitee.com/ossrs/srs | `846bc13` | 2025-09-18 | MIT |
| `livekit/` | LiveKit | https://github.com/livekit/livekit | `98929e9` | 2026-12-23 | Apache-2.0 |
| `ragflow/` | RAGFlow | https://gitee.com/infiniflow/ragflow | `149f743` | 2026-12-23 | Apache-2.0 |
| `ruoyi-vue-pro/` | ruoyi-vue-pro（芋道） | https://gitee.com/zhijiantianya/ruoyi-vue-pro | `a7aa39b` | 2026-12-24 | MIT |
| `sciflow/` | SciFlow → 学习不通 AI 助手引擎 | https://gitcode.com/badhope/sciflow （GitHub 镜像 github.com/badhope/sciflow） | `f6bb6c4` | 2026-12-17 | MIT |

## 合并规则

1. 前 7 个项目文件原样保留（含各自 LICENSE、NOTICE 与原有 `.gitignore`）；`sciflow/` 已按学习不通 AI 助手需要改造（提示词、学习上下文注入、演示网关、品牌），并移除上游 `.git`、`docs/`、`.github/` 以控制仓库体积，改造说明见 `sciflow/README.md`。
2. 后续需要跟进上游升级时，按上表的上游地址重新拉取对应 commit 之后的 diff，再人工合入本仓库。
3. 改动任何上游子目录的代码时，遵守对应 LICENSE（重点：PlayEdu 保留版权标识、修改处加备注；LiveKit 保留 NOTICE；kkFileView 不启用 CAD 预览）。

## 各项目入口

- PlayEdu：`playedu/README.md`，后端 `playedu/playedu-api`，前端 `playedu/playedu-admin|playedu-pc|playedu-h5`
- SurveyKing：`surveyking/README.md`，服务端 `surveyking/server`，前端 `surveyking/client`
- kkFileView：`kkfileview/README.cn.md`，服务端 `kkfileview/server`
- SRS：`srs/README.md`
- LiveKit：`livekit/README.md`
- RAGFlow：`ragflow/README.md`，部署文件 `ragflow/docker/`
- ruoyi-vue-pro：`ruoyi-vue-pro/README.md`，部署示例 `ruoyi-vue-pro/script/docker-compose/`
- SciFlow（学习不通 AI 助手引擎）：`sciflow/README.md`，服务端 `sciflow/apps/server`，构建产物 `sciflow/apps/server/dist`