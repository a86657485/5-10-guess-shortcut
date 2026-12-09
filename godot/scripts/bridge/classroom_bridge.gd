extends Node
## JS bridge：外壳身份注入＋证据／法宝／进度

func adopt_shell_identity() -> Dictionary:
	if not OS.has_feature("web"):
		return {}
	if not JavaScriptBridge:
		return {}
	var win = JavaScriptBridge.get_interface("window")
	if win == null or win.G5L10Bridge == null:
		return {}
	var raw = win.G5L10Bridge.getShellStudent()
	if raw == null:
		return {}
	var text := str(raw)
	if text == "" or text == "null":
		return {}
	var parsed = JSON.parse_string(text)
	if typeof(parsed) != TYPE_DICTIONARY:
		return {}
	return parsed

func report_evidence(key: String, value: bool) -> void:
	_js_call("reportEvidence", [key, value])

func report_hint_used() -> void:
	_js_call("reportHintUsed", [])

func report_station(station_id: String, passed: bool) -> void:
	_js_call("reportStation", [station_id, passed])

func save_progress(payload: Dictionary) -> void:
	_js_call("saveProgress", [JSON.stringify(payload)])

func request_restore(student_id: String) -> void:
	if not OS.has_feature("web"):
		print("[bridge:request_restore] desktop skip %s" % student_id)
		return
	if not JavaScriptBridge:
		return
	var win = JavaScriptBridge.get_interface("window")
	if win == null or win.G5L10Bridge == null:
		return
	var raw = win.G5L10Bridge.loadProgress(student_id)
	if raw == null:
		return
	var text := str(raw)
	if text == "" or text == "null":
		return
	var parsed = JSON.parse_string(text)
	if typeof(parsed) == TYPE_DICTIONARY:
		GameState.apply_restore(parsed)

func _js_call(method: String, args: Array) -> void:
	if not OS.has_feature("web"):
		print("[bridge:%s] %s" % [method, str(args)])
		return
	if not JavaScriptBridge:
		return
	var win = JavaScriptBridge.get_interface("window")
	if win == null:
		return
	var bridge = win.G5L10Bridge
	if bridge == null:
		return
	match method:
		"reportEvidence":
			bridge.reportEvidence(args[0], args[1])
		"reportHintUsed":
			bridge.reportHintUsed()
		"reportStation":
			bridge.reportStation(args[0], args[1])
		"saveProgress":
			bridge.saveProgress(args[0])
