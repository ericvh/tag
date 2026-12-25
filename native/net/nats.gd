class_name Nats
extends RefCounted
## A small NATS client over a WebSocket: enough of the protocol to publish and subscribe to JSON
## messages. It is what openRelay() in site/net.js gets from the nats.ws library. Call poll() every
## frame; messages come out of the callback given to subscribe().

signal opened
signal closed(reason: String)

const TRIES := 8                 # reconnects before giving up, and how long between them, as in site/net.js
const WAIT_MS := 800
const TIMEOUT_MS := 6000
const MAX_BUFFER := 4 * 1024 * 1024

var url := ""
var token := ""
var state := "new"               # new, connecting, open, waiting, closed
var _ws: WebSocketPeer
var _buf := PackedByteArray()
var _subs := {}                  # sid -> [subject pattern, callback]
var _next_sid := 1
var _since := 0
var _tries := 0
var _ever := false
var _ping_at := 0
var _pong_due := 0

func connect_to(address: String, auth := "") -> void:
	url = address; token = auth
	_dial()

func _dial() -> void:
	_ws = WebSocketPeer.new()
	_ws.inbound_buffer_size = MAX_BUFFER
	_ws.outbound_buffer_size = MAX_BUFFER
	_ws.max_queued_packets = 4096
	_buf.clear()
	state = "connecting"; _since = Time.get_ticks_msec(); _pong_due = 0
	if _ws.connect_to_url(url) != OK: _lost("that is not an address it can use")

func _lost(why: String) -> void:
	if state == "closed": return
	_ws = null
	if _ever and _tries < TRIES:
		_tries += 1; state = "waiting"; _since = Time.get_ticks_msec(); return
	state = "closed"; closed.emit(why)

func done() -> bool:
	return state == "closed" and _ws == null

func close() -> void:
	if state == "closed": return
	state = "closed"
	if _ws != null: _ws.close()

func publish(subject: String, obj) -> void:
	if state != "open": return
	var body := JSON.stringify(obj).to_utf8_buffer()
	var out := ("PUB %s %d\r\n" % [subject, body.size()]).to_utf8_buffer()
	out.append_array(body); out.append(13); out.append(10)
	_ws.send(out, WebSocketPeer.WRITE_MODE_BINARY)

func subscribe(pattern: String, fn: Callable) -> int:
	var sid := _next_sid
	_next_sid += 1
	_subs[sid] = [pattern, fn]
	if state == "open": _send("SUB %s %d\r\n" % [pattern, sid])
	return sid

func unsubscribe(sid: int) -> void:
	if _subs.erase(sid) and state == "open": _send("UNSUB %d\r\n" % sid)

func _send(line: String) -> void:
	_ws.send(line.to_utf8_buffer(), WebSocketPeer.WRITE_MODE_BINARY)

func poll() -> void:
	var t := Time.get_ticks_msec()
	if state == "closed":                                    # let the last words out before hanging up
		if _ws != null:
			_ws.poll()
			if _ws.get_ready_state() == WebSocketPeer.STATE_CLOSED: _ws = null
		return
	if state == "waiting":
		if t - _since > WAIT_MS: _dial()
		return
	if _ws == null: return
	_ws.poll()
	while _ws != null and _ws.get_available_packet_count() > 0:
		_buf.append_array(_ws.get_packet())
	if not _buf.is_empty(): _parse()
	if _ws == null or state == "closed": return            # a message made someone hang up
	if _ws.get_ready_state() == WebSocketPeer.STATE_CLOSED: _lost("the relay did not answer" if not _ever else "the connection dropped"); return
	if state == "connecting" and t - _since > TIMEOUT_MS: _lost("the relay did not answer in time"); return
	if state == "open":
		# a dead wifi link says nothing, so ask now and then
		if t > _ping_at:
			_ping_at = t + 20000; _pong_due = t + 10000; _send("PING\r\n")
		if _pong_due > 0 and t > _pong_due: _lost("the connection dropped")

## The stream is lines ending in CRLF; a MSG line is followed by that many bytes and another CRLF.
## WebSocket frames may split it anywhere.
func _parse() -> void:
	var at := 0
	while true:
		var nl := _buf.find(10, at)
		if nl < 0: break
		var line := _buf.slice(at, nl).get_string_from_utf8().strip_edges()
		if line.begins_with("MSG "):
			var w := line.split(" ", false)
			var n := int(w[w.size() - 1])
			if _buf.size() < nl + 1 + n + 2: break                      # the rest has not come yet
			var body := _buf.slice(nl + 1, nl + 1 + n)
			at = nl + 1 + n + 2
			var sub = _subs.get(int(w[2]))
			if sub != null:
				var j := JSON.new()
				if j.parse(body.get_string_from_utf8()) == OK: sub[1].call(w[1], j.data)
			if state == "closed": return
			continue
		at = nl + 1
		if line.begins_with("INFO "): _hello()
		elif line == "PING": _send("PONG\r\n")
		elif line == "PONG": _on_pong()
		elif line.begins_with("-ERR"):
			var why := line.substr(4).strip_edges().trim_prefix("'").trim_suffix("'")
			if why.to_lower().contains("authorization") or why.to_lower().contains("authentication"):
				_ever = false; _lost("the relay wants a different token"); return
			push_warning("relay: " + why)
	_buf = _buf.slice(at)

func _hello() -> void:
	if state != "connecting": return                        # the relay sends INFO again when its cluster changes
	var o := { verbose = false, pedantic = false, tls_required = url.begins_with("wss:"), name = "vampire-tag", lang = "gdscript", version = "1.0", protocol = 1, echo = false }
	if token != "": o.auth_token = token
	_send("CONNECT %s\r\nPING\r\n" % JSON.stringify(o))

func _on_pong() -> void:
	_pong_due = 0
	if state != "connecting": return
	state = "open"; _tries = 0; _ping_at = Time.get_ticks_msec() + 20000
	for sid in _subs: _send("SUB %s %d\r\n" % [_subs[sid][0], sid])
	if not _ever:
		_ever = true; opened.emit()
