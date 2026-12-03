# R3 左前静止候选：源图与登记

`atlas-original.png` 是原始透明五件母版；`prompt.txt` 是生成提示。
`build.cjs` 将身体、两款发型和两款上衣登记到共同 360×480 画布，
脚点为 (152, 408)，并生成运行时图集。身体只保留两件上衣需要的
覆盖范围；`body-uncovered.png` 保留裁剪前的身体用于审查。
此稿仅供 SW 静止美术审查，不代表其他方向、动作或正式对局资产。

从仓库根目录重建（使用仓库已锁定的 pngjs 7）：

```sh
npm ci --prefix arena/art/tools/r2-atlas
node arena/art/doll-r3/sw-idle/build.cjs
```

生成的独立登记层在本目录 `registered/`，运行时图集及元数据在
`arena/client/public/assets/doll-r3-preview/`。`atlas.png`、`contact.png`
和 `manifest.json` 是本目录的中间审查输出；运行时不读取它们。
图层顺序为身体、所选上衣、所选发型。不可把本静态候选当成动画。
