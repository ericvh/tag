class_name People
extends RefCounted
## Everybody realistic. A person takes a moment to work out, so it is done one at a time on another thread while the
## simple figure stands in; the last twenty are kept for the next game. Off (How people look: Simple figures), nobody
## is worked out and the game is as it was.

static var on := true
static var state := "idle"            # idle, ready (somebody has been made), failed (the data is not there)
static var made := 0
static var last_ms := 0
static var _queue: Array = []         # { L, num, key, done, off, out, task }
static var _now = null
static var _kept := {}
static var _live: Array = []          # WeakRefs, for rim()

## Someone for this look: done(person), at once if they have been here before, otherwise when they are ready;
## done(null) if it cannot be. Returns the job: set its `off` to call it off.
static func ask(L: Dictionary, num: int, done: Callable) -> Dictionary:
	var key := JSON.stringify([L, num], "", true)
	var job := { L = L, num = num, key = key, done = done, off = false }
	if _kept.has(key):
		var p: Person = _kept[key]
		_kept.erase(key)
		done.call(p)
		return job
	if state == "failed": done.call(null); return job
	_queue.append(job)
	return job

static func _work(job: Dictionary) -> void:
	var t0 := Time.get_ticks_msec()
	job.out = PersonBuild.build(job.L, job.num)
	job.ms = Time.get_ticks_msec() - t0

## Every frame, on the main thread: hands over whoever is ready and starts on the next.
static func tick() -> void:
	if _now != null:
		if not WorkerThreadPool.is_task_completed(_now.task): return
		WorkerThreadPool.wait_for_task_completion(_now.task)
		var job: Dictionary = _now
		_now = null
		var p: Person = null
		if not job.out.is_empty():
			p = Person.make(job.out, job.key)
			_live.append(weakref(p)); made += 1; last_ms = job.ms; state = "ready"
		elif HumanKit.man.is_empty():
			state = "failed"
			for q in _queue: q.done.call(null)
			_queue.clear()
		if job.off or not job.done.is_valid():
			if p != null: give(p)
		else: job.done.call(p)
		return                                               # the next one starts a frame later, so that the game draws in between
	while _queue.size() and _queue[0].off: _queue.pop_front()
	if _queue.size():
		_now = _queue.pop_front()
		_now.task = WorkerThreadPool.add_task(_work.bind(_now))

## Done with someone: kept for the next game, unless there are many already.
static func give(p: Person) -> void:
	if p.get_parent() != null: p.get_parent().remove_child(p)
	if p.ghost or _kept.has(p.key): p.queue_free(); return
	_kept[p.key] = p
	if _kept.size() > 20:
		var old: String = _kept.keys()[0]
		_kept[old].queue_free(); _kept.erase(old)

static func rim(cinematic: bool) -> void:
	var live := []
	for w in _live:
		var p = w.get_ref()
		if p != null: p.rim(cinematic); live.append(w)
	_live = live

static func waiting() -> int: return _queue.size() + (1 if _now != null else 0)

## For checks: wait here until nobody is being worked out.
static func finish() -> void:
	for i in 100000:
		if waiting() == 0: return
		if _now != null and _now.has("task"): OS.delay_msec(2)
		tick()
