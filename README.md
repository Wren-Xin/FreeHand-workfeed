# FreeHand-workfeed

> 证据层，不是日志层。（Evidence layer, not a log layer.）

跨 harness 的工作流证据层之 FreeHand 侧：把 [pi-workfeed](https://github.com/Wren-Xin/pi-workfeed) 的证据内核适配到 [FreeHand](https://github.com/microsoft/FreeHand) 的契约——不做采集（复用官方 CallTrace），只做读取适配、模型可读 digest 与告知型 skill。

**状态：方案草案阶段，无可用功能。** 本仓当前只有骨架与契约文档，开发未开工，一切以 `docs/` 下的方案草案为准。此声明在最小组件落地前不撤。

## 组成（规划）

| 组件 | 形态 | 状态 |
|---|---|---|
| `import` | CallTrace → 追加式 workfeed JSONL（幂等，按 call id 去重） | 未开工 |
| `digest` | replay 聚合 + boundary observations + evidence 完整性对账 | 未开工 |
| skills | workfeed-analysis（改版）/ checkpoint 契约 / experience | 未开工 |
| `/workfeed` | 自定义命令（一个 md） | 未开工 |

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
