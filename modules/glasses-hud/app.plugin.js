// Native settings the Meta Wearables Device Access Toolkit needs, applied on expo prebuild.
const { withInfoPlist } = require('expo/config-plugins');

const SCHEME = 'nutrijournal';

const withGlassesHud = (config) => withInfoPlist(config, (mod) => {
  const plist = mod.modResults;

  // Meta AI hands control back to NutriJournal through this scheme after registration.
  const types = plist.CFBundleURLTypes ?? [];
  if (!types.some((type) => (type.CFBundleURLSchemes ?? []).includes(SCHEME))) {
    types.push({ CFBundleURLName: 'com.jeffpoze.nutritionjournal.glasses', CFBundleURLSchemes: [SCHEME] });
  }
  plist.CFBundleURLTypes = types;

  // An empty or 0 app ID keeps the toolkit in Developer Mode, which needs no Wearables Developer Center app.
  plist.MWDAT = {
    AppLinkURLScheme: `${SCHEME}://`,
    MetaAppID: '0',
    ClientToken: '0',
    TeamID: '$(DEVELOPMENT_TEAM)',
    // Keeps Meta's SDK analytics and crash reports off.
    Analytics: { OptOut: true },
    ...plist.MWDAT,
  };

  // The display content goes over Bluetooth LE and keeps going with the phone locked.
  const modes = new Set(plist.UIBackgroundModes ?? []);
  modes.add('bluetooth-central');
  modes.add('bluetooth-peripheral');
  plist.UIBackgroundModes = [...modes];
  return mod;
});

module.exports = withGlassesHud;
