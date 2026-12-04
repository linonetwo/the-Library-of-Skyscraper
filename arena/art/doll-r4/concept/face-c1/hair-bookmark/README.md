# 巡书使 · 红书签短发试戴

底图是 `../revision-b/c1b.png`；这件发型独立开关，脸、耳、颈与眼都由底图提供。`hair-original.png` 由 Astra 使用 proxy-imagegen 按 `prompt.txt` 生成，`hair-registered.png` 是同一发型投到脸原画布后的结果。使用两张独立层而非试戴合成图参与换装。

运行 `node fit.cjs`（依赖 `pngjs`，或设 `PNG_LIB`）可从两件原图重建注册发层、全尺寸 `try-on.png` 以及骨顶到颏 100/33 像素的缩图。转换值和层序在 `registration.json`。红书签在近景可辨，远景主要靠斜分头发的剪影与眉眼间的间隔。该样本只有朝左前的头部；当日游戏截图使用现有战斗角色。
