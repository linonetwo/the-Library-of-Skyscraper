# 墨印 · Bevy 训练录像

这是 `/?fx=shader` 的原生回看入口，不是第二套战斗结算。选择 sim8 录像中第一段已接受的墨印，显示这一对施法者与目标。位置、时间、HP 和中断来自训练服；房内书架、灯具、书桌是局部布景，不参与视线或碰撞判定。不会把试法阁的跃迁样片解释为技能。

## 启动

在 `arena/native` 下运行。先安装 `../e2e` 的 Playwright 和 Chromium。准备脚本只借用浏览器把 `../client/src/spells/demo/{cast,hit}-cels.webp` 无缩放解码成 PNG，以复用现有 Bevy 特性；运行回放时不需要浏览器或网络。请使用新目录，脚本不覆盖旧文件。

```sh
frames=$(mktemp -d)
node examples/ink_strike/prepare.mjs "$frames" --drill http://127.0.0.1:8787
INK_REPLAY="$frames/released.json" cargo run --locked --example ink_strike
INK_REPLAY="$frames/interrupted.json" cargo run --locked --example ink_strike
```

显式 `--drill` 需要已启动、带官方施法 worker 的**本机测试服**，会新建两局暂停的「争夺书印」。用普通命令移动、持杖、选择守卫 B，分别在抵达后等六拍或立即开咏；然后从 `/replay/timeline` 提取实际窗口。文件名标识两种测试意图，不决定渲染分支；如规则或时序变化，以终端打印的真实事件为准。省略 `--drill URL` 仅转换图集，此时把你有权查看的 sim8 训练服 timeline JSON 放在两张 PNG 旁，指定其路径即可。完整录像可能含私有信息，不应提交。

空格暂停/继续，左右逐拍，R 重播。窗口标题显示拍号和目标实际 HP。用 `INK_TICK` 指定绝对小数拍，配 `INK_CAPTURE` 保存定帧后退出。例如本次训练服的成功路径在 27 开咏、29 释放：

```sh
INK_REPLAY="$frames/released.json" INK_TICK=29.16 INK_CAPTURE="$frames/strike.png" cargo run --locked --example ink_strike
cargo test --locked --example ink_strike
```

## 边界

- `track.rs` 只读原事件和快照。同拍取最后一个操作；可见目标、同房地板、历史落点和真实 HP 减量缺一不显示命中。中断只在源处折散 250 ms，不播放目标受击。过期阶段、缺帧和回跳均按当前拍重采样。
- `ink.rs` 按试法阁的六帧脚底与杖尖标定投放角色。`assets/shaders/ink_strike.wgsl` 在 Bevy 世界空间画聚笔、折散、飞笔和方印，地印在房间边缘裁切。`stage.rs` 复用 `ModuleKit`。
- 不接管玩家输入、不改服务器、旧纹理、网页或赛季 UI。尚无跨层授权片段、直播同步和第三人视角；房间范围过滤不是服务器授权替代品。
