// Every build gets its own build number (the commit count), so you can always tell which build a phone runs.
// BUILD_NUMBER overrides it; app.json holds everything else.
const { execSync } = require('node:child_process');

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
  if (!build) return config;
  return {
    ...config,
    ios: { ...config.ios, buildNumber: String(build) },
    android: { ...config.android, versionCode: Math.max(build, config.android?.versionCode ?? 1) },
    extra: { ...config.extra, build },
  };
};
