import { getCurrentWindow } from '@tauri-apps/api/window'
import { createRoot } from 'react-dom/client'
import { Audience } from './Audience'
import { Editor } from './Editor'
import { Presenter } from './Presenter'
import { Snapshot } from './Snapshot'
import './style.css'

const label = getCurrentWindow().label
const View = label === 'presenter' ? Presenter : label === 'audience' ? Audience : label === 'snapshot' ? Snapshot : Editor
document.documentElement.dataset.view = label
// Systemets højrekliksmenu hører kun til, hvor der skrives.
addEventListener('contextmenu', (e) => {
  if (!(e.target as HTMLElement).closest('input, textarea')) e.preventDefault()
})
createRoot(document.getElementById('root')!).render(<View />)
