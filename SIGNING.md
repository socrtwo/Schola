# Code Signing

> **Right now Windows builds are not signed.** The Azure variables below are not
> set for this repository, so the signing steps are skipped and the builds carry
> on without them. Windows may show "Windows protected your PC" for the
> installer: **More info → Run anyway**. Setting the variables again turns
> signing back on; nothing else has to change.

When they are set, Windows `.exe` binaries produced by the release workflow are
signed with **Azure Trusted Signing** using GitHub Actions OIDC federated credentials. No
client secrets live in the repo, and no signing certificate is ever downloaded
to the CI runner — GitHub Actions gets a short-lived Azure token, the signing
happens inside Azure, and the signed binary comes back to the runner.

This repo reuses a **shared signing identity** (one Azure App Registration and
one Trusted Signing certificate profile) that is used across socrtwo's
projects, so there is no new certificate to buy or manage here.

The Android APK is signed with a separate release keystore when its secrets
are configured (see [Android](#android) below). macOS and iOS artifacts remain
**unsigned** (Apple signing requires an Apple Developer Program membership;
see the org-level notes).

| Download | Signed? |
|---|---|
| Windows installer and portable `.exe` | Yes, when the Azure variables below are set; otherwise unsigned |
| Android `.apk` | Yes (release key), when the `ANDROID_KEYSTORE_*` secrets are set; otherwise a `-debug.apk` signed with a throwaway key |
| macOS `.dmg` / `.zip` | No (not signed with a Developer ID, not notarized) |
| iOS simulator `.zip` | No (simulator only; cannot be installed on a device) |
| Linux `.AppImage` / `.deb` / `.rpm` | No (check against `SHA256SUMS.txt`) |
| Web / ChromeOS / iOS web-app `.zip` | Not applicable |

## One-time setup

1. Open [shell.azure.com](https://shell.azure.com) (Bash) in the Azure
   subscription that owns the Trusted Signing account.

2. Clone the repo and run the setup script:

   ```bash
   git clone https://github.com/socrtwo/Schola.git
   cd Schola
   bash scripts/setup-azure-signing.sh
   ```

   The script is idempotent. It locates the shared App Registration
   (`brock-cookbook-signer`, created once by the-best-of-brock-cookbook) and
   adds two federated credentials scoped to **this** repo:
   - `environment:release` — used by the Windows signing job.
   - `ref:refs/heads/main` — used by the OIDC smoke-test workflow.

   It does **not** create a new app, certificate, or role assignment — the
   shared identity already holds the **Artifact Signing Certificate Profile
   Signer** role on the cert profile.

3. The script prints six values. Paste them into the GitHub repo as
   **Variables** (not Secrets) under
   **Settings → Secrets and variables → Actions → Variables**:

   | Variable | Value |
   |---|---|
   | `AZURE_CLIENT_ID`       | (printed by the script — the shared App's client ID) |
   | `AZURE_TENANT_ID`       | `99dd7dad-5263-44fc-aea5-63c220ebcd48` |
   | `AZURE_SUBSCRIPTION_ID` | `5b2f1523-5925-4630-a326-22610b97db02` |
   | `TS_ENDPOINT`           | `https://eus.codesigning.azure.net/` |
   | `TS_ACCOUNT_NAME`       | `S2SetvicesCodeSigning` |
   | `TS_CERT_PROFILE`       | `GitHubAppSigner752` |

4. Create the `release` environment in
   **Settings → Environments → New environment → `release`**.
   The Windows signing job is gated on this environment; the federated
   credential is scoped to it, so signing only happens for jobs that opt in.

## Graceful no-op until configured

The signing steps are guarded by `if: vars.AZURE_TENANT_ID != ''`. Until you
set the repo Variables above, the release workflow still runs and produces the
**unsigned** `.exe` exactly as before — it simply skips the signing steps. Once
the Variables are set, the same workflow starts signing automatically.

## Verify it works (no signing consumed)

Go to **Actions → Verify OIDC → Run workflow**. It authenticates to Azure via
OIDC and prints the identity without consuming any signing quota. If it fails
with `AADSTS70021: No matching federated identity record found`, re-run
`scripts/setup-azure-signing.sh` (it's idempotent).

## Verify the signature on a released .exe

```powershell
# PowerShell (Windows)
Get-AuthenticodeSignature .\YourApp-Setup.exe | Format-List
```

Expect `Status: Valid`, an issuer including `Microsoft ID Verified CS EOC CA`,
and a timestamp from `timestamp.acs.microsoft.com`. On macOS/Linux you can use
`osslsigncode verify -in YourApp-Setup.exe`.

## Android

`.github/scripts/sign-android-apk.sh` signs the release APK with the keystore
held in these repository **secrets** (Settings → Secrets and variables →
Actions → Secrets):

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the keystore file (`.jks` or `.p12`), base64-encoded |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | key alias (optional when the keystore holds one key) |
| `ANDROID_KEY_PASSWORD` | key password (optional; defaults to the keystore password) |

Keep a copy of the keystore and its passwords somewhere safe outside GitHub.
Android installs an update only if it is signed with the same key as the
installed app: a lost or replaced keystore means every user must uninstall
(losing the records stored in the app) before installing the next release.

Without the secrets, the workflow still builds, but the APK is the debug
variant, named `Schola-x.y.z-android-debug.apk`, signed with a throwaway key,
and the release notes say so. It cannot update an earlier install and cannot
be updated later. If the release build itself fails, the workflow fails; it
never substitutes a debug build.

All Android APKs released up to v1.3.5 were debug builds. Moving to the
release key therefore needs one uninstall and reinstall; export what you need
(the CSV buttons) first.

Check a downloaded APK's signer with
`apksigner verify --print-certs Schola-x.y.z-android.apk`.
