# SW 静止换装

`registered/body.png` 保留头、两手、裤与双靴。先画 body，再画 `coat-ink.png` 或 `coat-field.png` 二选一；然后画可选披肩和头发。每层均为透明 360×480，零偏移；地面锚 `(152,408)`。不要同时绘制旧 base，否则会看到双袖与旧下摆。

`coat-ink` 是从 SW 已注册 base 逐像素分配出的原制服；没有重绘。脚本验证所有可见像素和透明度能由 body + coat-ink 无损重构。`field-original.png` 是此次指定代理生成的独立衣物原画（1199×1312 RGBA），完整输入见 `prompt.txt`。用颈部和两袖口三个点配准，保留翻领、金色袖扣、斜襟、装备袋及独立的分叉下摆；按下颌形状遮挡领口。为修复实机试穿时腰部、手腕断层，field 独有的深青里衣沿原制服的肩、双袖及腰缘保持连续覆盖；外衣只在躯干周围适当加宽，远袖口锁定。未挪动共享 body。`contact.png` 是离线实装对照，不是运行时验收截图。

在含 R2 打包工具与锁文件的仓库根运行：

```sh
npm ci --prefix arena/art/tools/r2-atlas
node arena/art/doll-r2/garments/sw/build.cjs
```

仅 SW idle；不要镜像到其他方向，也不要把静止衣服叠到行走或战斗动画上。
