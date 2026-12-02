# R2 静态图层图集

在本目录执行 `npm ci && npm test && npm run build`（Node.js，依赖锁定的 pngjs 7.0.0）。输入为客户端 `doll-<direction>-r2` 目录中的 idle 四个透明图层。按 E、SE、S、SW、W、NW、N、NE 固定顺序发现目录；已存在的目录必须包含全部四层，缺失时构建失败。输出 `arena/client/public/assets/doll-r2-atlas/atlas.png` 和 `atlas.json`；顺序固定，逐层按非零 alpha 裁剪并确定性 shelf 排列，每帧外扩一像素边缘颜色，外侧再留一像素透明间隔。

JSON 的 `frames` 按 `方向/图层` 索引；`sourceSize` 是原始画布，`trim` 是原画布内裁剪矩形，`frame` 是图集中矩形，`pivot` 是原画布坐标的公共脚点。复原时把图集 frame 拷贝到透明 sourceSize 画布的 trim 左上角。测试对八层逐字节比对重建结果，并检查挤色、透明间隔及重复打包一致。该图集只覆盖现有 E/SW idle，不表示其他方向或动画已制作。

每个方向可额外交付完整的 `body.png`、`coat-ink.png`、`coat-field.png` 三件服装槽；三件同时存在时按上述顺序登记，全部不存在时保留原四层行为，部分存在会报错。服装槽沿用同一画布和脚点合同。
