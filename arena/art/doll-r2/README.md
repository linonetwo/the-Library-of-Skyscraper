# R2 idle 原图重建

安装锁定依赖：在 `arena/art/tools/r2-atlas` 执行 `npm ci`，在 `arena/e2e` 执行 `npm ci` 并安装对应 Playwright Chromium（`npx playwright install chromium`）。从仓库根目录运行：

```sh
node arena/art/doll-r2/e-idle/inspect.cjs
node arena/art/doll-r2/e-idle/register.cjs
node arena/art/doll-r2/se-idle/inspect.cjs
node arena/art/doll-r2/se-idle/register.cjs
node arena/art/doll-r2/sw-idle/split.cjs
node arena/art/doll-r2/sw-idle/register.cjs
```

拆件脚本读取各目录 `atlas-original.png`，覆盖同目录四个 PNG；注册脚本覆盖 `registered/` 内四层和 contact 图。输出依赖 Playwright 所用 Chromium 的 canvas 栅格化版本，应使用仓库锁定依赖及其匹配浏览器。重建后用 `git diff --exit-code -- arena/art/doll-r2/{e-idle,se-idle,sw-idle}/*.png arena/art/doll-r2/{e-idle,se-idle,sw-idle}/registered/*.png` 检查图像字节是否一致。
