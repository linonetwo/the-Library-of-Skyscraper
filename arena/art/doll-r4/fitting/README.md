# R4 开发者上半身试穿

静态入口 `arena/art/doll-r4/fitting/index.html`。只用于开发者审稿，保留相邻 `concept/face-c1/coat-paper/` 路径；从 `doll-r4/` 启动静态服务后打开 `http://127.0.0.1:5232/fitting/`。不占用游戏或现有 :5220 服务。

```sh
python3 -m http.server 5232 --bind 127.0.0.1 --directory arena/art/doll-r4
```

独立层顺序：衣装→脸部→前发。直接读取 `../concept/face-c1/coat-paper/{coat,face,hair}-registered.png`，三层全部同画布 360×480、零偏移、等缩放，不再套用原始头部的局部缩放。每层可开关、上传替换 PNG、调整坐标及宽高，配准数据可 JSON 往返。下一件衣在“载入衣装 PNG”选择新的同画布注册图即可，不改变脸/发素材与配准。完整帧可用“按完整画布配准”恢复零偏移，局部 PNG 使用当前坐标输入。上传只在浏览器本地读取。

素材来源与注册依据见 `../concept/face-c1/coat-paper/registration.json` 和同目录 README。页面没有把合成整张人物作为输入；没有重复复制主美注册图。`.workspace[data-ready="true"]` 表示三张图全部解码并实际渲染完成。

三个距离共享同一套部件与配准：审稿放大1.5×、全身参考130px的实机1×、80px远景。当前仅交付衣、脸、发；身体、手、腿仍留白，不能称完整人物或游戏运行时验收。脚锚(152,408)和头长100辅助线可关闭；“实机1×”仅指CSS像素参考，不改游戏镜头。

```sh
PLAYWRIGHT_MODULE=/home/user/arena-dec01-visual/arena/tools/node_modules/playwright/index.mjs \
PREVIEW_URL=http://127.0.0.1:5232/fitting/ node smoke.mjs
```

`smoke.mjs` 验证真实三张注册图的逐像素合成顺序与零偏移、衣/脸/发独立开关、三个画布尺寸、衣槽替换不修改脸/发、配准导入导出、390px无横向溢出及无 pageerror。输出真实浏览器截图 `evidence/try-on.png`、`evidence/face-only.png`。测试借另一张已有 PNG 检查替换机制，不把它称作第二件美术衣装。
