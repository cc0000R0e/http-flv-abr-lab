const {existsSync} = require('node:fs');
async function launch() {
  const {chromium} = require('playwright');
  const executablePath = [process.env.BROWSER_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium'
  ].find(p=>p && existsSync(p));
  return chromium.launch({executablePath,headless:true});
}
module.exports={launch};
