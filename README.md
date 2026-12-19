# FreeHand-workfeed

> 证据层，不是日志层。（Evidence layer, not a log layer.）

跨 harness 的工作流证据层之 FreeHand 侧：读取 [FreeHand](https://github.com/microsoft/FreeHand) 的官方 CallTrace，重放为追加式 JSONL 账、聚合出模型可读 digest——不做采集，只做读取适配与证据对账。

**状态：开发中（CLI 未提供，暂以库/测试形态存在）。** import 适配层与 replay/digest 内核已落地并有测试覆盖；checkpoint 契约与 skills 尚未写入。行为契约见 `docs/schema.md`。

## 组成

| 组件 | 形态 | 状态 |
|---|---|---|
| `import` | CallTrace → 追加式 workfeed JSONL（wire v4，幂等，按 call id 去重） | 已落地 |
| `replay` / `digest` | 聚合三事实（checkpoint 链 / 调用失败 / 重试分列）+ evidence 哈希账上对账 → 模型可读 markdown | 已落地 |
| checkpoint 契约 skill + evidence 登记生产者 | Agent Skills 格式 | 未落地 |
| `/workfeed` | 自定义命令（一个 md） | 未落地 |

## 设计要点（规划中的行为契约）

- checkpoint 追加式文件（`.workfeed/checkpoints/cp-NNN.json`，修订＝新文件 + `supersedes`），框架零推断、缺失如实保留
- 证据包哈希锚定：信任锚在本件追加式 JSONL 账上，不在模型可改的 checkpoint 里
- `.workfeed/` 内容按 FreeHand「仓库内容＝不可信输入」对待，digest 只记 model-asserted 事实
- CallTrace 路径以源码为准，经 TraceLocator 封装解析，replay 内核不感知目录布局

## 归属与致谢

- 本项目独立于 pi-workfeed 与 microsoft/FreeHand，均未背书本件。
- 对 FreeHand 读取适配的思路基于其 MIT 许可的源码与文档；如派生其 prompt/代码，将按 MIT 保留其版权声明。

## License

MIT — 见 [LICENSE](LICENSE)。
