# Releasing DevHarbor

The [Build and release workflow](../.github/workflows/release.yml) runs checks on pull requests into `main`, pushes to `main`, manual runs and version tags. Only a **pushed tag** matching the package version can publish a GitHub Release.

## Release checklist

1. Bump `version` in `package.json` and `package-lock.json` together using `npm version 1.0.1 --no-git-tag-version`, substituting the next stable version. Review the diff.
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
- Windows x64, macOS Apple silicon and macOS Intel run the core and Electron interaction suites. Each runner packages and launches its own native desktop build and checks the bundled MCP adapter.
- Windows uses a pinned, SHA-256-checked portable Inno Setup compiler. The runner installs the per-user package, verifies the Start menu shortcut, launches the app and uninstalls it. The user profile is retained.
- macOS signs the app locally, builds a Finder window from `installer/dmg-layout.json` and embeds both standard and Retina artwork. CI mounts the compressed image read-only and checks icon positions, the backdrop, the Applications link, the architecture and the ad hoc signature. It copies the app out of that image and tests the resulting installation and its MCP adapter.
- Verification waits for all required jobs, checks the file set, tests the archives and creates the checksums. The publishing job alone receives repository write permission. It downloads the verified files without checking out or running repository code.

## Local builds

From a clean checkout run `npm ci` and `npm run package`. On Windows run `./installer/windows.ps1` in PowerShell. On macOS install Python 3.11 or newer and the Xcode command line tools, then run `bash installer/macos.sh`. The script installs hash-pinned Python packages in `build/dmg-env/`. The installer and archives go to `build/artifacts/`. The extra launch tests run on disposable GitHub-hosted runners with an empty DevHarbor profile.

This release path has no publisher certificate or Apple notarization credentials. Do not commit credentials or personal project settings.
