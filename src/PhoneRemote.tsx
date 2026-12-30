import { invoke } from '@tauri-apps/api/core'
import { Icon } from './ui/Icon'
import { useEffect, useState } from 'react'

type Info = { address: string; picture: string }

/** QR-koden til telefonen. Den virker, til den bliver slået fra, eller appen lukker. */
export function PhoneRemote() {
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState('')
  const start = () => invoke<Info>('phone_start').then((i) => { setInfo(i); setError('') }, (e) => setError(String(e)))
  useEffect(() => { void invoke<Info | null>('phone_info').then((i) => (i ? setInfo(i) : start())) }, [])
  if (error) return <><p className="alert" role="alert">{error}</p><div className="row"><button onClick={start}>Prøv igen</button></div></>
  if (!info) return (
    <>
      <p>Fjernbetjeningen er slået fra.</p>
      <div className="row"><button onClick={start}>Slå til igen</button></div>
    </>
  )
  return (
    <div className="phone">
      <img alt="QR-kode til telefonen" src={`data:image/svg+xml,${encodeURIComponent(info.picture)}`} />
      <div>
        <p>Scan koden med telefonens kamera. Så har du noter, ur, laser og skift af slide i hånden.</p>
        <p className="muted">Telefonen skal være på samme wi-fi som computeren. På skolens eller andres netværk er det ofte spærret. Så kan du dele internet fra telefonen til computeren i stedet.</p>
        <p className="muted">Spørger computeren, om Offstage må tage imod forbindelser, så sig ja. Vis ikke koden til andre, for den kan også bruges af dem.</p>
        <p className="muted address">{info.address}</p>
        <div className="row"><button onClick={() => void invoke('phone_stop').then(() => setInfo(null))}><Icon name="close" />Slå fra</button></div>
      </div>
    </div>
  )
}
