const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
const Excel=require('./vendor/exceljs.min.js'),Papa=require('./vendor/papaparse.min.js')
function worker(){
 const handle=new Function('ExcelJS','Papa','postMessage','onmessage',
 ['cleaning.js','quality-engine.js','worker.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n')+'\nreturn handle')(Excel,Papa,()=>{})
 return (action,opts={})=>handle({action,...opts})
}
async function load(rows,format='csv',second){
 const call=worker()
 if(format==='xlsx'){
  const book=new Excel.Workbook()
  book.addWorksheet('Original').addRows(rows)
  if(second)book.addWorksheet('Other').addRows(second)
  const opened=await call('open',{file:new File([await book.xlsx.writeBuffer()],'input.xlsx')})
  if(opened.choices)await call('selectSheets',{ids:second?[0,1]:[0]})
 }else await call('open',{file:new File([Papa.unparse(rows)],'input.csv')})
 const score=async()=> (await call('quality')).summary
 const apply=async(list,action='prepare')=>{
  await call(action,{list})
  await call('commit')
  return score()
 }
 return {call,score,apply}
}
const dedup={op:'duplicates'},trim={op:'trim',ids:[1]},empty={op:'emptyRows'}
const sales=[['ID','City'],['001','Pune'],['001','Pune'],['002','Goa']]
for(const format of ['csv','xlsx'])test(format+' • one redundant row out of three',async()=>{
 const {call,apply}=await load(sales,format)
 const s=await apply([dedup])
 const {after}=await call('quality')
 console.log(format,s.original,s.cleaned,after.score,after.dimensions)
 // 100% complete + 2/3 unique + 100% consistent, no validation rule
 assert.equal(s.original,88.89)
 assert.equal(s.cleaned,100)
 assert.equal(s.delta,11.11)
 assert.equal(s.discarded,1)
 assert.equal(s.resolved,0)
})
test('CSV • completely empty record',async()=>{
 const d=await load([['ID','City'],['1','Goa'],['',''],['2','Pune']])
 const s=await d.apply([empty])
 assert.equal(s.original,88.89)
 assert.equal(s.cleaned,100)
})
test('Chrome • browser event loop continues during a 10k quality scan',async()=>{
 const browser=await require('playwright-core').chromium.launch({channel:'chrome',args:['--disable-gpu']})
 try{
  const p=await browser.newPage()
  p.setDefaultTimeout(120000)
  await p.goto(require('url').pathToFileURL(require('path').resolve('index.html')).href+'#workspace')
  const csv=['ID,City',...Array.from({length:10000},(_,i)=>i+', Pune ')].join('\n')
  await p.setInputFiles('#file',{name:'pulse.csv',mimeType:'text/csv',buffer:Buffer.from(csv)})
  await p.waitForSelector('#grid td')
  await p.evaluate(()=>{
   window.ticks=0
   window.pulse=setInterval(()=>{if(!document.querySelector('#job').hidden)window.ticks++},25)
   document.querySelector('#insights').click()
  })
  await p.waitForSelector('#drawer[open]')
  const ticks=await p.evaluate(()=>{clearInterval(window.pulse);return window.ticks})
  console.log('10k scan busy ticks',ticks)
  assert.ok(ticks>1)
  assert.equal(await p.textContent('#insights'),'Insights · 83.33')
 }finally{await browser.close()}
})
test('Removing a genuinely empty column earns completeness credit',async()=>{
 const d=await load([['ID','City','Unused'],['01','Goa',''],['02','Pune','']])
 const s=await d.apply([{op:'emptyCols',ids:[2]}])
 assert.equal(s.original,88.89)
 assert.equal(s.cleaned,100)
 assert.equal(s.discarded,2)
})
test('Mixed dates converted to typed dates and prices converted to numbers',async()=>{
 const d=await load([['Date','Price'],['2026-01-01','10'],['Dec 4 2026','0']])
 const s=await d.apply([{op:'date',ids:[0],format:'auto',output:'YMD',invalid:'keep'},{op:'number',ids:[1],region:'dot'}])
 assert.equal(s.cleaned,100)
 assert.ok(s.original<100)
 assert.equal(s.unresolved,0)
 assert.equal(s.changedCells,4)
})
test('Chrome • Insights follows worksheet, Auto Clean, undo, redo and step removal',async()=>{
 const browser=await require('playwright-core').chromium.launch({channel:'chrome',args:['--disable-gpu']})
 try{
  const p=await browser.newPage(),errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('dialog',d=>d.accept())
  const book=new Excel.Workbook()
  book.addWorksheet('Sales').addRows(sales)
  book.addWorksheet('Cities').addRows([['City'],[' Goa '],['Pune']])
  const wait=()=>p.waitForSelector('#job',{state:'hidden'})
  const click=async id=>{await p.click('#'+id);await wait()}
  const expectScore=async score=>{
   await wait()
   assert.equal(await p.textContent('#insights'),'Insights · '+score)
  }
  await p.goto(require('url').pathToFileURL(require('path').resolve('index.html')).href+'#workspace')
  await p.setInputFiles('#file',{name:'multi.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await book.xlsx.writeBuffer())})
  await p.check('#sheetChoices input[value="1"]')
  await click('sheetAccept')
  await click('insights')
  await expectScore(88.89)
  await click('dismiss')
  await p.selectOption('#operation','duplicates')
  await click('add')
  await expectScore(100)
  await p.selectOption('#sheetSelect','Cities')
  await expectScore(83.33)
  await click('autoClean')
  await click('autoApply')
  await expectScore(100)
  await click('undo')
  await expectScore(83.33)
  await click('redo')
  await expectScore(100)
  await p.locator('.step button').first().click()
  await expectScore(83.33)
  await p.selectOption('#sheetSelect','Sales')
  await expectScore(100)
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
})
const replace=(find,arg,id=1)=>({op:'replace',ids:[id],find,arg})
test('Edits, no-op, auto batch, undo/redo and removing a step use immutable input',async()=>{
 const d=await load([['ID','City'],['001',' Goa '],['002','']])
 // Complete 75, unique 100, consistent 2/3
 assert.equal((await d.score()).original,80.56)
 const fill={op:'custom',ids:[1],arg:'Pune',valueType:'text'}
 const {items}=await d.call('suggest')
 const auto=items.find(x=>x.step.op==='trim').step
 assert.equal((await d.apply([auto],'batch')).cleaned,91.67)
 for(const [list,expected] of [[[trim,fill],100],[[trim],91.67],[[trim,fill],100],[[fill],91.67],[[fill,replace('absent','X')],91.67]]){
  const s=await d.apply(list)
  assert.equal(s.original,80.56)
  assert.equal(s.cleaned,expected)
  assert.deepEqual(await d.call('qualitySummary'),s)
 }
})
test('Date and number failures corrected independently and reintroduced',async()=>{
 const d=await load([['Date','Price'],['wrong','oops'],['2026-02-01','10']])
 const fix=replace('wrong','2026-01-01',0),number=replace('oops','0')
 assert.equal((await d.score()).original,87.5)
 assert.equal((await d.apply([fix])).cleaned,93.75)
 assert.equal((await d.apply([fix,number])).cleaned,100)
 const s=await d.apply([fix,number,replace('10','invalid')])
 assert.equal(s.cleaned,93.75)
 assert.equal(s.added,1)
 assert.equal(s.resolved,2)
})
test('Removal cannot conceal bad data or cancel unrelated corrections',async()=>{
 const d=await load([['City','Email'],[' Goa ','bad'],['Pune','a@b.com']])
 const drop={op:'delete',ids:[1]},fix={op:'trim',ids:[0]}
 assert.equal((await d.score()).original,81.25)
 const s=await d.apply([fix,drop])
 assert.equal(s.previewScore,100)
 assert.equal(s.cleaned,87.5)
 assert.equal(s.discarded,1)
 assert.equal(s.resolved,1)
 assert.equal(s.columnRetention,50)
 for(const format of ['xlsx','csv']){
  const blob=await d.call('qualityFile',{name:'Test',format,list:[fix,drop]})
  let rows
  if(format==='csv')rows=Papa.parse(await blob.text()).data
  else{
   const b=new Excel.Workbook()
   await b.xlsx.load(await blob.arrayBuffer())
   rows=b.worksheets[0].getSheetValues().slice(1).map(row=>row.slice(1))
  }
  for(const [key,value] of Object.entries(s))assert.equal(String(rows.find(row=>row[0]===key)[1]),String(value),key)
 }
 const masked=await d.apply([fix,replace('bad','')])
 assert.equal(masked.cleaned,87.5)
 assert.equal(masked.clearedCells,1)
 assert.equal(masked.discarded,1)
 assert.equal(masked.added,1)
})
test('Conflicting records are protected, exact copies can keep last',async()=>{
 const d=await load(sales)
 const s=await d.apply([{...dedup,keep:'last'}])
 assert.equal(s.discarded,1)
 assert.equal(s.cleaned,100)
 assert.equal(s.rowRetention,66.67)
 const conflict=await load([['ID','Email'],['01','a@b.com'],['01','bad'],['02','b@c.com']])
 const c=await conflict.apply([{op:'keyDuplicates',ids:[0]}])
 assert.equal(c.protectedRows,1)
 assert.equal(c.cleaned,91.67)
 assert.equal(c.previewScore,100)
})
test('Sheet switching preserves both baselines and active scores',async()=>{
 const d=await load(sales,'xlsx',[['City'],[' Goa '],['Pune']])
 await d.apply([dedup])
 await d.call('switchSheet',{index:1})
 assert.equal((await d.score()).cleaned,83.33)
 await d.apply([{op:'trim',ids:[0]}])
 for(const index of [0,1,0]){
  await d.call('switchSheet',{index})
  const s=await d.call('qualitySummary')
  assert.equal(s.original,index?83.33:88.89)
  assert.equal(s.cleaned,100)
 }
})
test('50,000 rows plus one redundant copy per row, exact retention and score',async()=>{
 const rows=[['ID','City']]
 for(let i=0;i<25000;i++)rows.push([String(i),'Goa'],[String(i),'Goa'])
 const d=await load(rows)
 const start=performance.now()
 const s=await d.apply([dedup])
 console.log('50k dedup + scans ms',Math.round(performance.now()-start))
 assert.equal(s.original,83.33)
 assert.equal(s.cleaned,100)
 assert.equal(s.discarded,25000)
 assert.equal(s.rowRetention,50)
})
