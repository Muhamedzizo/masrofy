const { withSettingsGradle } = require("@expo/config-plugins");

const withReceiptOcr = (config) => withSettingsGradle(config, (mod) => {
  const content = mod.modResults.contents;
  if (content.includes("https://jitpack.io")) return mod;
  const repository = "maven { url = uri('https://jitpack.io') }";
  if (/dependencyResolutionManagement\s*\{/.test(content)) {
    mod.modResults.contents = content.replace(
      /(dependencyResolutionManagement\s*\{[\s\S]*?repositories\s*\{)/,
      `$1\n    ${repository}`,
    );
  } else {
    const block = `\ndependencyResolutionManagement {\n  repositories {\n    google()\n    mavenCentral()\n    ${repository}\n  }\n}\n`;
    mod.modResults.contents = content.replace("rootProject.name", `${block}\nrootProject.name`);
  }
  return mod;
});

module.exports = withReceiptOcr;
