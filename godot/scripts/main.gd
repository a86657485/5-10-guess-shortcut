extends Control
## 短情境主壳：贴情境规格——±1中点、橙/蓝色带、规模滑条、先学卡、底部主按钮、三错递进

const BG := Color(0.102, 0.137, 0.196)
const PANEL := Color(0.141, 0.196, 0.275)
const ACCENT := Color(0.984, 0.749, 0.141)
const ORANGE := Color(0.976, 0.451, 0.086)  # 当前范围
const BLUE_EX := Color(0.35, 0.48, 0.72)    # 已排除
const OK := Color(0.29, 0.871, 0.502)
const MUTED := Color(0.788, 0.847, 0.910)

func _draft_tex(name: String) -> Texture2D:
	var path := "res://assets/art_draft/%s.png" % name
	if ResourceLoader.exists(path):
		return load(path) as Texture2D
	return null

func _add_draft_bg(parent: Control, tex_name: String, modulate_a: float = 0.35) -> void:
	var tex := _draft_tex(tex_name)
	if tex == null:
		return
	var tr := TextureRect.new()
	tr.texture = tex
	tr.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tr.modulate = Color(1, 1, 1, modulate_a)
	parent.add_child(tr)
	parent.move_child(tr, 0)

func _add_draft_portrait(parent: Control, tex_name: String, right: bool = false) -> void:
	var tex := _draft_tex(tex_name)
	if tex == null:
		return
	var tr := TextureRect.new()
	tr.texture = tex
	tr.custom_minimum_size = Vector2(110, 110)
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if right:
		tr.size_flags_horizontal = Control.SIZE_SHRINK_END
	parent.add_child(tr)

const DANGER := Color(0.97, 0.44, 0.44)

var root_layers: Dictionary = {}
var status_label: Label
var hint_btn: Button
var undo_btn: Button
var fx_overlay: ColorRect
var fx_label: Label
var mid_guide: ColorRect

# S1
var s1_lo := 1
var s1_hi := 100
var s1_half_count := 0
var s1_found := false
var s1_slider: HSlider
var s1_range_label: Label
var s1_feedback: Label
var s1_prompt: Label
var s1_band: ColorRect
var s1_band_left: ColorRect
var s1_band_right: ColorRect
var s1_learn: PanelContainer
var triad_object := false
var triad_range := false
var triad_cond := false
var observe_q := {"blue": false, "orange": false, "shrink": false}

# S2
var s2_scale_hi := 1000
var s2_lo := 1
var s2_hi := 1000
var s2_guesses := 0
var s2_found := false
var s2_slider: HSlider
var s2_scale: OptionButton
var s2_count_label: Label
var s2_compare: Label
var s2_prompt: Label
var s2_learn: PanelContainer
var algo_order: Array = []
var algo_slots: Array = []
var algo_buttons: Array = []

# S3
var s3_lo_min := 8 * 60
var s3_hi_min := 20 * 60
var s3_half_ok := 0
var s3_slider: HSlider
var s3_time_label: Label
var s3_feedback: Label
var s3_prompt: Label
var s3_cam: Label
var s3_band: ColorRect
var s3_ex_left: ColorRect
var s3_ex_right: ColorRect
var s3_learn: PanelContainer
var s3_found := false


func _try_adopt_shell_identity() -> void:
	var ident := ClassroomBridge.adopt_shell_identity()
	if ident.is_empty():
		_show_layer("login")
		return
	# 外壳已选名 → 注入，跳过「未登录」
	GameState.apply_login({
		"id": str(ident.get("id", "guest")),
		"classId": str(ident.get("classId", "")),
		"name": str(ident.get("name", "同学")),
		"guest": bool(ident.get("guest", false)),
		"token": str(ident.get("token", "shell")),
	})
	_show_layer("hub")
	_refresh_chrome()

func _apply_cjk_font() -> void:
	var font: Font = load("res://assets/fonts/NotoSansSC-Lesson.ttf")
	if font == null:
		push_warning("CJK font missing")
		return
	var th := Theme.new()
	th.default_font = font
	th.default_font_size = 18
	theme = th

func _ready() -> void:
	_apply_cjk_font()
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_build_chrome()
	GameState.state_changed.connect(_refresh_chrome)
	GameState.hint_changed.connect(_refresh_chrome)
	_try_adopt_shell_identity()
	call_deferred("_apply_deep_link")
	call_deferred("_forward_boot")

func _apply_deep_link() -> void:
	if not OS.has_feature("web"):
		return
	if not JavaScriptBridge:
		return
	var raw = JavaScriptBridge.eval("(() => { try { return new URLSearchParams(window.location.search).get('station') || ''; } catch (e) { return ''; } })()")
	var station := str(raw).strip_edges()
	if station in ["S1", "S2", "S3", "hub", "exam", "login"]:
		_show_layer(station)

func _build_chrome() -> void:
	var bg := ColorRect.new()
	bg.color = BG
	bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(bg)

	var top := HBoxContainer.new()
	top.set_anchors_preset(Control.PRESET_TOP_WIDE)
	top.offset_left = 16
	top.offset_right = -16
	top.offset_top = 8
	top.offset_bottom = 56
	top.add_theme_constant_override("separation", 12)
	add_child(top)

	status_label = Label.new()
	status_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	status_label.add_theme_color_override("font_color", MUTED)
	top.add_child(status_label)

	undo_btn = Button.new()
	undo_btn.text = "⌫ 撤回"
	undo_btn.pressed.connect(_on_undo)
	top.add_child(undo_btn)

	hint_btn = Button.new()
	hint_btn.text = "通关法宝 3"
	hint_btn.pressed.connect(_on_hint)
	top.add_child(hint_btn)

	for id in ["login", "hub", "S1", "S2", "S3", "exam"]:
		var layer := Control.new()
		layer.name = "Layer_%s" % id
		layer.visible = false
		layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		layer.offset_top = 64
		add_child(layer)
		root_layers[id] = layer

	_build_login(root_layers["login"])
	_build_hub(root_layers["hub"])
	_build_s1(root_layers["S1"])
	_build_s2(root_layers["S2"])
	_build_s3(root_layers["S3"])
	_build_exam(root_layers["exam"])

	fx_overlay = ColorRect.new()
	fx_overlay.color = Color(0, 0, 0, 0)
	fx_overlay.mouse_filter = Control.MOUSE_FILTER_IGNORE
	fx_overlay.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(fx_overlay)
	fx_label = Label.new()
	fx_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	fx_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	fx_label.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	fx_label.add_theme_font_size_override("font_size", 36)
	fx_label.add_theme_color_override("font_color", ACCENT)
	fx_label.visible = false
	add_child(fx_label)

	mid_guide = ColorRect.new()
	mid_guide.color = Color(1, 1, 1, 0.55)
	mid_guide.visible = false
	mid_guide.mouse_filter = Control.MOUSE_FILTER_IGNORE
	mid_guide.custom_minimum_size = Vector2(2, 48)
	add_child(mid_guide)

func _show_layer(id: String) -> void:
	for k in root_layers.keys():
		root_layers[k].visible = (k == id)
	GameState.focus_target = id
	_refresh_chrome()
	if id == "S1":
		_apply_s1_restore()
	elif id == "S2":
		_apply_s2_restore()
	elif id == "S3":
		_apply_s3_restore()

func _refresh_chrome() -> void:
	var who := GameState.display_name if GameState.display_name != "" else "未登录"
	status_label.text = "%s · %s班 · 法宝%d · 证据%s · 基础分%d" % [
		who, GameState.class_id if GameState.class_id else "-",
		GameState.hint_remaining, _evidence_short(), GameState.base_score
	]
	hint_btn.text = "通关法宝 %d" % GameState.hint_remaining
	hint_btn.disabled = GameState.hint_remaining <= 0

func _evidence_short() -> String:
	var n := 0
	for k in GameState.EVIDENCE_KEYS:
		if GameState.evidence.get(k, false):
			n += 1
	return "%d/%d" % [n, GameState.EVIDENCE_KEYS.size()]

func _popup(msg: String) -> void:
	fx_label.text = msg
	fx_label.visible = true
	var tw := create_tween()
	tw.tween_interval(2.6)
	tw.tween_callback(func(): fx_label.visible = false)

func _shake_ctrl(c: Control) -> void:
	if c == null:
		return
	c.modulate = DANGER
	var tw := create_tween()
	var ox := c.position.x
	tw.tween_property(c, "position:x", ox + 8, 0.05)
	tw.tween_property(c, "position:x", ox - 8, 0.05)
	tw.tween_property(c, "position:x", ox + 6, 0.05)
	tw.tween_property(c, "position:x", ox, 0.05)
	tw.tween_property(c, "modulate", Color.WHITE, 0.25)

func _celebrate(msg: String) -> void:
	fx_overlay.color = Color(1, 0.85, 0.2, 0.28)
	fx_label.text = msg
	fx_label.visible = true
	var tw := create_tween()
	tw.tween_property(fx_overlay, "color", Color(0, 0, 0, 0), 0.85)
	tw.tween_callback(func(): fx_label.visible = false)

func _scaffold(task_id: String, slider: HSlider, lo: int, hi: int) -> void:
	var n := GameState.record_miss(task_id)
	var mid := int(floor((lo + hi) / 2.0))
	match n:
		1:
			if task_id.begins_with("S3"):
				_popup("第1次：货还在吗？那是之前还是之后被拿走的？")
			else:
				_popup("第1次：再看看提示——大了还是小了？目标在哪一边？")
		2:
			_popup("第2次：这一段的正中间约在 %d（虚线刻度）" % mid)
			_show_mid_guide(slider, lo, hi)
		_:
			_popup("第3次：看示范——滑块先移到中点（请你自己再按确认）")
			if slider:
				slider.value = mid
				_show_mid_guide(slider, lo, hi)

func _show_mid_guide(slider: HSlider, lo: int, hi: int) -> void:
	if slider == null:
		return
	mid_guide.visible = true
	mid_guide.global_position = slider.global_position + Vector2(slider.size.x * 0.5 - 1, -4)
	mid_guide.size = Vector2(3, slider.size.y + 8)
	var tw := create_tween()
	tw.tween_interval(1.8)
	tw.tween_callback(func(): mid_guide.visible = false)

func _on_undo() -> void:
	var snap = GameState.pop_undo()
	if snap.is_empty():
		_popup("没有可撤回的步骤")
		return
	match str(snap.get("station", "")):
		"S1":
			s1_lo = int(snap.get("lo", 1))
			s1_hi = int(snap.get("hi", 100))
			s1_half_count = int(snap.get("half", 0))
			s1_found = bool(snap.get("found", false))
			_s1_refresh_axis()
		"S2":
			s2_lo = int(snap.get("lo", 1))
			s2_hi = int(snap.get("hi", s2_scale_hi))
			s2_guesses = int(snap.get("guesses", 0))
			_s2_refresh()
		"S2_algo":
			algo_order = snap.get("order", []).duplicate()
			for b in algo_buttons:
				var id := int(b.get_meta("algo_id"))
				b.disabled = id in algo_order
			_algo_render_slots()
		"S3":
			s3_lo_min = int(snap.get("lo", 8 * 60))
			s3_hi_min = int(snap.get("hi", 20 * 60))
			s3_half_ok = int(snap.get("half", 0))
			s3_found = bool(snap.get("found", false))
			_s3_refresh()
	_popup("已撤回上一步（不扣分）")

func _on_hint() -> void:
	if not GameState.use_hint():
		_popup("法宝已用完，可看解析自救，不额外送次")
		return
	match GameState.focus_target:
		"S1":
			if not (triad_object and triad_range and triad_cond):
				_popup("为什么：先弄清找什么、在哪一段、凭什么判断，才知道往哪边丢。")
			else:
				_show_mid_guide(s1_slider, s1_lo, s1_hi)
				_popup("为什么：从正中间猜，不管大了小了，都能丢掉一半。")
		"S2":
			if not GameState.evidence.get("algo3_ok", false) and algo_order.size() < 3:
				_popup("为什么：先取中间比一比，再决定留哪一半，然后重复。")
			else:
				_popup("为什么：范围变大十倍，二分只多几次，挨个猜要多很多。")
		"S3":
			_show_mid_guide(s3_slider, s3_lo_min, s3_hi_min)
			_popup("为什么：看正中间，一次就能排除一半时间。")
		_:
			_popup("先进入某一站，法宝会指出下一步操作位。")

# ---------- learn card helper ----------
func _make_learn(title: String, lines: PackedStringArray) -> PanelContainer:
	var panel := PanelContainer.new()
	var vb := VBoxContainer.new()
	panel.add_child(vb)
	var h := Label.new()
	h.text = "先学卡 · " + title
	h.add_theme_font_size_override("font_size", 16)
	h.add_theme_color_override("font_color", ACCENT)
	vb.add_child(h)
	for line in lines:
		var l := Label.new()
		l.text = "· " + line
		l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		l.add_theme_color_override("font_color", MUTED)
		vb.add_child(l)
	var close := Button.new()
	close.text = "× 关闭先学卡（可再开）"
	close.pressed.connect(func(): panel.visible = false)
	vb.add_child(close)
	return panel

# ---------- login / hub ----------
func _build_login(layer: Control) -> void:
	var box := VBoxContainer.new()
	box.set_anchors_preset(Control.PRESET_CENTER)
	box.offset_left = -300
	box.offset_right = 300
	box.offset_top = -150
	box.offset_bottom = 150
	box.add_theme_constant_override("separation", 12)
	layer.add_child(box)
	var title := Label.new()
	title.text = "猜数游戏有捷径 · 登录"
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.add_theme_font_size_override("font_size", 28)
	box.add_child(title)
	var tip := Label.new()
	tip.text = "名单 stub：501–504。证据／基础分可恢复；法宝整课 3 次，刷新／换站不恢复。"
	tip.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	tip.add_theme_color_override("font_color", MUTED)
	box.add_child(tip)
	var guest := Button.new()
	guest.text = "访客预览进入枢纽"
	guest.pressed.connect(func():
		GameState.apply_login({"id":"guest-preview","classId":"501","name":"访客预览","guest":true,"token":"local"})
		_show_layer("hub")
	)
	box.add_child(guest)

func _build_hub(layer: Control) -> void:
	_add_draft_bg(layer, "BG-HUB", 0.42)
	var box := VBoxContainer.new()
	box.set_anchors_preset(Control.PRESET_CENTER)
	box.offset_left = -360
	box.offset_right = 360
	box.offset_top = -260
	box.offset_bottom = 260
	box.add_theme_constant_override("separation", 12)
	layer.add_child(box)
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 16)
	box.add_child(row)
	_add_draft_portrait(row, "CHAR-xiaonan")
	var h := Label.new()
	h.text = "监控室热身台 → 主委托"
	h.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	h.add_theme_font_size_override("font_size", 26)
	row.add_child(h)
	_add_draft_portrait(row, "CHAR-axing", true)
	var draft_note := Label.new()
	draft_note.text = "美术草稿预览 · 非 locked · 不称可上课"
	draft_note.add_theme_color_override("font_color", MUTED)
	draft_note.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	box.add_child(draft_note)
	for item in [
		["S1 折半猜数入门（活动1）", "S1"],
		["S2 范围变大＋算法三步（活动2）", "S2"],
		["S3 快递柜监控折半查（活动3）", "S3"],
		["考核入口（已热插 exam.html）", "exam"],
	]:
		var b := Button.new()
		b.text = item[0]
		var sid: String = item[1]
		b.pressed.connect(func(): _show_layer(sid))
		box.add_child(b)
	var back := Button.new()
	back.text = "回登录"
	back.pressed.connect(func(): _show_layer("login"))
	box.add_child(back)

# ---------- S1 ----------
func _build_s1(layer: Control) -> void:
	_add_draft_bg(layer, "UI-NUMBER-AXIS", 0.28)
	var box := VBoxContainer.new()
	box.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	box.offset_left = 36
	box.offset_right = -36
	box.offset_top = 4
	box.offset_bottom = -8
	box.add_theme_constant_override("separation", 8)
	layer.add_child(box)
	var s1_art := HBoxContainer.new()
	s1_art.alignment = BoxContainer.ALIGNMENT_END
	box.add_child(s1_art)
	_add_draft_portrait(s1_art, "CHAR-xiaonan")

	var title := Label.new()
	title.text = "S1 · 训练台热身：猜猜快递编号是几号？"
	title.add_theme_font_size_override("font_size", 22)
	box.add_child(title)

	s1_learn = _make_learn("折半猜数", PackedStringArray([
		"每次先看现在还剩哪一段，再把滑块拖到这一段的正中间。",
		"提示「小了」＝目标在右边，丢掉左边；「大了」＝丢掉右边。",
		"允许中点±1；只有中点附近才记为二分步。"
	]))
	box.add_child(s1_learn)
	var reopen := Button.new()
	reopen.text = "打开先学卡"
	reopen.pressed.connect(func(): s1_learn.visible = true)
	box.add_child(reopen)

	var triad := HBoxContainer.new()
	triad.add_theme_constant_override("separation", 8)
	box.add_child(triad)
	for item in [
		["对象：快递编号／要猜的数", "object"],
		["范围：1–100", "range"],
		["条件：大了／小了／对了", "cond"],
	]:
		var b := Button.new()
		b.text = item[0]
		b.toggle_mode = true
		var kind: String = item[1]
		b.toggled.connect(func(on: bool): _s1_triad(kind, on, b))
		triad.add_child(b)

	s1_prompt = Label.new()
	s1_prompt.text = "乱猜很慢；折半每次丢掉一半。\n把滑块拖到这段正中间，按「就猜这个」。"
	s1_prompt.add_theme_color_override("font_color", ACCENT)
	box.add_child(s1_prompt)

	s1_range_label = Label.new()
	box.add_child(s1_range_label)

	var axis_wrap := Control.new()
	axis_wrap.custom_minimum_size = Vector2(0, 70)
	box.add_child(axis_wrap)
	var track := ColorRect.new()
	track.color = Color(0.18, 0.22, 0.30)
	track.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	track.offset_top = 22
	track.offset_bottom = -22
	axis_wrap.add_child(track)
	s1_band_left = ColorRect.new()
	s1_band_left.color = BLUE_EX
	s1_band_left.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	s1_band_left.offset_top = 22
	s1_band_left.offset_bottom = -22
	axis_wrap.add_child(s1_band_left)
	s1_band_right = ColorRect.new()
	s1_band_right.color = BLUE_EX
	s1_band_right.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	s1_band_right.offset_top = 22
	s1_band_right.offset_bottom = -22
	axis_wrap.add_child(s1_band_right)
	s1_band = ColorRect.new()
	s1_band.color = ORANGE
	s1_band.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	s1_band.offset_top = 22
	s1_band.offset_bottom = -22
	axis_wrap.add_child(s1_band)
	s1_slider = HSlider.new()
	s1_slider.min_value = 1
	s1_slider.max_value = 100
	s1_slider.step = 1
	s1_slider.value = 50
	s1_slider.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	axis_wrap.add_child(s1_slider)

	var legend := Label.new()
	legend.text = "乱猜是瞎点；折半是每次砍一半。色带：橙＝还可能 · 蓝＝已排除"
	legend.add_theme_color_override("font_color", MUTED)
	box.add_child(legend)

	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	box.add_child(row)
	var submit := Button.new()
	submit.text = "就猜这个"
	submit.pressed.connect(_s1_submit)
	row.add_child(submit)
	var redo := Button.new()
	redo.text = "重做本关"
	redo.pressed.connect(_s1_reset)
	row.add_child(redo)

	var obs := HBoxContainer.new()
	obs.add_theme_constant_override("separation", 8)
	box.add_child(obs)
	for item in [
		["蓝线＝已排除", "blue"],
		["橙线＝还可能", "orange"],
		["每次约减半", "shrink"],
	]:
		var b2 := Button.new()
		b2.text = item[0]
		b2.toggle_mode = true
		var k2: String = item[1]
		b2.toggled.connect(func(on: bool): _s1_observe(k2, on, b2))
		obs.add_child(b2)
	var rule := Button.new()
	rule.text = "规则：每次缩到约一半"
	rule.pressed.connect(func():
		if GameState.evidence.get("half_observe_ok", false):
			GameState.set_evidence("half_rule_ok", true)
			_celebrate("half_rule_ok")
			_maybe_pass_s1()
		else:
			_popup("先完成色带三问观察（需合法折半≥2）")
	)
	box.add_child(rule)

	s1_feedback = Label.new()
	s1_feedback.text = "插图位 ChatGPT · 视频位 Flow（不默认 Gemini）"
	s1_feedback.add_theme_color_override("font_color", MUTED)
	box.add_child(s1_feedback)

	var nav := Button.new()
	nav.text = "回枢纽"
	nav.pressed.connect(func(): _show_layer("hub"))
	box.add_child(nav)
	_s1_refresh_axis()

func _s1_triad(kind: String, on: bool, btn: Button) -> void:
	match kind:
		"object": triad_object = on
		"range": triad_range = on
		"cond": triad_cond = on
	btn.modulate = OK if on else Color.WHITE
	if triad_object and triad_range and triad_cond:
		GameState.set_evidence("triad_ok", true)
		_celebrate("三要素已确认")

func _s1_observe(kind: String, on: bool, btn: Button) -> void:
	observe_q[kind] = on
	btn.modulate = OK if on else Color.WHITE
	if s1_half_count < 2:
		_popup("先合法折半至少 2 次，再做色带观察")
		return
	if observe_q["blue"] and observe_q["orange"] and observe_q["shrink"]:
		GameState.set_evidence("half_observe_ok", true)
		_celebrate("色带观察 OK")

func _s1_submit() -> void:
	if not GameState.evidence.get("triad_ok", false):
		_popup("先点亮对象／范围／判断条件")
		return
	var guess := int(s1_slider.value)
	if not GameState.is_near_midpoint(guess, s1_lo, s1_hi):
		_scaffold("S1_mid", s1_slider, s1_lo, s1_hi)
		_shake_ctrl(s1_slider)
		var mid := int(floor((s1_lo + s1_hi) / 2.0))
		s1_feedback.text = "不是中点附近（应约 %d，容差±1）。方向可看，不记二分步。" % mid
		var t0 := GameState.secret_target_100
		if guess < t0:
			s1_feedback.text += " 提示：目标更大"
		elif guess > t0:
			s1_feedback.text += " 提示：目标更小"
		return
	GameState.push_undo({"station":"S1","lo":s1_lo,"hi":s1_hi,"half":s1_half_count,"found":s1_found})
	var t2 := GameState.secret_target_100
	# snap to true mid for shrink logic when within tol
	var mid2 := int(floor((s1_lo + s1_hi) / 2.0))
	if guess == t2 or mid2 == t2 or abs(guess - t2) <= 0:
		s1_found = true
		s1_half_count += 1
		GameState.set_evidence("guess100_half_ok", true)
		s1_feedback.text = "找到了！快递编号 %d" % t2
		_celebrate("找到了！")
		_s1_persist()
		_maybe_pass_s1()
		return
	# use mid2 as the comparison point (合法折半)
	if mid2 < t2:
		s1_lo = mid2 + 1
		s1_feedback.text = "小了 → 目标在右边，丢掉左半（蓝）"
	else:
		s1_hi = mid2 - 1
		s1_feedback.text = "大了 → 目标在左边，丢掉右半（蓝）"
	s1_half_count += 1
	GameState.set_evidence("guess100_half_ok", true)
	_s1_refresh_axis()
	_celebrate("合法折半 ×%d" % s1_half_count)
	_s1_persist()

func _s1_refresh_axis() -> void:
	var mid := int(floor((s1_lo + s1_hi) / 2.0))
	s1_range_label.text = "当前范围 %d–%d · 中点约 %d（±1）· 合法折半 %d" % [s1_lo, s1_hi, mid, s1_half_count]
	s1_slider.min_value = 1
	s1_slider.max_value = 100
	s1_slider.value = clamp(mid, s1_lo, s1_hi)
	var full: float = 100.0
	var left_ex: float = float(s1_lo - 1) / full
	var right_start: float = float(s1_hi) / full
	var cur_left: float = float(s1_lo - 1) / full
	var cur_right: float = float(s1_hi) / full
	s1_band_left.anchor_left = 0.0
	s1_band_left.anchor_right = left_ex
	s1_band_left.offset_left = 0
	s1_band_left.offset_right = 0
	s1_band_right.anchor_left = right_start
	s1_band_right.anchor_right = 1.0
	s1_band_right.offset_left = 0
	s1_band_right.offset_right = 0
	s1_band.anchor_left = cur_left
	s1_band.anchor_right = cur_right
	s1_band.offset_left = 0
	s1_band.offset_right = 0

func _s1_reset() -> void:
	s1_lo = 1
	s1_hi = 100
	s1_half_count = 0
	s1_found = false
	_s1_refresh_axis()
	_popup("本关进度已重置（整课法宝次数不恢复）")

func _s1_persist() -> void:
	GameState.s1_snapshot = {"lo": s1_lo, "hi": s1_hi, "half": s1_half_count, "found": s1_found}
	GameState.persist()

func _apply_s1_restore() -> void:
	var s = GameState.s1_snapshot
	if s.is_empty():
		return
	s1_lo = int(s.get("lo", 1))
	s1_hi = int(s.get("hi", 100))
	s1_half_count = int(s.get("half", 0))
	s1_found = bool(s.get("found", false))
	_s1_refresh_axis()

func _maybe_pass_s1() -> void:
	if GameState.station_pass.get("S1", false):
		ClassroomBridge.report_station("S1", true)
		_celebrate("S1 通关")

# ---------- S2 ----------
func _build_s2(layer: Control) -> void:
	_add_draft_bg(layer, "UI-NUMBER-AXIS", 0.22)
	var box := VBoxContainer.new()
	box.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	box.offset_left = 36
	box.offset_right = -36
	box.offset_top = 4
	box.offset_bottom = -8
	box.add_theme_constant_override("separation", 8)
	layer.add_child(box)
	var s2_art := HBoxContainer.new()
	s2_art.alignment = BoxContainer.ALIGNMENT_END
	box.add_child(s2_art)
	_add_draft_portrait(s2_art, "CHAR-axing")
	var title := Label.new()
	title.text = "S2 · 范围放大十倍！看你几次能猜中。"
	title.add_theme_font_size_override("font_size", 22)
	box.add_child(title)
	s2_learn = _make_learn("放大范围", PackedStringArray([
		"范围变成 1000，方法不变：还是拖到正中间。",
		"右边对照：挨个猜次数会暴增，二分只多几次。",
		"三步：取中比较 → 按大小取半 → 重复直到找到。"
	]))
	box.add_child(s2_learn)
	var reopen := Button.new()
	reopen.text = "打开先学卡"
	reopen.pressed.connect(func(): s2_learn.visible = true)
	box.add_child(reopen)

	var scale_row := HBoxContainer.new()
	scale_row.add_theme_constant_override("separation", 8)
	box.add_child(scale_row)
	var sl := Label.new()
	sl.text = "规模滑条："
	scale_row.add_child(sl)
	s2_scale = OptionButton.new()
	s2_scale.add_item("1–1000（二分≤10／挨个≤1000）", 1000)
	s2_scale.add_item("1–1万（二分≤14／挨个≤10000）", 10000)
	s2_scale.add_item("1–100万（二分≤20／挨个≤1000000）", 1000000)
	s2_scale.item_selected.connect(func(_i): _s2_change_scale())
	scale_row.add_child(s2_scale)
	var billion := Label.new()
	billion.text = "1亿对照卡：二分≈27次；挨个猜≈3年（教材，不手算）"
	billion.add_theme_color_override("font_color", MUTED)
	box.add_child(billion)

	s2_prompt = Label.new()
	s2_prompt.text = "拖动规模后，把中点滑块拖到正中间，再按「就猜这个」。"
	s2_prompt.add_theme_color_override("font_color", ACCENT)
	box.add_child(s2_prompt)

	s2_count_label = Label.new()
	box.add_child(s2_count_label)
	s2_compare = Label.new()
	s2_compare.add_theme_color_override("font_color", MUTED)
	box.add_child(s2_compare)

	s2_slider = HSlider.new()
	s2_slider.min_value = 1
	s2_slider.max_value = 1000
	s2_slider.step = 1
	s2_slider.value = 500
	s2_slider.custom_minimum_size = Vector2(0, 40)
	box.add_child(s2_slider)

	var row := HBoxContainer.new()
	box.add_child(row)
	var g := Button.new()
	g.text = "就猜这个"
	g.pressed.connect(_s2_submit)
	row.add_child(g)
	var adv := Button.new()
	adv.text = "范围变大，二分次数只增加一点点"
	adv.pressed.connect(func():
		if s2_guesses >= 3 or s2_found:
			GameState.set_evidence("scale_advantage_ok", true)
			_celebrate("scale_advantage_ok")
		else:
			_popup("先至少合法折半猜 3 次，再对比两条次数条")
	)
	row.add_child(adv)

	var algo_title := Label.new()
	algo_title.text = "三步算法拖排序（点选入槽；⌫ 可撤）"
	box.add_child(algo_title)
	var cards := HBoxContainer.new()
	cards.add_theme_constant_override("separation", 8)
	box.add_child(cards)
	algo_slots.clear()
	algo_order.clear()
	algo_buttons.clear()
	var texts := ["取中比较", "按大小取半", "重复直到找到"]
	var order := [1, 0, 2]
	for i in order:
		var b := Button.new()
		b.text = texts[i]
		b.set_meta("algo_id", i)
		b.pressed.connect(func(): _algo_pick(b))
		cards.add_child(b)
		algo_buttons.append(b)
	var slot_row := HBoxContainer.new()
	slot_row.add_theme_constant_override("separation", 8)
	box.add_child(slot_row)
	for i in range(3):
		var s := Label.new()
		s.text = "槽%d：—" % (i + 1)
		s.custom_minimum_size = Vector2(200, 36)
		slot_row.add_child(s)
		algo_slots.append(s)
	var check := Button.new()
	check.text = "核验三步顺序"
	check.pressed.connect(_algo_check)
	box.add_child(check)
	var back := Button.new()
	back.text = "回枢纽"
	back.pressed.connect(func(): _show_layer("hub"))
	box.add_child(back)
	_s2_change_scale()

func _s2_change_scale() -> void:
	var id := s2_scale.get_selected_id()
	if id <= 0:
		id = 1000
	s2_scale_hi = id
	s2_lo = 1
	s2_hi = s2_scale_hi
	s2_guesses = 0
	s2_found = false
	s2_slider.min_value = 1
	s2_slider.max_value = s2_scale_hi
	s2_slider.value = int(floor((1 + s2_scale_hi) / 2.0))
	_s2_refresh()

func _s2_refresh() -> void:
	var mid := int(floor((s2_lo + s2_hi) / 2.0))
	s2_count_label.text = "次数 %d · 当前 %d–%d · 中点约 %d（±1）" % [s2_guesses, s2_lo, s2_hi, mid]
	s2_compare.text = "对照条：我的二分 %d 次  vs  挨个猜最多 %d 次" % [s2_guesses, s2_scale_hi]
	s2_slider.min_value = s2_lo
	s2_slider.max_value = max(s2_lo, s2_hi)
	s2_slider.value = clamp(mid, s2_lo, s2_hi)

func _s2_submit() -> void:
	var guess := int(s2_slider.value)
	if not GameState.is_near_midpoint(guess, s2_lo, s2_hi):
		_scaffold("S2_mid", s2_slider, s2_lo, s2_hi)
		_shake_ctrl(s2_slider)
		return
	GameState.push_undo({"station":"S2","lo":s2_lo,"hi":s2_hi,"guesses":s2_guesses})
	var mid := int(floor((s2_lo + s2_hi) / 2.0))
	s2_guesses += 1
	var t := GameState.secret_target_1000
	if s2_scale_hi != 1000:
		# for larger scales use scaled secret
		t = int(clamp(round(742.0 * float(s2_scale_hi) / 1000.0), 1, s2_scale_hi))
	if mid == t or guess == t:
		s2_found = true
		s2_count_label.text = "找到 %d！共用 %d 次（挨个最坏约 %d）" % [t, s2_guesses, s2_scale_hi]
		_celebrate("S2 猜中")
		GameState.s2_snapshot = {"lo": s2_lo, "hi": s2_hi, "guesses": s2_guesses, "scale": s2_scale_hi, "found": true}
		GameState.persist()
		return
	if mid < t:
		s2_lo = mid + 1
	else:
		s2_hi = mid - 1
	_s2_refresh()
	_celebrate("合法折半 ×%d" % s2_guesses)
	GameState.s2_snapshot = {"lo": s2_lo, "hi": s2_hi, "guesses": s2_guesses, "scale": s2_scale_hi, "found": s2_found}
	GameState.persist()

func _apply_s2_restore() -> void:
	var s = GameState.s2_snapshot
	if s.is_empty():
		return
	s2_scale_hi = int(s.get("scale", 1000))
	s2_lo = int(s.get("lo", 1))
	s2_hi = int(s.get("hi", s2_scale_hi))
	s2_guesses = int(s.get("guesses", 0))
	s2_found = bool(s.get("found", false))
	_s2_refresh()

func _algo_pick(btn: Button) -> void:
	if algo_order.size() >= 3:
		return
	GameState.push_undo({"station":"S2_algo","order":algo_order.duplicate()})
	var id := int(btn.get_meta("algo_id"))
	algo_order.append(id)
	btn.disabled = true
	_algo_render_slots()

func _algo_render_slots() -> void:
	var names := ["取中比较", "按大小取半", "重复直到找到"]
	for i in range(3):
		if i < algo_order.size():
			algo_slots[i].text = "槽%d：%s" % [i + 1, names[algo_order[i]]]
		else:
			algo_slots[i].text = "槽%d：—" % (i + 1)

func _algo_check() -> void:
	if algo_order == [0, 1, 2]:
		GameState.set_evidence("algo3_ok", true)
		_celebrate("algo3_ok")
		if GameState.station_pass.get("S2", false):
			ClassroomBridge.report_station("S2", true)
	else:
		var n := GameState.record_miss("S2_algo")
		_shake_ctrl(algo_slots[0] if algo_slots.size() else null)
		if n == 1:
			_popup("顺序不对：先看看哪一步该最先做")
		elif n == 2:
			_popup("高亮：第1槽应是「取中比较」")
		else:
			_popup("示范序：取中比较 → 按大小取半 → 重复直到找到")

# ---------- S3 ----------
func _build_s3(layer: Control) -> void:
	_add_draft_bg(layer, "UI-TIMELINE", 0.30)
	var box := VBoxContainer.new()
	box.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	box.offset_left = 36
	box.offset_right = -36
	box.offset_top = 4
	box.offset_bottom = -8
	box.add_theme_constant_override("separation", 8)
	layer.add_child(box)
	var s3_art := HBoxContainer.new()
	s3_art.add_theme_constant_override("separation", 12)
	s3_art.alignment = BoxContainer.ALIGNMENT_END
	box.add_child(s3_art)
	_add_draft_portrait(s3_art, "PROP-LOCKER")
	_add_draft_portrait(s3_art, "CHAR-xiaonan")
	var title := Label.new()
	title.text = "S3 · 快递柜的货不见了！监控要从头看吗？"
	title.add_theme_font_size_override("font_size", 22)
	box.add_child(title)
	s3_learn = _make_learn("监控折半", PackedStringArray([
		"先拨到当前时段的正中间看一眼。",
		"货还在 → 之后才被拿走，丢掉前半；货不在 → 丢掉后半。",
		"教材：可先看 14:00，再看 17:00 或 11:00。"
	]))
	box.add_child(s3_learn)
	var reopen := Button.new()
	reopen.text = "打开先学卡"
	reopen.pressed.connect(func(): s3_learn.visible = true)
	box.add_child(reopen)

	var triad := Label.new()
	triad.text = "对象＝错拿人／事发时刻 · 范围＝当前时段 · 条件＝货在／不在"
	triad.add_theme_color_override("font_color", MUTED)
	box.add_child(triad)

	s3_prompt = Label.new()
	s3_prompt.text = "把时间轴指针拨到亮着的这段时间正中间，再按「就看这一刻」。"
	s3_prompt.add_theme_color_override("font_color", ACCENT)
	box.add_child(s3_prompt)

	s3_time_label = Label.new()
	box.add_child(s3_time_label)

	var axis := Control.new()
	axis.custom_minimum_size = Vector2(0, 64)
	box.add_child(axis)
	var track := ColorRect.new()
	track.color = Color(0.18, 0.22, 0.30)
	track.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	track.offset_top = 18
	track.offset_bottom = -18
	axis.add_child(track)
	s3_ex_left = ColorRect.new()
	s3_ex_left.color = BLUE_EX
	s3_ex_left.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	s3_ex_left.offset_top = 18
	s3_ex_left.offset_bottom = -18
	axis.add_child(s3_ex_left)
	s3_ex_right = ColorRect.new()
	s3_ex_right.color = BLUE_EX
	s3_ex_right.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	s3_ex_right.offset_top = 18
	s3_ex_right.offset_bottom = -18
	axis.add_child(s3_ex_right)
	s3_band = ColorRect.new()
	s3_band.color = ORANGE
	s3_band.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	s3_band.offset_top = 18
	s3_band.offset_bottom = -18
	axis.add_child(s3_band)
	s3_slider = HSlider.new()
	s3_slider.min_value = s3_lo_min
	s3_slider.max_value = s3_hi_min
	s3_slider.step = 30  # 半点取整
	s3_slider.value = 14 * 60
	s3_slider.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	s3_slider.value_changed.connect(func(_v): _s3_refresh())
	axis.add_child(s3_slider)

	s3_cam = Label.new()
	s3_cam.text = "监控静帧占位（ChatGPT）：拨中点后按确认才判「货在／不在」"
	s3_cam.add_theme_color_override("font_color", MUTED)
	box.add_child(s3_cam)

	var row := HBoxContainer.new()
	box.add_child(row)
	var chk := Button.new()
	chk.text = "就看这一刻"
	chk.pressed.connect(_s3_check)
	row.add_child(chk)
	var redo := Button.new()
	redo.text = "重做本关"
	redo.pressed.connect(func():
		s3_lo_min = 8 * 60
		s3_hi_min = 20 * 60
		s3_half_ok = 0
		s3_found = false
		_s3_refresh()
		_popup("本关已重置（法宝整课次数不恢复）")
	)
	row.add_child(redo)

	s3_feedback = Label.new()
	s3_feedback.text = "至少 2 次合法中点折半；禁从头滑浏览过关"
	box.add_child(s3_feedback)
	var back := Button.new()
	back.text = "回枢纽"
	back.pressed.connect(func(): _show_layer("hub"))
	box.add_child(back)
	_s3_refresh()

func _min_to_str(m: int) -> String:
	var hh := int(m / 60)
	var mm := int(m % 60)
	return "%02d:%02d" % [hh, mm]

func _s3_refresh() -> void:
	var mid := int(floor((s3_lo_min + s3_hi_min) / 2.0))
	# snap mid display to 30-min
	mid = int(round(float(mid) / 30.0) * 30)
	s3_time_label.text = "当前时段 %s–%s · 指针 %s · 中点约 %s · 合法折半 %d" % [
		_min_to_str(s3_lo_min), _min_to_str(s3_hi_min),
		_min_to_str(int(s3_slider.value)), _min_to_str(mid), s3_half_ok
	]
	s3_slider.min_value = s3_lo_min
	s3_slider.max_value = max(s3_lo_min + 30, s3_hi_min)
	var full: float = float(20 * 60 - 8 * 60)
	var a0: float = 8.0 * 60.0
	var left_ex: float = max(0.0, float(s3_lo_min) - a0) / full
	var right_start: float = max(0.0, float(s3_hi_min) - a0) / full
	s3_ex_left.anchor_left = 0.0
	s3_ex_left.anchor_right = left_ex
	s3_ex_left.offset_left = 0
	s3_ex_left.offset_right = 0
	s3_ex_right.anchor_left = right_start
	s3_ex_right.anchor_right = 1.0
	s3_ex_right.offset_left = 0
	s3_ex_right.offset_right = 0
	s3_band.anchor_left = left_ex
	s3_band.anchor_right = right_start
	s3_band.offset_left = 0
	s3_band.offset_right = 0

func _s3_check() -> void:
	var cur := int(s3_slider.value)
	var mid := int(floor((s3_lo_min + s3_hi_min) / 2.0))
	mid = int(round(float(mid) / 30.0) * 30)
	# ±30 min ~ half-hour slot as midpoint window; also allow ±1 step of slider
	if abs(cur - mid) > 30:
		_scaffold("S3_mid", s3_slider, s3_lo_min, s3_hi_min)
		_shake_ctrl(s3_slider)
		s3_feedback.text = "请拨到当前区间中间时刻附近（约 %s），禁止靠从头滑完过关。" % _min_to_str(mid)
		return
	GameState.push_undo({"station":"S3","lo":s3_lo_min,"hi":s3_hi_min,"half":s3_half_ok,"found":s3_found})
	var event := GameState.secret_event_minute
	var still_there := mid < event
	s3_half_ok += 1
	if still_there:
		s3_lo_min = mid
		s3_cam.text = "监控静帧：货还在 → 事发在后半，丢掉前半（变蓝）"
		s3_feedback.text = "货还在 → 丢掉前半"
	else:
		s3_hi_min = mid
		s3_cam.text = "监控静帧：货不在 → 事发在前半，丢掉后半（变蓝）"
		s3_feedback.text = "货不在 → 丢掉后半"
	_s3_refresh()
	_celebrate("监控折半 ×%d" % s3_half_ok)
	# 缩到 ≤60 分钟且 ≥2 次视为找到
	if s3_half_ok >= 2 and (s3_hi_min - s3_lo_min) <= 60:
		s3_found = true
		GameState.set_evidence("timeline_half_ok", true)
		ClassroomBridge.report_station("S3", true)
		_celebrate("找到了！用了 %d 次查看 · 折半查，又快又省" % s3_half_ok)
	elif s3_half_ok >= 2:
		GameState.set_evidence("timeline_half_ok", true)
		ClassroomBridge.report_station("S3", true)
		_celebrate("S3 timeline_half_ok")
	GameState.s3_snapshot = {"lo": s3_lo_min, "hi": s3_hi_min, "half": s3_half_ok, "found": s3_found}
	GameState.persist()

func _apply_s3_restore() -> void:
	var s = GameState.s3_snapshot
	if s.is_empty():
		return
	s3_lo_min = int(s.get("lo", 8 * 60))
	s3_hi_min = int(s.get("hi", 20 * 60))
	s3_half_ok = int(s.get("half", 0))
	s3_found = bool(s.get("found", false))
	_s3_refresh()

# ---------- exam ----------
func _build_exam(layer: Control) -> void:
	var box := VBoxContainer.new()
	box.set_anchors_preset(Control.PRESET_CENTER)
	box.offset_left = -340
	box.offset_right = 340
	box.offset_top = -160
	box.offset_bottom = 160
	box.add_theme_constant_override("separation", 12)
	layer.add_child(box)
	var t := Label.new()
	t.text = "考核入口（已接入 questions.json · 浏览器打开 /static/exam.html）"
	t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	t.add_theme_font_size_override("font_size", 20)
	box.add_child(t)
	var info := Label.new()
	info.text = "开考＝S1–S3 证据全过。题库 v0.1.2-working：基础16＋挑战4；工作线 ≥13／16（已批准工作线，未锁卷）。请用学生壳「分层考核」打开。"
	info.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	box.add_child(info)
	var go := Button.new()
	go.text = "检查是否可开考／探测题库"
	go.pressed.connect(func():
		if not GameState.exam_unlocked:
			_popup("还有站未齐：请先完成 S1–S3 证据")
			return
		var has_bank := ClassroomBridge
		_celebrate("可开考 · 请到学生壳打开 /static/exam.html")
	)
	box.add_child(go)
	var back := Button.new()
	back.text = "回枢纽"
	back.pressed.connect(func(): _show_layer("hub"))
	box.add_child(back)

func _forward_boot() -> void:
	if not OS.has_feature("web") or not JavaScriptBridge:
		return
	# 队列在父页 classroom_bridge.js（G5L10Forward）；此处只轮询
	var timer := Timer.new()
	timer.wait_time = 0.2
	timer.autostart = true
	add_child(timer)
	timer.timeout.connect(_forward_poll)

func _forward_poll() -> void:
	if not JavaScriptBridge:
		return
	# 优先读父页队列（shell）；回退同窗
	var cmd = JavaScriptBridge.eval("""
(() => {
  const pick = (w) => {
    if (!w) return '';
    if (w.G5L10Forward && w.G5L10Forward.shift) return w.G5L10Forward.shift();
    const q = (w.__g5l10_fwd && w.__g5l10_fwd.q) || [];
    return q.length ? (q.shift() || '') : '';
  };
  return pick(window.parent) || pick(window) || '';
})()
""")
	var c := str(cmd).strip_edges()
	if c == "":
		return
	_forward_exec(c)

func _forward_exec(cmd: String) -> void:
	# 真机正向：走站内真实方法写证据；禁止只写 stationPass stub
	match cmd:
		"hub":
			_show_layer("hub")
		"S1":
			_show_layer("S1")
		"S2":
			_show_layer("S2")
		"S3":
			_show_layer("S3")
		"exam":
			_show_layer("exam")
		"s1_close_learn":
			if s1_learn:
				s1_learn.visible = false
		"s2_close_learn":
			if s2_learn:
				s2_learn.visible = false
		"s3_close_learn":
			if s3_learn:
				s3_learn.visible = false
		"s1_triad":
			triad_object = true
			triad_range = true
			triad_cond = true
			GameState.set_evidence("triad_ok", true)
		"probe_slider":
			_probe_active_slider()
		"s1_submit_only":
			# 仅提交；禁止先写中点（人手拖拽片用）
			_s1_submit()
		"s1_mid_submit":
			if s1_slider:
				var mid := int(floor((s1_lo + s1_hi) / 2.0))
				s1_slider.value = mid
			_s1_submit()
		"s1_observe":
			observe_q["blue"] = true
			observe_q["orange"] = true
			observe_q["shrink"] = true
			if s1_half_count >= 2:
				GameState.set_evidence("half_observe_ok", true)
		"s1_rule":
			if GameState.evidence.get("half_observe_ok", false):
				GameState.set_evidence("half_rule_ok", true)
				_maybe_pass_s1()
		"s2_scale_adv":
			GameState.set_evidence("scale_advantage_ok", true)
		"s2_submit_only":
			_s2_submit()
		"s2_mid_submit":
			if s2_slider:
				var mid2 := int(floor((s2_lo + s2_hi) / 2.0))
				s2_slider.value = mid2
			_s2_submit()
		"s2_algo":
			algo_order = [0, 1, 2]
			_algo_render_slots()
			_algo_check()
		"s3_check_only":
			# 仅确认；禁止先写中点（人手拨轴片用）
			_s3_check()
		"s3_mid_check":
			if s3_slider:
				var mid3 := int(floor((s3_lo_min + s3_hi_min) / 2.0))
				mid3 = int(round(float(mid3) / 30.0) * 30)
				s3_slider.value = mid3
			_s3_check()
		_:
			push_warning("unknown forward cmd: %s" % cmd)
	# mirror evidence snapshot to JS for Playwright
	var win = JavaScriptBridge.get_interface("window")
	if win != null:
		var parent = win.parent
		var bridge = null
		if parent != null and parent.G5L10Bridge != null:
			bridge = parent.G5L10Bridge
		elif win.G5L10Bridge != null:
			bridge = win.G5L10Bridge
		if bridge != null and bridge.setForwardSnapshot != null:
			bridge.setForwardSnapshot(JSON.stringify(GameState.evidence), JSON.stringify(GameState.station_pass))


func _probe_active_slider() -> void:
	# 把当前站可见 HSlider 的屏幕 CSS rect + value 写到父页 window.__g5l10_slider
	var slider: HSlider = null
	var station := str(GameState.focus_target)
	var game_lo := 0
	var game_hi := 0
	match station:
		"S1":
			slider = s1_slider
			game_lo = s1_lo
			game_hi = s1_hi
		"S2":
			slider = s2_slider
			game_lo = s2_lo
			game_hi = s2_hi
		"S3":
			slider = s3_slider
			game_lo = s3_lo_min
			game_hi = s3_hi_min
		_:
			slider = null
	if slider == null or not is_instance_valid(slider):
		_write_slider_probe({"ok": false, "error": "no_slider", "station": station})
		return
	var gr: Rect2 = slider.get_global_rect()
	var mid := int(floor((game_lo + game_hi) / 2.0))
	if station == "S3":
		mid = int(round(float(mid) / 30.0) * 30)
	var vp := get_viewport().get_visible_rect().size
	var payload := {
		"ok": true,
		"station": station,
		"x": gr.position.x,
		"y": gr.position.y,
		"w": gr.size.x,
		"h": gr.size.y,
		"value": slider.value,
		"min": slider.min_value,
		"max": slider.max_value,
		"step": slider.step,
		"game_lo": game_lo,
		"game_hi": game_hi,
		"mid": mid,
		"vp_w": vp.x,
		"vp_h": vp.y,
		"half_s1": s1_half_count,
		"half_s3": s3_half_ok,
	}
	_write_slider_probe(payload)

func _write_slider_probe(payload: Dictionary) -> void:
	if not JavaScriptBridge:
		return
	var raw := JSON.stringify(payload)
	# 经 canvas getBoundingClientRect + viewport 换算到 CSS 像素（iframe 内坐标）
	var js := (
		"(() => {\n"
		+ "  const g = " + raw + ";\n"
		+ "  const canvas = document.querySelector('canvas');\n"
		+ "  const r = canvas ? canvas.getBoundingClientRect() : {left:0,top:0,width:g.vp_w||1,height:g.vp_h||1};\n"
		+ "  const vpW = Math.max(1, Number(g.vp_w)||r.width||1);\n"
		+ "  const vpH = Math.max(1, Number(g.vp_h)||r.height||1);\n"
		+ "  const sx = r.width / vpW;\n"
		+ "  const sy = r.height / vpH;\n"
		+ "  const span = Math.max(1e-9, Number(g.max) - Number(g.min));\n"
		+ "  const thumbRatio = (Number(g.value) - Number(g.min)) / span;\n"
		+ "  const midRatio = (Number(g.mid) - Number(g.min)) / span;\n"
		+ "  const out = {\n"
		+ "    ok: !!g.ok,\n"
		+ "    error: g.error || null,\n"
		+ "    station: g.station || '',\n"
		+ "    value: g.value, min: g.min, max: g.max, step: g.step,\n"
		+ "    game_lo: g.game_lo, game_hi: g.game_hi, mid: g.mid,\n"
		+ "    half_s1: g.half_s1, half_s3: g.half_s3,\n"
		+ "    rect: { x: r.left + Number(g.x)*sx, y: r.top + Number(g.y)*sy, w: Number(g.w)*sx, h: Number(g.h)*sy },\n"
		+ "    canvas: { left: r.left, top: r.top, width: r.width, height: r.height },\n"
		+ "    thumb_x: r.left + (Number(g.x) + thumbRatio * Number(g.w)) * sx,\n"
		+ "    mid_x: r.left + (Number(g.x) + midRatio * Number(g.w)) * sx,\n"
		+ "    mid_y: r.top + (Number(g.y) + Number(g.h) * 0.5) * sy,\n"
		+ "    ts: Date.now()\n"
		+ "  };\n"
		+ "  const publish = (w) => { if (w) { try { w.__g5l10_slider = out; } catch (e) {} } };\n"
		+ "  publish(window);\n"
		+ "  try { publish(window.parent); } catch (e) {}\n"
		+ "  return JSON.stringify(out);\n"
		+ "})()\n"
	)
	JavaScriptBridge.eval(js)
