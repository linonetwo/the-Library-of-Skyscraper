# R4 开发者局部试戴

静态入口 `arena/art/doll-r4/fitting/index.html`。可原样挂载到 :5220 的任意子目录，全部引用均为相对路径；只用于开发者审稿。

```sh
python3 -m http.server 5220 --bind 127.0.0.1 --directory arena/art/doll-r4/fitting
```

独立层顺序：后发（空槽）→修订脸 C1-B→真实独立发件。每层可开关、上传替换 PNG、调整坐标及宽高，配准数据可 JSON 往返。完整360×480帧使用“按完整画布配准”，局部PNG使用当前坐标输入。上传文件仅由浏览器本地读取。

默认素材分别原样复制自 `dec04-face/b/c1b.png` 与 `dec04-face/hair/hair-registered.png`。后者是主美 `fit.cjs` 从真实独立透明发件配准出的图层。两张图共用1312×1199源画布，头顶85、下颌905，缩放100/820，位移(72,5.634146)，映射到注册画布的头顶16、下颌116。页面没有合成整张人物作为输入。

三个距离共享同一套部件与配准：审稿放大1.5×、全身参考130px的实机1×、80px远景。当前只有局部头部，身体留白。脚锚(152,408)和头长100辅助线可关闭；“实机1×”仅指CSS像素参考，不改游戏镜头。

```sh
PLAYWRIGHT_MODULE=/home/user/arena-dec01-visual/arena/tools/node_modules/playwright/index.mjs \
PREVIEW_URL=http://127.0.0.1:5220/ node smoke.mjs
```

`smoke.mjs` 覆盖脸/发独立开关像素变化、三个画布尺寸、PNG替换、配准导入导出、窄屏。输出实机浏览器截图 `evidence/try-on.png`、`evidence/face-only.png`。
