# Firebase App Distribution

Baanto distributes signed Android tester builds through `.github/workflows/android-distribution.yml`.

The workflow builds package `com.cistemcode.baanto` and distributes it to Firebase project `baanto-94acc`, Android App ID `1:16881058219:android:e0de3790b0676aeacb92ee`.

## One-time setup

Add these GitHub Actions secrets:

| Secret | Value |
| --- | --- |
| `BAANTO_ANDROID_KEYSTORE_BASE64` | Base64-encoded upload `.jks` file |
| `BAANTO_ANDROID_KEYSTORE_PASSWORD` | Upload keystore password |
| `BAANTO_ANDROID_KEY_ALIAS` | Upload key alias |
| `BAANTO_ANDROID_KEY_PASSWORD` | Upload key password |
| `BAANTO_FIREBASE_SERVICE_ACCOUNT` | Full JSON for a Baanto Firebase service account allowed to distribute builds |
| `BAANTO_FIREBASE_APP_DISTRIBUTION_GROUPS` | Comma-separated Firebase App Distribution tester-group aliases |

Create the tester group in Firebase project `baanto-94acc` and add your testers. Give the service account Firebase App Distribution Admin, or an equivalent least-privilege role that allows release uploads and tester-group access.

Generate the keystore secret without printing its contents:

```bash
base64 < /absolute/path/to/baanto-upload-keystore.jks | pbcopy
```

## Distribute a build

1. Push the Baanto repository to GitHub.
2. Open **Actions** → **Android tester distribution** → **Run workflow**.
3. Supply a semantic version such as `0.1.0` and a positive build number such as `1`.
4. Keep **distribute** enabled.

The workflow runs analysis and tests, builds a signed release APK, stores a one-day GitHub artifact for troubleshooting, then uploads the APK to Firebase App Distribution.

No signing key or Firebase service-account file is committed to the repository.
