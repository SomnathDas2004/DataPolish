// Runs in a dedicated worker. Only page-sized results cross the UI boundary.
let raw,headers,current,clean,pending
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
 const reader=file.stream().pipeThrough(new TextDecoderStream()).getReader()
 while(true){
  const {done,value}=await reader.read()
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
async function parseExcel(f){
 const book=new ExcelJS.Workbook()
 await book.xlsx.load(await f.arrayBuffer())
 if(book.worksheets.length!==1)throw Error('Please choose a single-sheet workbook.')
 const sheet=book.worksheets[0],width=sheet.columnCount,rows=[]
 sheet.eachRow({includeEmpty:true},row=>rows.push(Array.from({length:width},(_,i)=>{
 const cell=row.getCell(i+1),v=cell.value
 if(cell.isMerged||v&&typeof v==='object'&&!(v instanceof Date))throw Error('Use plain values without formulas, links or merged cells.')
 if(typeof v==='number'&&cell.numFmt){
  const fmt=cell.numFmt
  if(/^0{2,}$/.test(fmt)&&Number.isSafeInteger(v)&&v>=0)return String(v).padStart(fmt.length,'0')
  const symbol=fmt.match(currencyToken)?.[0]||''
  if(symbol||fmt.includes('%'))return formatted(v,symbol,fmt.includes('%'))
 }
 if(v instanceof Date&&/h+:mm/i.test(cell.numFmt))dateTimes.add(v)
 return v
 })))
 if(!rows.length)throw Error('Empty sheet.')
 return [rows.shift(),rows]

}
function sameExcelValue(value,cell){
 const actual=cell.value
 if(value instanceof Date)return actual instanceof Date&&+value===+actual
 if(value instanceof Number)return actual===+value&&(!value.percent||cell.numFmt.includes('%'))&&(!value.symbol||cell.numFmt.includes(value.symbol))
 return (value??'')===(actual??'')
}
async function workbook(h,rows){
 if(rows.length>1048575||h.length>16384)throw Error('Exceeds Excel sheet limits. Use CSV export.')
 let book=new ExcelJS.Workbook();let sheet=book.addWorksheet('Cleaned Data',{views:[{state:'frozen',ySplit:1}]})
 sheet.addTable({name:'CleanedData',ref:'A1',columns:h.map(name=>({name,filterButton:true})),rows:rows.map(row=>row.map(v=>v instanceof Number?+v:v)),style:{theme:'TableStyleMedium4',showRowStripes:true}})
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
 progress('Writing Excel…')
 const bytes=await book.xlsx.writeBuffer()
 book=null;sheet=null
 progress('Verifying Excel…')
 const check=new ExcelJS.Workbook()
 await check.xlsx.load(bytes)
 const s=check.worksheets[0]
 if(s.rowCount!==rows.length+1||[h,...rows].some((r,i)=>r.some((v,j)=>!sameExcelValue(v,s.getCell(i+1,j+1)))))throw Error('Export verification failed. No file downloaded.')
 return bytes
}

function pageData({view,page,review,comparing}){
 if(comparing)return differences(page)
 const full=view?raw:clean
 let rows=full,flags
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
async function handle({action,file,sample,list,step,view,index,...opts}){
 switch(action){
 case 'open':{
  const [h,rows]=sample||await (/\.csv$/i.test(file.name)?parseCSV(file):parseExcel(file))
  headers=h.map(v=>String(v??'').trim())
  if(!rows.length||!headers.length||headers.includes('')||new Set(headers.map(x=>x.toLowerCase())).size!==headers.length||rows.some(r=>r.length!==headers.length))throw Error('Use unique headers and matching row lengths.')
  raw=rows;current=pipeline(headers,raw,[]);clean=raw
  return {headers,cols:current.cols,details:[]}
 }
 case 'suggest':return profile(current)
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
 case 'summary':return [overview(raw,headers.length),overview(clean,current.cols.length)]
 case 'stats':return stats(view?raw:clean,index)
 case 'excel':return new Blob([await workbook(current.cols.map(c=>c.name),clean)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
 case 'csv':{
  const parts=['\uFEFF',Papa.unparse([current.cols.map(c=>c.name)],{escapeFormulae:true})]
  for(let i=0;i<clean.length;i+=5000){
   parts.push(new Blob(['\r\n',Papa.unparse(clean.slice(i,i+5000).map(r=>r.map(csvValue)),{escapeFormulae:false})]))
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
  let protect=identifier(name)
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
