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
async function showReport(selectedId){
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
 qualityEnabled=true
 const q=await request({action:'quality',rules:qualityRules})
 $('insights').textContent='Insights · '+(q.summary.cleaned??'—')
 const dataSet=showQuality(box,q)
 const title=document.createElement('h4')
 title.textContent=(view?'Original':'Preview')+' · Column details'
 const field=select('Column details',columns().map(({name},i)=>[i,name]))
 const stats=document.createElement('dl')
 const health=element('div',null,'qualityReport')
 box.append(title,field,health,stats)
 if(selectedId!=null)field.selectedIndex=Math.max(0,columns().findIndex(c=>c.id===selectedId))
 async function details(){
  const c=dataSet.columns[+field.value]
  columnHealth(health,c)
  const data={Nonblank:c.total-c.blank,Blank:c.blank,'Distinct nonblank':c.distinct,...c.summary}
  delete data.Unit
  if(c.summary.Unit&&c.summary.Unit!=='number')health.append(element('small','Statistics in '+(c.summary.Unit==='%'?'fractional units':c.summary.Unit)))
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


let qualityRules={}
const qualityLabels={unresolved:"Unresolved conversion cells",detected:'Original issue flags',resolved:'Resolved on retained data',discarded:'Flags removed by deletion or clearing',reclassified:'Flags changed on unedited cells',clearedCells:'Values cleared or masked',rowRetention:'Rows retained (%)',columnRetention:'Columns retained (%)',added:'New flags',remaining:'Remaining flags',changedRows:'Rows edited',changedCells:'Cells edited',removedRows:'Rows removed',removedColumns:'Columns removed'}
const scoreText=n=>n==null?'N/A':n+'%'
function element(tag,text,cls){
 const el=document.createElement(tag)
 if(text!=null)el.textContent=text
 if(cls)el.className=cls
 return el
}
function disclosure(label){
 const d=element('details')
 d.append(element('summary',label))
 return d
}
function qualityBar(label,value){
 const line=element('div',null,'qbar')
 const p=element('progress')
 p.max=100;p.value=value??0;p.setAttribute('aria-label',label)
 line.append(element('span',label),p,element('strong',scoreText(value)))
 return line
}
function showQuality(box,q){
 const {summary:s,before,after}=q
 const area=element('section',null,'qualityReport')
 const header=element('div',null,'qualityScore')
 header.append(element('small','QUALITY · '+after.n.toLocaleString()+' records'),element('strong',s.cleaned==null?'N/A':s.cleaned+' / 100'),element('span',s.delta==null?'No comparison':(s.delta>0?'+':'')+s.delta+' percentage points'))
 area.append(header,qualityBar('Original',s.original),qualityBar('Cleaned',s.cleaned))
 if(s.cleaned!==s.previewScore)area.append(element('p','Preview alone scores '+scoreText(s.previewScore)+'. Current score and dimensions include restored losses for comparison. Your export is unchanged.'))
 const method=disclosure('Dimensions & scoring method')
 const weight=100/after.dimensions.filter(x=>x!=null).length
 ;['Completeness','Uniqueness','Consistency','Validity'].forEach((name,i)=>{
  const v=after.dimensions[i]
  method.append(qualityBar(name,v),element('small','Original '+scoreText(before.dimensions[i])+' · Current weight '+(v==null?'0':weight.toFixed(2))+'%'))
 })
 method.append(element('p','Each available check has equal weight. Completeness counts nonblank cells. Possible missing markers are flagged separately. Uniqueness counts distinct whole rows, with at least two records. Repeated individual values are allowed. Consistency counts nonblank cells without whitespace, spelling or mixed-format flags. Validity counts passing format checks among assessed cells, excluding blanks and possible markers. Unresolved imports fail validation.'))
 method.append(element('p','Available dimensions have equal weight. Empty rows, empty columns and redundant exact records may improve quality. For other losses, use the lower of the preview and a comparison restoring lost source values while keeping surviving edits. Scores measure structure, not factual accuracy. Rules are inferred from the original data or selected below. Format and spelling checks are heuristics. Missing dimensions are excluded. Small samples can be misleading.'))
 const allowed=element('label'),toggle=element('input')
 toggle.type='checkbox'
 toggle.checked=!!qualityRules.allowRepeats
 toggle.onchange=()=>task('Rechecking worksheet…',async()=>{
  qualityRules.allowRepeats=toggle.checked
  await showReport()
  $('report .qualityReport details').open=true
 })
 allowed.append(toggle,' Allow identical records on this worksheet and exclude uniqueness')
 method.append(allowed)
 area.append(method)
 const compare=disclosure('Changes · '+s.remaining+' remaining issue flag'+(s.remaining===1?'':'s'))
 for(const [key,label] of Object.entries(qualityLabels))compare.append(element('div',label+' · '+(s[key]??'N/A')))
 compare.append(element('p','One row can have several flags. Edited cells exclude deleted rows and columns. Source row numbers start at 1 after the header.'))
 const skipped=current.details.filter((d,i)=>['date','datetime','number','integer','percent'].includes(steps[i].op)&&d.warning)
 compare.append(element('strong','Conversion warnings · '+skipped.length+' steps'))
 for(const d of skipped)compare.append(element('p',d.target+' · '+d.warning))
 area.append(compare)
 const data=view?before:after
 area.append(element('h4',(view?'Original':'Preview')+' issues · '+data.failed+' of '+data.checked+' validation checks failed'))
 const issues=element('div',null,'issueList')
 for(const severity of ['Critical','Warning','Info']){
  for(const g of data.groups.filter(g=>g.severity===severity)){
   const entry=disclosure(g.kind+' · '+g.column+' ('+g.count+')')
   entry.querySelector('summary').prepend(element('span',severity+' ','severity '+severity))
   entry.append(element('p',g.why+'. '+g.fix+'.'),element('small','Examples · '+JSON.stringify(g.examples)))
   const btn=element('button','Inspect '+g.count+' rows')
   btn.onclick=()=>{resetExplore();review={quality:g.key,rules:qualityRules};refresh()}
   entry.append(btn);issues.append(entry)
  }
 }
 if(!data.groups.length)issues.append(element('small','No flags under current checks.'))
 area.append(issues)
 const auto=element('button','Review Auto Clean suggestions')
 auto.onclick=()=>{$('drawer').close();$('autoClean').click()}
 area.append(auto)
 for(const format of ['csv','xlsx']){
  const btn=element('button','Report '+format.toUpperCase())
  btn.onclick=()=>task('Preparing quality report…',async()=>{
   const name=$('sheetSelect').value||$('filename').textContent
   const file=await request({action:'qualityFile',format,list:steps,rules:qualityRules,name})
   const a=element('a')
   a.href=URL.createObjectURL(file);a.download=name+'_Quality.'+format;a.click()
   setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  })
  area.append(btn)
 }
 area.append(element('small','Active worksheet only. Reports include sample values. Keep private.'))
 box.prepend(area)
 return data
}
function columnHealth(container,c){
 container.replaceChildren()
 const rule=select('Validation rule',['Auto','Text','Identifier','Email','Phone','Date','Number'].map(x=>[x,x]),qualityRules[c.id]||'Auto')
 rule.onchange=()=>task('Rechecking worksheet…',async()=>{
  if(rule.value==='Auto')delete qualityRules[c.id]
  else qualityRules[c.id]=rule.value
  if(review?.quality){review=null;page=0;await renderGrid()}
  await showReport(c.id)
 })
 container.append(element('p',c.type+' · Validation rule: '+c.rule),rule,qualityBar('Complete',c.complete),qualityBar('Unique',c.unique))
 container.append(element('p',c.total+' total · '+(c.valid??'N/A')+' valid · '+c.invalid+' failed · '+c.blank+' blank · '+c.markers+' possible markers · '+c.repeats+' repeats · '+c.formats+' format flags'))
 const more=disclosure('Frequent values & recommendations')
 for(const [v,n] of c.top)more.append(element('div',v+' × '+n))
 for(const tip of c.recommendations)more.append(element('p',tip))
 container.append(more)
}
