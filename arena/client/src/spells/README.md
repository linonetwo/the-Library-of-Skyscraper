# 试法阁 · Astra / WebGL

独立时间轴样件，**不是服务器实战、录像或已上线技能**。不注册主游戏入口、命令或协议。
下图为生产包 Chromium / ANGLE SwiftShader 实拍：折页落脚、起手、墨印命中、中断。

![四帧对照](./proof.webp)

## 独立部署

在 `arena/client` 使用 Node 24 和锁定依赖（未安装时 `npm ci`）：

```sh
node --test src/spells/events.test.mjs
node src/spells/build.mjs
python3 -m http.server 5298 --bind 127.0.0.1 --directory dist-spells
```

打开 `http://127.0.0.1:5298/spells.html`。也可把 `dist-spells/` 整目录部署到任意 HTTP 子路径。
构建不读主入口或 public；`demo/{hero,peer}.webp` 由提供的 `arena-hd2d-study/style18/`
同名 PNG 等比缩至高 440px，通过相对 URL 引用。杖是样件绘制的道具，并非注册骨骼。

## 接入与复核

- `inkCue(tactical, project, historicalTip?)` 只适配 sim8 的单次墨印。上游按施法窗口选择最新已接受的开始或终态，终态替换起手；
  仅传已授权的同拍杖尖。缺杖尖只在 released 的历史目标位置盖印；数字来自 HP 差，不补默认伤害。
- `spellView(ground, front)` 各层用一致的投影局部坐标，人物位于两层之间。
  每并发槽预建四个局部 Mesh，程序共用、uniform 分离。逐帧 `sample(cue, age, reducedMotion)`；
  age 由宿主场景时钟在阶段区间归一化，超出 `[0,1)` 隐藏。退场 `destroy()`。跃迁由调用方提供已确认的落点，失败用 recoil。
- `demo/score.ts` 用 `isoGeometry.project`，镜头 2×，同层足点从 (−1.65,1.65) 到 (−0.65,0.65)，敌人 (1,−1)。
  演示每拍 800ms。拖到 N+2.32 看双页，N+4 至 N+8 只显示公共开咏冷却，N+9.14 看蓄笔，N+10.24 同拍释放、落印和 80→64；
  切中断分支 N+10.85 只碎笔，敌方仍 80；单选折页中断检查原地折回。跨法术共用 8 拍冷却为此样件采用的保守设计值。
- 仅单层、静态立绘、单施法槽。未验证跨层深度、实战接线、移动端或真机帧预算。
