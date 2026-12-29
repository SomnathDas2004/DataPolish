const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const Excel=require('./vendor/exceljs.min.js')
const Papa=require('./vendor/papaparse.min.js')
const worker=()=>new Function('ExcelJS','Papa','postMessage','onmessage',
 fs.readFileSync('cleaning.js','utf8')+'\n'+fs.readFileSync('worker.js','utf8')+
 '\nreturn {handle,excelCell,importNotes}')(Excel,Papa,()=>{})
async function fixture(){
 const book=new Excel.Workbook(),s=book.addWorksheet('Orders')
 s.addRow(['Code','Price','Tax','Ready','Link','Item','Region','Review','Date','Flag'])
 s.addRow(['001',{formula:'2*6',result:12},{formula:'1-1',result:0},{formula:'1>2',result:false},
  {text:'Store',hyperlink:'https://example.org/store'},
  {richText:[{text:'Gold ',font:{bold:true}},{text:'ring'}]},'East',{formula:'SUM(B2:C2)'},
  {formula:'DATE(2024,2,29)',result:new Date('2024-02-29T00:00:00Z')},{error:'#N/A'}])
 s.getCell('I2').numFmt='yyyy-mm-dd'
 s.addRow(['002',{formula:'1/0',result:{error:'#DIV/0!'}},{formula:'1/4',result:0.25},
  {formula:'1=1',result:true},'Plain', {formula:'"Item"',result:'Item'},null,'Ok',null,'last'])
 s.getCell('C3').numFmt='0%'
 s.mergeCells('G2:G3')
 const bytes=await book.xlsx.writeBuffer()
 return {bytes,file:{name:'orders.xlsx',arrayBuffer:async()=>bytes}}
}
test('Saved formula results, flags, merges, links, rich text and exports',async()=>{
 const {handle}=worker(),{file,bytes}=await fixture()
 const original=Buffer.from(bytes)
 const {notes}=await handle({action:'open',file})
 const {rows}=await handle({action:'page',page:0})
 assert.deepEqual(rows[0].slice(0,7),['001',12,0,false,'Store','Gold ring','East'])
 assert.match(rows[0][7],/Review H2: No usable formula cache/)
 assert.equal(rows[0][8],'2024-02-29')
 assert.match(rows[0][9],/#N\/A/)
 assert.match(rows[1][1],/#DIV\/0!/)
 assert.deepEqual(rows[1].slice(2),['25%',true,'Plain','Item',null,'Ok',null,'last'])
 assert.equal(notes.unresolved,3)
 const log=await (await handle({action:'importLog'})).text()
 assert.match(log,/H2,No usable formula cache,SUM/)
 assert.match(log,/G3,Merged continuation,G2/)
 assert.match(log,/E2,Link as text,https:\/\/example.org\/store/)
 const csv=Papa.parse(await (await handle({action:'csv'})).text()).data
 assert.deepEqual(csv[1].slice(0,4),['001','12','0','false'])
 assert.match(csv[1][7],/Review H2/)
 const out=new Excel.Workbook()
 await out.xlsx.load(await (await handle({action:'excel'})).arrayBuffer())
 const sheet=out.worksheets[0]
 assert.equal(sheet.getCell('D2').value,false)
 assert.equal(sheet.getCell('C2').value,0)
 assert.equal(sheet.getCell('C3').value,.25)
 assert.equal(sheet.getCell('G3').value,null)
 assert.equal(sheet.getCell('E2').value,'Store')
 assert.equal(sheet.getCell('I2').value.toISOString(),'2024-02-29T00:00:00.000Z')
 assert.match(sheet.getCell('H2').value,/Review H2/)
 assert(original.equals(bytes))
})
test('Malformed, unsupported and unreadable cells remain distinguishable',()=>{
 const {excelCell,importNotes}=worker(),notes=importNotes()
 const read=value=>excelCell({address:'A2',value},notes)
 assert.match(read({futureType:'x'}),/Unsupported cell/)
 assert.match(read(new Date(NaN)),/Unreadable/)
 assert.match(read({richText:[{}]}),/Invalid rich text/)
 assert.match(excelCell({address:'C2',get value(){throw Error()}},notes),/Review C2/)
 assert.equal(read({hyperlink:'https://example.org',text:''}),'https://example.org')
 assert.equal(read(false),false)
 assert.equal(notes.summary().unresolved,4)
})
test('Merged and repeated Excel headers preserve columns. Empty sheets are detected',async()=>{
 const {handle}=worker(),book=new Excel.Workbook(),s=book.addWorksheet('A')
 s.addRow(['ID',null,'ID','Column B'])
 s.mergeCells('A1:B1')
 s.addRow(['01','02','03','04'])
 const file={name:'test.xlsx',arrayBuffer:()=>book.xlsx.writeBuffer()}
 const {headers}=await handle({action:'open',file})
 assert.equal(new Set(headers).size,4)
 assert.deepEqual((await handle({action:'page',page:0})).rows,[['01','02','03','04']])
 book.addWorksheet('B')
 const multi=await handle({action:'open',file})
 assert.deepEqual(multi.choices.map(c=>c.usable),[true,false])
})
test('Import review remains available after edits and resets on CSV replacement',async()=>{
 const browser=await require('playwright-core').chromium.launch({channel:'chrome',args:['--disable-gpu']})
 try{
  const p=await browser.newPage({viewport:{width:375,height:812},colorScheme:'dark'})
  p.on('dialog',d=>d.accept())
  await p.goto(require('url').pathToFileURL(require('path').resolve('index.html')).href+'#workspace')
  await p.setInputFiles('#file',{name:'orders.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from((await fixture()).bytes)})
  await p.waitForSelector('#grid td')
  assert.match(await p.textContent('#importSummary'),/3 unresolved/)
  await p.click('#importSummary')
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await p.selectOption('#column','Item')
  await p.selectOption('#operation','upper')
  await p.click('#add')
  await p.waitForSelector('#grid .changed')
  const download=p.waitForEvent('download')
  await p.click('#importLog')
  assert.match(fs.readFileSync(await (await download).path(),'utf8'),/H2,No usable formula cache/)
  await p.setInputFiles('#file',{name:'new.csv',mimeType:'text/csv',buffer:Buffer.from('Name\nTest')})
  await p.waitForSelector('#filename:text("new.csv")')
  assert(await p.isHidden('#importNotes'))
 }finally{await browser.close()}
})

