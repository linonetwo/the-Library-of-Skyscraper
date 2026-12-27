# 书廊试衣间 · gallery-01

独立美术工具。使用 Bevy 书廊的 GLB、人物与独立披肩，在浏览器中按相同的 45° 方位和 30° 俯角审图。只读取美术素材，不连接对局或改变客户端引擎。美术组可以在本地迭代，进游戏仍由 `arena/native/examples/gallery` 复核。

从本目录运行：

```sh
npm install
npm test
npm run build
node identity/batch.mjs
```

用本地静态服务打开 `dist/index.html`。构建也可以直接 `node build.mjs /path/to/preview/studio`，环境变量 `ARENA_NATIVE_ASSETS` 可指定另一工作树的 `arena/native/assets`。正常使用请准备 `archive-bay.glb`、`gallery-lamp.glb`、`gallery-rail.glb` 以及 `hd2d/{hero,peer,overlay}.png`。原生资产来自 #277。发布索引仅供内部美术预览。

- Z 近景，C 雨披，W 走动，R 标尺，H 净景（点击画面返回）。当前为正面姿态的行走重心与地面测试。转角和后视仍需方向图。
- `ruler.mjs` 按人物的实际头顶、下巴、鞋底和脚心水平位置标定；马尾高出头顶 34 px 仍保持身体与主角同高。两段竖向映射让下巴至鞋底占 75%。同一姿态下，披肩直接复用主角网格。
- `identity/batch.mjs` 每行输出一张 JSON 工单，共四项：四头身双人及雨披设定、身高补充、同人自然比例立绘、同人横幅插画。工具只组合已保存的提示词，派图和审核另行进行。换人时建立新身份版本，保留本人左右侧、刘海分缝、五金轮廓与颜色锚点；不要把发高当身高。新衣物按槽作透明分件并登记遮挡关系。
