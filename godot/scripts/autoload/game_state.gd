extends Node
## 五10 学习状态：证据对齐终稿；法宝 3；可序列化供刷新重登 stub

signal state_changed
signal hint_changed
signal evidence_changed

const HINT_QUOTA := 3
const MIDPOINT_TOLERANCE := 1
const EVIDENCE_KEYS := [
	"triad_ok", "guess100_half_ok", "half_observe_ok", "half_rule_ok",
	"scale_advantage_ok", "algo3_ok", "timeline_half_ok"
]

var token: String = ""
var student_id: String = ""
var class_id: String = ""
var display_name: String = ""
var guest: bool = false
var intro_seen: bool = false
var exam_unlocked: bool = false
var reward_eligible: bool = false
var knowledge_passed: bool = false
var base_score: int = 0
var challenge_score: int = 0
var hint_remaining: int = HINT_QUOTA
var hint_used: int = 0
var focus_target: String = "login"
var undo_stack: Array = []
var misses: Dictionary = {}  # task_id -> count
var evidence: Dictionary = {}
var station_pass: Dictionary = {"S1": false, "S2": false, "S3": false}
var secret_target_100: int = 58
var secret_target_1000: int = 742
var secret_event_minute: int = 14 * 60  # 14:00 对齐教材第1次
var s1_snapshot: Dictionary = {}
var s2_snapshot: Dictionary = {}
var s3_snapshot: Dictionary = {}

func _ready() -> void:
	_reset_evidence()

func reset_local() -> void:
	token = ""
	student_id = ""
	class_id = ""
	display_name = ""
	guest = false
	intro_seen = false
	exam_unlocked = false
	reward_eligible = false
	knowledge_passed = false
	base_score = 0
	challenge_score = 0
	hint_remaining = HINT_QUOTA
	hint_used = 0
	focus_target = "login"
	undo_stack.clear()
	misses.clear()
	station_pass = {"S1": false, "S2": false, "S3": false}
	s1_snapshot.clear()
	s2_snapshot.clear()
	s3_snapshot.clear()
	_reset_evidence()
	state_changed.emit()
	hint_changed.emit()

func _reset_evidence() -> void:
	evidence.clear()
	for k in EVIDENCE_KEYS:
		evidence[k] = false
	evidence_changed.emit()

func set_evidence(key: String, value: bool = true) -> void:
	if key not in EVIDENCE_KEYS:
		push_warning("unknown evidence key: %s" % key)
		return
	if evidence.get(key, false) == value:
		return
	evidence[key] = value
	evidence_changed.emit()
	_recompute_stations()
	ClassroomBridge.report_evidence(key, value)
	persist()
	state_changed.emit()

func _recompute_stations() -> void:
	station_pass["S1"] = bool(evidence.get("triad_ok")) \
		and bool(evidence.get("guess100_half_ok")) \
		and bool(evidence.get("half_observe_ok")) \
		and bool(evidence.get("half_rule_ok"))
	station_pass["S2"] = bool(evidence.get("scale_advantage_ok")) \
		and bool(evidence.get("algo3_ok"))
	station_pass["S3"] = bool(evidence.get("timeline_half_ok"))
	if station_pass["S1"] and station_pass["S2"] and station_pass["S3"]:
		exam_unlocked = true

func use_hint() -> bool:
	if hint_remaining <= 0:
		return false
	hint_remaining -= 1
	hint_used += 1
	hint_changed.emit()
	ClassroomBridge.report_hint_used()
	persist()
	return true

func record_miss(task_id: String) -> int:
	var n := int(misses.get(task_id, 0)) + 1
	misses[task_id] = n
	persist()
	return n

func push_undo(snapshot: Dictionary) -> void:
	undo_stack.append(snapshot)

func pop_undo() -> Dictionary:
	if undo_stack.is_empty():
		return {}
	return undo_stack.pop_back()

func apply_login(payload: Dictionary) -> void:
	student_id = str(payload.get("id", student_id))
	class_id = str(payload.get("classId", class_id))
	display_name = str(payload.get("name", display_name))
	guest = bool(payload.get("guest", false))
	token = str(payload.get("token", token))
	focus_target = "hub"
	state_changed.emit()
	# try restore after identity known
	ClassroomBridge.request_restore(student_id)

func to_dict() -> Dictionary:
	return {
		"studentId": student_id,
		"classId": class_id,
		"displayName": display_name,
		"guest": guest,
		"introSeen": intro_seen,
		"examUnlocked": exam_unlocked,
		"rewardEligible": reward_eligible,
		"knowledgePassed": knowledge_passed,
		"baseScore": base_score,
		"challengeScore": challenge_score,
		"hintRemaining": hint_remaining,
		"hintUsed": hint_used,
		"evidence": evidence.duplicate(),
		"stationPass": station_pass.duplicate(),
		"misses": misses.duplicate(),
		"s1": s1_snapshot.duplicate(),
		"s2": s2_snapshot.duplicate(),
		"s3": s3_snapshot.duplicate(),
	}

func apply_restore(payload: Dictionary) -> void:
	if payload.is_empty():
		return
	intro_seen = bool(payload.get("introSeen", intro_seen))
	exam_unlocked = bool(payload.get("examUnlocked", exam_unlocked))
	reward_eligible = bool(payload.get("rewardEligible", reward_eligible))
	knowledge_passed = bool(payload.get("knowledgePassed", knowledge_passed))
	# 基础分不因挑战覆盖
	base_score = int(payload.get("baseScore", base_score))
	var ch := int(payload.get("challengeScore", challenge_score))
	challenge_score = ch
	hint_remaining = int(payload.get("hintRemaining", hint_remaining))
	hint_used = int(payload.get("hintUsed", hint_used))
	var ev = payload.get("evidence", {})
	if typeof(ev) == TYPE_DICTIONARY:
		for k in EVIDENCE_KEYS:
			evidence[k] = bool(ev.get(k, evidence.get(k, false)))
	var sp = payload.get("stationPass", {})
	if typeof(sp) == TYPE_DICTIONARY:
		for k in ["S1", "S2", "S3"]:
			station_pass[k] = bool(sp.get(k, station_pass.get(k, false)))
	var ms = payload.get("misses", {})
	if typeof(ms) == TYPE_DICTIONARY:
		misses = ms.duplicate()
	s1_snapshot = payload.get("s1", {}).duplicate() if typeof(payload.get("s1", {})) == TYPE_DICTIONARY else {}
	s2_snapshot = payload.get("s2", {}).duplicate() if typeof(payload.get("s2", {})) == TYPE_DICTIONARY else {}
	s3_snapshot = payload.get("s3", {}).duplicate() if typeof(payload.get("s3", {})) == TYPE_DICTIONARY else {}
	_recompute_stations()
	evidence_changed.emit()
	hint_changed.emit()
	state_changed.emit()

func persist() -> void:
	ClassroomBridge.save_progress(to_dict())

func is_near_midpoint(value: int, lo: int, hi: int, tol: int = MIDPOINT_TOLERANCE) -> bool:
	var mid := int(floor((lo + hi) / 2.0))
	return abs(value - mid) <= tol
