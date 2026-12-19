# FreeHand-workfeed

> 证据层，不是日志层。（Evidence layer, not a log layer.）

跨 harness 的工作流证据层之 FreeHand 侧：读取 [FreeHand](https://github.com/microsoft/FreeHand) 的官方 CallTrace，重放为追加式 JSONL 账、聚合出模型可读 digest——不做采集，只做读取适配与证据对账。

**状态：开发中。** import 适配层、replay/digest 内核、checkpoint/evidence 生产者、CLI 与 skills 均已落地并有测试覆盖。

## 组成

| 组件 | 形态 | 状态 |
|---|---|---|
| `import` | CallTrace → 追加式 workfeed JSONL（wire v4，幂等，按 call id 去重） | 已落地 |
| `replay` / `digest` | 聚合三事实（checkpoint 链 / 调用失败 / 重试分列）+ evidence 哈希账上对账 → 模型可读 markdown | 已落地 |
| checkpoint/evidence 生产者 | import 扫描 `.workfeed/checkpoints/`，boundary 与 evidence 登记入账（首见哈希为锚） | 已落地 |
| skills 三件 + `/workfeed` 命令 | Agent Skills 格式 | 已落地 |

## Usage

CLI（`npm i -g freehand-workfeed` 后）：

```sh
freehand-workfeed import --session <sid> [--home ~/.freehand] --out workfeed.jsonl [--project .]
freehand-workfeed digest --journal workfeed.jsonl [--evidence-root .] [--title <name>]
freehand-workfeed replay --journal workfeed.jsonl [--evidence-root .]
```

`--session` 接受会话 id（配 `--home`）、`sessions/` 下的会话目录、或直接一个 trace 目录。
import 幂等——同一账重跑只补新增行。`skills/` 下为标准 Agent Skills 文件：拷入 `~/.freehand/skills/`（或项目 `.agents/skills/`）即可被 FreeHand 告知；`commands/workfeed.md` 拷入 `~/.freehand/commands/` 即为 `/workfeed` 命令。

## 设计要点（行为契约）

- checkpoint 追加式文件（`.workfeed/checkpoints/cp-NNN.json`，修订＝新文件 + `supersedes`），框架零推断、缺失如实保留
- 证据包哈希锚定：信任锚在本件追加式 JSONL 账上，不在模型可改的 checkpoint 里
- `.workfeed/` 内容按 FreeHand「仓库内容＝不可信输入」对待，digest 只记 model-asserted 事实
- CallTrace 路径以源码为准，经 TraceLocator 封装解析，replay 内核不感知目录布局

## 归属与致谢

- 本项目独立于 pi-workfeed 与 microsoft/FreeHand，均未背书本件。
- 对 FreeHand 读取适配的思路基于其 MIT 许可的源码与文档；如派生其 prompt/代码，将按 MIT 保留其版权声明。

## License

MIT — 见 [LICENSE](LICENSE)。
