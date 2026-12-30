const toolsBar=$('add').parentElement
const autoDialog=$('autoDialog')
$('autoCancel').onclick=()=>autoDialog.close()
$('autoClean').onclick=()=>task('Checking the full preview…',async()=>{
 const {items,profiles}=await request({action:'suggest',rules:qualityRules})
 const report=$('profiles')
 report.replaceChildren()
 for(const {name,type,missing,markers,ambiguous,invalid,reviewNumbers} of profiles){
  const line=document.createElement('p')
  line.textContent=name+' · '+type+' · '+missing+' blank · '+markers+' possible markers'+(ambiguous?' · '+ambiguous+' ambiguous (use Convert to date)':'')+(invalid?' · '+invalid+' invalid':'')
  if(reviewNumbers)line.textContent+=' · Review separators or percent scale manually'
  report.append(line)
 }
 $('suggestions').replaceChildren()
 $('autoIntro').textContent=items.length?'Full preview · Counts before cleaning. Overlapping changes may affect fewer rows.':'No automatic suggestions for this preview.'
 const choices=items.map(item=>{
  const row=document.createElement('div')
  const label=document.createElement('label')
  const check=document.createElement('input')
  check.type='checkbox'
  check.checked=item.selected
  check.value=item.step.op
  const text=document.createElement('div')
  const detail=document.createElement('small')
  detail.textContent=item.count.toLocaleString()+' '+(item.count===1?item.unit.slice(0,-1):item.unit)+(item.names.length?' · '+item.names.join(', '):'')
  const reason={trim:'Outer whitespace detected',duplicates:'Whole rows match. Confirm repeats are not intentional',emptyRows:'No populated fields',emptyCols:'No populated values',custom:'Blank cells need a value supplied by you',normalize:'Possible missing codes. Confirm they are not valid labels',date:'Unambiguous parseable dates',datetime:'Recognized timestamps',number:'Numeric text matches a supported format',percent:'Percentage notation detected'}
  detail.textContent+=' · '+(reason[item.step.op]||'Review before applying')
  text.append(item.label,detail)
  label.append(check,text)
  row.append(label)
  let value
  if(item.step.op==='custom'){
   value=document.createElement('input')
   value.placeholder=item.step.valueType==='text'?'Fill value · text':'Fill value · auto detect'
   value.setAttribute('aria-label','Fill '+item.names[0])
   value.required=true
   value.pattern='.*\\S.*'
   value.hidden=value.disabled=true
   row.append(value)
  }
  check.onchange=()=>{
   if(value)value.hidden=value.disabled=!check.checked
   recount()
  }
  $('suggestions').append(row)
  return {check,value,step:item.step}
 })
 function recount(){
  const n=choices.filter(x=>x.check.checked).length
  $('autoApply').textContent='Apply selected ('+n+')'
  $('autoApply').disabled=!n
  $('autoApply').hidden=!items.length
  $('autoCancel').textContent=items.length?'Cancel':'Close'
 }
 recount()
 $('autoForm').onsubmit=e=>{
  e.preventDefault()
  const list=choices.filter(x=>x.check.checked).map(x=>({...x.step,arg:x.value?.value||''}))
  if(!list.length)return
  const risky=list.filter(s=>s.op!=='trim')
  if(risky.length&&!confirm('Apply these optional changes?\n'+risky.map(s=>titles[s.op]+' · '+(s.ids.map(id=>current.cols.find(c=>c.id===id).name).join(', ')||'All rows')+(s.marker?' · '+s.marker:'')).join('\n')+'\nReview the preview before exporting.'))return
  autoDialog.close()
  task('Applying selected steps…',async()=>{
   const next=await request({action:'batch',list})
   if(!next.applied.length){await request({action:'discard'});$('statusMsg').textContent='No matching changes.';return}
   await request({action:'commit'})
   resetExplore()
   await accept(next,steps.concat(next.applied),'edit',true)
   $('statusMsg').textContent=next.applied.length+' steps applied · Undo to revert the batch'
  })
 }
 autoDialog.showModal()
})
const footer=$('count').parentElement
toolsBar.insertAdjacentHTML('beforeend','<button id="toggleSteps" aria-controls="panel" aria-expanded="true">Steps (0)</button>')
function showSteps(open){
 $('panel').hidden=!open
 $('toggleSteps').setAttribute('aria-expanded',open)
}
$('toggleSteps').onclick=()=>showSteps($('panel').hidden)
$('closeSteps').onclick=()=>showSteps(false)
$('add').addEventListener('click',()=>showSteps(true))
for(const [name,items] of Object.entries(groups)){
 const group=document.createElement('optgroup')
 group.label=name
 for(const [key,title] of Object.entries(items))group.append(new Option(title,key))
 $('operation').append(group)
}
let selection=[]
function syncColumns(){
 const cols=current.cols
 selection=selection.filter(id=>cols.some(col=>col.id===id))
 $('column').selectedIndex=selection.length?cols.findIndex(col=>col.id===selection[0]):cols.length
 const multiple=selection.length>1
 const duplicates=['duplicates','emptyRows'].includes($('operation').value)
 $('column').hidden=multiple||duplicates
 $('pickColumns').textContent=duplicates?'All columns':multiple?selection.length+' columns ▾':'Select multiple'
 $('pickColumns').disabled=duplicates
 $('pickColumns').title=duplicates?'Checks all columns':cols.filter(col=>selection.includes(col.id)).map(col=>col.name).join(', ')
 $('clearSelection').hidden=!multiple||duplicates
 const invalidRename=multiple&&$('operation').value==='rename'
 $('add').disabled=invalidRename||(!duplicates&&!selection.length)
 if(invalidRename)$('statusMsg').textContent='Select one column to rename.'

}
$('clearSelection').onclick=()=>{
 selection=[]
 $('statusMsg').textContent=''
 syncColumns()
 $('column').focus()
}
$('column').onchange=()=>{selection=[current.cols[$('column').selectedIndex].id];syncColumns()}
const checkedIds=()=>Array.from($('columnList').querySelectorAll('input:checked'),el=>Number(el.value))
function countPicked(){
 const n=checkedIds().length
 $('pickedCount').textContent=n+' selected'
 $('useColumns').disabled=false
}
$('pickColumns').onclick=()=>{
 $('columnList').replaceChildren(...current.cols.map(({id,name})=>{
  const label=document.createElement('label')
  const box=document.createElement('input')
  box.type='checkbox';box.value=id
  box.checked=selection.length>1&&selection.includes(id)
  label.append(box,name)
  return label
 }))
 countPicked()
 $('columnDialog').showModal()
}
$('columnList').onchange=countPicked
for(const key of ['allColumns','clearColumns'])$(key).onclick=()=>{
 for(const box of $('columnList').querySelectorAll('input'))box.checked=key==='allColumns'
 countPicked()
}
$('cancelColumns').onclick=()=>$('columnDialog').close()
$('useColumns').onclick=()=>{
 selection=checkedIds()
 $('statusMsg').textContent=''
 syncColumns()
 $('columnDialog').close()
}
function configure(){
 const op=$('operation').value
 $('column').disabled=op==='duplicates'
 $('duplicateTools').hidden=!['duplicates','keyDuplicates'].includes(op)
 $('keep').value='first'
 $('normalized').checked=false
 if(review?.op){review=null;refresh()}
 $('find').hidden=op!=='replace'
 $('arg').hidden=!['custom','replace','rename'].includes(op)
 $('arg').placeholder=({custom:'Fill value',replace:'Replace with',rename:'New column name'})[op]||''
 $('arg').setAttribute('aria-label',$('arg').placeholder||'Value')
 document.querySelectorAll('.dateField').forEach(el=>el.hidden=!['date','datetime'].includes(op))

 $('numberTools').hidden=!numericOps.includes(op)
 $('scale').hidden=op!=='percent'
 $('places').hidden=op==='integer'
 $('places').value=''
 $('region').value='dot'
 $('scale').value='points'
 $('valueType').hidden=op!=='custom'
 $('valueType').value='auto'
 $('marker').hidden=!['normalize','mean','median','mode','custom','remove','forward','backward'].includes(op)
 $('marker').value=op==='normalize'?markerList:''
 $('arg').value=$('find').value=''
 $('statusMsg').textContent=({normalize:'Review the markers before clearing. Separate with commas.',number:'Check decimal separator. Invalid values and leading zeros stay unchanged.',keyDuplicates:'Choose key columns. Incomplete keys stay separate.',replace:'Case-sensitive text only. Leave replacement blank to erase matches.',remove:'Drops a row if any selected column is blank.',duplicates:'All columns. Review matches before removal.',emptyRows:'Only rows blank across the entire table.',emptyCols:'Only fully blank selected columns. Select all to check the entire table.',forward:'Copy the previous value down each column.',backward:'Copy the next value up each column.',custom:'Auto detects numbers and YYYY-MM-DD dates. Use Text for IDs.'})[op]||''
}
$('operation').onchange=()=>{configure();syncColumns()}
const topics=[...document.querySelectorAll('#docs article h3')]
topics.forEach((heading,i)=>{
 const btn=document.createElement('button')
 btn.textContent=heading.textContent.replace(/^\d\. /,'')
 btn.onclick=()=>heading.scrollIntoView({block:'center'})
 $('topics').append(btn)
})
$('searchDocs').oninput=()=>{
 const q=$('searchDocs').value.trim().toLowerCase()
 topics.forEach((h,i)=>{
 const hide=!(h.textContent+' '+h.nextElementSibling.textContent).toLowerCase().includes(q)
 h.hidden=h.nextElementSibling.hidden=$('topics').children[i].hidden=hide
 })
 document.querySelector('#docs h2').textContent=topics.every(h=>h.hidden)?'No matching guides':'Getting started'
}
// Decorative dotted curves are confined to the landing page.
const wave=document.createElementNS('http://www.w3.org/2000/svg','svg')
wave.setAttribute('viewBox','0 0 1400 440')
wave.setAttribute('preserveAspectRatio','none')
wave.setAttribute('aria-hidden','true')
for(let i=0;i<18;i++){
 const path=document.createElementNS(wave.namespaceURI,'path')
 path.setAttribute('d','M -5 '+(30+i*19)+' C 240 '+(390-i*13)+' 350 310 700 230 S 1190 '+(500-i*19)+' 1410 '+(76+i*17))
 wave.append(path)
}
$('features').before(wave)

for(let n=0;n<=12;n++)$('places').add(new Option('Round to '+n,n))
function qualityOptions(){
 const op=$('operation').value
 if(numericOps.includes(op))return {region:$('region').value,scale:$('scale').value,places:op==='integer'||!$('places').value?null:+$('places').value}
 if(['duplicates','keyDuplicates'].includes(op))return {keep:$('keep').value,normalized:$('normalized').checked}
 return {}
}
$('reviewKeys').onclick=()=>{
 const op=$('operation').value
 if(op==='keyDuplicates'&&!selection.length){$('statusMsg').textContent='Select key columns first.';return}
 review={op,ids:selection.slice(),...qualityOptions()}
 view=false
 refresh()
}
function resetKeyReview(){
 if(review?.op){review=null;refresh()}
}
$('column').addEventListener('change',resetKeyReview)
$('normalized').addEventListener('change',resetKeyReview)
for(const id of ['clearSelection','useColumns'])$(id).addEventListener('click',resetKeyReview)
