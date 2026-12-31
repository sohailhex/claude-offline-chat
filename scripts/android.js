// Adds the camera permission and allows local Wi-Fi (http) sync.
const fs = require('fs');
const file = 'android/app/src/main/AndroidManifest.xml';
let xml = fs.readFileSync(file, 'utf8');
if (!xml.includes('android.permission.CAMERA'))
  xml = xml.replace('<application', '<uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />\n\n    <application android:usesCleartextTraffic="true"');
if (!xml.includes('usesCleartextTraffic')) throw new Error('Manifest was not changed');
fs.writeFileSync(file, xml);
