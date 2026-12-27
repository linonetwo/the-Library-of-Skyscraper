# 书廊试衣间 · gallery-01

独立美术工具。使用 Bevy 书廊的 GLB、人物与独立披肩，在浏览器中按相同的 45° 方位和 30° 俯角审图。只读取美术素材，不连接对局或改变客户端引擎。美术组可以在本地迭代，进游戏仍由 `arena/native/examples/gallery` 复核。

从本目录运行：

```sh
npm install
node --test ruler.test.mjs identity.test.mjs
npm run build
node identity/batch.mjs
```

用本地静态服务打开 `dist/index.html`。构建也可以直接 `node build.mjs /path/to/preview/studio`，环境变量 `ARENA_NATIVE_ASSETS` 可指定另一工作树的 `arena/native/assets`。正常使用请准备 `archive-bay.glb`、`gallery-lamp.glb`、`gallery-rail.glb` 以及 `hd2d/{hero,peer,overlay}.png`。原生资产来自 #277。发布索引仅供内部美术预览。

- Z 近景，C 雨披，W 走动，R 标尺，H 净景（点击画面返回）。当前为正面姿态的行走重心与地面测试。转角和后视仍需方向图。
- `ruler.mjs` 按人物的实际头顶、下巴、鞋底和脚心水平位置标定；马尾高出头顶 34 px 仍保持身体与主角同高。两段竖向映射让下巴至鞋底占 75%。同一姿态下，披肩直接复用主角网格。
- `node identity/batch.mjs` 无参数仍输出 gallery-01 的四项历史工单：场景、身高、剧情、宣传。

## 固定整身皮肤（仅生成 JSONL，不联网派图）

```sh
node identity/batch.mjs --character hero-18 --skin base,rain --batch dec28-01 > /tmp/dec28-01.jsonl
node identity/batch.mjs --character hero-18 --skin rain --batch dec28-02 --groups staff-hit --directions front,back
```

前三项必填，批次号用英文字母、数字、下划线或短横线，每次派图换号。`--groups` 默认 `idle,walk,staff-cast,staff-hit,dialogue,key-art`。前四组为四头身逐帧整身原画，每方向一张，`--directions` 默认 `front,front-right,right,back-right,back,back-left,left,front-left`（左右指画面）。剧情与宣传各一张自然七头身图，不随方向重复。首例共 68 行。

`staff-cast` 三列两排，按行读起手、蓄、送杖、释放、回收、收势；其余动作单排。`staff-hit` 独立受击。两者固定本人右手握杖，`sourceManifest` 为仓库根相对路径，清单内路径相对外部参考集 `arena-hd2d-study` 根目录，以 SHA-256 核对。外部图不随仓库分发，生成工单无需挂载。

`identity/hero-18.json` 锁定本人左右、脸发及标尺身高；`identity/skins.json` 每套独立描述全身，不拆槽、不做骨骼。新增角色时用相同 ID 命名 JSON 并登记整套皮肤。修改对应数据时递增其 revision。`references` 相对仓库根，雨披仅作参考。保留批次、版本与 `id`，按 `id` 归档原图及回填工单。

逐格按 `frames.index` 从 0 起量取：单格左上原点，向右、下为正，像素 `[x,y]`。`foot` 为双脚间重心在地面的投影，持杖帧另填 `staffTip`（黄铜尖端中心）；`null` 表示尚未测量，不是零点。按 `review` 清单另制审核对照片，单套补图时调用另一套同姿存档；未齐或未测不验收。
