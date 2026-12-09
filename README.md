# 五10《猜数游戏有捷径》应用骨架

- 形态：Godot 4 HTML5／Web Compatibility（无线程）短情境「快递柜监控要折半查」
- `classroomReady`: **false**（未全真测试，不称可上课、不部署）
- 预览：见 `PREVIEW.md`（端口 **8840**）

## 目录

| 路径 | 内容 |
| --- | --- |
| `godot/` | 学生端 Godot 4.7 工程（S1 拖中点／S2 拖排序／S3 拨时间轴中点） |
| `godot/export/web/` | Web 导出产物 |
| `intro/` | 独立导入（自 `/workspace/g5l10/导入/` 同步；Flow／ChatGPT 位） |
| `teacher/` | 免密驾驶舱最低集 |
| `static/student.html` | 班级姓名登录壳（501–504 roster stub） |
| `data/lesson_config.json` | 达标≥80%、法宝3、证据字段、媒体口径 |
| `private/roster.json` | 名单 stub（拷自五9，非五7关卡模板） |
| `server.py` | 预览 API＋静态 |

## 证据字段

`triad_ok` `guess100_half_ok` `half_observe_ok` `half_rule_ok` `scale_advantage_ok` `algo3_ok` `timeline_half_ok`

## 未完成情况

见 [`docs/未完成情况_20261209.md`](docs/未完成情况_20261209.md)。**没做完，不能称可上课，`classroomReady=false`，不合 main。**
