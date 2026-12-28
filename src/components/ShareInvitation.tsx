'use client'

import { useState } from 'react'
import { useCanShare } from '@/hooks/useCanShare'
import { invitationMessage, whatsappLink } from '@/lib/share'

type Props = {
  /** El link de cada QR: con varios, van todos en el mismo mensaje. */
  urls: string[]
  holderName: string
  phone: string | null
  eventName: string
  when: string
  compact?: boolean
  /** Sin «Ver QR»: la fila ya lo tiene. */
  hideView?: boolean
}

/**
 * Botones para mandar el QR: WhatsApp (al número del invitado si lo hay), el menú
 * de compartir del celular (Instagram, Telegram…) o copiar el link, y ver el QR. En la lista
 * (`compact`) son secundarios: el botón principal de la pantalla es generar la invitación.
 */
export function ShareInvitation({ urls, holderName, phone, eventName, when, compact, hideView }: Props) {
  const [copied, setCopied] = useState(false)
  const canShare = useCanShare()
  const message = invitationMessage({ holderName, eventName, when, urls })
  const size = compact ? 'btn-sm' : ''

  async function share() {
    try {
      await navigator.share({ title: `Invitación para ${eventName}`, text: message })
    } catch {
      /* el usuario cerró el menú */
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(urls.join('\n'))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt('Copiá el link:', urls.join(' '))
    }
  }

  return (
    <div className="share-actions">
      <a href={whatsappLink(phone, message)} target="_blank" rel="noopener noreferrer" className={`btn ${compact ? 'btn-secondary' : 'btn-primary'} ${size}`}>
        WhatsApp
      </a>
      {canShare ? (
        <button type="button" onClick={share} className={`btn btn-secondary ${size}`}>
          Compartir
        </button>
      ) : (
        <button type="button" onClick={copy} className={`btn btn-secondary ${size}`}>
          {copied ? '¡Copiado!' : urls.length > 1 ? 'Copiar links' : 'Copiar link'}
        </button>
      )}
      {urls.length === 1 && !hideView && (
        <a href={urls[0]} target="_blank" rel="noopener noreferrer" className={`btn btn-ghost ${size}`}>
          Ver QR
        </a>
      )}
    </div>
  )
}
