// Builds a release APK locally: regenerates the native project, runs Gradle, and copies the APK
// to apps/mobile/dist/. Usage (from apps/mobile): node scripts/build-android.mjs
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const appDir = resolve(import.meta.dirname, '..');
const isWindows = process.platform === 'win32';
const env = { ...process.env };

if (isWindows) {
  env.JAVA_HOME ??= 'C:\\Program Files\\Android\\Android Studio\\jbr';
  // The SDK path must not contain spaces. If it does, CMake falls back to 8.3 short names and
  // calls clang++.exe as CLANG_~1.EXE; clang then acts as a C compiler and C++ libraries fail to
  // link ("undefined symbol: operator new"). Create a space-free junction once with:
  //   New-Item -ItemType Junction -Path C:\dev\android-sdk -Target "$env:LOCALAPPDATA\Android\Sdk"
  const spaceFreeSdk = 'C:\\dev\\android-sdk';
  env.ANDROID_HOME ??= existsSync(spaceFreeSdk)
    ? spaceFreeSdk
    : join(homedir(), 'AppData', 'Local', 'Android', 'Sdk');
  if (env.ANDROID_HOME.includes(' ')) {
    console.warn(`\nWarning: ANDROID_HOME contains a space (${env.ANDROID_HOME}); native C++ linking will likely fail.`);
  }
  env.ANDROID_SDK_ROOT = env.ANDROID_HOME;
  // Long-path workarounds for C++ builds (see plugins/with-windows-native-build.js). Also needs
  // Windows long paths enabled (HKLM\SYSTEM\CurrentControlSet\Control\FileSystem\LongPathsEnabled = 1).
  env.CPM_NATIVE_BUILD_DIR ??= join(dirname(resolve(appDir, '..', '..')), '.cx');
  env.CPM_CMAKE_VERSION ??= '3.31.6';
  // On some Windows builds Java can't create Unix-domain sockets in %TEMP%, so Gradle fails with
  // "Unable to establish loopback connection". Pointing Java at a folder that doesn't exist makes
  // it fall back to TCP loopback, which works. (Found 2026-12-05 on Windows 11 build 26300.)
  const workaround = '-Djdk.net.unixdomain.tmpdir=C:/__no_unix_domain_sockets__';
  env.JAVA_TOOL_OPTIONS = [env.JAVA_TOOL_OPTIONS, workaround].filter(Boolean).join(' ');
}

function run(command, args, cwd) {
  console.log(`\n> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit', shell: isWindows });
  return result.status ?? 1;
}

let status = run('npx', ['expo', 'prebuild', '--platform', 'android', '--no-install'], appDir);
if (status !== 0) process.exit(status);

const androidDir = join(appDir, 'android');
// cmd.exe won't find gradlew.bat in the working directory by name alone; give it the full path.
const gradlew = isWindows ? `"${join(androidDir, 'gradlew.bat')}"` : './gradlew';
status = run(gradlew, ['assembleRelease', '--no-daemon'], androidDir);
if (status !== 0) process.exit(status);

const apk = join(appDir, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
if (!existsSync(apk)) {
  console.error(`Build finished but no APK at ${apk}`);
  process.exit(1);
}
mkdirSync(join(appDir, 'dist'), { recursive: true });
const target = join(appDir, 'dist', 'location-test.apk');
copyFileSync(apk, target);
console.log(`\nAPK ready: ${target}`);
