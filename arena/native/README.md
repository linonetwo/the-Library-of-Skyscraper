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
