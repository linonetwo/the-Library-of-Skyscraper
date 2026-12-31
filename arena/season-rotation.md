# 同场换位对照

在 `arena/server` 指定本次构建的 `ARENA_SCRIPT_TOOLCHAIN` 与 `ARENA_SCRIPT_RUNNER`，然后执行：

```sh
ARENA_ROTATE=1 cargo test --release --locked --bin skyscraper-arena-server season_rotation -- --ignored --nocapture
```

默认六队是 `season-cycle-rules.mjs` 中的采集、进攻、扩张、占点、驻防、运送。可用
`ARENA_ROTATION_ENTRIES` 指向 JSON 文件，按项目名追加多文件 TS 队。路径相对 `arena/server`，
目录里放该选手提交的源码，入口 `main.ts`。例如：

```json
{"team":"../script-sdk/examples/season-team","other":"./candidate"}
```

每份项目通过正常编译入口生成 bundle。每局都在同一个测试种子上重新开场，清空记忆和任务。
N 队每局循环换一格，第二圈反向排列，2N 局后每队在每个出生点都打两次。每局完整跑
600 拍，包括扩张和冲突，采用实际 V8 执行器、权威指令和个人结算，无额外计分项。

`version` 行标记名字、文件数及源代码哈希。`round` 行给出局号、座次、项目、错误拍数、名次、
分数、分项与三个阶段记录。每一行后半段是 JSON。相同提交可使用不同名字占多席，测试策略普及后的收益。
用相同对手、种子和运行器版本对比；此处控制出生点，未穷举邻居排列或地图，也不测公网时延。
