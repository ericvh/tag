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

# Releases

A release is an APK other people can install and later update, so every release has to be signed with
the same key. The key is yours: it is never put in the repository, and if it is lost, people have to
uninstall the game before a newer one will install.

**Once: make the key and give it to GitHub Actions.**

```
keytool -genkeypair -keyalg RSA -keysize 4096 -validity 10000 -alias vampiretag \
  -keystore vampiretag-release.keystore
base64 -w0 vampiretag-release.keystore > key.txt        # on a Mac: base64 -i vampiretag-release.keystore -o key.txt
```

Use one password for the keystore and the key. Then on GitHub, in the repository's Settings > Secrets
and variables > Actions, make three secrets:

| Secret | What goes in it |
| --- | --- |
| `RELEASE_KEYSTORE_BASE64` | the contents of `key.txt` |
| `RELEASE_KEY_ALIAS` | `vampiretag` |
| `RELEASE_KEYSTORE_PASSWORD` | the password |

Keep the keystore file and the password somewhere safe of your own, and delete `key.txt`.

**Each release: push a tag.** A tag such as `v1.2.0` on the commit to release starts the "Headset
apps" workflow as a release build. Publishing a release on GitHub's Releases page with a new tag does
the same. The build:

- carries version 1.2.0, and the number headsets compare (`versionCode`) 10200, so it installs over
  1.1.x. The second and third numbers of a version have to stay under 100;
- is signed with the release key, and stops with an explanation if the three secrets are not there;
- puts `VampireTag-1.2.0-quest.apk`, `VampireTag-1.2.0-steam-frame.apk` and their SHA-256 sums on
  the GitHub release for the tag, making that release if there is not one yet.

Builds from pull requests and from `main` are still signed with the test key, so a release will not
install over one of those: uninstall the test build first.

**Not done here: the Meta Horizon Store.** That is a decision of its own. A store build needs, at
least, Meta's developer account and app entry, their signing and upload tool, a steady 72 frames a
second on every headset listed, and their content and privacy review. None of that has been started.
