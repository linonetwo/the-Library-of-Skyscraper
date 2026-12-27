# 主角 A · 无骨骼对话立绘

在本目录用 Node 22.12+ 执行 `node build.mjs <输出目录>`，直接打开生成的 `index.html`。
无需网络、第三方播放器或模型。点击对话先补全再换句，四句仅用于试演。静态模式保留指定表情和视线。

```js
import {createPortrait, sample} from './portrait.js';
const model = await (await fetch('./portrait.json')).json();
const draw = await createPortrait(canvas, model, './atlas.png');
const options = {look:-1, blink:true, speaking:true, expression:'smile', static:false};
draw(750, options); // 宿主每帧传入毫秒；画布 1024×1536，半身可裁至 610 高
const commands = sample(model, 750, options);
```

`look` 为 -1/0/1，`blink` 为自动开关或 0/1/2（开、半闭、闭），`speaking` 为循环开关或 0..3 口型，可接外部时间轴。不是音素识别。
`expression` 为 smile/calm/joy，欢笑固定闭眼。呼吸以腰带为固定线，头部绕颈部转动，左右发尾有延迟剪切。

## Bevy 数据约定（未接入 Rust 客户端）

`portrait.json` v1 的 `frames` 值为图集左上角 u,v、宽高 w,h、原画左上角 x,y，均为像素。
`JSON.stringify(sample(model, ms, options))` 可预烘焙为逐帧命令数组。
按数组顺序绘制 `rect=[u,v,w,h]`，直通 alpha。`matrix=[a,b,c,d,e,f]` 将局部像素
`(s,t)` 映射为 `X=a*s+c*t+e, Y=b*s+d*t+f`。对四角 `(0,0),(w,0),(w,h),(0,h)`
计算顶点并转换成 Bevy 的 `(X-512,768-Y,z)`；UV 按图集实际尺寸归一化。
用带纹理的四边形保留发尾剪切，单纯旋转缩放无法表达。`base` 与上身复用同一图集切片。
替换角色需要按新图调整 `bake.mjs` 的遮罩、表情坐标以及采样器的颈部和腰带锚点。

## 制作与回归

仅制作、测试需已有 playwright-core 与 Chromium（`CHROME` 指向可执行文件）。
`node bake.mjs /path/to/style18/illustrations/A.png` 从原画烘焙透明图集和局部手工路径帧；
普通构建直接用已提交图集。`node check.mjs <生成的index.html> <已有截图目录>` 测试并截图，
可选 `RECORD` 指向已有 FFmpeg，输出并覆盖该目录下的 dialogue.mp4（16 fps、10 秒）。

[Inochi2D](https://github.com/Inochi2D/inochi2d) 是其 Puppet 标准的参考实现，参数驱动分层网格形变；
[Cubism](https://docs.live2d.com/en/cubism-editor-manual/deformer/) 使用 ArtMesh 和弯曲、旋转变形器等机制。
这里仅使用 PNG 局部帧和逐层二维仿射，不加载两者的模型，也不包含其 SDK。
