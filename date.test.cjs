const assert=require('node:assert/strict')
const Excel=require('./vendor/exceljs.min.js')
async function run(){
 const browser=await require('playwright-core').chromium.launch({channel:'chrome',args:['--disable-gpu']})
 try{
  const p=await browser.newPage({viewport:{width:375,height:812}})
  p.setDefaultTimeout(7000)
  p.on('dialog',d=>d.accept())
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.goto(require('url').pathToFileURL(require('path').resolve('index.html')).href+'#workspace')
  const w=new Excel.Workbook(),sheet=w.addWorksheet('Orders')
  sheet.addRows([['Order','Ship'],[new Date('2025-01-31'),'29/02/2024'],['31-Jan-2025','2025-01-31T15:45:10Z'],[null,'01.31.2025']])
  await p.setInputFiles('#file',{name:'dates.xlsx',mimeType:'application/octet-stream',buffer:await w.xlsx.writeBuffer()})
  const click=async id=>{await p.click('#'+id);await p.waitForSelector('#job',{state:'hidden'})}
  await click('pickColumns');await click('allColumns');await click('useColumns')
  await p.selectOption('#operation','date')
  await p.selectOption('#outputDate','DMY')
  assert.equal(await p.locator('.dateField select:visible').count(),1)
  await click('add')
  assert.deepEqual(await p.locator('#grid td').allTextContents(),['31/01/2025','29/02/2024','31/01/2025','31/01/2025 15:45:10','Blank','31/01/2025'])
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  const download=p.waitForEvent('download')
  await click('exportBtn')
  const check=new Excel.Workbook()
  await check.xlsx.load(require('fs').readFileSync(await (await download).path()))
  const result=check.worksheets[0]
  assert.match(result.getCell('A2').numFmt,/^dd.*mm.*yyyy/)
  assert.equal(result.getCell('B3').value.toISOString(),'2025-01-31T15:45:10.000Z')
  await p.selectOption('#outputDate','named')
  await click('add')
  assert.equal(await p.textContent('#grid td'),'31-Jan-2025')
  await p.setInputFiles('#file',{name:'mixed.csv',mimeType:'text/csv',buffer:Buffer.from('Order_Date\n2026-12-01\n01/12/2026\n2026-12-03\n2026-12-03\nDec 4 2026\n29/02/2023\n31/12/2026\n12/31/2026')})
  await p.waitForSelector('#filename:text("mixed.csv")')
  await p.selectOption('#operation','date')
  await p.selectOption('#outputDate','MDY')
  for(const [pref,policy] of [['DMY','keep'],['MDY','keep']]){
   await click('add')
   await click(pref==='DMY'?'dayFirst':'monthFirst')
   await p.waitForSelector('.step')
   const expected=['12/01/2026',pref==='DMY'?'12/01/2026':'01/12/2026','12/03/2026','12/03/2026','12/04/2026','12/31/2026','12/31/2026']
   if(policy!=='remove')expected.splice(5,0,policy==='blank'?'Blank':'29/02/2023')
   assert.deepEqual(await p.locator('#grid td').allTextContents(),expected)
   assert.match(await p.textContent('#steps'),/Data row 6/)
   if(policy==='keep'){
    const dl=p.waitForEvent('download')
    await click('exportBtn')
    const book=new Excel.Workbook()
    await book.xlsx.load(require('fs').readFileSync(await (await dl).path()))
    assert.equal(book.worksheets[0].getCell('A3').value.toISOString().slice(0,10),pref==='DMY'?'2026-12-01':'2026-01-12')
    assert.equal(book.worksheets[0].getCell('A7').value,'29/02/2023')
   }
   await p.click('.step button')
   await p.waitForSelector('#job',{state:'hidden'})
  }
  assert.deepEqual(errors,[])
  console.log('Date Chrome tests passed')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
