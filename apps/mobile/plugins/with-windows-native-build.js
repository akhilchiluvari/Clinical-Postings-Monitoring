// Expo config plugin: makes local Android release builds work on Windows. It changes nothing unless
// the build script (scripts/build-android.mjs) sets these variables, which it does on Windows only:
//
// CPM_NATIVE_BUILD_DIR — put each library's C++ (CMake) working folder under this short directory
//   instead of node_modules/<lib>/android/.cxx. CMake object paths repeat the full source path
//   inside the build folder; with react-native-reanimated that reached ~286 characters.
//
// CPM_CMAKE_VERSION — use this CMake from the Android SDK (Gradle downloads it if missing). The
//   default CMake 3.22.1 ships ninja 1.10, which can't handle paths over 260 characters even when
//   Windows long paths are enabled; newer CMake packages ship a long-path-aware ninja. Some
//   generated code (e.g. gesture-handler's) has paths too long for any folder trick.
const { withProjectBuildGradle } = require('expo/config-plugins');

const MARKER = '// @generated with-windows-native-build';

const SNIPPET = `
${MARKER}
def shortNativeBuildRoot = System.getenv("CPM_NATIVE_BUILD_DIR")
def cmakeVersionOverride = System.getenv("CPM_CMAKE_VERSION")
subprojects { sub ->
  // Must run as soon as the Android plugin is applied: AGP refuses these changes after evaluation.
  // Harmless for modules without C++ code.
  def configure = {
    def cmake = sub.android.externalNativeBuild.cmake
    if (cmakeVersionOverride) cmake.version = cmakeVersionOverride
    if (shortNativeBuildRoot && sub.plugins.hasPlugin("com.android.library")) {
      cmake.buildStagingDirectory = new File(shortNativeBuildRoot, Integer.toHexString(sub.name.hashCode()))
    }
  }
  sub.plugins.withId("com.android.library", configure)
  sub.plugins.withId("com.android.application", configure)
}
`;

module.exports = function withWindowsNativeBuild(config) {
  return withProjectBuildGradle(config, (mod) => {
    const contents = mod.modResults.contents;
    if (mod.modResults.language === 'groovy' && !contents.includes(MARKER)) {
      // Must come before the Expo/React Native root plugins, which configure subprojects early.
      const anchor = contents.indexOf('apply plugin: "expo-root-project"');
      mod.modResults.contents =
        anchor === -1 ? contents + SNIPPET : contents.slice(0, anchor) + SNIPPET.trimStart() + '\n' + contents.slice(anchor);
    }
    return mod;
  });
};
