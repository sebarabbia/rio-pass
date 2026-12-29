'use server'

import { headers } from 'next/headers'
import { redirect, RedirectType } from 'next/navigation'
import { authErrorMessage, safeNext } from '@/lib/auth-errors'
import { createClient } from '@/lib/supabase/server'

export type AuthFormState = {
  error?: string
  message?: string
  fields?: { email?: string; fullName?: string; phone?: string }
  /** Qué campo hay que corregir: el error se muestra ahí. */
  field?: 'email' | 'fullName' | 'phone' | 'password'
  /** Ese email ya tiene cuenta (por ejemplo, se la creó una invitación). */
  exists?: boolean
  /** Falta el código que le llegó por mail a esta dirección. */
  confirmEmail?: string
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_RE = /^[+\d][\d\s()-]{5,29}$/

export async function login(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  const password = String(formData.get('password') ?? '')
  const next = safeNext(formData.get('next'))

  if (!email || !password) return { error: 'Completá tu email y tu contraseña.', fields: { email } }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) return { error: authErrorMessage(error), fields: { email } }

  // Reemplaza la pantalla de ingreso en el historial: "atrás" vuelve a la fecha, no al formulario.
  redirect(next, RedirectType.replace)
}

export async function signup(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const next = safeNext(formData.get('next'))
  const fullName = String(formData.get('fullName') ?? '').trim().replace(/\s+/g, ' ')
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  const phone = String(formData.get('phone') ?? '').trim()
  const password = String(formData.get('password') ?? '')
  const fields = { fullName, email, phone }

  if (fullName.length < 2 || fullName.length > 80) return { error: 'Escribí tu nombre y apellido.', fields, field: 'fullName' }
  if (!EMAIL_RE.test(email)) return { error: 'Ese email no parece válido.', fields, field: 'email' }
  if (phone && !PHONE_RE.test(phone)) return { error: 'El teléfono solo puede tener números, espacios, + y guiones.', fields, field: 'phone' }
  if (password.length < 8) return { error: 'La contraseña tiene que tener al menos 8 caracteres.', fields, field: 'password' }

  const origin = (await headers()).get('origin') ?? 'http://localhost:3000'
  const supabase = await createClient()
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      // El trigger de la base copia estos datos al perfil y le da el rol "cliente".
      data: { full_name: fullName, phone: phone || null },
      emailRedirectTo: `${origin}/auth/confirm?next=${encodeURIComponent(next)}`,
    },
  })
  // Con la confirmación por mail activada, Supabase no avisa que el email ya existe: devuelve un usuario
  // sin identidades y no manda nada. Si no se mira, la persona espera un mail que no va a llegar.
  if (error?.code === 'user_already_exists' || error?.code === 'email_exists' || data.user?.identities?.length === 0) {
    return { error: 'Ya hay una cuenta con ese email.', fields, field: 'email', exists: true }
  }
  if (error) return { error: authErrorMessage(error), fields, field: error.code === 'weak_password' ? 'password' : undefined }

  // Si el proyecto no exige confirmar el email, la sesión ya está abierta.
  if (data.session) redirect(next, RedirectType.replace)

  return { confirmEmail: email }
}

const CODE_RE = /^\d{6,8}$/

/** El código que llega por mail al crear la cuenta. Solo se pide ahí: para ingresar alcanza la contraseña. */
export async function confirmSignup(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const next = safeNext(formData.get('next'))
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  const code = String(formData.get('code') ?? '').replace(/\D/g, '')
  if (!EMAIL_RE.test(email)) return { error: 'Volvé a crear la cuenta.' }
  if (!CODE_RE.test(code)) return { error: 'Escribí el código que te llegó por mail.', confirmEmail: email }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: 'signup' })
  if (error || !data.session) {
    const wait = error?.code === 'over_request_rate_limit'
    return { error: wait ? authErrorMessage(error!) : 'Ese código no es o ya venció. Pedí otro.', confirmEmail: email }
  }
  redirect(next, RedirectType.replace)
}

/** El botón del mail de registro (ver /confirmar). Si el link ya se usó o venció, vuelve a ingresar con el aviso. */
export async function confirmLink(formData: FormData): Promise<void> {
  const next = safeNext(formData.get('next'))
  const tokenHash = String(formData.get('token_hash') ?? '')
  const supabase = await createClient()
  const ok = tokenHash !== '' && !(await supabase.auth.verifyOtp({ type: 'signup', token_hash: tokenHash })).error
  if (ok) redirect(next, RedirectType.replace)
  redirect(`/ingresar?error=link${next === '/cuenta' ? '' : `&next=${encodeURIComponent(next)}`}`, RedirectType.replace)
}

/** Manda otro código. Responde lo mismo exista o no esa cuenta. */
export async function resendSignupCode(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const next = safeNext(formData.get('next'))
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  if (!EMAIL_RE.test(email)) return { error: 'Volvé a crear la cuenta.' }

  const origin = (await headers()).get('origin') ?? 'http://localhost:3000'
  const supabase = await createClient()
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: `${origin}/auth/confirm?next=${encodeURIComponent(next)}` },
  })
  if (error && (error.code === 'over_email_send_rate_limit' || error.code === 'over_request_rate_limit')) {
    return { error: authErrorMessage(error), confirmEmail: email }
  }
  return { message: 'Te mandamos otro código.', confirmEmail: email }
}

/**
 * Manda el mail para elegir una contraseña nueva. Siempre responde lo mismo,
 * exista o no la cuenta, para no revelar qué emails están registrados.
 */
export async function requestPasswordReset(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  if (!EMAIL_RE.test(email)) return { error: 'Escribí el email con el que te registraste.', fields: { email } }

  // Si venía a otra cosa (por ejemplo, a inscribirse como RRPP), sigue ahí después de elegir la contraseña.
  const next = safeNext(formData.get('next'))
  const destination = next === '/cuenta' ? '/cuenta/contrasena' : `/cuenta/contrasena?next=${encodeURIComponent(next)}`
  const origin = (await headers()).get('origin') ?? 'http://localhost:3000'
  const supabase = await createClient()
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/confirm?next=${encodeURIComponent(destination)}`,
  })
  if (error && (error.code === 'over_email_send_rate_limit' || error.code === 'over_request_rate_limit')) {
    return { error: authErrorMessage(error), fields: { email } }
  }
  return {
    message: `Si hay una cuenta con ${email}, te llega un mail con un link para elegir una contraseña nueva. Abrilo desde este mismo celular. Si no lo ves, revisá la carpeta de spam.`,
  }
}

/** Cambia la contraseña del usuario logueado (también al volver del mail de recuperación). */
export async function updatePassword(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const password = String(formData.get('password') ?? '')
  const confirm = String(formData.get('confirm') ?? '')
  if (password.length < 8) return { error: 'La contraseña tiene que tener al menos 8 caracteres.' }
  if (password !== confirm) return { error: 'Las dos contraseñas no coinciden.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) redirect('/ingresar?next=/cuenta/contrasena')

  const { error } = await supabase.auth.updateUser({ password })
  if (error) {
    if (error.code === 'same_password') return { error: 'Es la misma contraseña que ya tenías. Elegí otra.' }
    return { error: authErrorMessage(error) }
  }
  return { message: 'Listo, tu contraseña nueva ya funciona.' }
}

export async function logout(formData?: FormData) {
  const supabase = await createClient()
  // Solo este dispositivo: en la puerta puede haber varios celulares con el mismo usuario.
  await supabase.auth.signOut({ scope: 'local' })
  // Desde el panel se vuelve a su ingreso; desde el sitio, a la home.
  redirect(formData?.get('from') === 'panel' ? '/panel/ingresar' : '/')
}
