import {contextBridge, ipcRenderer as ipc} from 'electron'
import type {Studio} from '../shared/model'

const studio: Studio = {
  library: action => ipc.invoke('library', action),
  newWindow: () => ipc.invoke('newWindow'),
  open: id => ipc.invoke('open', id),
  save: (doc, pictures, thumb) => ipc.invoke('save', doc, pictures, thumb),
  send: revision => ipc.invoke('send',revision),
  leave: () => ipc.invoke('leave'),
  onClose(fn) { ipc.on('flush', fn); return () => { ipc.off('flush', fn) } },
  close: () => ipc.send('close')
}
contextBridge.exposeInMainWorld('studio', studio)
