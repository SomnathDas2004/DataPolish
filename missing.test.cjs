const assert=require('node:assert/strict')
const Excel=require('./vendor/exceljs.min.js')
async function run(){
 const browser=await require('playwright-core').chromium.launch({channel:'chrome',args:['--disable-gpu']})
 try{
  const p=await browser.newPage({viewport:{width:375,height:812}})
  p.setDefaultTimeout(6000)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('dialog',d=>d.accept())
  const ready=()=>p.waitForSelector('#job',{state:'hidden'})
  const click=async id=>{await p.click('#'+id);await ready()}
  const operation=op=>p.selectOption('#operation',op)
  const apply=async op=>{await operation(op);await click('add')}
  const undo=async()=>{await p.locator('.step button').last().click();await ready()}
  const rows=()=>p.locator('#grid td:first-child').count()
  const row=i=>p.locator('#grid tr').nth(i).locator('td').allTextContents()
  async function pick(...names){
   await click('pickColumns')
   await click('clearColumns')
   for(const name of names)await p.getByRole('checkbox',{name,exact:true}).check()
   await click('useColumns')
  }
  await p.goto(require('url').pathToFileURL(require('path').resolve('index.html')).href+'#workspace')
  await p.setInputFiles('#file',{name:'gaps.csv',mimeType:'text/csv',buffer:Buffer.from('ID,A,B,C,D\n1,,10,,\n2,2,,,\n\n3,4,20,,\n4,,,,\n')})
  await pick('A','B')
  assert.equal(await rows(),5)
  await apply('forward')
  assert.deepEqual((await row(3)).slice(1,3),['2','10'])
  assert.equal((await row(1))[1],'Blank')
  await undo()
  await apply('backward')
  assert.deepEqual((await row(3)).slice(1,3),['4','20'])
  assert.equal((await row(5))[2],'Blank')
  await undo()
  await apply('remove')
  assert.equal(await rows(),1)
  await undo()
  await apply('emptyRows')
  assert.equal(await rows(),4)
  await operation('emptyCols')
  await pick('A','C','D')
  await click('add')
  assert.equal(await p.locator('#grid th').count(),3)
  await pick('A','B')
  await operation('custom')
  for(const [type,arg,expected] of [['text','007','007'],['date','2024-02-29','2024-02-29'],['number','0','0']]){
   await p.selectOption('#valueType',type)
   await p.fill('#arg',arg)
   await click('add')
   assert.deepEqual((await row(4)).slice(1),[expected,expected])
   await undo()
  }
  await p.selectOption('#valueType','auto')
  await click('add')
  const dl=p.waitForEvent('download')
  await click('exportBtn')
  const book=new Excel.Workbook()
  await book.xlsx.load(require('fs').readFileSync(await (await dl).path()))
  const s=book.worksheets[0]
  assert.equal(s.rowCount,5)
  assert.equal(s.getCell('B5').value,0)
  assert.equal(s.getCell('C5').value,0)
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  assert.deepEqual(errors,[])
  console.log('Missing values Chrome checks passed')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
