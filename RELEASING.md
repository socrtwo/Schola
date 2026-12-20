# Releasing Schola

Releases are built by `.github/workflows/build.yml` and always start as a
**draft**: nothing is public until you press *Publish release*.

1. **Set the version.** In `package.json`, set `"version"` to the new number
   (for example `1.4.1`) and run `npm install` so `package-lock.json` matches.
   Add a `## [1.4.1] - YYYY-MM-DD` section to `CHANGELOG.md`; it becomes the
   release notes. Commit and merge to `main`.
2. **Check the signing configuration** (SIGNING.md): the Azure variables for
   Windows and the `ANDROID_KEYSTORE_*` secrets for Android. Without them the
   build still succeeds, but those downloads are unsigned / debug builds.
3. **Start the build.** Either push a tag (`git tag v1.4.1 && git push origin v1.4.1`)
   or open *Actions → Build Schola – All Platforms → Run workflow* on `main`
   and enter `v1.4.1`.
4. **Review the draft** under *Releases*. It must hold:
   `Schola.Setup.x.y.z.exe`, `Schola.x.y.z.exe`, `Schola-x.y.z-universal.dmg`,
   `Schola-x.y.z-universal-mac.zip`, `Schola-x.y.z.AppImage`,
   `schola_x.y.z_amd64.deb`, `schola-x.y.z.x86_64.rpm`, an Android `.apk`,
   `Schola-x.y.z-ios-simulator.zip`, `schola-web.zip`, `schola-chromeos.zip`,
   `schola-ios-pwa.zip` and `SHA256SUMS.txt`. The workflow fails, and creates
   no draft, if any platform build fails or produces no file.
   If the APK name ends in `-debug.apk`, the Android signing secrets were not
   available.
5. **Publish** the draft. Use a web browser: the GitHub mobile app does not
   show draft releases. Publishing creates the tag (for a manual run) and
   triggers *Deploy Pages*, which redeploys the web site from `main` with the
   new version added. For a manual run, the new tag also starts one more
   build; it leaves the published release unchanged.

Never delete a published release or move a tag: people may already have
downloaded it. If something is wrong, fix it and release the next version.
To redo an unpublished draft, delete the draft and run the workflow again.
