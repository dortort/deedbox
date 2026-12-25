# Publishing the Android package

Deedbox needs no store: it installs from the browser. The package for Google Play is a thin shell around the website. It opens `https://deedbox.dortort.dev/app/` in the browser that is on the phone, without an address bar. So a new version of Deedbox reaches it without a new package.

The repository holds no package and no key. Only the owner can do these steps, because they need the signing key and a Play Console account.

## What is in the repository

- `app/twa/twa-manifest.json` describes the package for [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap): its name `dev.dortort.deedbox`, colours, icons and the kinds of files that other apps can share with it. A test compares it with the web app's own manifest.
- `VITE_PLAY_FINGERPRINT` makes the site publish `/.well-known/assetlinks.json`. That file tells Android that the package and the site belong together. Without it the package shows an address bar.

A copy at another address needs its own package name and host, in that file and in `site/build.ts`.

## Before you start

- Deedbox is live at its address. Bubblewrap downloads the icons from there.
- Node.js, and Bubblewrap 1.28 or newer: `npm install --global @bubblewrap/cli`. It offers to download the Java and Android tools that it needs.
- A Play Console account.

## Make the key

Do this once, in a folder outside the repository, for example `~/deedbox-android`:

```sh
keytool -genkeypair -keystore android.keystore -alias deedbox \
  -keyalg RSA -keysize 2048 -validity 10000
```

This is the upload key. Keep the file and its password where you keep your other secrets, never in the repository. Google signs what people install with a key of its own, so a lost upload key can be replaced through the Play Console.

## Build the package

In the same folder:

```sh
cp ~/deedbox/app/twa/twa-manifest.json .
bubblewrap update --skipVersionUpgrade
bubblewrap build
```

`build` asks for the password of the key. It leaves two files:

- `app-release-signed.apk` for a test on your own phone
- `app-release-bundle.aab` for the Play Console

## Connect it with the site

1. In the Play Console, create the app and let Google manage the signing key. Upload the `.aab` file to internal testing.
2. Copy the SHA-256 fingerprint of the **app signing key** from the page about app signing.
3. Read the fingerprint of your upload key, which the `.apk` file is signed with: `keytool -list -v -keystore android.keystore -alias deedbox`
4. Set both, with a comma between them, then release a version of Deedbox as [Releasing](release.md) describes:

   ```sh
   gh variable set VITE_PLAY_FINGERPRINT --body 'AB:CD:…,12:34:…'
   ```

   The build stops if one of them is not a SHA-256 fingerprint.

5. Open `https://deedbox.dortort.dev/.well-known/assetlinks.json` and compare the fingerprints.

## Try it on a phone

Install the package with `bubblewrap install`, or from the internal test. Android checks the link file when it installs, so install it again if the file came later. Then check that:

- no address bar is shown
- you can sign in and come back to Deedbox
- the share menu of another app offers Deedbox, and a shared PDF arrives
- the back button leaves a record before it leaves the app

## Fill in the store entry

- **Privacy policy:** `https://deedbox.dortort.dev/privacy/`
- **Data safety:** answer from that page. The publisher receives no data. What people store goes from their device to their own Google Drive.
- **Access for the reviewer:** Deedbox needs a Google sign-in. Give the reviewer a test account without real documents.
- **Pictures:** use a household with invented records.

Google may ask a new personal developer account to run a closed test with several people before it can publish. The Play Console says so and shows how far you are.

## Later versions

A new package is needed only when `app/twa/twa-manifest.json` changes, or when Google asks for a newer Android version. Before that:

1. Raise `appVersionCode` by one and set `appVersion` in `app/twa/twa-manifest.json`, and merge it.
2. Update Bubblewrap and build as above.
3. Upload the new `.aab` file.
