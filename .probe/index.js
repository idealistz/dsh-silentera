const { app } = require("electron")
app.whenReady().then(() => { console.log("PROBE_READY " + process.versions.electron); app.quit() })
