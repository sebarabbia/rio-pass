'use client'

import { useSyncExternalStore } from 'react'

// Navegadores internos de apps (Instagram, Facebook, TikTok, etc.) y WebViews: Google
// no deja iniciar sesión ahí (error 403 disallowed_useragent).
const EMBEDDED_UA = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|musical_ly|TikTok|BytedanceWebview|Snapchat|; wv\)/i
const IOS_WEBVIEW = /(iPhone|iPad|iPod).*AppleWebKit(?!.*Safari)/i

function isEmbedded() {
  const ua = navigator.userAgent
  return EMBEDDED_UA.test(ua) || IOS_WEBVIEW.test(ua)
}

const noSubscribe = () => () => {}

/** true si la página está abierta dentro de una app (en el servidor, siempre false). */
export function useEmbeddedBrowser() {
  return useSyncExternalStore(noSubscribe, isEmbedded, () => false)
}
