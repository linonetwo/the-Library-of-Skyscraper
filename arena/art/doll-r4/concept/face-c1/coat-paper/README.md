# 纸页领巡书短外套：上半身试穿

`upper-fitting.png` 是 360×480 共用画布上的实际叠合；`upper-close.png` 是原尺寸近景裁切。使用 `coat-registered.png` → `face-registered.png` → `hair-registered.png` 叠放，所有图层坐标为零偏移。肩腕、颈片注册见 `registration.json`。服装与发型都可独立卸下，实际使用 C1b 脸，不是将不同概念图并排展示。

`original.png` 是指定代理的 1312×1199 原图，未修写。注册时保留衣件最大连通区域和两像素边缘，去掉手袖外的游离彩点，保留领扣、两袖与书签。用已安装的 `pngjs` 运行 `node fit.cjs` 可重建。生成用了两次独立请求：第一次 HTTP 502，第二次成功，未发第三次。

目前只有头、发、衣三个实物件，未交付身体、手或腿。这是领腕接口试穿，不是全身造型或运行时验收。
