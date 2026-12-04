# R4 独立部件配准 / 离线预览

这是审稿工具，不接入游戏。主美素材与本工具分离：它只按明确的部件裁框和目标矩形缩放、平移，绝不自动检测或整体扭曲人物。颜色以预乘 alpha 双线性采样；按输入顺序 source-over 合成。结果是共同画布的透明独立图层和一张预览图，不是生产图集。

```sh
npm ci --prefix arena/art/tools/r4-register
npm test --prefix arena/art/tools/r4-register
node arena/art/tools/r4-register/register.mjs /tmp/doll-r4-structure/input.json /tmp/doll-r4-structure/registered-preview
```

输入示意如下（数值只是合同示意，不代表主美配准或实际素材；`source` 相对输入 JSON）：

```json
{
  "schema":"arena-r4-registration-v1",
  "canvas":[360,480],
  "direction":"SW",
  "action":"idle",
  "provenance":{"source":"主美母版路径或作品标识","note":"仅审稿"},
  "anchors":{"groundAnchor":[152,408],"crown":[152,16],"chin":[146,116],"shoulders":[[117,139],[193,131]],"hips":[[131,235],[174,242]]},
  "layers":[
    {"id":"body","source":"sheet.png","crop":[0,0,100,200],"dest":[120,120,100,200]},
    {"id":"head","source":"sheet.png","crop":[100,0,80,80],"dest":[110,16,80,100]}
  ]
}
```

`crop` 是源图中的 `[x,y,宽,高]`，`dest` 是画布中的目标矩形。每个部件应为独立透明 PNG，或取自主美明确分格且其他格确实透明的透明母版；不支持从连在一起的身体自动抠头。所用朝向、姿势与比例由美术明确登记；不同服装或发型用不同输入组合分别构建。脚点为共同的 `groundAnchor`；四头身依据 crown、chin 和 groundAnchor 检查（允许 0.25 头误差），锚点是人工设定而非自动推断。

输出目录由调用者指定；其中同名文件会被覆盖，不能包含输入源文件。`registration.json` 保留所有输入合同、各源尺寸和 SHA-256、各独立层及预览的 SHA-256，便于核对资产谱系。`preview.png` 仅供审稿，不进入产品。测试只在临时目录生成合成色块，从不冒充真实美术。

## C1 原头单件试跑

`examples/c1-head.json` 只登记 C1 原始头部，并非修整版 C1b 或完整人物。示例期望源图在 `arena/art/doll-r4/concept/registration-study/c1-original.png`；该源须由美术谱系 PR #251 交付，本 PR 不复制源图。源 SHA-256 为 `826867f84c0e2fd4a8c9b759c51978712ebd56c6ed027683400f0b9bf4b6ae08`，工具核对它以免无声替换。若 #251 尚无此文件，须先按此路径提供经授权原图，不应把示例报为可离线重建。

```sh
node arena/art/tools/r4-register/register.mjs arena/art/tools/r4-register/examples/c1-head.json /tmp/c1-head-registration
sha256sum /tmp/c1-head-registration/head.png
```

锁定 pngjs 7 构建的 `head.png` SHA-256：`64c9e6d78f376583a77e895c87dbac527f3d15238113a5ded32cd0bfabe77a33`。源裁框 `[267,79,780,1025]`，置入画布 `[110,15,82,108]`；人工读数颅顶 y=85、颏 y=1038，映射至约 y=15.63、116.05（100.42px）。骨架锚点是目标，不代表已证实头、颈及未来身体接合。头部当前层唯一；未来身体与前发的相对深度仅为待美术评审的建议。
