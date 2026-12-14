# 第10课导入场景图生成提示词

> 用途：父代理／美术／浏览器生图。**优先 GPT／ChatGPT**；不默认 Gemini。
> 输出 16:9，交付压成 1280×720 JPEG，同名覆盖 `art/`。
> 本文件仅供制作端，不能出现在学生页。

## 锁定画风（2026-12-08 总管代拍）

**轻像素＋柔和厚涂**：轻像素结构＋柔和厚涂上色，课堂游戏感、舒服不刺眼；**禁止实景照片风／电影剧照风／GenerateImage 写实占位**。

## 角色称谓（锁定）

| 称谓 | 身份 | 形象要点 |
| --- | --- | --- |
| **小南** | **玩家／学生化身** | 约 11 岁，短发，暖黄外套，好奇冷静 |
| **阿星** | **委托／值班 NPC** | 约 18 岁，短发，浅灰卫衣＋深蓝背心，把快递柜监控委托交给小南 |

## 统一中文风格前缀

深圳普通小区快递柜大厅＋小型物业监控角。轻像素＋柔和厚涂插画，冷灰蓝柜体＋暖琥珀灯，轮廓清楚、色块柔和，适合投影。不要照片写实、不要赛博、不要图标墙。

## 统一英文风格前缀（粘贴用）

Soft thick-paint illustration with light pixel-art structure for a Grade 5 classroom game intro. Shenzhen residential parcel locker lobby and a small property CCTV monitor corner. Cool gray-blue metal lockers, soft amber lamp, cozy game-like colors, gentle painterly fills, readable silhouettes. Characters: Xiao Nan (player, about 11, short hair, warm yellow jacket, curious calm) and A-Xing (duty NPC, about 18, short hair, light gray hoodie and navy vest, entrusts the task). NOT photorealistic, NOT cinematic photo, NOT live-action. No text, numbers, subtitles, watermarks, logos, brand names, icons, SVG UI, dashboards, sci-fi holograms, cyberpunk, emoji, or big-head cartoon. Characters do not stare at the camera.

**负面：不要写实照片、不要剧照、不要图标、不要文字数字字幕水印 logo、不要危险攀爬。**

## 1. `art/poster_locker.jpg` 开场海报

中文：开场海报／视频 poster。空柜＋监控角；阿星把委托交给小南。
英文：Use the unified English prefix. Evening locker lobby into monitor corner. One cubby clearly empty. A-Xing entrusts Xiao Nan (player) to help; Xiao Nan stands ready at a safe distance. Empty cubby and monitor desk with long scrubber timeline in one wide 16:9 frame. Soft thick paint + light pixel, no text.

## 2. `art/scene_empty_shelf.jpg` 空货架

中文：货不见了；微试做／对照可用。
英文：Use the unified English prefix. Medium close-up of an open empty metal locker cubby. Soft lobby light; A-Xing concerned nearby; Xiao Nan (player) peering safely from the side. Emphasize missing package. Soft thick paint + light pixel, no label text.

## 3. `art/scene_monitor_scrub.jpg` 监控从头滑

中文：从头一格格滑时间轴。
英文：Use the unified English prefix. Over-the-shoulder monitor desk: playback UI with long timeline scrubber dragged slowly from the left. Xiao Nan (player) looks tired of the long scrub; A-Xing watches. Abstract ticks only—no readable digits/Chinese. Soft thick paint + light pixel.

## 4. `art/scene_midpoint.jpg` 拨到中间时刻

中文：先拨正中间；微试做卡。
英文：Use the unified English prefix. Same monitor desk; a hand dials the scrubber to the middle of the timeline. Freeze-frame on cubby at midday—parcel presence ambiguous. A-Xing gestures midpoint; Xiao Nan (player) leans in thoughtfully. Soft thick paint + light pixel, no readable numbers.

## 5. `art/preview_guess.jpg` 预告·训练台猜数

中文：「本课去哪玩」短卡 1。
英文：Use the unified English prefix. Warm-up training desk beside monitor with abstract number-line board (marks only, no digits) and pointer near middle. Xiao Nan (player) reaches the middle marker; A-Xing encourages. Soft thick paint + light pixel, card-crop friendly.

## 6. `art/preview_scale.jpg` 预告·放大范围

中文：「本课去哪玩」短卡 2。
英文：Use the unified English prefix. Same desk but much longer number line across the desk. Xiao Nan (player) surprised; A-Xing points mid-way. Soft thick paint + light pixel, no digits/formulas.

## 7. `art/preview_timeline.jpg` 预告·监控折半

中文：「本课去哪玩」短卡 3。
英文：Use the unified English prefix. Monitor corner hero: timeline centered, soft locker CCTV in background; Xiao Nan (player) and A-Xing ready for midpoint checks. Soft thick paint + light pixel, no UI icons/text.

## 8. `art/reveal_title.jpg` 课题揭晓背景

中文：末屏背景（标题 HTML 叠字，图内无字）。
英文：Use the unified English prefix. Wide quiet evening locker lobby + monitor corner; Xiao Nan (player) and A-Xing turn toward the desk ready to explore. Softer contrast in center/lower third for HTML title—but generate NO text in the image. Soft thick paint + light pixel, keep scene rich.

## 交付核对

1. 画风必须是轻像素＋柔和厚涂；发现写实照片风即作废重出。
2. 称谓：玩家＝小南，阿星＝委托／值班 NPC。
3. 同名覆盖；美术配套图到了可再热替换。
4. 合成版 MP4 可先留；定稿图齐后再重合成可选。
