const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const Excel=require('./vendor/exceljs.min.js')
async function run(){
 const browser=await chromium.launch({channel:'chrome',args:['--disable-gpu','--disable-dev-shm-usage']})
 try{
  const p=await browser.newPage({viewport:{width:1360,height:900},colorScheme:'light'})
  p.setDefaultTimeout(5000)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('dialog',d=>d.accept())
  const click=async id=>{await p.click('#'+id);await p.waitForSelector('#job',{state:'hidden'})}

  const rows=()=>p.locator('#grid td:first-child').allTextContents()
  await p.goto(require('url').pathToFileURL(require('path').resolve('index.html')).href+'#workspace')
  const load=async(name,data)=>{
   await p.setInputFiles('#file',{name,mimeType:'text/csv',buffer:Buffer.from(data)})
   await p.waitForSelector('#filename:text("'+name+'")')
  }
  await load('many.csv','Name,Age\n'+Array.from({length:111},(_,i)=>'Person '+i+','+i).join('\n'))
  await click('next')
  assert.equal((await rows())[0],'Person 50')
  assert.equal(await p.locator('#globalSearch,#filter,#sort').count(),0)
  await load('review.csv','Name,Age,City\nSam,10,ঢাকা\nRiya,2,Paris\nAli,-2.5,Paris\nAmy,,London\nSam,10,ঢাকা')
  assert.equal((await rows()).length,5)
  await click('insights')
  assert.deepEqual(await p.locator('#report tbody td').allTextContents(),['Rows','5','5','Columns','3','3','Blank cells','1','1','Extra duplicates','1','1'])
  await p.selectOption('#report select','1')
  assert.deepEqual(await p.locator('#report dd').allTextContents(),['4','1','3','-2.5','10','4.875','6'])
  await p.screenshot({path:'checks/insights-light.png'})
  await p.getByRole('button',{name:'Review duplicates',exact:true}).click()
  await p.waitForSelector('#job',{state:'hidden'})
  assert.deepEqual(await rows(),['Sam','Sam'])
  await p.selectOption('#operation','duplicates')
  await click('add')
  assert.equal((await rows()).length,0)
  await click('original')
  assert.equal((await rows()).length,2)
  await click('preview')
  await click('clearView')
  await click('insights')
  await p.getByText('Review blanks',{exact:true}).click()
  assert.deepEqual(await rows(),['Amy'])
  const downloaded=p.waitForEvent('download')
  await click('exportBtn')
  const book=new Excel.Workbook()
  await book.xlsx.load(require('fs').readFileSync(await (await downloaded).path()))
  assert.equal(book.worksheets[0].rowCount,5)
  assert.equal(book.worksheets[0].getCell('A2').value,'Sam')
  await click('clearView')
  await click('theme')
  await p.setViewportSize({width:375,height:812})
  for(const id of ['insights']){
   await click(id)

   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth))
   await p.screenshot({path:'checks/mobile-'+id+'-dark.png'})
   await p.keyboard.press('Escape')
  }
  assert.deepEqual(errors,[])
  console.log('Simplified toolbar, paging, insights, review, mobile and XLSX checks passed')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
