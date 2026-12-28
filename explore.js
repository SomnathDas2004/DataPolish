let review=null
const columns=()=>view?headers.map((name,id)=>({id,name})):current.cols
function refresh(){page=0;comparing=false;render()}
function resetExplore(){
 review=null
 $('drawer').close()
}
$('clearView').onclick=()=>{resetExplore();refresh()}
function select(label,entries,value){
 const el=document.createElement('select')
 el.setAttribute('aria-label',label)
 for(const [key,text] of entries)el.add(new Option(text,key))
 if(value!=null)el.value=value
 if(el.selectedIndex<0)el.selectedIndex=0
 return el
}
$('insights').onclick=()=>task('Analyzing data…',async()=>{await showReport();$('drawer').showModal()})
$('dismiss').onclick=()=>$('drawer').close()
async function showReport(){
 const box=$('report')
 box.innerHTML='<small>Full datasets · all rows</small><table><thead><tr><th>Metric</th><th>Original</th><th>Preview</th></tr></thead><tbody></tbody></table><p>Duplicate counts exclude the first occurrence. Review shows every matching copy.</p>'
 const [original,preview]=await request({action:'summary'})
 ;['Rows','Columns','Blank cells','Extra duplicates'].forEach((label,i)=>{
  const row=box.querySelector('tbody').insertRow()
  for(const value of [label,original[i],preview[i]])row.insertCell().textContent=value
 })
 for(const [op,label] of [['missing','Review blanks'],['duplicates','Review duplicates']]){
  const button=document.createElement('button')
  button.textContent=label
  button.onclick=()=>{resetExplore();review=op;refresh()}
  box.append(button)
 }
 const title=document.createElement('h4')
 title.textContent=(view?'Original':'Preview')+' · Column details'
 const field=select('Column details',columns().map(({name},i)=>[i,name]))
 const stats=document.createElement('dl')
 box.append(title,field,stats)
 async function details(){
  const data=await request({action:'stats',view,index:+field.value})
  stats.replaceChildren()
  for(const [key,value] of Object.entries(data)){
   const dt=document.createElement('dt'),dd=document.createElement('dd')
   dt.textContent=key;dd.textContent=value.toLocaleString('en',{maximumSignificantDigits:12})
   stats.append(dt,dd)
  }
 }
 field.onchange=()=>task('Reading column…',details)
 await details()
}
