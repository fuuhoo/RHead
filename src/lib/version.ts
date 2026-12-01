// The app version, shown in the top bar.
//
// It comes from package.json so it can never drift from the version that
// was actually built. tauri.conf.json carries the same number (the Tauri
// bundler uses it for the installers), and the release workflow checks the
// two against each other.

import pkg from "../../package.json";

export const APP_VERSION: string = pkg.version;
