import {generate} from './runs'
import {app, BrowserWindow, dialog} from 'electron'
import {join} from 'node:path'
import {existsSync, readFileSync, writeFileSync} from 'node:fs'
import {appName} from '../shared/model'
import {reference,archive,list,recall,Work, book, gamesIn, createLibrary} from './library'

app.setName(appName)
if (process.env.PAINT_USER_DATA) app.setPath('userData', process.env.PAINT_USER_DATA)
const recent = join(app.getPath('userData'), 'recent.txt')

function launch(root = process.env.PAINT_LIBRARY || (existsSync(recent) ? readFileSync(recent,'utf8') : '')) {
  const win = new BrowserWindow({width:1280,height:800,minWidth:1060,minHeight:710,useContentSize:true,title:appName,
    webPreferences:{preload:join(__dirname,'../preload/index.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
  const wc = win.webContents
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate', e=>e.preventDefault())
  let work: Work | undefined
  let run:AbortController|undefined
  wc.ipc.handle('reference',(_,key)=>reference(root,key))
  wc.ipc.handle('list',(_,kind,cut)=>list(work?.dir??root,kind,cut))
  wc.ipc.handle('recall',(_,key)=>recall(work?.dir??root,key))
  wc.ipc.handle('generate',async(_,request)=>{
    if(run)throw Error('이미 그림을 그리고 있습니다.')
    run=new AbortController()
    const dest=work?.dir??root
    const drafts:Buffer[]=[]
    try{
      const images=await generate(request,run.signal,bytes=>{
        drafts.push(bytes)
        if(!wc.isDestroyed() && !run?.signal.aborted)wc.send('draft',bytes)
      })
      try{archive(dest,request,images)}
      catch(e){
        // The answer took a minute to draw. Show it even if the disk refuses the copy.
        console.error(e)
        void dialog.showMessageBox(win,{type:'warning',message:'받은 그림을 보관함에 남기지 못했습니다. 지금 화면에서만 쓸 수 있습니다.'})
      }
      return images
    }catch(e){
      // Stopping or closing the window keeps the drafts that already arrived.
      if(drafts.length)try{archive(dest,request,drafts)}catch(e){console.error(e)}
      throw e
    }finally{run=undefined}
  })
  wc.ipc.on('stop',()=>run?.abort())
  function leave() { run?.abort(); work?.close(); work = undefined }
  win.on('closed', leave)
  wc.on('render-process-gone',leave)
  win.on('close',e=>{
    if (wc.isCrashed() || wc.isLoading()) return
    e.preventDefault()
    if(run && dialog.showMessageBoxSync(win,{message:'그리는 중입니다. 멈추고 창을 닫을까요?',buttons:['계속 그리기','멈추고 닫기'],cancelId:0})===0)return
    run?.abort()
    wc.send('flush')
  })
  wc.ipc.on('close',()=>win.destroy())
  wc.ipc.handle('leave',leave)
  wc.ipc.handle('newWindow',()=>launch(root))
  wc.ipc.handle('games',()=>root ? gamesIn(root) : [])
  wc.ipc.handle('library',async (_, action)=>{
    if (work) throw Error('먼저 그림을 닫아 주세요.')
    if (action === 'current') return root ? book(root) : null
    const {filePaths} = await dialog.showOpenDialog(win,{properties:['openDirectory','createDirectory']})
    if (!filePaths.length) return null
    if (action === 'create') createLibrary(filePaths[0])
    const next = book(filePaths[0])
    root = filePaths[0]
    writeFileSync(recent,root)
    return next
  })
  wc.ipc.handle('open',(_,key)=>{
    if (work) throw Error('그림이 이미 열려 있습니다.')
    work = new Work(root,key)
    try { return work.open() } catch (err) { leave(); throw err }
  })
  wc.ipc.handle('flatten',(_,revision)=>{
    if(!work)throw Error('그림을 다시 열어 주세요.')
    return work.flatten(revision)
  })
  wc.ipc.handle('send',(_,revision,only,to)=>{
    if(!work)throw Error('그림을 다시 열어 주세요.')
    return work.send(revision,only,to)
  })
  wc.ipc.handle('save',(_,doc,pictures,thumb)=>{
    work ??= new Work(root,doc.id,true)
    return work.save(doc,pictures,thumb)
  })
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname,'../renderer/index.html'))
}
app.whenReady().then(()=>launch())
app.on('window-all-closed',()=>app.quit())
