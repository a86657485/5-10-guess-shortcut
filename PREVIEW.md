# 五10 预览说明（骨架迭代，不称可上课）

## 端口

- **预览端口：`8840`**（`127.0.0.1`）
- **禁止**：`8797`／`8809`／`8766`

## 启动

```bash
cd /workspace/g5l10/app
python3 server.py
```

## 入口

| 路径 | 说明 |
| --- | --- |
| http://127.0.0.1:8840/ | 学生壳 |
| http://127.0.0.1:8840/intro/ | 独立导入（含 `第10课导入片_合成版_v1.mp4`） |
| http://127.0.0.1:8840/teacher/ | 免密驾驶舱 |
| http://127.0.0.1:8840/godot/ | Godot Web 导出 |
| http://127.0.0.1:8840/static/exam.html | 分层考核（题库热插；打乱／复盘重答／未达标不开奖励） |
| http://127.0.0.1:8840/api/exam_bank | 题库 API |

## Godot

```bash
godot --path /workspace/g5l10/app/godot
godot --headless --path /workspace/g5l10/app/godot --export-release Web /workspace/g5l10/app/godot/export/web/index.html
```

## 持久化 stub

- 浏览器 `localStorage` 键：`g5l10_progress:<studentId>`
- 规则：刷新／重登恢复证据、**法宝剩余次数**（不回满配额）、站进度、**基础分取历史较大值**；挑战分不覆盖基础分
- 缺口：无服务端 SQLite／课堂库；跨设备不共享；仅预览内存＋localStorage

## 题库（已接入）

- `questions.json` SHA `815215fd…1ab4dd`（2026-12-08-g5l10-assessment-v0.1.2-working；基础16＋挑战4；工作线 APPROVED_WORKING）
- 入口：http://127.0.0.1:8840/static/exam.html
- 工作达标线：≥13／16（总管代批 APPROVED_WORKING，≠锁卷）；`reward_unlocked_only_if_base_pass`

## 默认占位

- 达标：工作线 ≥13／16（**总管代批／APPROVED_WORKING**）；配置 ≥80%；≠锁卷≠可上课
- 法宝：整课 3（总管代批；刷新／换站不恢复；指路不代做；上报 teacher）；媒体 Flow／ChatGPT；`classroomReady=false`
