const $=id=>document.getElementById(id)
const demoRows=[['maya ray','london',24],['SAM LEE','Boston',null],['Ali Khan','PARIS',30]]
let headers=[],steps=[],page=0,view=false
function route(){
 const hash=location.hash.slice(1)
 document.body.dataset.page=hash
 for(const id of ['home','workspace','docs']) $(id).hidden=id!==(['workspace','docs'].includes(hash)?hash:'home')
 $('openApp').hidden=hash==='workspace'
 if(['features','guide'].includes(hash)) $(hash).scrollIntoView()
 else scrollTo(0,0)
}
onhashchange=route
route()
function theme(dark){
 document.body.classList.toggle('dark',dark)
 $('theme').textContent=dark?'☀':'☾'
}
let savedTheme
try{savedTheme=localStorage.getItem('theme')}catch{} // Optional in storage-restricted browsers.
theme(savedTheme?savedTheme==='dark':matchMedia('(prefers-color-scheme: dark)').matches)
$('theme').onclick=()=>{
 const dark=!document.body.classList.contains('dark')
 theme(dark)
 try{localStorage.setItem('theme',dark?'dark':'light')}catch{}
}
let current
function table(id,h,rows,highlight=false){
 const t=document.createElement('table')
 for(const [i,row] of [h,...rows].entries()){
  const tr=t.insertRow()
  row.forEach((v,j)=>{
   const cell=document.createElement(i?'td':'th')
   tr.append(cell)
   if(i&&blank(v))cell.append(Object.assign(document.createElement('mark'),{textContent:'Blank'}))
   else cell.textContent=display(v)
   if(i&&highlight&&v!==demoRows[i-1][j])cell.className='changed'

  })
 }
 $(id).replaceChildren(t)
}
const names=['Name','City','Age']
table('before',names,demoRows)
let shown=true
function demo(){
 table('after',names,shown?pipeline(names,demoRows,[{op:'title',id:0},{op:'title',id:1},{op:'median',id:2}]).rows:demoRows,true)
 $('resetDemo').textContent=shown?'↻ Reset demo':'Apply demo steps'
}
demo()
$('resetDemo').onclick=()=>{shown=!shown;demo()}
let past=[],future=[]
let comparing=false
// Blob workers keep the workspace usable from file:// without a server.
const workerURL=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'}))
let engine,busy=false
function request(data,worker=engine){
 return new Promise((resolve,reject)=>{
  worker.onmessage=({data})=>{
   if(data.message){$('jobText').textContent=data.message;return}
   if(data.error)reject(Error(data.error))
   else resolve(data.result)
  }
  worker.onerror=e=>reject(Error(e.message||'Background processing failed.'))
  worker.postMessage(data)
 })
}
async function task(message,fn,cancelable=false){
 if(busy)return
 busy=true
 $('loaded').inert=$('empty').inert=true
 $('jobText').textContent=message
 $('stopJob').hidden=!cancelable
 $('job').hidden=false
 try{await fn()}
 catch(error){$('statusMsg').textContent=error.message}
 finally{
  $('job').hidden=true
  $('loaded').inert=$('empty').inert=busy=false
  $('stopJob').onclick=null
 }
}
function render(){return task('Loading preview…',draw)}
async function draw(){
 $('undo').disabled=!past.length
 $('redo').disabled=!future.length
 $('compare').setAttribute('aria-pressed',comparing)
 $('toggleSteps').textContent='Steps ('+steps.length+')'
 $('original').setAttribute('aria-pressed',view)
 $('preview').setAttribute('aria-pressed',!view&&!comparing)
 await renderGrid()
 renderSteps()
}
async function renderGrid(){
 const {rows,total,full,changes,diff,flags}=await request({action:'page',page,view,review,comparing})
 $('grid').classList.toggle('diff',comparing)
 $('viewNotice').hidden=!review
 $('reviewLabel').textContent=review?.quality?'Quality review · '+review.quality.split('|')[1]:review==='missing'?'Rows with blanks':'Duplicate groups'
 const h=diff?['Original row','Column / action','Before','After']:view?headers:current.cols.map(c=>c.name)
 table('grid',h,rows)
 const tr=$('grid').firstChild.rows
 if(flags){
  $('reviewLabel').textContent=flags.extra+' extra · '+flags.conflicts+' conflicting rows (amber)'
  flags.marks.forEach((flag,i)=>{if(flag)tr[i+1].classList.add('conflict')})
 }
 for(const [i,j,old] of changes||[]){
  const cell=tr[i+1].cells[j]
  cell.className='changed'
  cell.title='Original: '+(old||'blank')
 }
 $('grid').scrollTop=0
 if(!total)$('grid').append(Object.assign(document.createElement('p'),{textContent:diff?'No differences from the original dataset.':'No matching issues. Select Show all rows to return.'}))
 $('count').textContent=(diff?total+' differences':(view?'Original':'Preview')+' · '+total+(total===full?'':' of '+full)+' rows · '+h.length+' columns')+' · Page '+(page+1)
 $('prev').disabled=!page
 $('next').disabled=(page+1)*50>=total
}
function renderSteps(){
 const offset=$('steps').scrollTop
 $('steps').textContent=steps.length?'':'No steps yet'
 steps.forEach(({op,arg,find,format},i)=>{
 const b=document.createElement('button')
 const card=document.createElement('div')
 card.className='step'
 const label=document.createElement('b'),detail=document.createElement('small')
 label.textContent=(i+1)+'. '+titles[op]
 const {target,count}=current.details[i]
 const param=op==='replace'?' · '+find+' → '+(arg||'∅'):['date','datetime'].includes(op)?' · '+$('outputDate').querySelector('[value="'+steps[i].output+'"]').textContent:arg?' · '+arg:''
 detail.textContent=target+param+(op==='custom'?' · '+steps[i].valueType:'')+(steps[i].marker?' · Blank: '+steps[i].marker:'')+'\n'+count+' '+(['remove','duplicates','keyDuplicates','emptyRows'].includes(op)?'rows removed':op==='emptyCols'?'columns removed':'changes')
 card.append(label,detail,b)
 if(['date','datetime'].includes(op)){
  if(steps[i].preference)detail.textContent+=' · '+(steps[i].preference==='MDY'?'Month First':'Day First')
 }
 if(current.details[i].warning)detail.textContent+='\n'+current.details[i].warning
 b.textContent='×'
 b.setAttribute('aria-label','Remove '+label.textContent)
 b.title='Remove step'
 b.onclick=()=>update(steps.filter((_,j)=>i!==j))
 $('steps').append(card)
 })
 $('steps').scrollTop=offset
}
function update(list,adding=false,direction='edit'){
 return task('Cleaning data…',async()=>{
  const step=adding?list.at(-1):null
  const next=await request({action:'prepare',list,step})
  if(next.question){
   const {text,day,month}=next.question
   const dialog=$('dateChoice')
   $('dateQuestion').textContent='What does '+text+' mean?'
   $('dayFirst').textContent='Day first · '+day
   $('monthFirst').textContent='Month first · '+month
   dialog.returnValue='cancel'
   dialog.onclose=()=>{
    if(dialog.returnValue==='cancel')return
    step.preference=dialog.returnValue
    update(list,true)
   }
   dialog.showModal()
   return

  }
  if(adding){
   const {op}=list.at(-1),{target,count}=next.details.at(-1)
   const warning=next.details.at(-1).warning
   if(!count){await request({action:'discard'});$('statusMsg').textContent=warning||'No matching changes. No step added.';return}

   if(numericOps.includes(op)&&step.places!=null&&!confirm('Round '+count+' values to '+step.places+' decimal places?')){await request({action:'discard'});return}
   if(['remove','duplicates','keyDuplicates','delete','emptyRows','emptyCols','normalize'].includes(op)){
    const msg=op==='normalize'?'Clear '+count+' matching cells in '+target+'?':['delete','emptyCols'].includes(op)?'Delete columns: '+target+'?':'Remove '+count+' row(s)?'
    if(!confirm((warning?warning+'\n':'')+msg+' You can restore the data by removing this step.')){await request({action:'discard'});return}
   }
  }
  await request({action:'commit'})
  await accept(next,list,direction,adding)
 })
}
async function accept(next,list,direction,adding=false){
  if(direction==='import'){past.length=0;future.length=0}
  else if(direction==='undo'){past.pop();future.push(steps)}
  else if(direction==='redo'){future.pop();past.push(steps)}
  else {past.push(steps);future.length=0}
  if(direction==='edit'||direction==='import')comparing=false
  if(review?.op||review?.quality)review=null
  current=next;steps=list;view=false;page=0
  $('insights').textContent='Insights'
  const placeholder=new Option('Select column','')
  placeholder.disabled=true
  $('column').replaceChildren(...next.cols.map(({name})=>new Option(name)),placeholder)
  syncColumns()
  if(adding)showSteps(true)
  await draw()
  if(adding)$('steps').scrollTop=$('steps').scrollHeight
  if(direction!=='import'&&qualityEnabled)await updateQualityBadge()
  $('statusMsg').textContent=''
}
$('add').onclick=()=>{
 const step={
 op:$('operation').value,ids:selection.slice(),valueType:$('valueType').value,output:$('outputDate').value,
 invalid:'keep',...qualityOptions(),
 arg:$('arg').value,find:$('find').value,format:'auto',marker:$('marker').hidden?'':$('marker').value
}
 update([...steps,step],true)
}
$('undo').onclick=()=>{if(past.length)update(past.at(-1),false,'undo')}
$('redo').onclick=()=>{if(future.length)update(future.at(-1),false,'redo')}
document.addEventListener('keydown',event=>{
 if(busy||$('workspace').hidden||$('loaded').hidden||document.querySelector('dialog[open]'))return
 if(!(event.ctrlKey||event.metaKey)||event.altKey||event.target.closest('input,textarea,[contenteditable]'))return
 const key=event.key.toLowerCase()
 if(key!=='z'&&key!=='y')return
 event.preventDefault()
 $(key==='y'||event.shiftKey?'redo':'undo').click()
})
$('original').onclick=()=>{comparing=false;view=true;page=0;render()}
$('preview').onclick=()=>{comparing=false;view=false;page=0;render()}
$('compare').onclick=()=>{resetExplore();comparing=true;view=false;page=0;render()}
$('prev').onclick=()=>{page--;render()}
$('next').onclick=()=>{page++;render()}
let sheetSessions=[],sheetIndex=0,qualityEnabled=false
async function updateQualityBadge(){
 const q=await request({action:'quality',rules:qualityRules})
 $('insights').textContent='Insights · '+(q.summary.cleaned??'—')
}
const hasChanges=()=>steps.length||sheetSessions.some((s,i)=>i!==sheetIndex&&s?.steps.length)
function chooseSheets(choices){
 const dialog=$('sheetDialog'),boxes=[]
 const count=()=>{
  const n=boxes.filter(b=>b.checked).length
  $('sheetAccept').disabled=!n
  $('sheetAccept').textContent='Import selected ('+n+')'
 }
 $('sheetChoices').replaceChildren(...choices.map(sheet=>{
  const card=document.createElement('div'),label=document.createElement('label')
  const box=document.createElement('input')
  box.type='checkbox';box.value=sheet.id;box.disabled=!sheet.usable
  box.checked=sheet.usable&&!sheet.hidden&&!boxes.some(b=>b.checked)
  box.onchange=count;boxes.push(box)
  label.append(box,' '+sheet.name+(sheet.hidden?' · Hidden':'')+(sheet.usable?' · '+sheet.rows+' rows × '+sheet.width:' · No data rows'))
  card.append(label)
  if(sheet.usable){
   const details=document.createElement('details'),summary=document.createElement('summary'),grid=document.createElement('div')
   summary.textContent='Preview'
   const t=document.createElement('table')
   for(const row of sheet.preview){
    const tr=t.insertRow()
    for(const value of row)tr.insertCell().textContent=value
   }
   grid.append(t);details.append(summary,grid);card.append(details)
  }
  return card
 }))
 count()
 return new Promise(resolve=>{
  dialog.returnValue='cancel'
  dialog.onclose=()=>resolve(dialog.returnValue==='ok'?boxes.filter(b=>b.checked).map(b=>+b.value):[])
  $('sheetAccept').onclick=()=>dialog.close('ok')
  $('sheetCancel').onclick=()=>dialog.close('cancel')
  dialog.showModal()
 })
}
$('sheetSelect').onchange=()=>task('Opening worksheet…',async()=>{
 const index=$('sheetSelect').selectedIndex
 const next=await request({action:'switchSheet',index})
 sheetSessions[sheetIndex]={steps,past,future,selection,qualityRules,qualityEnabled}
 qualityRules=sheetSessions[index]?.qualityRules||{}
 qualityEnabled=!!sheetSessions[index]?.qualityEnabled
 $('insights').textContent='Insights'
 sheetIndex=index
 ;({steps,past,future,selection}=sheetSessions[index]||{steps:[],past:[],future:[],selection:[0]})
 headers=next.headers;current=next;view=false;comparing=false;page=0
 resetExplore()
 $('operation').selectedIndex=$('outputDate').selectedIndex=0
 $('column').replaceChildren(...next.cols.map(c=>new Option(c.name)),new Option('Select column','',false,false))
 $('column').lastChild.disabled=true
 configure();syncColumns();showImportNotes(next.notes)
 await draw()
 if(qualityEnabled)await updateQualityBadge()
})
function read(file,sample){
 if(!file&&!sample)return
 if(file&&!/\.(csv|xlsx)$/i.test(file.name)){$('statusMsg').textContent='Choose a CSV or XLSX file.';return}
 return task('Reading '+(file?.name||'sample')+'…',async()=>{
  const candidate=new Worker(workerURL)
  try{
   const canceled=new Promise((_,reject)=>{$('stopJob').onclick=()=>reject(Error('Import canceled.'))})
   let next=await Promise.race([request({action:'open',file,sample},candidate),canceled])
   if(next.choices){
    if(!next.choices.some(c=>c.usable))throw Error('No worksheets with data rows.')
    $('job').hidden=true
    const ids=await chooseSheets(next.choices)
    if(!ids.length)return
    $('job').hidden=false
    next=await Promise.race([request({action:'selectSheets',ids},candidate),canceled])
   }
   if(hasChanges()&&!confirm('Replace this dataset and discard the current steps?'))return
   engine?.terminate()
   engine=candidate
   sheetSessions=[];sheetIndex=0;qualityRules={};qualityEnabled=false
   $('sheetBar').hidden=!next.sheetNames
   $('sheetSelect').replaceChildren(...(next.sheetNames||[]).map(name=>new Option(name)))
   headers=next.headers
   $('operation').selectedIndex=$('outputDate').selectedIndex=0
   current=null;selection=[0];configure();resetExplore()
   $('filename').textContent=file?.name||'Customers.xlsx'
   showImportNotes(next.notes)
   $('empty').hidden=true;$('loaded').hidden=false
   location.hash='workspace'
   await accept(next,[],'import')
  }finally{if(candidate!==engine)candidate.terminate()}
 },true)
}
$('sample').onclick=$('demo').onclick=()=>read(null,[names,demoRows])
$('browse').onclick=$('replace').onclick=()=>$('file').click()
$('file').onchange=e=>{read(e.target.files[0]);e.target.value=''}
$('drop').ondragover=e=>e.preventDefault()
$('drop').ondrop=e=>{e.preventDefault();read(e.dataTransfer.files[0])}
function showImportNotes(notes){
 const panel=$('importNotes')
 panel.open=false
 panel.hidden=!notes?.groups.length
 $('importGroups').replaceChildren()
 if(panel.hidden)return
 $('importSummary').textContent='Excel import notes · '+notes.unresolved+' unresolved'
 for(const {kind,count,examples} of notes.groups){
  const li=document.createElement('li')
  li.textContent=kind+' · '+count+' ('+examples.join(', ')+(count>examples.length?', …':'')+')'
  $('importGroups').append(li)
 }
 $('importLog').hidden=!notes.records
}
$('importLog').onclick=()=>download('importLog')
function download(action){
 return task('Preparing export…',async()=>{
  const suffix=action!=='excel'&&!$('sheetBar').hidden?'_'+$('sheetSelect').value:''
  const name=$('filename').textContent.split('.').slice(0,-1).join('.')+suffix+(action==='importLog'?'_ImportNotes.csv':'_Cleaned.'+(action==='csv'?'csv':'xlsx'))
  const data=await request({action})
  const a=document.createElement('a')
  a.href=URL.createObjectURL(data);a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  $('statusMsg').textContent='Exported · '+name
 })
}
$('exportBtn').onclick=()=>download('excel')
$('exportCSV').onclick=()=>download('csv')
window.onbeforeunload=e=>{if(hasChanges()){e.preventDefault();e.returnValue=''}}
