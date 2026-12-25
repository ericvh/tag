@tool
extends EditorPlugin
## Steam Frame runs Android apps in Lepton, which only starts an <activity> in the LAUNCHER category. Godot puts that
## category on an <activity-alias>, and Lepton then stops with "APP_ACTIVITY is empty". So for a preset with the
## custom feature "steam_frame" this moves it onto the activity itself, just before Gradle runs. Other presets are left alone.

var _exporter := Exporter.new()

func _enter_tree() -> void: add_export_plugin(_exporter)
func _exit_tree() -> void: remove_export_plugin(_exporter)

class Exporter extends EditorExportPlugin:
	const CATEGORY := "<category android:name=\"android.intent.category.LAUNCHER\" />"

	func _get_name() -> String: return "SteamFrameLauncher"
	func _supports_platform(platform: EditorExportPlatform) -> bool: return platform is EditorExportPlatformAndroid

	var _manifest := ""         # still to be changed, in an export this is for

	func _export_begin(features: PackedStringArray, is_debug: bool, _path: String, _flags: int) -> void:
		_manifest = ""
		if not features.has("steam_frame"): return
		var dir := str(get_option("gradle_build/gradle_build_directory"))
		if dir.is_empty(): dir = "res://android"
		_manifest = dir.path_join("build/src/%s/AndroidManifest.xml" % ("debug" if is_debug else "release"))

	# Godot writes the manifest after _export_begin, then exports the files, then starts Gradle. So: at the first file.
	func _export_file(_path: String, _type: String, _features: PackedStringArray) -> void:
		if _manifest.is_empty(): return
		var file := _manifest
		_manifest = ""
		var fixed := move_launcher(FileAccess.get_file_as_string(file))
		if fixed.is_empty():
			push_error("Steam Frame: %s is not laid out as expected, so the app would not start from the Steam library." % file)
			return
		var f := FileAccess.open(file, FileAccess.WRITE)
		f.store_string(fixed); f.close()
		print("Steam Frame: the activity itself is the launcher")

	## The manifest with LAUNCHER on the activity and off the alias, or "" if it is not laid out as expected.
	static func move_launcher(text: String) -> String:
		var open := text.find("<activity android:name=\"com.godot.game.GodotApp\"")
		var body := text.find(">", open) + 1
		var close := text.find("</activity>", open)
		var alias := text.find("<activity-alias", close)
		if open < 0 or body <= 0 or close < 0 or alias < 0: return ""
		var tag := text.substr(open, body - open).replace("android:exported=\"false\"", "android:exported=\"true\"")
		tag = tag.replace("tools:replace=\"", "tools:replace=\"android:exported,")          # over the template's own
		if not ("android:exported=\"true\"" in tag and "tools:replace=\"android:exported," in tag): return ""
		var filter := "\n            <intent-filter>\n                <action android:name=\"android.intent.action.MAIN\" />\n                %s\n            </intent-filter>\n" % CATEGORY
		var rest := RegEx.create_from_string("<category\\s+android:name\\s*=\\s*\"android\\.intent\\.category\\.LAUNCHER\"\\s*/>").sub(text.substr(alias), "", true)
		return text.left(open) + tag + filter + text.substr(body, alias - body) + rest
