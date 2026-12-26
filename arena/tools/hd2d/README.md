# 侧走参考帧

在 ComfyUI 的 `fl2va` 模板中给 `MiniMaxH3ImageToVideo` 相同的平涂底色全身首尾帧。固定镜头，原地匀速走，要求脚跟触地、承重、蹬离，手臂自然反摆。保留 24 fps、124 帧、384 × 576，输出静音视频。先看接触表，选同一只脚两次落地之间的片段。

```sh
node arena/tools/hd2d/walk.mjs walk.mp4 side-walk
```

依赖 Node 和 FFmpeg（可用 `FFMPEG` 指定路径）。`walk.mjs` 是首个样本的参数，换片时按素材修改：`start` 包含，`end` 排除，`count` 至多等于片段帧数；`key` 取自背景，`pivot` 为单格左上角起算的脚底像素。选用与服饰区分明显的纯色底。输出同名前缀的 RGBA PNG 与 JSON，含帧号、动作相位、格子左上角、原片帧率、循环时长。

整身视频帧只供逐帧对比。逐帧对照二维骨架的 `WALK.sample(phase, …)`，调节承重和摆动，独立衣物挂在骨架上。运行时步相由实际移动距离决定。
