import { useSyncExternalStore } from 'react'

/** Abaixo de `lg` o menu lateral vira gaveta, como nos protótipos de tablet e celular. */
const MOBILE_QUERY = '(max-width: 1023px)'

function subscribe(onChange: () => void) {
  const query = window.matchMedia(MOBILE_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

export function useIsMobile() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(MOBILE_QUERY).matches)
}
