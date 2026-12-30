const assert=require('node:assert/strict')
const fs=require('node:fs')
const http=require('node:http')
const {chromium}=require('playwright-core')
require('./build.cjs')

async function test(){
 const types={svg:'image/svg+xml',css:'text/css',js:'text/javascript',html:'text/html',txt:'text/plain'}
 const files=fs.readdirSync('dist')
 const requests=[]
 const server=http.createServer((req,res)=>{
  requests.push([req.method,req.url])
  const name=req.url==='/'?'index.html':req.url.slice(1)
  if(!files.includes(name)){res.writeHead(404);res.end();return}
  res.setHeader('Content-Type',types[name.split('.').pop()]+'; charset=utf-8')
  res.end(fs.readFileSync('dist/'+name))
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 let browser
 try{
  const url='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({channel:'chrome',args:['--disable-gpu']})
  const p=await browser.newPage()
  const errors=[]
  await p.addInitScript(()=>{
   Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage denied','SecurityError')}})
   window.violations=[]
   document.addEventListener('securitypolicyviolation',e=>window.violations.push(e.violatedDirective))
  })
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(!r.url().startsWith(url+'/')&&!r.url().startsWith('blob:'))errors.push(r.url())})
  await p.goto(url)
  assert.match(await p.textContent('#home'),/No sign-up required/)
  assert.equal(await p.locator('input[type=email],input[type=password],#dpAccount,#dpTrial,#dpLogin').count(),0)
  const dark=()=>p.evaluate(()=>document.body.classList.contains('dark'))
  const initial=await dark()
  await p.click('#theme')
  assert.notEqual(await dark(),initial)
  await p.context().setOffline(true)
  await p.click('.actions a')
  await p.setInputFiles('#file',{name:'sample.csv',mimeType:'text/csv',buffer:Buffer.from('ID,City\n001, ঢাকা \n002,London')})
  await p.selectOption('#column','City')
  await p.click('#add')
  await p.waitForSelector('#grid .changed')
  await p.click('#insights')
  await p.waitForSelector('#report .qualityReport')
  assert.match(await p.textContent('#insights'),/100/)
  const report=p.waitForEvent('download')
  await p.getByRole('button',{name:'Report CSV'}).click()
  assert(fs.statSync(await (await report).path()).size>0)
  await p.click('#dismiss')
  const download=p.waitForEvent('download')
  await p.click('#exportCSV')
  const data=fs.readFileSync(await (await download).path(),'utf8')
  assert.match(data,/001,ঢাকা\r?\n002,London/)
  assert.deepEqual(await p.context().cookies(),[])
  assert.deepEqual(await p.evaluate(()=>window.violations),[])
  assert(requests.every(([method,path])=>method==='GET'&&(path==='/'||files.includes(path.slice(1)))))
  assert.deepEqual(errors,[])
  console.log('Built site passed local HTTP import, trim and CSV export')
 }finally{
  await browser?.close()
  server.close()
 }
}
test().catch(e=>{console.error(e);process.exitCode=1})
