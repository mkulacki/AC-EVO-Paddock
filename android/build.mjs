// Builds the Curb & Apex dash Android app (android/) into public/dash/paddock-dash.apk, where the tablet dash serves it
// (src/dash.js). No Gradle: aapt2, javac, d8, zipalign and apksigner straight from the Android SDK.
//
//   npm run android
//
// Needs (docs/platform/TABLET_DASH.md, "Android app"):
//   ANDROID_HOME   the Android SDK with platforms;android-34 and build-tools;34.0.0 (default E:\android-sdk)
//   JAVA_HOME      a JDK 17 (default <ANDROID_HOME>\jdk-17)
// Signing: a release key made on the first build, kept OUTSIDE the repo (default %USERPROFILE%\.android\
// paddock-dash.jks, its password in paddock-dash.jks.pass next to it; PADDOCK_DASH_KEYSTORE to move it). Every
// update must be signed with the same key, or Android refuses to install it over the old app: back the two files up.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const SDK = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || 'E:\\android-sdk';
const JDK = process.env.JAVA_HOME && fs.existsSync(path.join(process.env.JAVA_HOME, 'bin', 'javac.exe')) ? process.env.JAVA_HOME : path.join(SDK, 'jdk-17');
const BT = path.join(SDK, 'build-tools', '34.0.0');
const ANDROID_JAR = path.join(SDK, 'platforms', 'android-34', 'android.jar');
const OUT = path.join(HERE, 'build');
const DEST = path.join(ROOT, 'public', 'dash');
const KEYSTORE = process.env.PADDOCK_DASH_KEYSTORE || path.join(os.homedir(), '.android', 'paddock-dash.jks');
const ALIAS = 'paddockdash';
const exe = (dir, name) => path.join(dir, process.platform === 'win32' ? `${name}.exe` : name);
const java = exe(path.join(JDK, 'bin'), 'java'), javac = exe(path.join(JDK, 'bin'), 'javac'), keytool = exe(path.join(JDK, 'bin'), 'keytool');

for (const [what, p] of [['JDK 17 (JAVA_HOME)', javac], ['Android platform 34', ANDROID_JAR], ['Android build-tools 34.0.0', exe(BT, 'aapt2')]]) {
  if (!fs.existsSync(p)) { console.error(`Missing ${what}: ${p}\nSee docs/platform/TABLET_DASH.md, "Android app".`); process.exit(1); }
}
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, JAVA_HOME: JDK }, ...opts }).toString();
const files = (dir, ext) => fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(ext)).map((f) => path.join(dir, f));

const v = JSON.parse(fs.readFileSync(path.join(HERE, 'version.json'), 'utf8'));
console.log(`Curb & Apex dash ${v.versionName} (${v.versionCode})`);
fs.rmSync(OUT, { recursive: true, force: true });
for (const d of ['gen', 'classes', 'dex']) fs.mkdirSync(path.join(OUT, d), { recursive: true });

// 1. resources and manifest -> a first APK, and R.java for the code
run(exe(BT, 'aapt2'), ['compile', '--dir', path.join(HERE, 'res'), '-o', path.join(OUT, 'res.zip')]);
run(exe(BT, 'aapt2'), ['link', '-I', ANDROID_JAR, '--manifest', path.join(HERE, 'AndroidManifest.xml'), '--java', path.join(OUT, 'gen'),
  '--min-sdk-version', String(v.minSdk), '--target-sdk-version', String(v.targetSdk),
  '--version-code', String(v.versionCode), '--version-name', v.versionName, '-o', path.join(OUT, 'unsigned.apk'), path.join(OUT, 'res.zip')]);

// 2. Java -> classes -> dex (Java 8 language level: d8 makes it run on Android 7)
run(javac, ['-source', '8', '-target', '8', '-bootclasspath', [ANDROID_JAR, path.join(BT, 'core-lambda-stubs.jar')].join(path.delimiter), '-Xlint:-options', '-encoding', 'UTF-8', '-d', path.join(OUT, 'classes'),
  ...files(path.join(HERE, 'src'), '.java'), ...files(path.join(OUT, 'gen'), '.java')]);
run(java, ['-cp', path.join(BT, 'lib', 'd8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', String(v.minSdk), '--lib', ANDROID_JAR,
  '--output', path.join(OUT, 'dex'), ...files(path.join(OUT, 'classes'), '.class')]);
run(exe(BT, 'aapt'), ['add', path.join(OUT, 'unsigned.apk'), 'classes.dex'], { cwd: path.join(OUT, 'dex') });

// 3. align, then sign with the release key (made once)
run(exe(BT, 'zipalign'), ['-p', '-f', '4', path.join(OUT, 'unsigned.apk'), path.join(OUT, 'aligned.apk')]);
const passFile = `${KEYSTORE}.pass`;
if (!fs.existsSync(KEYSTORE)) {
  fs.mkdirSync(path.dirname(KEYSTORE), { recursive: true });
  const pass = crypto.randomBytes(24).toString('base64url');
  fs.writeFileSync(passFile, pass, { mode: 0o600 });
  run(keytool, ['-genkeypair', '-keystore', KEYSTORE, '-storetype', 'PKCS12', '-alias', ALIAS, '-keyalg', 'RSA', '-keysize', '3072', '-validity', '36500',
    '-dname', 'CN=Curb & Apex dash', '-storepass:file', passFile, '-keypass:file', passFile]); // never on a command line
  console.log(`New signing key: ${KEYSTORE}\nBack it up with ${path.basename(passFile)}: updates of the app must be signed with this same key.`);
}
fs.mkdirSync(DEST, { recursive: true });
const apk = path.join(DEST, 'paddock-dash.apk');
run(java, ['-jar', path.join(BT, 'lib', 'apksigner.jar'), 'sign', '--ks', KEYSTORE, '--ks-key-alias', ALIAS, '--ks-pass', `file:${passFile}`,
  '--out', apk, path.join(OUT, 'aligned.apk')]);
run(java, ['-jar', path.join(BT, 'lib', 'apksigner.jar'), 'verify', apk]);
fs.rmSync(`${apk}.idsig`, { force: true }); // v4 signature file: only for adb incremental installs

const buf = fs.readFileSync(apk);
const meta = { versionName: v.versionName, versionCode: v.versionCode, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
fs.writeFileSync(path.join(DEST, 'paddock-dash.json'), `${JSON.stringify(meta, null, 2)}\n`);
console.log(`${path.relative(ROOT, apk)}: ${(buf.length / 1024).toFixed(0)} KB, sha256 ${meta.sha256}`);
