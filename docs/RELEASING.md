# Releasing DevHarbor

The [Build and release workflow](../.github/workflows/release.yml) runs checks on pull requests into `main`, pushes to `main`, manual runs and version tags. Only a **pushed tag** matching the package version can publish a GitHub Release.

## Release checklist

1. Use `npm version 1.1.0 --no-git-tag-version` with the next stable version. Match it in `native/Cargo.toml`, then run `cargo generate-lockfile --manifest-path native/Cargo.toml --offline` or `cargo check --manifest-path native/Cargo.toml` after building the web assets. Review the lockfiles.
2. Regenerate the bilingual screenshots with `npm run screenshots` when the UI changes. Push the reviewed commit to `main`.
3. Check that [Actions](https://github.com/swat1x/devharbor/actions/workflows/release.yml) passed for that commit. Download the build artifacts for any extra platform checks.
4. From that exact commit, create and push its annotated version tag. For example, for version 1.0.1 run

```sh
git tag -a v1.0.1 -m "DevHarbor v1.0.1"
git push origin v1.0.1
```

5. Verify the [published release](https://github.com/swat1x/devharbor/releases), all six downloads and `SHA256SUMS.txt`. Use a new version for corrections to a public release.

## What runs

- Linux runs the real Docker Compose and standalone-container lifecycle tests.
- Windows x64, macOS Apple silicon and macOS Intel run the Rust engine and native WebView interaction suites. Each runner packages and launches its own desktop build and checks the bundled MCP adapter. Only the debug UI test build has the local test driver.
- The package must fit in 25 MB unpacked and each published download in 15 MB. The Windows runner also upgrades a checksum-pinned 1.0.1 install, checks for leftover Chromium files, verifies that user data survives and reports the total including the uninstaller.
- Windows uses a pinned, SHA-256-checked portable Inno Setup compiler. The runner installs the per-user package, verifies the Start menu shortcut, launches the app and uninstalls it. The user profile is retained.
- macOS signs the app locally, builds a Finder window from `installer/dmg-layout.json` and embeds both standard and Retina artwork. CI mounts the compressed image read-only and checks icon positions, the backdrop, the Applications link, the architecture and the ad hoc signature. It copies the app out of that image and tests the resulting installation and its MCP adapter.
- Verification waits for all required jobs, checks the file set, tests the archives and creates the checksums. The publishing job alone receives repository write permission. It downloads the verified files without checking out or running repository code.

## Local builds

Install stable Rust, the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/) and Node.js 22.12+. From a clean checkout run `npm ci` and `npm run package`. On Windows run `./installer/windows.ps1` in PowerShell. On macOS install Python 3.11 or newer and the Xcode command line tools, then run `bash installer/macos.sh`. The script installs hash-pinned Python packages in `build/dmg-env/`. The installer and archives go to `build/artifacts/`. The extra launch tests run on disposable GitHub-hosted runners with an isolated DevHarbor profile.

This release path has no publisher certificate or Apple notarization credentials. Do not commit credentials or personal project settings.
