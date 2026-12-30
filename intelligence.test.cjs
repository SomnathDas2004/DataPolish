const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs')
const Excel=require('./vendor/exceljs.min.js'),Papa=require('./vendor/papaparse.min.js')
function engine(){
 return new Function('ExcelJS','Papa','postMessage','onmessage',
 ['cleaning.js','quality-engine.js','worker.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n')+
 '\nreturn {handle,scanQuality}')(Excel,Papa,()=>{})
}
async function dataset(headers,rows){
 const {handle}=engine()
 await handle({action:'open',sample:[headers,rows]})
 return {handle,quality:(rules={})=>handle({action:'quality',rules}),apply:async list=>{
  await handle({action:'prepare',list});await handle({action:'commit'})
 }}
}
test('Empty, single and complete datasets with legitimate repetition',async()=>{
 const {scanQuality}=engine()
 assert.equal(scanQuality({cols:[],rows:[]},new Map()).score,null)
 const one=await dataset(['ID'],[['007']])
 assert.deepEqual((await one.quality()).before.dimensions,[100,null,100,null])
 const clean=await dataset(['ID','City','Price'],[['0001','Pune','0'],['0002','Pune','-10']])
 const q=await clean.quality()
 assert.equal(q.summary.original,100)
 assert.equal(q.summary.detected,0)
 assert.equal(q.before.columns[1].repeats,1)
 assert.deepEqual(q.before.columns[0].summary,{})
 assert.equal(q.before.columns[2].summary.Mean,-5)
})
test('Missing values, possible codes, exact repeats, deleted records',async()=>{
 const d=await dataset(['City','Label'],[['A',''],['A',''],['B','NA'],['C','ok']])
 const q=await d.quality()
 assert.deepEqual(q.before.dimensions,[75,75,100,null])
 assert.equal(q.summary.original,83.33)
 assert.equal(q.before.columns[1].markers,1)
 const allowed=await d.quality({allowRepeats:true})
 assert.equal(allowed.summary.original,87.5)
 assert.equal(allowed.summary.detected,3)
 assert(!(await d.handle({action:'suggest',rules:{allowRepeats:true}})).items.some(item=>item.step.op==='duplicates'))
 await d.apply([{op:'remove',ids:[1]}])
 const a=await d.quality()
 assert.equal(a.summary.cleaned,83.33)
 assert.equal(a.summary.removedRows,2)
 assert.equal(a.summary.resolved,0)
 assert.equal(a.summary.discarded,3)
 await d.apply([{op:'delete',ids:[1]}])
 assert.equal((await d.quality()).summary.removedColumns,1)
})
test('Rule failures, markers, phone syntax and original references',async()=>{
 const d=await dataset(['Contact','Phone'],[['a@b.com','+91 9876543210'],['broken','123'],['NA','0123456789']])
 const q=await d.quality({0:'Email'})
 assert.deepEqual(q.before.dimensions,[100,100,100,60])
 assert.equal(q.summary.original,90)
 const group=q.before.groups.find(x=>x.kind==='Invalid Email')
 assert.equal(group.severity,'Critical')
 const matches=await d.handle({action:'page',view:false,page:0,review:{quality:group.key,rules:{0:'Email'}}})
 assert.deepEqual(matches.rows,[['broken','123']])
})
test('Ambiguity, invalid dates, separators, types, label variants, invisible text',async()=>{
 const d=await dataset(['Date','Amount','Tag','Mixed','Comment','Empty'],[
  ['2026-12-01','₹1,23,456.00','IN STOCK','1','one',''],
  ['01/12/2026','€1.234,56','in stock','two','a\u200bb',''],
  ['2026-13-31','bad','in-stock','3',' a ','']])
 const q=await d.quality()
 const kinds=q.before.groups.map(g=>g.kind)
 for(const kind of ['Ambiguous date','Invalid Date','Invalid Number','Check number convention','Category variant','Capitalization','Whitespace','Mixed formats','Empty column'])assert(kinds.includes(kind),kind)
 assert.deepEqual(q.before.columns[1].summary,{})
})
test('History replay, counts, source data integrity, export verification',async()=>{
 const source=[[' X '],['Y']],d=await dataset(['City'],source)
 const list=[{op:'trim',ids:[0]}]
 await d.apply(list)
 const q=await d.quality()
 assert.equal(q.summary.original,83.33)
 assert.equal(q.summary.cleaned,100)
 assert.equal(q.summary.delta,16.67)
 assert.equal(q.summary.resolved,1)
 assert.equal(q.summary.changedRows,1)
 assert.equal(q.summary.changedCells,1)
 assert.equal(source[0][0],' X ')
 for(const format of ['csv','xlsx']){
  const file=await d.handle({action:'qualityFile',format,list,name:'Locations'})
  let rows
  if(format==='csv')rows=Papa.parse(await file.text()).data
  else{
   const b=new Excel.Workbook()
   await b.xlsx.load(await file.arrayBuffer())
   rows=b.worksheets[0].getSheetValues().filter(Boolean).map(r=>r.slice(1))
  }
  assert.equal(Number(rows.find(r=>r[0]==='delta')[1]),16.67)
  assert.equal(String(rows.find(r=>r[0]==='Whitespace')[7]),'1')
  assert(rows.some(r=>r[0]==='Trim whitespace'))
 }
 await d.apply([])
 assert.equal((await d.quality()).summary.cleaned,83.33)
 await d.apply(list)
 assert.equal((await d.quality()).summary.cleaned,100)
})
test('Workbook rules and scores stay local to the active worksheet',async()=>{
 const book=new Excel.Workbook()
 book.addWorksheet('People').addRows([['Email'],['broken'],['a@b.com']])
 book.addWorksheet('Places').addRows([['City'],['Pune'],['Goa']])
 const {handle}=engine()
 await handle({action:'open',file:{name:'book.xlsx',arrayBuffer:()=>book.xlsx.writeBuffer()}})
 await handle({action:'selectSheets',ids:[0,1]})
 assert.equal((await handle({action:'quality'})).summary.cleaned,87.5)
 await handle({action:'switchSheet',index:1})
 assert.equal((await handle({action:'quality'})).summary.cleaned,100)
 await handle({action:'switchSheet',index:0})
 assert.equal((await handle({action:'quality'})).summary.cleaned,87.5)
})
test('Full worksheet profiling benchmark',async()=>{
 for(const n of [1000,5000,10000,50000]){
  const d=await dataset(['ID','City','Amount','Date','Email','Status'],Array.from({length:n},(_,i)=>[String(i).padStart(8,'0'),i%10?'Pune':' Pune ',String(i%100-40),'2024-02-29','user'+i+'@example.com',i%20?'Ready':'']))
  const t=performance.now(),q=await d.quality(),first=performance.now()-t
  assert.equal(q.before.n,n)
  assert.equal(q.summary.detected,n/10+n/20)
  await d.apply([{op:'trim',ids:[1]}])
  const start=performance.now(),after=await d.quality()
  assert.equal(after.summary.resolved,n/10)
  console.log('PROFILE',n,Math.round(first),Math.round(performance.now()-start),'ms')
 }
})
test('Conversion failures retain original row references across row removal',async()=>{
 const d=await dataset(['Amount'],[[''],['12'],['oops']])
 const list=[{op:'remove',ids:[0]},{op:'number',ids:[0]}]
 await d.apply(list)
 const q=await d.quality()
 assert.equal(q.summary.unresolved,1)
 const file=await d.handle({action:'qualityFile',format:'csv',list,name:'Prices'})
 const records=Papa.parse(await file.text()).data
 assert(records.some(row=>row[1]==='Amount'&&row[2]==='3'&&row[3]==='oops'))
 await d.apply([...list,{op:'replace',ids:[0],find:'oops',arg:'9'}])
 assert.equal((await d.quality()).summary.unresolved,0)
})
test('Outliers and ambiguous codes remain opt-in and identifier rules suppress conversions',async()=>{
 const d=await dataset(['Value'],Array.from({length:10},(_,i)=>[String(i===9?500:i)]))
 assert((await d.quality()).before.groups.some(g=>g.kind==='Statistical outlier'&&g.count===1))
 const suggestions=await d.handle({action:'suggest',rules:{0:'Identifier'}})
 assert(!suggestions.items.some(item=>item.step.op==='number'))
})
test('Mobile Insights drill-down, automatic score updates, undo, redo and report download',async()=>{
 const browser=await require('playwright-core').chromium.launch({channel:'chrome',args:['--disable-gpu']})
 try{
  const p=await browser.newPage({viewport:{width:375,height:812},colorScheme:'dark'})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  const wait=()=>p.waitForSelector('#job',{state:'hidden'})
  const click=async id=>{await p.click('#'+id);await wait()}
  await p.goto(require('url').pathToFileURL(require('path').resolve('index.html')).href+'#workspace')
  await p.setInputFiles('#file',{name:'small.csv',mimeType:'text/csv',buffer:Buffer.from('City\n X \nY')})
  await p.waitForSelector('#grid td')
  await click('insights')
  assert.match(await p.textContent('#insights'),/83.33/)
  assert(await p.evaluate(()=>document.getElementById('drawer').scrollWidth<=document.getElementById('drawer').clientWidth+1))
  await p.click('.issueList summary')
  await p.click('.issueList button');await wait()
  assert.deepEqual(await p.locator('#grid td').allTextContents(),[' X '])
  await click('clearView')
  await click('add')
  assert.match(await p.textContent('#insights'),/100/)
  await click('undo')
  assert.match(await p.textContent('#insights'),/83.33/)
  await click('redo')
  assert.match(await p.textContent('#insights'),/100/)
  await click('insights')
  await p.getByLabel('Validation rule',{exact:true}).selectOption('Email')
  await wait()
  assert.match(await p.textContent('#report'),/Invalid Email/)
  const download=p.waitForEvent('download')
  await p.getByRole('button',{name:'Report XLSX'}).click()
  const book=new Excel.Workbook()
  await book.xlsx.load(fs.readFileSync(await (await download).path()))
  assert.equal(book.worksheets[0].name,'Quality')
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
})
