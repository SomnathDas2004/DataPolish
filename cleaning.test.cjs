const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const Excel=require('./vendor/exceljs.min.js')
async function run(){
 const browser=await chromium.launch({channel:'chrome',args:['--disable-gpu','--disable-dev-shm-usage']})
 try{
 const p=await browser.newPage({viewport:{width:375,height:812},colorScheme:'dark'})
 p.setDefaultTimeout(6000)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 let accept=true
 p.on('dialog',d=>accept?d.accept():d.dismiss())
 await p.goto(require('url').pathToFileURL(require('path').resolve('index.html')).href+'#workspace')
 const csv='ID,Name,Age,Date,City,Void\n001, sam LEE ,20,29/02/2024,ঢাকা,\n002,MAYA,40,01/03/2024,ঢাকা,\n003,Ali,60,02/03/2024,Rome,\n004,Ali,80,03/03/2024,,\n005,Ali,200,04/03/2024,,\n006,Ali,,05/03/2024,,\n006,Ali,,05/03/2024,,'
 await p.setInputFiles('#file',{name:'tools.csv',mimeType:'text/csv',buffer:Buffer.from(csv)})
 await p.waitForSelector('#grid td')
 const count=()=>p.locator('.step').count()
 const ready=()=>p.waitForSelector('#job',{state:'hidden'})
 const remove=async(i=-1)=>{await p.locator('.step button').nth(i).click();await ready()}
 const click=async id=>{await p.click('#'+id);await ready()}
 const cell=(r,c)=>p.textContent('#grid tr:nth-child('+(r+1)+') td:nth-child('+c+')')
 async function add(op,col,arg='',find='',success=true){
  const n=await count()
  await p.selectOption('#operation',op)
  if(col)await p.selectOption('#column',col)
  if(['replace','rename','custom'].includes(op))await p.fill('#arg',arg)
  if(op==='replace')await p.fill('#find',find)

  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),op)
  await click('add')
  if(op==='date'){
   await click(arg==='MDY'?'monthFirst':'dayFirst')
   await p.locator('.step').nth(n).waitFor()
  }
  assert.equal(await count(),n+Number(success),op+' '+await p.textContent('#statusMsg'))
 }
 const reject=(op,col,arg)=>add(op,col,arg,'',false)
 await reject('number','Name')
 await reject('median','Void')
 await reject('remove','Void')
 await reject('rename','Name','id')
 await add('date','Date','MDY')
 assert.equal(await cell(1,4),'2024-02-29')
 assert.equal(await cell(2,4),'2024-01-03')
 await remove()
 await reject('replace','Name','')
 accept=false;await reject('delete','City');accept=true
 await add('duplicates')
 assert.equal(await p.locator('#grid td:first-child').count(),6)
 for(const [op,expected] of [['mean','80'],['median','60'],['custom','007']]){
  await add(op,'Age','007')
  assert.equal(await cell(6,3),expected)
  await remove()
 }
 await add('mode','City')
 assert.equal(await cell(6,5),'ঢাকা')
 await add('remove','Age')
 assert.equal(await p.locator('#grid td:first-child').count(),5)
 await remove()
 await add('trim','Name')
 assert.equal(await cell(1,2),'sam LEE')
 for(const [op,expected] of [['upper','SAM LEE'],['lower','sam lee'],['title','Sam Lee']]){
  await add(op,'Name')
  assert.equal(await cell(1,2),expected)
 }
 await add('replace','Name','Roy','Lee')
 assert.equal(await cell(1,2),'Sam Roy')
 await add('number','Age')
 await add('text','Age')
 await add('replace','Age','19','20')
 assert.equal(await cell(1,3),'19')
 await remove();await remove()
 await add('date','Date','DMY')
 assert.equal(await cell(1,4),'2024-02-29')
 await add('delete','Name')
 await add('rename','Age','Years')
 await add('median','Years')
 await remove(-3)
 assert.equal(await cell(6,3),'60')
 await click('original')
 assert.equal(await cell(6,3),'Blank')
 await click('preview')
 await add('delete','Void')
 const dl=p.waitForEvent('download')
 await click('exportBtn')
 const file=await dl
 const book=new Excel.Workbook()
 await book.xlsx.load(require('fs').readFileSync(await file.path()))
 const sheet=book.worksheets[0]
 assert.deepEqual(sheet.getRow(1).values.slice(1),['ID','Name','Years','Date','City'])
 assert.equal(sheet.getCell('C7').value,60)
 assert.equal(sheet.getCell('C2').value,20)
 assert.equal(sheet.getCell('A2').value,'001')
 assert.equal(sheet.getCell('D2').value.toISOString().slice(0,10),'2024-02-29')
 assert.equal(sheet.getCell('E7').value,'ঢাকা')
 await p.selectOption('#operation','custom')
 await p.selectOption('#column','City')
 await p.fill('#arg','Roma')
 await p.fill('#marker','Rome')
 await click('add')
 assert.equal(await cell(3,5),'Roma')
 assert.deepEqual(errors,[])
 console.log('16 cleaning operations, rejection checks, step replay and Excel round trip passed')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
