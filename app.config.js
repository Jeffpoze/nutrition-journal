// Every build gets its own build number (the commit count), so you can always tell which build a phone runs.
// BUILD_NUMBER overrides it; app.json holds everything else.
const { execSync } = require('node:child_process');
const { withEntitlementsPlist, withStringsXml } = require('expo/config-plugins');

// Reminders are local notifications, which need no push entitlement. Free Apple accounts can't sign one.
const withoutPush = (config) => withEntitlementsPlist(config, (mod) => {
  delete mod.modResults['aps-environment'];
  return mod;
});

// The launcher label. The project keeps its full name so package IDs and build folders stay the same.
const LABEL = 'NutriJournal';
const withLabel = (config) => withStringsXml(config, (mod) => {
  const strings = mod.modResults.resources.string ?? [];
  const existing = strings.find((item) => item.$.name === 'app_name');
  if (existing) existing._ = LABEL; else strings.push({ $: { name: 'app_name' }, _: LABEL });
  mod.modResults.resources.string = strings;
  return mod;
});

function buildNumber() {
  if (process.env.BUILD_NUMBER) return Number(process.env.BUILD_NUMBER);
  try {
    return Number(execSync('git rev-list --count HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim());
  } catch {
    return null;
  }
}

module.exports = ({ config }) => {
  const build = buildNumber();
  config = {
    ...config,
    plugins: [...(config.plugins ?? []), ['expo-sharing', {
      android: { enabled: true, singleShareMimeTypes: ['application/pdf', 'image/*'], multipleShareMimeTypes: ['image/*'] },
    }]],
  };
  if (!build) return withoutPush(withLabel(config));
  return withoutPush(withLabel({
    ...config,
    ios: { ...config.ios, buildNumber: String(build) },
    android: { ...config.android, versionCode: Math.max(build, config.android?.versionCode ?? 1) },
    extra: { ...config.extra, build },
  }));
};
