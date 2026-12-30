class_name Files
extends RefCounted
## Getting a file into the game or out of it: a cast file, a picture for a shirt.
## There is always a folder of the game's own, which a computer can reach: on a headset over USB or with adb, at
## Android/data/io.github.ericvh.vampiretag/files/Documents. Where the device has a file chooser as well (Android's own,
## or a desktop's), that is offered too.

## The folder, as a path Godot can use.
static func folder() -> String:
	var d := "user://files"
	if OS.get_name() == "Android":
		var shared := OS.get_system_dir(OS.SYSTEM_DIR_DOCUMENTS, false)       # the app's own corner of shared storage: no permission needed
		if shared != "": d = shared
	DirAccess.make_dir_recursive_absolute(d)
	return d

## Where that is, in words for the person holding the headset.
static func where() -> String:
	return "Android/data/io.github.ericvh.vampiretag/files/Documents on the headset" if OS.get_name() == "Android" else ProjectSettings.globalize_path(folder())

## The files in the folder with one of these endings, newest first.
static func listed(endings: Array) -> Array:
	var out := []
	var dir := folder()
	for f in DirAccess.get_files_at(dir):
		if endings.has(f.get_extension().to_lower()): out.append(dir.path_join(f))
	out.sort_custom(func(a, b): return FileAccess.get_modified_time(a) > FileAccess.get_modified_time(b))
	return out

static func can_choose() -> bool:
	return DisplayServer.has_feature(DisplayServer.FEATURE_NATIVE_DIALOG_FILE) and DisplayServer.get_name() != "headless"

## The device's own file chooser. `filter` is like "*.json;Cast files;application/json". done.call(path) once something is picked.
static func choose(filter: String, done: Callable) -> void:
	DisplayServer.file_dialog_show("", folder(), "", false, DisplayServer.FILE_DIALOG_MODE_OPEN_FILE, PackedStringArray([filter]),
		func(ok: bool, paths: PackedStringArray, _i: int) -> void:
			if ok and paths.size(): done.call_deferred(paths[0]))

## A name that is safe to give a file.
static func tidy(name: String) -> String:
	var out := ""
	for ch in name.to_lower():
		out += ch if (ch >= "a" and ch <= "z") or (ch >= "0" and ch <= "9") else "-"
	while out.contains("--"): out = out.replace("--", "-")
	out = out.trim_prefix("-").trim_suffix("-")
	return out if out != "" else "untitled"
