const { app } = require('electron')
const fs = require('node:fs')
const out = 'F:/00.project/01-DSH-DEKTOP/.probe2/out.txt'
fs.writeFileSync(out, 'main entered\n')
app.whenReady().then(() => {
  fs.appendFileSync(out, 'ready; electron=' + process.versions.electron + '\n')
  app.quit()
}).catch((error) => fs.appendFileSync(out, 'ready failed: ' + error.message + '\n'))