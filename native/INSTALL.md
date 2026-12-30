# Putting Vampire Tag on a headset

There is one APK for Meta Quest and one for Steam Frame. They are the same game; do not swap them.

# Meta Quest

For Quest 2, 3, 3S and Pro. No store account review is needed; this is "sideloading".

1. **Turn on developer mode, once.** Your Meta account has to be a developer account
   (developers.meta.com). Then in the Meta Horizon phone app: your headset > Headset settings >
   Developer mode. Restart the headset.
2. **Get the APK.** On GitHub: Actions > Headset apps > the newest green run > Artifacts >
   `VampireTag-quest`. It downloads as a zip with `VampireTag.apk` in it.
3. **Install it.** Plug the headset into a computer with USB, put it on and accept "Allow USB
   debugging". Then either drag the APK onto the headset in Meta Quest Developer Hub, or run
   `adb install -r VampireTag.apk` (adb is in Google's "SDK Platform Tools").
4. **Start it.** In the headset: App library, then the filter "Unknown sources", then Vampire Tag.

If the install says the signatures do not match, remove the old one first with
`adb uninstall io.github.ericvh.vampiretag`. That also removes anything saved in the app.

If it does not start, or something goes wrong in it, the log says why:
`adb logcat -c`, start the app, then `adb logcat -d -s godot:V AndroidRuntime:E > log.txt`.

# Steam Frame

**Nobody has run this on a Steam Frame yet.** What is known is that it builds and is put together the way
[Valve's guide](https://partner.steamgames.com/doc/steamhardware/steamframe/engines/godot) asks.

1. **Turn on Developer Mode** in the headset's settings, then start **Lepton Development** on it.
   (Lepton is the part of the headset that runs Android apps.)
2. **Get the APK.** On GitHub: Actions > Headset apps > the newest green run > Artifacts >
   `VampireTag-steam-frame`. It downloads as a zip with `VampireTag-SteamFrame.apk` in it.
3. **Install it.** Connect to the headset with adb as Valve's guide says, then
   `adb install -r VampireTag-SteamFrame.apk`. If adb reports a "protocol fault", close anything else
   that uses adb, such as Android Studio.
4. **Start it** from the Android screen of the headset.

It needs its controllers; bare hands are a Quest thing. The buttons that differ from a Quest: X and Y are
on the right hand (the left d-pad's down and up do the same), and a time out is View on the left or Menu
on the right. If something goes wrong, the same `adb logcat` lines as above say why.

# Building it yourself

`sh native/tools/get-addons.sh` (and any other `get-*.sh` in `native/`), then open `native/` in
Godot 4.8, Project > Install Android Build Template, and export the "Meta Quest" or "Steam Frame" preset. The
workflow in `.github/workflows/quest.yml` is the same thing written down step by step.
