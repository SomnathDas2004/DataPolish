// Runs in a dedicated worker. Only page-sized results cross the UI boundary.
let importRecords=[],raw,headers,current,clean,pending
const progress=message=>postMessage({message})
const keyFor=exactKey
const cache=new WeakMap()
function duplicatesOf(rows){
 if(!cache.has(rows)){
  const seen=new Set(),repeated=new Set()
  let count=0
  for(const row of rows){
   const k=keyFor(row)
   if(seen.has(k)){repeated.add(k);count++}
   else seen.add(k)
  }
  cache.set(rows,{count,repeated})
 }
 return cache.get(rows)
}
function asNumber(v){
 if(v instanceof Number)return +v
 if(blank(v)||v instanceof Date||typeof v==='boolean')return NaN
 const s=String(v).trim()
 return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)&&Number.isFinite(+s)?+s:NaN
}

function overview(rows,width){
 let missing=0
 for(const row of rows)for(const v of row)if(blank(v))missing++
 return [rows.length,width,missing,duplicatesOf(rows).count]
}

function stats(rows,index){
  const values=rows.map(r=>r[index]).filter(v=>!blank(v))
  const unique=new Set(values.map(v=>typeof v+':'+display(v)))
  const data={'Nonblank':values.length,'Blank':rows.length-values.length,'Distinct nonblank':unique.size}
  const candidates=values.filter(v=>marked(v,defaultMarkers)).length
  if(candidates)data['Possible markers']=candidates
  const nums=values.map(asNumber)
  if(nums.length&&nums.every(Number.isFinite)){
   nums.sort((a,b)=>a-b)
   const n=nums.length,k=Math.floor(n/2)
   Object.assign(data,{Minimum:nums[0],Maximum:nums[n-1],Mean:nums.reduce((sum,x)=>sum+x/n,0),Median:n%2?nums[k]:nums[k-1]/2+nums[k]/2})
  }
 return data
}
function differences(page){
 const changes=[],start=page*50
 let total=0
 function record(...fields){
  if(total>=start&&total<start+50)changes.push(fields)
  total++
 }
 const positions=new Map(current.cols.map((col,j)=>[col.id,j]))
 headers.forEach((name,id)=>{
  const index=positions.get(id)
  if(index===undefined)record('—','Column removed',name,'Removed')
  else if(current.cols[index].name!==name)record('—','Column renamed',name,current.cols[index].name)
 })
 let cursor=0
 raw.forEach((source,i)=>{
  const row=clean[cursor]
  if((sources.get(row)||row)!==source){
   if(total>=start&&total<start+50)record(i+1,'Row removed',source.map(display).join(' · '),'Removed')
   else total++
   return
  }
  cursor++
  if(source===row)return
  current.cols.forEach(({id,name},j)=>{
   const a=source[id],b=row[j]
   if(a===b||a instanceof Date&&b instanceof Date&&display(a)===display(b))return
   const type=x=>x instanceof Date?'date':typeof x==='string'?'text':typeof x
   const label=x=>blank(x)?'Blank':typeof x==='string'&&x.trim()!==x?JSON.stringify(x):display(x)
   const same=label(a)===label(b)
   record(i+1,name,label(a)+(same?' · '+type(a):''),label(b)+(same?' · '+type(b):''))
  })
 })
 return {rows:changes,total,diff:true}
}
function ambiguity(step){
  const indexes=step.ids.map(id=>current.cols.findIndex(c=>c.id===id))
  for(const row of current.rows)for(const i of indexes){
   const text=String(row[i]??'').trim()
   if(!/^\d{1,2}[./\s-]\d{1,2}[./\s-]\d{4}/.test(text))continue
   let day,month
   try{
    day=display(dateValue(text,'DMY','named'))
    month=display(dateValue(text,'MDY','named'))
   }catch{continue}
   if(day===month)continue
 return {day,month,text}
  }
}
async function parseCSV(file){
 const rows=[]
 let buffer='',delimiter='',offset=0
 const reader=file.stream().pipeThrough(new TextDecoderStream('utf-8',{fatal:true})).getReader()
 while(true){
  const {done,value}=await reader.read().catch(error=>{
   if(error instanceof TypeError)throw Error('Unable to decode CSV. Save as UTF-8 CSV and retry.')
   throw error
  })
  if(value?.includes('\0'))throw Error('Unexpected binary data. Choose a UTF-8 CSV file.')
  if(!done){buffer+=value;offset+=value.length}
  if(!delimiter){
   const match=buffer.match(/\r\n|\n|\r/)
   if(!done&&(!match||match.index===buffer.length-1))continue
   delimiter=match?.[0]||'\n'
  }
  const parser=new Papa.Parser({delimiter:',',newline:delimiter})
  const parsed=parser.parse(buffer,0,!done)
  if(parsed.errors.some(e=>done||e.row<parsed.data.length))throw Error('Invalid CSV quoting near row '+(rows.length+1))
  if(done&&buffer.endsWith(delimiter))parsed.data.pop()
  for(const row of parsed.data){
   if(!rows.length&&!row[0]&&row.length===1)continue
   rows.push(rows.length&&row.length===1&&blank(row[0])?Array(rows[0].length).fill(''):row)
  }
  buffer=buffer.slice(parsed.meta.cursor)
  if(done)break
  if(buffer.length>16000000)throw Error('Check CSV quotes or row length.')
  if(offset>=1000000){progress('Reading CSV · '+rows.length.toLocaleString()+' rows');offset=0}
 }
 return [rows.shift()||[],rows]
}
// Read stored values only. Never evaluate a formula or dereference a hyperlink.
function excelScalar(cell,v){
 if(v instanceof Date){
  if(!Number.isFinite(+v))throw Error('Invalid date')
  if(/h+:mm/i.test(cell.numFmt))dateTimes.add(v)
  return v
 }
 if(typeof v==='number'){
  if(!Number.isFinite(v))throw Error('Invalid number')
  const fmt=cell.numFmt||''
  if(/^0{2,}$/.test(fmt)&&Number.isSafeInteger(v)&&v>=0)return String(v).padStart(fmt.length,'0')
  const symbol=fmt.match(currencyToken)?.[0]||''
  if(symbol||fmt.includes('%'))return formatted(v,symbol,fmt.includes('%'))
  return v
 }
 if(typeof v==='boolean'||typeof v==='string')return v
 throw Error('Unsupported value')
}
function importNotes(){
 const counts=new Map(),issues=[]
 let unresolved=0
 function note(address,kind,detail='',problem=false){
  if(!counts.has(kind))counts.set(kind,{kind,count:0,examples:[]})
  const entry=counts.get(kind)
  entry.count++
  if(entry.examples.length<4)entry.examples.push(address)
  if(problem)unresolved++
  if(problem||detail)issues.push([address,kind,detail])
 }
 return {note,issues,summary:()=>({unresolved,groups:[...counts.values()],records:issues.length})}
}
function excelCell(cell,notes){
 const address=cell.address
 const flag=(kind,detail='')=>{
  notes.note(address,kind,detail,true)
  return '[Review '+address+': '+kind+']'
 }
 try{
  if(cell.isMerged&&cell.master!==cell){
   notes.note(address,'Merged continuation',cell.master.address)
   return null
  }
  let v=cell.value
  if(cell.type===ExcelJS.ValueType.Formula){
   // ExcelJS omits falsy results from the public value object.
   const expression=v.formula||v.sharedFormula||''
   v=cell.result
   if(v==null||v==='')return flag('No usable formula cache',expression)
   if(v?.error)return flag('Formula error '+v.error,expression)
   let result
   try{result=excelScalar(cell,v)}catch{return flag('Invalid formula cache',expression)}
   notes.note(address,'Cached formula',expression)
   return result
  }
  if(v==null)return null
  if(v.error)return flag('Excel error '+v.error)
  if(v.hyperlink!=null){
   notes.note(address,'Link as text',String(v.hyperlink))
   v=v.text==null||v.text===''?v.hyperlink:v.text
  }
  if(Array.isArray(v?.richText)){
   if(!v.richText.every(run=>typeof run?.text==='string'))return flag('Invalid rich text')
   notes.note(address,'Rich text flattened')
   return v.richText.map(run=>run.text).join('')
  }
  if(typeof v==='object'&&!(v instanceof Date))return flag('Unsupported cell',JSON.stringify(v))
  return excelScalar(cell,v)
 }catch{return flag('Unreadable cell')}
}
function excelHeaders(values,sheet,notes){
 const names=values.map(v=>display(v).trim())
 const used=new Set(),reserved=new Set(names.map(s=>s.toLowerCase()))
 return names.map((name,i)=>{
  let label=name
  if(!name||used.has(name.toLowerCase())){
   const address=sheet.getCell(1,i+1).address
   const base=name||'Column '+address.slice(0,-1)
   label=base
   for(let n=2;reserved.has(label.toLowerCase())||used.has(label.toLowerCase());n++)label=base+' ('+n+')'
   notes.note(address,'Generated header',JSON.stringify({original:name,label}))
  }
  used.add(label.toLowerCase())
  return label
 })
}
let sourceBook,activeSheet=0,sheets=[]
function inspectWorkbook(book){
 return book.worksheets.map((sheet,id)=>{
  let usable=false
  const preview=[]
  sheet.eachRow(row=>{
   if(!usable&&row.number>1)row.eachCell(cell=>{
    if(!usable&&(!cell.isMerged||cell.master===cell)&&!blank(excelCell(cell,importNotes())))usable=true
   })
   if(preview.length<4)preview.push(Array.from({length:Math.min(6,sheet.columnCount)},(_,j)=>display(excelCell(row.getCell(j+1),importNotes())).slice(0,80)))
  })
  return {name:sheet.name,id,hidden:sheet.state!=='visible'&&!!sheet.state,usable,preview,rows:Math.max(0,sheet.rowCount-1),width:sheet.columnCount}
 })
}
async function parseExcel(f,choose=false){
 const book=new ExcelJS.Workbook()
 await book.xlsx.load(await f.arrayBuffer())
 if(!book.worksheets.length)throw Error('No worksheets found.')
 if(choose&&(book.worksheets.length>1||book.worksheets[0].state==='hidden'||book.worksheets[0].state==='veryHidden')){
  sourceBook=book
  return {choices:inspectWorkbook(book)}
 }
 return readSheet(book.worksheets[0])
}
function readSheet(sheet){
 const width=sheet.columnCount,rows=[],notes=importNotes()
 sheet.eachRow({includeEmpty:true},row=>rows.push(Array.from({length:width},(_,i)=>excelCell(row.getCell(i+1),notes))))
 if(!rows.length||!width)throw Error('Empty sheet.')
 return [excelHeaders(rows.shift(),sheet,notes),rows,notes]
}


function sameExcelValue(value,cell){
 const actual=cell.value
 if(value instanceof Date)return actual instanceof Date&&+value===+actual
 if(value instanceof Number)return actual===+value&&(!value.percent||cell.numFmt.includes('%'))&&(!value.symbol||cell.numFmt.includes(value.symbol))
 return (value??'')===(actual??'')
}
async function workbook(h,rows){
 if(sheets.length)sheets[activeSheet].current=current
 const tables=sheets.length?sheets.map(s=>({name:s.name,h:s.current.cols.map(c=>c.name),rows:s.current.rows})):[{name:'Cleaned Data',h,rows}]
 const book=new ExcelJS.Workbook()
 for(const [idx,{name,h,rows}] of tables.entries()){
 if(rows.length>1048575||h.length>16384)throw Error('Exceeds Excel sheet limits. Use CSV export.')
 const sheet=book.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]})
 sheet.addTable({name:'CleanedData_'+(idx+1),ref:'A1',columns:h.map(name=>({name,filterButton:true})),rows:rows.map(row=>row.map(v=>v instanceof Number?+v:v)),style:{theme:'TableStyleMedium4',showRowStripes:true}})
 sheet.eachRow(row=>row.eachCell(cell=>{
  const n=rows[cell.row-2]?.[cell.col-1]
  if(n instanceof Number){
   const digits=n.places==null?'0.###############':'0'+(n.places?'.'+'0'.repeat(n.places):'')
   cell.numFmt=(n.symbol?'"'+n.symbol+'"':'')+digits+(n.percent?'%':'')
  }
  if(cell.value instanceof Date){
   const date=cell.value
   cell.numFmt=excelDates[dateStyles.get(date)||'YMD']+(timePart(date)||dateTimes.has(date)?' hh:mm:ss'+(date.getUTCMilliseconds()?'.000':''):'')
  }
 }))
 sheet.columns.forEach((col,i)=>col.width=Math.min(60,Math.max(16,h[i].length+6,...rows.slice(0,200).map(r=>String(r[i]).length+3))))
 }
 progress('Writing Excel…')
 const bytes=await book.xlsx.writeBuffer()

 progress('Verifying Excel…')
 const check=new ExcelJS.Workbook()
 await check.xlsx.load(bytes)
 if(check.worksheets.length!==tables.length)throw Error('Worksheet count mismatch.')
 for(const [idx,{name,h,rows}] of tables.entries()){
 const s=check.worksheets[idx]
 if(s.name!==name)throw Error('Worksheet name mismatch.')
 if(s.rowCount!==rows.length+1||[h,...rows].some((r,i)=>r.some((v,j)=>!sameExcelValue(v,s.getCell(i+1,j+1)))))throw Error('Export verification failed. No file downloaded.')
 }
 return bytes
}

function pageData({view,page,review,comparing}){
 if(comparing)return differences(page)
 const full=view?raw:clean
 let rows=full,flags
 if(review?.quality){
  const data=qualityFor(review.rules)[view?'before':'after']
  const group=data.groups.find(g=>g.key===review.quality)
  rows=group?group.indices.map(i=>full[i]):[]
 }
 if(review?.op){
  const scan=scanDuplicates(view?{rows:raw,cols:headers.map((name,id)=>({name,id}))}:current,review)
  flags={extra:scan.drop.size,conflicts:scan.conflicts.size,marks:[]}
  rows=full.filter((r,i)=>{
   if(!scan.matched.has(i))return false
   const index=flags.marks.length
   flags.marks.push(scan.conflicts.has(i))
   return true
  })
  flags.marks=flags.marks.slice(page*50,page*50+50)
 }
 if(review==='missing')rows=full.filter(r=>r.some(blank))
 if(review==='duplicates'){
  const {repeated}=duplicatesOf(full)
  rows=full.filter(row=>repeated.has(keyFor(row)))
 }
 const slice=rows.slice(page*50,page*50+50)
 const changes=[]
 const shown=slice.map((row,i)=>row.map((v,j)=>{
  const original=sources.get(row)
  if(original&&original[current.cols[j].id]!==v)changes.push([i,j,display(original[current.cols[j].id])])
  return v instanceof Date||v instanceof Number?display(v):v
 }))
 return {flags,rows:shown,total:rows.length,full:full.length,changes}
}
function csvValue(v){
 const text=display(v)
 if(typeof v==='string'&&/^[\s]*[=+@-]|^[\t\r\n]/.test(text))return "'"+text
 return text
}
function activate(index){
 const target=sheets[index]
 if(!target)throw Error('Choose an available worksheet.')
 activeSheet=index
 ;({headers,raw,current,importRecords}=target)
 clean=current.rows
 pending=null
 return {headers,cols:current.cols,details:current.details,notes:target.notes,sheetNames:sheets.map(s=>s.name)}
}
async function handle({action,file,sample,list,step,view,index,...opts}){
 switch(action){
 case 'open':{
  sheets=[];sourceBook=null
  const input=sample||await (/\.csv$/i.test(file.name)?parseCSV(file):parseExcel(file,true))
  if(input.choices)return input
  const [h,rows,notes]=input
  headers=h.map(v=>String(v??'').trim())
  if(!rows.length||!headers.length||headers.includes('')||new Set(headers.map(x=>x.toLowerCase())).size!==headers.length||rows.some(r=>r.length!==headers.length))throw Error('Use unique headers and matching row lengths.')
  raw=rows;current=pipeline(headers,raw,[]);clean=raw
  importRecords=notes?.issues||[]
  return {headers,cols:current.cols,details:[],notes:notes?.summary()}
 }
 case 'selectSheets':{
  const chosen=sourceBook.worksheets.filter((_,i)=>opts.ids.includes(i))
  sheets=chosen.map(sheet=>{
   const [headers,raw,notes]=readSheet(sheet)
   if(!raw.length)throw Error('Empty worksheet.')
   return {name:sheet.name,headers,raw,current:pipeline(headers,raw,[]),notes:notes.summary(),importRecords:notes.issues}
  })
  sourceBook=null
  return activate(0)
 }
 case 'switchSheet':
  sheets[activeSheet].current=current
  return activate(index)
 case 'importLog':{
  const fields=[['Excel cell','Import note','Original formula, reference, link or detail'],...importRecords]
  return new Blob(['\uFEFF',Papa.unparse(fields.map(row=>row.map(csvValue)))],{type:'text/csv;charset=utf-8'})
 }
 case 'suggest':{
  const result=profile(current)
  result.items=result.items.filter(item=>{
   if(item.step.op==='duplicates'&&opts.rules?.allowRepeats)return false
   const rule=opts.rules?.[item.step.ids[0]]
   if(!rule||!['number','percent','date','datetime'].includes(item.step.op))return true
   return ['date','datetime'].includes(item.step.op)?rule==='Date':rule==='Number'
  })
  for(const item of result.items)if(item.step.op==='custom'&&['Identifier','Phone','Text'].includes(opts.rules?.[item.step.ids[0]]))item.step.valueType='text'
  return result
 }
 case 'batch':{
  pending=null
  let state=current
  const details=current.details.slice(),applied=[]
  for(const item of list){
   const next=applyStep(state,item)
   if(!next.count)continue
   details.push({target:next.target,count:next.count,warning:next.warning||''})
   applied.push(item)
   state=next
  }
  pending={...state,details}
  return {cols:state.cols,details,applied}
 }
 case 'prepare':{
  pending=null
  if(['date','datetime'].includes(step?.op)&&!step.preference){
   const question=ambiguity(step)
   if(question)return {question}
  }
  if(step){
   pending=applyStep(current,step)
   pending.details=current.details.concat({target:pending.target,count:pending.count,warning:pending.warning||''})
  }else pending=pipeline(headers,raw,list)
  return {cols:pending.cols,details:pending.details}
 }
 case 'discard':pending=null;return
 case 'commit':current=pending;clean=current.rows;pending=null;return
 case 'page':return pageData({...opts,view})
 case 'qualitySummary':return qualityFor(opts.rules).public.summary
 case 'quality':return qualityFor(opts.rules).public
 case 'qualityFile':return qualityFile(opts,list)
 case 'summary':return [overview(raw,headers.length),overview(clean,current.cols.length)]
 case 'stats':return stats(view?raw:clean,index)
 case 'excel':return new Blob([await workbook(current.cols.map(c=>c.name),clean)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
 case 'csv':{
  const parts=['\uFEFF',Papa.unparse([current.cols.map(c=>c.name)],{escapeFormulae:true})]
  for(let i=0;i<clean.length;i+=5000){
   // An empty final field alone looks like a line terminator without quotes.
   const quotes=current.cols.length===1?v=>v==='':false
   parts.push(new Blob(['\r\n',Papa.unparse(clean.slice(i,i+5000).map(r=>r.map(csvValue)),{escapeFormulae:false,quotes})]))
   if(i%50000===0)progress('Writing CSV · '+i.toLocaleString()+' rows')
  }
  return new Blob(parts,{type:'text/csv;charset=utf-8'})
 }
 }
}
onmessage=async({data})=>{
 try{postMessage({result:await handle(data)})}
 catch(error){postMessage({error:error.message})}
}

// Profile the full preview in the worker. A recommendation never mutates the input.
function profile(state){
 const items=[],profiles=[]
 const offer=(op,ids,count,label,unit='cells',extra={})=>{
  if(!count)return
  items.push({step:{op,ids,...extra},count,label,unit,selected:op==='trim',
   names:ids.map(id=>state.cols.find(c=>c.id===id).name)})
 }
 const empty=state.cols.filter((_,i)=>state.rows.every(r=>blank(r[i])))
 const gaps=state.rows.filter(r=>r.every(blank)).length
 if(gaps<state.rows.length)offer('emptyRows',[],gaps,'Remove empty rows','rows')
 if(empty.length<state.cols.length)offer('emptyCols',empty.map(c=>c.id),empty.length,'Remove empty columns','columns')
 offer('duplicates',[],duplicatesOf(state.rows).count,'Remove exact duplicates','rows')
 for(const [i,{id,name}] of state.cols.entries()){
  let spaces=0,missing=0,markers=0,dates=0,times=0,ambiguous=0,numbers=0,percents=0,decimals=0,textNumbers=0,textDates=0,currency=0
  let protect=identifier(name)||/e[-_ ]?mail/i.test(name)
  let dot=false,comma=false,uncertain=false
  for(const row of state.rows){
   const v=row[i]
   if(blank(v)){missing++;continue}
   const s=typeof v==='string'?v.trim():''
   if(s&&s!==v)spaces++
   if(defaultMarkers.has(s.toLowerCase())){markers++;continue}
   if(/^0\d+$/.test(s)||/^\+\d{7,}$/.test(s))protect=true
   if(v instanceof Date||(/\d{4}/.test(s)&&/[./ -]/.test(s)&&!currencyToken.test(s)&&!/^[-+]?\d+\.\d+$/.test(s))){
    try{
     const d=dateValue(v,'auto')
     dates++
     if(!(v instanceof Date))textDates++
     if(timePart(d)||/[T ]\d{1,2}:/.test(s))times++
     if(isAmbiguous(s))ambiguous++
     continue
    }catch{}
   }
   if(typeof v==='string'&&!/\d/.test(s))continue
   if(protect)continue
   try{
    let n
    if(/[.,]/.test(s)){
     let a,b
     try{a=readNumber(v,{op:'number'})}catch{}
     try{b=readNumber(v,{op:'number',region:'comma'})}catch{}
     if(a==null&&b==null)continue
     if(a==null)comma=true
     else if(b==null)dot=true
     else if(+a!==+b)uncertain=true
     n=a??b
    }else n=readNumber(v,{op:'number'})
    numbers++
    if(typeof v==='string')textNumbers++
    if(n.percent)percents++
    if(n.symbol)currency++
    if(!Number.isInteger(+n))decimals++
   }catch{}
  }
  const present=state.rows.length-missing-markers
  let type='Text'
  if(!present)type='Empty'
  else if(!protect&&(dates>=present*.6||dates&&/date|তারিখ/i.test(name)))type=times?'Datetime':'Date'
  else if(!protect&&numbers>=present*.8)type=percents===numbers?'Percentage':currency?'Currency':decimals?'Decimal':'Integer'
  const invalid=type==='Date'||type==='Datetime'?present-dates:['Integer','Decimal','Percentage','Currency'].includes(type)?present-numbers:0
  const reviewNumbers=(dot&&comma)||(uncertain&&!dot&&!comma)||(percents>0&&percents<numbers)
  profiles.push({name,type,missing,markers,ambiguous,invalid,reviewNumbers})
  offer('trim',[id],spaces,'Trim surrounding spaces')
  if(type==='Date'||type==='Datetime'){
   if(!ambiguous)offer(times?'datetime':'date',[id],textDates,'Standardize '+type.toLowerCase(),'cells',{format:'auto',output:'YMD',invalid:'keep'})
  }else if(type!=='Text'&&type!=='Empty'&&textNumbers&&!reviewNumbers){
   const notation=comma?' · 1.234,56':dot?' · 1,234.56':''
   offer(type==='Percentage'?'percent':'number',[id],textNumbers,'Convert to '+type.toLowerCase()+notation,'cells',{region:comma?'comma':'dot'})
  }
  if(missing&&missing<state.rows.length)offer('custom',[id],missing,'Fill blanks','cells',{valueType:protect?'text':'auto'})
  // A user's fill for pre-existing gaps must not silently fill newly cleared cells.
  offer('normalize',[id],markers,'Clear missing markers · '+markerList,'cells',{marker:markerList})
 }
 return {items,profiles}
}
