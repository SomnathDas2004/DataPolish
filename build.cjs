const fs = require('node:fs')
require('./build-worker.cjs')
const files = ['index.html','datapolish.svg','style.css','worker-source.js','cleaning.js','app.js','ui.js','explore.js']
fs.mkdirSync('dist',{recursive:true})
// Never publish leftover files from an older build or an unintended local config.
const extra=fs.readdirSync('dist').filter(name=>!files.includes(name)&&name!=='licenses.txt')
if(extra.length)throw Error('Unexpected files in dist. Build in a clean output directory.')
for(const file of files) fs.copyFileSync(file,'dist/'+file)
const licenses = ['exceljs','papaparse'].map(name=>name+'\n'+fs.readFileSync('vendor/'+name+'.LICENSE','utf8'))
fs.writeFileSync('dist/licenses.txt',licenses.join('\n\n'))
