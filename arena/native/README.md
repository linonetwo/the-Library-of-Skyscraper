# Arena · 骨骼试验台

`cargo run` 打开独立的 Bevy 正交视图。左右拖动鼠标或单指滑动旋转模型。
两秒循环中，上臂保持固定，衣袖在肘部连续弯曲，带独立腕角的手套带动法杖。
这是一件技术样件。现有网页和服务端继续使用各自的入口。

`cargo run --example gallery` 打开双层书廊样间。地板逐格放置，层距 3.35 米，
场景由重复使用的书架、栏杆、灯具组成。上层点光源投射实时阴影，灯具网格关闭投影，配合自发光纸罩模拟透光。
当前为桌面空间与照明实验，独立于联机地图。重建静态模块时在 `arena/art/sculta`
运行（另外两件的名字是 `gallery-rail` 和 `archive-bay`）：

```sh
npx --yes sculta-3d@0.4.7 eval --scene --out ../../native/assets/gallery-lamp.glb < gallery-lamp.pipe
```

### 书廊角色

WASD 按画面方向在上层平台移动，空格切换近景和全景，C 穿脱雨披。
两位 18 岁角色使用平视四头身原画，竖直面片与场景共用深度测试。
鞋底到头顶按 1.62 米计算，30° 正交俯视投影约 1.403 米，伙伴头顶上方
60 像素发束额外计高。`assets/hd2d/overlay.png` 和 `hero.png` 共用
418×984 画布与脚锚，更换衣物时不要单独裁边。

在有显示服务的环境下运行以下命令可自动截屏退出。无头 Linux 可使用
Xvfb，设置 `WGPU_BACKEND=vulkan` 并选择 Mesa Lavapipe ICD。

```sh
GALLERY_CAPTURE=/tmp/gallery-near.png cargo run --locked --example gallery
GALLERY_WIDE=1 GALLERY_CAPTURE=/tmp/gallery-far.png cargo run --locked --example gallery
```

## 三层书厅 · 本地行走

在 `arena/native` 运行 `ATRIUM_PLAY=1 cargo run --locked --example grand_atrium`。
不设 `ATRIUM_PLAY` 仍是原有静态预览。行走与 `gallery` 共用 1.62 米主角、
披风与脚影；近景保持标准等距投影，镜头沿连续坡面跟随，鞋底对齐可见台阶。

- WASD 按画面方向移动；方向键沿场景坐标移动（右为 +X，下为 +Z），左 Shift 加速。
- T 从阅读区开始自动步行，经过西梯、二层桥和东梯到三楼，按移动键即可接手。R 回起点。
- 空格切换 6.4 / 10 米视高，X 对照局部剖切开关，C 切换披风。
- 两座楼梯均朝 +Z 上升：从 `z=-5` 一端上楼，`z=5` 一端下楼。
  西梯中心 `x=-13.5`，东梯中心 `x=13.5`；二层沿 `z=0` 过桥。

示例使用 #287 的米制几何，原点在厅中央；本地 `x,z` 加 `18,15` 后对应服务端平面米数。
空洞、风井和楼梯净空限制通行，另对家具、灯座和柱子加了本地矩形避让。
剖切仅改变可见性，不改变楼板或碰撞。未连接服务器，不模拟射线、战斗或联网同步。

`cargo test --locked --example grand_atrium` 检查楼板、双向换层和输入。以下命令在有显示服务时
按同一路线加速步行，输出 `atrium-{before,after,west,bridge,east,top}.png` 后退出：

```sh
mkdir -p /tmp/atrium-proof
ATRIUM_PLAY=1 ATRIUM_PROOF=/tmp/atrium-proof cargo run --locked --example grand_atrium
```

## 资产方向

从 `arena/art/rig-lab` 执行，工具为 Sculta 0.4.7、Blender 4.5.9 LTS：

```sh
npx --yes sculta-3d@0.4.7 eval --scene --out /tmp/sleeve.glb < sleeve.pipe
blender -b -t 2 --factory-startup -noaudio --python-exit-code 1 \
  --python bind.py -- /tmp/sleeve.glb "$PWD/../../native/assets/sleeve.glb"
```

Sculta 以米为单位建 11 个部件。Blender 在 Z 向上空间绑定上臂、前臂、手，
袖子跨肘 10 厘米分配混合权重，其余部件按骨骼刚性跟随。导出 Y 向上 GLB 后由 Bevy 播放。
修改形状时从 `.pipe` 和 `bind.py` 重建。实测将成品重新导入 Sculta
会将穿插的部件视为相交壳体；以 `strict: false` 读取后导出只剩一份静态网格。

## 平台

桌面和移动共用 `src/lib.rs`，Linux 窗口启动器在 `src/main.rs`。
Android ARM64 编译检查：`cargo check --lib --target aarch64-linux-android`。
移动安装包、平台资源打包和真机帧耗属于后续工作。
