const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
const Excel=require('./vendor/exceljs.min.js'),Papa=require('./vendor/papaparse.min.js')
const engine=()=>new Function('ExcelJS','Papa','postMessage','onmessage',fs.readFileSync('cleaning.js','utf8')+'\n'+fs.readFileSync('worker.js','utf8')+'\nreturn handle')(Excel,Papa,()=>{})
function csv(text,size=4){
 const bytes=Buffer.from(text)
 return {name:'data.CSV',stream:()=>new ReadableStream({start(controller){
 for(let i=0;i<bytes.length;i+=size)controller.enqueue(bytes.subarray(i,i+size))
 controller.close()
 }})}
}
const open=(handle,file)=>handle({action:'open',file})
const read=async h=>(await h({action:'page',page:0})).rows
async function excel(h){
 const book=new Excel.Workbook()
 await book.xlsx.load(await (await h({action:'excel'})).arrayBuffer())
 return book.worksheets[0]
}
test('UTF-8 BOM, split Unicode, multiline, quotes, final row, CRLF/LF/CR',async()=>{
 for(const nl of ['\r\n','\n','\r'])for(const block of [1,4,1000])for(const end of ['',nl]){
  const h=engine()
  const input=['\ufeffID,City,Note','001,ঢাকা,"x,y"','002,東京,"two'+nl+'lines"','003,🌍,"a""b"'].join(nl)+end
  await open(h,csv(input,block))
  assert.deepEqual(await read(h),[['001','ঢাকা','x,y'],['002','東京','two'+nl+'lines'],['003','🌍','a"b']])
 }
})
test('Malformed, empty, duplicate headers and inconsistent CSV are rejected',async()=>{
 for(const input of ['','A,B','A,A\n1,2',',B\n1,2','A,B\n1,2,3','A,B\n1,"unfinished'])await assert.rejects(open(engine(),csv(input)))
 await assert.rejects(open(engine(),{name:'bad.xlsx',arrayBuffer:()=>Buffer.from('broken')}))
})
test('Reject invalid UTF-8 rather than substituting replacement characters',async()=>{
 await assert.rejects(open(engine(),csv([65,10,255])),/UTF-8/)
 await assert.rejects(open(engine(),csv([65,0,10,0,66,0])),/binary/)
})
test('Single-column blank records round-trip including final blank',async()=>{
 const h=engine()
 await open(h,csv('X\na\n""\n""'))
 const file=await h({action:'csv'})
 file.name='check.csv'
 await open(h,file)
 assert.deepEqual(await read(h),[['a'],[''],['']])
})
test('Numeric-looking text and formula-like data remain inert on export',async()=>{
 const h=engine()
 const values=['=1+2','  =1+2','+1','-1','@note','\tX','0007','<b>text</b>']
 await open(h,csv('Value\n'+values.join('\n')))
 const out=Papa.parse(await (await h({action:'csv'})).text()).data.slice(1)
 assert.deepEqual(out.map(r=>r[0]),values.map((s,i)=>i<6?"'"+s:s))
 const sheet=await excel(h)
 values.forEach((s,i)=>assert.equal(sheet.getCell(i+2,1).value,s))
})
test('Report title, merged header, repeated labels, subtotal, blank row and cached footer',async()=>{
 const h=engine(),work=new Excel.Workbook(),s=work.addWorksheet('Report')
 s.addRow(['Jewellery sales']);s.mergeCells('A1:D1')
 s.addRow(['ID','Amount','Amount','Note'])
 s.addRow(['0002',0,12.5,false])
 s.addRow(['Subtotal',0,12.5,''])
 s.addRow([])
 s.addRow(['Grand total',null,{formula:'SUM(C3)',result:12.5},'End'])
 const src=await work.xlsx.writeBuffer(),original=Buffer.from(src)
 const {headers}=await open(h,{name:'report.XLSX',arrayBuffer:()=>src})
 assert.equal(new Set(headers).size,4)
 const result=await excel(h)
 assert.equal(result.rowCount,6)
 assert.equal(result.getCell('A1').value,'Jewellery sales')
 assert.deepEqual(result.getRow(2).values.slice(1),['ID','Amount','Amount','Note'])
 assert.equal(result.getCell('D3').value,false)
 assert.equal(result.getCell('A4').value,'Subtotal')
 assert.equal(result.getCell('C6').value,12.5)
 assert.equal(result.getCell('D6').value,'End')
 assert(original.equals(src))
})
test('CSV lines crossing the export batch boundary',async()=>{
 const h=engine()
 await open(h,csv('Line,Label\n'+Array.from({length:5002},(_,i)=>i+',item'+i).join('\n'),4096))
 const out=Papa.parse(await (await h({action:'csv'})).text()).data
 assert.equal(out.length,5003)
 for(let i=0;i<5002;i++)assert.deepEqual(out[i+1],[String(i),'item'+i])
})
test('Chrome preserves prior work on rejected files, displays inert text and has no combine tools',async()=>{
 const browser=await require('playwright-core').chromium.launch({channel:'chrome',args:['--disable-gpu']})
 try{
  const p=await browser.newPage()
  const errors=[],requests=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())})
  await p.goto(require('url').pathToFileURL(require('path').resolve('index.html')).href+'#workspace')
  const load=async(name,data)=>{
   await p.setInputFiles('#file',{name,mimeType:'application/octet-stream',buffer:Buffer.from(data)})
   await p.waitForSelector('#job',{state:'hidden'})
  }
  await load('sales.CSV','Code,Note\n001,<b>gold</b>')
  await p.waitForSelector('#grid td')
  assert.equal(await p.locator('#grid b').count(),0)
  assert.equal(await p.locator('#grid td').last().textContent(),'<b>gold</b>')
  await p.selectOption('#column','Note')
  await p.selectOption('#operation','upper')
  await p.click('#add')
  await p.waitForSelector('#grid .changed')
  for(const [name,data] of [['old.xls','a'],['macro.xlsm','b'],['doc.ods','c'],['tab.tsv','d'],['bad.csv',[65,10,255]],['bad.xlsx','not a workbook'],['uneven.csv','a,b\nx']]){
   await load(name,data)
   assert((await p.textContent('#statusMsg')).trim(),name)
   assert.equal(await p.textContent('#filename'),'sales.CSV')
   assert.equal(await p.textContent('#grid .changed'),'<B>GOLD</B>')
   assert.equal(await p.locator('.step').count(),1)
  }
  assert(!(await p.locator('button,option').allTextContents()).some(t=>/^(append|merge|join)\b/i.test(t.trim())))
  assert.deepEqual(errors,[])
  assert.deepEqual(requests,[])
 }finally{await browser.close()}
})

