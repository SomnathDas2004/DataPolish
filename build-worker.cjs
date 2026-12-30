// Run after editing worker.js, cleaning.js or the vendored parsers.
const fs=require('node:fs')
const source=['vendor/papaparse.min.js','vendor/exceljs.min.js','cleaning.js','quality-engine.js','worker.js']
 .map(f=>fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n')).join('\n;\n')
fs.writeFileSync('worker-source.js','const workerSource='+JSON.stringify(source)+';\n')
