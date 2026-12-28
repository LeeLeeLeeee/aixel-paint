import {contextBridge, ipcRenderer as ipc} from 'electron'
import type {Studio} from '../shared/model'

const studio: Studio = {
  async generate(request, preview) {
    const receive = (_: Electron.IpcRendererEvent, bytes: Uint8Array) => preview?.(bytes)
    if (preview) ipc.on('draft', receive)
    try {
      return await ipc.invoke('generate', request)
    } finally {
      ipc.off('draft', receive)
    }
  },
  list:(kind,cut)=>ipc.invoke("list",kind,cut),
  recall:key=>ipc.invoke("recall",key),
  stop:()=>ipc.send('stop'),
  games: () => ipc.invoke('games'),
  library: action => ipc.invoke('library', action),
  reference:key=>ipc.invoke('reference',key),
  newWindow: () => ipc.invoke('newWindow'),
  open: id => ipc.invoke('open', id),
  save: (doc, pictures, thumb) => ipc.invoke('save', doc, pictures, thumb),
  flatten: revision => ipc.invoke('flatten',revision),
  send: (revision,only,to) => ipc.invoke('send',revision,only,to),
  leave: () => ipc.invoke('leave'),
  onClose(fn) { ipc.on('flush', fn); return () => { ipc.off('flush', fn) } },
  close: () => ipc.send('close')
}
contextBridge.exposeInMainWorld('studio', studio)
