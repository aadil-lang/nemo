const { withAppBuildGradle } = require('expo/config-plugins');

const CMAKE_OBJECT_PATH_MAX_LINE = 'arguments "-DCMAKE_OBJECT_PATH_MAX=180"';
const STAGING_DIR_LINE = 'buildStagingDirectory file("C:/n")';

const DEFAULT_CONFIG_ANCHOR =
  /(\bbuildConfigField\s+"String",\s+"REACT_NATIVE_RELEASE_LEVEL",[^\r\n]*)/;
const SIGNING_CONFIGS_ANCHOR = /(\n\s*signingConfigs\s*\{)/;

function applyAndroidWindowsBuildPaths(contents) {
  let updated = contents;

  if (!updated.includes(CMAKE_OBJECT_PATH_MAX_LINE)) {
    if (!DEFAULT_CONFIG_ANCHOR.test(updated)) {
      throw new Error(
        'withAndroidWindowsBuildPaths: could not find REACT_NATIVE_RELEASE_LEVEL in android/app/build.gradle defaultConfig.'
      );
    }
    updated = updated.replace(
      DEFAULT_CONFIG_ANCHOR,
      `$1\n        externalNativeBuild {\n            cmake {\n                ${CMAKE_OBJECT_PATH_MAX_LINE}\n            }\n        }`
    );
  }

  if (!updated.includes(STAGING_DIR_LINE)) {
    if (!SIGNING_CONFIGS_ANCHOR.test(updated)) {
      throw new Error(
        'withAndroidWindowsBuildPaths: could not find signingConfigs block in android/app/build.gradle.'
      );
    }
    updated = updated.replace(
      SIGNING_CONFIGS_ANCHOR,
      `\n    if (System.getProperty('os.name').toLowerCase().contains('windows')) {\n        externalNativeBuild {\n            cmake {\n                ${STAGING_DIR_LINE}\n            }\n        }\n    }$1`
    );
  }

  return updated;
}

const withAndroidWindowsBuildPaths = (config) => {
  return withAppBuildGradle(config, (modConfig) => {
    if (modConfig.modResults.language !== 'groovy') {
      throw new Error(
        `withAndroidWindowsBuildPaths: expected groovy build.gradle, got ${modConfig.modResults.language}.`
      );
    }
    modConfig.modResults.contents = applyAndroidWindowsBuildPaths(
      modConfig.modResults.contents
    );
    return modConfig;
  });
};

module.exports = withAndroidWindowsBuildPaths;
