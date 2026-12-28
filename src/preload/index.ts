import {contextBridge, ipcRenderer as ipc} from 'electron'
import type {Studio} from '../shared/model'

const studio: Studio = {
  generate:request=>ipc.invoke('generate',request),
  list:(kind,cut)=>ipc.invoke("list",kind,cut),
  recall:key=>ipc.invoke("recall",key),
  stop:()=>ipc.send('stop'),
  library: action => ipc.invoke('library', action),
  reference:key=>ipc.invoke('reference',key),
  newWindow: () => ipc.invoke('newWindow'),
  open: id => ipc.invoke('open', id),
  save: (doc, pictures, thumb) => ipc.invoke('save', doc, pictures, thumb),
  flatten: revision => ipc.invoke('flatten',revision),
  send: revision => ipc.invoke('send',revision),
  leave: () => ipc.invoke('leave'),
  onClose(fn) { ipc.on('flush', fn); return () => { ipc.off('flush', fn) } },
  close: () => ipc.send('close')
}
contextBridge.exposeInMainWorld('studio', studio)
