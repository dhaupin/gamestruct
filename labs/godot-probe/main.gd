extends Node

## The gamestruct host probe: a real Godot web export answering the embedded
## binding's callbacks (observe/act/events/see + a read channel), with the
## JSON text crossing the JavaScriptBridge in both directions.

var _cb_observe: JavaScriptObject
var _cb_act: JavaScriptObject
var _cb_events: JavaScriptObject
var _cb_see: JavaScriptObject
var _acts := 0


func _ready() -> void:
	var w := JavaScriptBridge.get_interface("window")
	if w == null:
		return
	_cb_observe = JavaScriptBridge.create_callback(_on_observe)
	_cb_act = JavaScriptBridge.create_callback(_on_act)
	_cb_events = JavaScriptBridge.create_callback(_on_events)
	_cb_see = JavaScriptBridge.create_callback(_on_see)
	w.gsObserve = _cb_observe
	w.gsAct = _cb_act
	w.gsEvents = _cb_events
	w.gsSee = _cb_see
	JavaScriptBridge.eval("window.__gsHostReady && window.__gsHostReady()")


## Publish JSON TEXT on the side channel (the facade parses it with JSON.parse).
func _publish(text: String) -> void:
	JavaScriptBridge.eval("window.__gsOut = " + JSON.stringify(text))


func _snapshot() -> Dictionary:
	return {
		"ok": true,
		"surface": "godot",
		"frame": 0,
		"nodes": [
			{"id": "root", "role": "region", "name": "Probe", "actions": []},
			{"id": "world:fire", "role": "button", "name": "Fire", "actions": ["activate"]},
			{"id": "world:hp", "role": "progressbar", "name": "Health", "value": 72, "max": 100, "actions": []},
			{"id": "world:name", "role": "textbox", "name": "Name", "value": "Ada", "actions": ["set_value"]},
		],
		"predicates": ["handle_present", "handle_absent", "text_contains", "value_equals", "role_present", "event", "summary"],
	}


func _on_observe(_args: Array) -> void:
	_publish(JSON.stringify(_snapshot()))


func _on_act(args: Array) -> void:
	var payload = JSON.parse_string(str(args[0]))
	if not (payload is Dictionary):
		_publish(JSON.stringify({"ok": false, "reason": "the payload was not JSON text"}))
		return
	var handle := str(payload.get("id", ""))
	var verb := str(payload.get("verb", ""))
	if handle == "world:fire" and verb == "activate":
		_acts += 1
		_publish(JSON.stringify({"ok": true, "id": handle, "verb": verb, "detail": "fired", "count": _acts}))
	elif handle == "world:name" and verb == "set_value":
		_publish(JSON.stringify({"ok": true, "id": handle, "verb": verb, "detail": payload.get("value", "")}))
	else:
		_publish(JSON.stringify({"ok": false, "id": handle, "verb": verb, "reason": "no such handle or verb"}))


func _on_events(args: Array) -> void:
	var since := -1
	if args.size() > 0:
		since = int(str(args[0]))
	_publish(JSON.stringify({"ok": true, "frame": _acts, "events": [], "since": since}))


func _on_see(_args: Array) -> void:
	_publish(JSON.stringify({"ok": false, "reason": "this surface has no eyes"}))
