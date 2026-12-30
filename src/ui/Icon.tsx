import type { ButtonHTMLAttributes } from 'react'
import { type IconName, ICONS } from './icons'

export type { IconName }
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden dangerouslySetInnerHTML={{ __html: ICONS[name] }} />
}

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & { icon: IconName; label: string; keys?: string; pressed?: boolean; size?: number }
/** En knap med kun et ikon. Navnet vises, når musen holdes over, og bliver læst op. */
export function Tool({ icon, label, keys, pressed, size, className = '', ...rest }: Props) {
  return (
    <button type="button" className={`tool ${className}`} title={keys ? `${label} (${shortcut(keys)})` : label} aria-label={label} aria-pressed={pressed} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  )
}

const mac = /Mac/.test(navigator.userAgent)
/** "mod+shift+s" som brugerens egen computer skriver det. */
export const shortcut = (keys: string) => keys.split(/\+(?=.)/).map((k) => ({
  mod: mac ? '⌘' : 'Ctrl', shift: mac ? '⇧' : 'Shift', alt: mac ? '⌥' : 'Alt', enter: mac ? '↩' : 'Enter',
})[k] ?? k.toUpperCase()).join(mac ? '' : '+')
