import { useEffect, useRef, useState } from 'react'
import { SlideFrame } from './SlideFrame'

/** Indlæser først miniaturen, når den er ved at være synlig. */
export function LazyFrame({ url, title }: { url: string; title: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '400px' })
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  return <span ref={ref}>{near && <SlideFrame url={url} title={title} still />}</span>
}
