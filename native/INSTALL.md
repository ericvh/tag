# Putting Vampire Tag on a Quest

For Quest 2, 3, 3S and Pro. No store account review is needed; this is "sideloading".

1. **Turn on developer mode, once.** Your Meta account has to be a developer account
   (developers.meta.com). Then in the Meta Horizon phone app: your headset > Headset settings >
   Developer mode. Restart the headset.
2. **Get the APK.** On GitHub: Actions > Quest app > the newest green run > Artifacts >
   `VampireTag-quest`. It downloads as a zip with `VampireTag.apk` in it.
3. **Install it.** Plug the headset into a computer with USB, put it on and accept "Allow USB
   debugging". Then either drag the APK onto the headset in Meta Quest Developer Hub, or run
   `adb install -r VampireTag.apk` (adb is in Google's "SDK Platform Tools").
4. **Start it.** In the headset: App library, then the filter "Unknown sources", then Vampire Tag.

If the install says the signatures do not match, remove the old one first with
`adb uninstall io.github.ericvh.vampiretag`. That also removes anything saved in the app.

If it does not start, or something goes wrong in it, the log says why:
`adb logcat -c`, start the app, then `adb logcat -d -s godot:V AndroidRuntime:E > log.txt`.

## Building it yourself

`sh native/tools/get-addons.sh` (and any other `get-*.sh` in `native/`), then open `native/` in
Godot 4.8, Project > Install Android Build Template, and export the "Meta Quest" preset. The
workflow in `.github/workflows/quest.yml` is the same thing written down step by step.
