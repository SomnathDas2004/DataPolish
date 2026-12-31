const fs = require('node:fs')
require('./build-worker.cjs')
const files = ['index.html','datapolish.svg','style.css','worker-source.js','cleaning.js','app.js','ui.js','explore.js','updates.js']
fs.mkdirSync('dist',{recursive:true})
// Never publish leftover files from an older build or an unintended local config.
const extra=fs.readdirSync('dist').filter(name=>!files.includes(name)&&name!=='licenses.txt'&&name!=='version.json')
if(extra.length)throw Error('Unexpected files in dist. Build in a clean output directory.')
for(const file of files) fs.copyFileSync(file,'dist/'+file)
const licenses = ['exceljs','papaparse'].map(name=>name+'\n'+fs.readFileSync('vendor/'+name+'.LICENSE','utf8'))
fs.writeFileSync('dist/licenses.txt',licenses.join('\n\n'))

const version=process.env.VERCEL_GIT_COMMIT_SHA||require('node:crypto').createHash('sha256').update(files.map(f=>fs.readFileSync(f,'utf8')).join('\0')).digest('hex').slice(0,40)
if(!/^[a-f0-9]{40}$/.test(version))throw Error('Invalid release ID')
fs.writeFileSync('dist/version.json',JSON.stringify({version}))
const html=fs.readFileSync('index.html','utf8')
 .replace("connect-src 'none'","connect-src 'self'")
 .replace('</head>','<meta name="release" content="'+version+'"></head>')
 .replace('</body>','<script src="updates.js"></script></body>')
fs.writeFileSync('dist/index.html',html)
