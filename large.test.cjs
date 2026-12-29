const assert=require('node:assert/strict'),Excel=require('./vendor/exceljs.min.js'),fs=require('fs')
const {chromium}=require('playwright-core')
async function run(){
 const browser=await chromium.launch({channel:'chrome',args:['--disable-gpu']})
 try{
 const p=await browser.newPage()
 p.setDefaultTimeout(180000)
 p.on('pageerror',console.error)
 await p.goto(require('url').pathToFileURL(require('path').resolve('index.html')).href+'#workspace')
 await p.evaluate(()=>{
  window.pulse={ticks:0,gap:0}
  let last=performance.now()
  setInterval(()=>{const now=performance.now();pulse.ticks++;pulse.gap=Math.max(pulse.gap,now-last);last=now},25)
 })
 p.on('dialog',d=>d.accept())
 const measure=async(label,fn)=>{
  await p.evaluate(()=>{pulse.gap=pulse.ticks=0})
  const t=Date.now()
  await fn()
  await p.waitForSelector('#job',{state:'hidden'})
  console.log(label,Date.now()-t,await p.evaluate(()=>({...pulse,status:document.querySelector('#statusMsg').textContent})))
 }
 for(const kind of ['csv','xlsx']){
  const n=kind==='csv'?250000:40000
  const name='large.'+kind
  const h=['ID','City','Sales','Order','Notes']
  const row=i=>[String(i).padStart(7,'0'),' kolkata ',i%500,'Pending',i%100?'ঢাকা':'one,\ntwo']
  let buffer
  if(kind==='csv'){
   const papa=require('./vendor/papaparse.min.js')
   buffer=Buffer.from(papa.unparse([h,...Array.from({length:n},(_,i)=>row(i))])+'\r\n')
  }else{
   const book=new Excel.Workbook(),sheet=book.addWorksheet('Orders')
   sheet.addRow(h)
   for(let i=0;i<n;i++)sheet.addRow(row(i))
   buffer=await book.xlsx.writeBuffer()
  }
  console.log(name,n,buffer.length)
  // Use the native file picker path, avoiding Playwright's base64 buffer injection.
  const dir=fs.mkdtempSync(require('path').join(require('os').tmpdir(),'datapolish-'))
  const source=require('path').join(dir,name)
  fs.writeFileSync(source,buffer)
  try{await measure('import',()=>p.setInputFiles('#file',source))}
  finally{fs.unlinkSync(source);fs.rmdirSync(dir)}
  assert.equal(await p.textContent('#filename'),name)
  assert.match(await p.textContent('#count'),new RegExp(n+' rows'))
  await p.selectOption('#column','City')
  await measure('trim',()=>p.click('#add'))
  assert.equal(await p.textContent('#grid .changed'),'kolkata')
  const dl=p.waitForEvent('download')
  await measure('export',()=>p.click(kind==='csv'?'#exportCSV':'#exportBtn'))
  const path=await (await dl).path()
  if(kind==='csv'){
   const rows=require('./vendor/papaparse.min.js').parse(fs.readFileSync(path,'utf8'),{delimiter:','}).data
   assert.equal(rows.length,n+1)
   assert.deepEqual(rows[0],h)
   for(let i=0;i<n;i++){
    const expected=row(i).map(String); expected[1]='kolkata'
    assert.deepEqual(rows[i+1],expected)
   }
  }else{
   const book=new Excel.Workbook()
   await book.xlsx.load(fs.readFileSync(path))
   assert.equal(book.worksheets[0].rowCount,n+1)
   assert.equal(book.worksheets[0].getCell('B'+(n+1)).value,'kolkata')
   assert.deepEqual(book.worksheets[0].getRow(1).values.slice(1),h)
   for(let i=0;i<n;i++){
    const expected=row(i);expected[1]='kolkata'
    assert.deepEqual(book.worksheets[0].getRow(i+2).values.slice(1),expected)
   }
  }
  console.log('verified',n)
 }
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
