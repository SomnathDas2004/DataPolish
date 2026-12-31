// Worker-only. Stable column IDs and source row indices survive cleaning and replay.
const qualityCache=new WeakMap(),baselineCache=new WeakMap()
const ratio=(n,total)=>total?100*n/total:null
const rounded=x=>x==null?null:Math.round(x*100)/100
const metrics=['Completeness','Uniqueness','Consistency','Validity']
function inferred(name,p){
 if(/e[-_ ]?mail/i.test(name))return 'Email'
 if(/phone|mobile|telephone/i.test(name))return 'Phone'
 if(identifier(name))return 'Identifier'
 if(/date|তারিখ/i.test(name)||/Date/.test(p.type))return 'Date'
 if(/amount|price|salary|revenue|cost|sales|quantity/i.test(name)||['Decimal','Integer','Currency','Percentage'].includes(p.type))return 'Number'
 return 'Text'
}
function inspectValue(value,rule){
 const s=display(value).trim()
 if(rule==='Email')return /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(s)
 if(rule==='Phone')return /^\+?[\d ().-]+$/.test(s)&&/^\d{7,15}$/.test(s.replace(/\D/g,''))
 if(rule==='Date'){
  try{dateValue(value,'auto');return true}catch{return false}
 }
 if(rule==='Number'){
  for(const region of ['dot','comma']){
   try{return readNumber(value,{op:'number',region})}catch{}
  }
  return false
 }
 return null
}
function scanQuality(state,positions,rules={},baseline=[]){
 const {rows,cols}=state,n=rows.length
 const {profiles}=profile(state)
 const refs=state.refs||rows.map(row=>positions.get(sources.get(row)||row))
 const groups=new Map(),ids=new Set(),badFormat=new Set()
 const seen=new Set()
 let duplicates=0,blanks=0,checked=0,failed=0
 function mark(i,r,kind,severity,why,fix,value){
  const id=cols[i]?.id??-1,key=id+'|'+kind
  if(!groups.has(key))groups.set(key,{key,id,column:cols[i]?.name||'All columns',kind,severity,why,fix,examples:[],indices:[],refs:[]})
  const g=groups.get(key)
  g.indices.push(r);g.refs.push(refs[r])
  if(g.examples.length<3)g.examples.push(display(value).slice(0,100)||'(blank)')
  if(severity!=='Info')ids.add(key+'|'+refs[r])
 }
 rows.forEach((row,r)=>{
  if(row.every(blank))mark(-1,r,'Empty row','Warning','Every field is blank','Review before removing',null)
  const key=exactKey(row)
  if(seen.has(key)){
   duplicates++
   mark(-1,r,'Exact repeat',rules.allowRepeats?'Info':'Warning','All fields match an earlier record',rules.allowRepeats?'Allowed by worksheet rule':'Check whether the event legitimately recurs',row.slice(0,3).map(display).join(' · '))
  }
  seen.add(key)
 })
 const columns=cols.map(({name,id},i)=>{
  const p=profiles[i]
  // Restrict the unique-code heuristic to consistently zero-padded strings.
  const padded=n>=2&&rows.every(row=>typeof row[i]==='string'&&/^0\d+$/.test(row[i]))&&new Set(rows.map(row=>row[i])).size===n
  const rule=rules[id]||baseline[id]?.rule||(padded?'Identifier':inferred(name,p))
  const count=new Map(),variants=new Map(),styles=new Map(),nums=[],units=new Set()
  const checkable=['Email','Phone','Number','Date'].includes(rule)
  let invalid=0,assessed=0,formats=0,nonblank=0
  const issue=(r,k,level,why,fix)=>mark(i,r,k,level,why,fix,rows[r][i])
  const style=(key,r)=>{
   if(!styles.has(key))styles.set(key,[])
   styles.get(key).push(r)
  }
  rows.forEach((row,r)=>{
   const v=row[i],s=display(v),t=s.trim()
   if(blank(v)){
    blanks++
    issue(r,p.missing===n?'Empty column':'Blank','Warning','No non-space value','Check whether required before filling')
    return
   }
   nonblank++
   count.set(s,(count.get(s)||0)+1)
   if(t!==s||/[\u200b\ufeff\u2060]|\s{2,}/.test(s)){
    badFormat.add(i+'|'+r);formats++
    issue(r,'Whitespace','Warning','Outer spaces, repeated whitespace or invisible characters','Trim edges. Check internal spacing manually')
   }
   if(defaultMarkers.has(t.toLowerCase())){
    issue(r,'Possible missing marker','Warning','Matches a configured marker, possibly a real code','Confirm meaning before normalizing')
    return
   }
   const unresolved=/^\[Review [A-Z]+\d+: /.test(t)
   const result=unresolved?false:inspectValue(v,rule)
   if(checkable||unresolved){checked++;assessed++}
   if(result===false){
    failed++;invalid++
    issue(r,unresolved?'Unresolved import':'Invalid '+rule,unresolved||rules[id]?'Critical':'Warning',
     unresolved?'Excel value could not be recovered':(rules[id]?'Selected':'Inferred')+' '+rule+' format failed','Check source or override the validation rule')
    return
   }
   if(rule==='Date'){
    if(isAmbiguous(t))issue(r,'Ambiguous date','Warning','Two possible calendar interpretations','Confirm day or month first')
    style(v instanceof Date?'Typed date':t.replace(/\d+/g,'#').replace(/[A-Za-z]+/g,'A'),r)
   }else if(rule==='Number'){
    nums.push({v:+result,r})
    units.add((result.symbol||'')+(result.percent?'%':''))
    style(typeof v==='string'?'Numeric text':'Typed number',r)
    if(p.reviewNumbers)issue(r,'Check number convention','Warning','Mixed or ambiguous separators or percentage scales','Choose a locale and percentage scale')
   }else if(rule==='Text'){
    style(typeof v==='number'||/^[-+]?\d+(\.\d+)?$/.test(t)?'Numeric':v instanceof Date?'Date':typeof v,r)
    const key=t.toLowerCase().replace(/[\s_-]+/g,' ')
    if(!variants.has(key))variants.set(key,t)
    const first=variants.get(key)
    if(first!==t){
     const kind=first.toLowerCase()===t.toLowerCase()?'Capitalization':'Category variant'
     issue(r,kind,'Warning','Differs from first spelling “'+first.slice(0,60)+'”','Review labels before changing case or spelling')
     badFormat.add(i+'|'+r);formats++
    }
   }
  })
  if(styles.size>1){
   const sorted=[...styles].sort((a,b)=>b[1].length-a[1].length)
   for(const [,list] of sorted.slice(1))for(const r of list){
    issue(r,'Mixed formats','Warning','Differs from most frequent format (ties use first)','Review data type and format')
    badFormat.add(i+'|'+r);formats++
   }
  }
  const summary={}
  if(nums.length&&units.size===1&&!p.reviewNumbers&&rule==='Number'){
   nums.sort((a,b)=>a.v-b.v)
   const k=nums.length,m=k>>1
   Object.assign(summary,{Minimum:nums[0].v,Maximum:nums[k-1].v,Mean:nums.reduce((a,b)=>a+b.v/k,0),Median:k%2?nums[m].v:(nums[m-1].v+nums[m].v)/2,Unit:[...units][0]||'number'})
   if(k>=8){
    const q1=nums[Math.floor((k-1)*.25)].v,q3=nums[Math.floor((k-1)*.75)].v,d=1.5*(q3-q1)
    for(const {v,r} of nums)if(v<q1-d||v>q3+d)issue(r,'Statistical outlier','Warning','Outside 1.5 IQR fences, at least eight values','Verify unusual values without replacing automatically')
   }
  }
  if(units.size>1)for(const {r} of nums)issue(r,'Mixed units','Warning','Column contains different currencies or scales','Separate units before aggregating')
  if(rule==='Identifier')rows.forEach((row,r)=>{if(!blank(row[i]))mark(i,r,'Identifier','Info',padded?'Distinct padded strings':'Column name or selected rule indicates a code','Keep text and leading zeros',row[i])})
  const recommendations=[...new Set([...groups.values()].filter(g=>g.id===id).map(g=>g.fix))]
  return {id,name,type:p.type,rule,total:n,valid:checkable?assessed-invalid:null,invalid,blank:p.missing,markers:p.markers,distinct:count.size,repeats:nonblank-count.size,
   unique:rounded(ratio(count.size,nonblank)),complete:rounded(ratio(nonblank,n)),formats,summary,top:[...count].sort((a,b)=>b[1]-a[1]).slice(0,3),recommendations}
 })
 const cells=n*cols.length
 const dimensions=[ratio(cells-blanks,cells),n>1&&!rules.allowRepeats?ratio(n-duplicates,n):null,ratio(cells-blanks-badFormat.size,cells-blanks),ratio(checked-failed,checked)]
 const available=dimensions.filter(x=>x!=null)
 const score=available.length?rounded(available.reduce((a,b)=>a+b,0)/available.length):null
 return {columns,groups:[...groups.values()],ids,refs,dimensions:dimensions.map(rounded),score,n,checked,failed,blanks,duplicates}
}

function qualityFor(rules={}){
 const key=JSON.stringify(rules)
 const cached=qualityCache.get(current)
 if(cached?.key===key)return cached
 let base=baselineCache.get(raw)
 if(base?.key!==key){
  const positions=new Map(raw.map((row,i)=>[row,i+1]))
  base={key,positions,before:scanQuality({cols:headers.map((name,id)=>({name,id})),rows:raw},positions,rules)}
  baselineCache.set(raw,base)
 }
 const {positions,before}=base
 const after=clean===raw&&current.cols.length===headers.length&&!current.details.length?before:scanQuality(current,positions,rules,before.columns)
 const indexByRef=new Map(after.refs.map((ref,i)=>[ref,i]))
 const failures=new Map()
 for(const {source,id,v,op} of current.skipped||[]){
  const ref=positions.get(source),r=indexByRef.get(ref),i=current.cols.findIndex(c=>c.id===id)
  if(i>=0&&r!=null&&clean[r][i]===v)failures.set(id+'|'+ref,{ref,id,r,op,v})
 }

 const removedRows=raw.length-clean.length,removedColumns=headers.length-current.cols.length
 const indices=new Map(current.cols.map(({id},i)=>[id,i]))
 const lostColumns=before.columns.filter(c=>!indices.has(c.id)&&c.blank<raw.length)
 const protectedRows=new Set(),removedKeys=new Set(),cleared=new Set()
 if(removedRows){
  // Compare complete source rows, never just a business key or remaining columns.
  const surviving=new Set()
  if(!rules.allowRepeats&&before.duplicates)
   for(const ref of after.refs)surviving.add(exactKey(raw[ref-1]))
  raw.forEach((row,i)=>{
   if(indexByRef.has(i+1)||row.every(blank))return
   const k=exactKey(row)
   if(surviving.has(k))removedKeys.add(k)
   else protectedRows.add(i+1)
  })
 }
 let resolved=0,discarded=0,added=0,changedRows=0,changedCells=0,reclassified=0
 clean.forEach((row,r)=>{
  const ref=after.refs[r],original=raw[ref-1]
  if(row===original)return
  let changed=false
  current.cols.forEach(({id},i)=>{
   const v=row[i],old=original[id]
   if(v===old)return
   changedCells++;changed=true
   if(!blank(old)&&(blank(v)||marked(v,defaultMarkers)&&!marked(old,defaultMarkers)))cleared.add(id+'|'+ref)
  })
  if(changed)changedRows++
 })
 for(const id of before.ids)if(!after.ids.has(id)){
  const [col,kind,ref]=id.split('|'),r=indexByRef.get(+ref),i=indices.get(+col)
  if(r==null||(+col>=0&&i==null)||cleared.has(col+'|'+ref)||
    (kind==='Exact repeat'&&removedKeys.has(exactKey(raw[ref-1]))))discarded++
  else if(+col>=0&&clean[r][i]===raw[ref-1][col])reclassified++
  else resolved++
 }
 for(const id of after.ids)if(!before.ids.has(id))added++

 // Only pay for another scan when a destructive edit could mask problems.
 let assessed=after
 if(after.score!=null&&(protectedRows.size||lostColumns.length||cleared.size)){
  let restored=before
  if(changedCells||removedRows!==protectedRows.size||removedColumns!==lostColumns.length){
   const cols=before.columns.filter(c=>indices.has(c.id)||c.blank<raw.length)
   const rows=[],refs=[]
   raw.forEach((source,k)=>{
    const ref=k+1,r=indexByRef.get(ref)
    if(r==null&&!protectedRows.has(ref))return
    refs.push(ref)
    rows.push(cols.map(({id})=>r==null||!indices.has(id)||cleared.has(id+'|'+ref)?source[id]:clean[r][indices.get(id)]))
   })
   restored=scanQuality({rows,cols,refs},positions,rules,before.columns)
  }
  if(restored.score!=null&&restored.score<after.score)assessed=restored
 }
 const score=assessed.score
 const summary={unresolved:failures.size,original:before.score,cleaned:score,delta:score==null||before.score==null?null:rounded(score-before.score),
  detected:before.ids.size,resolved,discarded,reclassified,added,remaining:after.ids.size,changedRows,changedCells,removedRows,removedColumns,
  clearedCells:cleared.size,protectedRows:protectedRows.size,protectedColumns:lostColumns.length,previewScore:after.score,
  rowRetention:rounded(ratio(clean.length,raw.length)),columnRetention:rounded(ratio(current.cols.length,headers.length))}
 const compact=({groups,columns,dimensions,n,checked,failed,score})=>({groups:groups.map(({indices,refs,...g})=>({...g,count:indices.length})),columns,dimensions,n,checked,failed,score})
 const result={key,before,after,failures,public:{summary,before:compact(before),after:{...compact(after),score,dimensions:assessed.dimensions}}}
 qualityCache.set(current,result)
 return result
}
function reportRows(q,list,name){
 const rows=[['Worksheet',name],['Exact repeats allowed',JSON.parse(q.key).allowRepeats?'Yes':'No'],['Metric','Value'],...Object.entries(q.public.summary)]
 for(const [stage,data] of [['Original',q.before],['Preview',q.after]]){
  if(stage==='Preview'&&q.public.summary.cleaned!==data.score){
   rows.push(['Current score with restored losses',q.public.summary.cleaned],['Dimension','Score','Weight %'])
   const dims=q.public.after.dimensions
   dims.forEach((v,i)=>rows.push([metrics[i],v??'N/A',v==null?0:100/dims.filter(x=>x!=null).length]))
  }
  rows.push([stage,'Rows',data.n,'Assessed validity cells',data.checked,'Failures',data.failed],['Dimension','Score','Weight %'])
  data.dimensions.forEach((v,i)=>rows.push([metrics[i],v??'N/A',v==null?0:100/data.dimensions.filter(x=>x!=null).length]))
  rows.push(['Column','Type','Rule','Total','Valid','Invalid','Blank','Possible markers','Distinct','Repeated','Unique %','Complete %','Format flags','Statistics','Frequent values','Recommendations'])
  for(const c of data.columns)rows.push([c.name,c.type,c.rule,c.total,c.valid??'N/A',c.invalid,c.blank,c.markers,c.distinct,c.repeats,c.unique??'N/A',c.complete??'N/A',c.formats,JSON.stringify(c.summary),JSON.stringify(c.top),c.recommendations.join(' / ')])
  rows.push([stage+' exceptions','Column','Severity','Count','Basis','Action','Examples','Source data rows (1-based, excluding header)'])
  for(const g of data.groups){
   for(let i=0;i<g.refs.length;i+=1000)rows.push([g.kind,g.column,g.severity,g.refs.length,g.why,g.fix,JSON.stringify(g.examples),g.refs.slice(i,i+1000).join(', ')])
  }
 }
 rows.push(['Unresolved conversions','Column','Source data row','Retained value'])
 for(const {ref,id,v,op} of q.failures.values())rows.push([titles[op],headers[id],ref,display(v)])
 rows.push(['Operation','Columns','Changes','Skipped or unresolved','Settings'])
 current.details.forEach((d,i)=>rows.push([titles[list[i]?.op]||list[i]?.op||i+1,d.target,d.count,d.warning||'',JSON.stringify(list[i])]))
 rows.push(['Method','Available dimensions have equal weight. Empty rows, empty columns and redundant exact records may improve quality. For other losses, use the lower of the preview and a comparison restoring lost source values while keeping surviving edits. No factual reference check.'])
 return rows
}
async function qualityFile(opts,list){
 const data=reportRows(qualityFor(opts.rules),list,opts.name)
 if(opts.format==='csv')return new Blob(['\uFEFF',Papa.unparse(data.map(row=>row.map(csvValue)))],{type:'text/csv;charset=utf-8'})
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('Quality',{views:[{state:'frozen',ySplit:1}]})
 data.forEach(row=>sheet.addRow(row))
 sheet.columns.forEach(c=>c.width=24)
 return new Blob([await book.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
}
