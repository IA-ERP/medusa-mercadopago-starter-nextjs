import "server-only"
import crypto from "node:crypto"
import { getAuthHeaders, getRecentOrderEmail } from "./cookies"

export interface IaErpStatus {
  enabled: boolean
  mode: "live" | "test" | null
}

export interface TaxDocumentRequest {
  tipo_dte: 39 | 33
  rut?: string
  razon_social?: string
  giro?: string
  direccion?: string
  comuna?: string
  email?: string
}

export interface OrderDteStatus {
  enabled: boolean
  dte:
    | {
        tipo_dte: number
        folio: number
        modo: "live" | "test"
        estado_sii: string
        fecha_emision: string
        monto_total: number
      }
    | {
        estado: "error" | "pendiente_datos"
        codigo: string
      }
    | null
  nc: {
    tipo_dte: number
    folio: number
    modo: "live" | "test"
    estado_sii: string
    fecha_emision: string
  } | null
}

export function iaErpBackendBaseUrl(): string {
  return (
    process.env.MEDUSA_BACKEND_URL ||
    process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL ||
    "http://localhost:9000"
  ).replace(/\/+$/, "")
}

export function signIaErpOrderProof(orderId: string, email: string): string | null {
  const secret = (process.env.IAERP_STOREFRONT_SECRET ?? "").trim()
  if (secret.length < 16) return null
  const ts = Math.floor(Date.now() / 1000)
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${ts}.${orderId}.${email.trim().toLowerCase()}`)
    .digest("hex")
  return `${ts}.${sig}`
}

const rutWindows = new Map<string, { count: number; resetAt: number }>()

export function checkRutLookupRateLimit(cartId: string, maxPerMinute = 15): boolean {
  const now = Date.now()
  if (rutWindows.size > 2000) {
    for (const [k, v] of rutWindows) {
      if (v.resetAt <= now) rutWindows.delete(k)
    }
  }
  const current = rutWindows.get(cartId)
  if (!current || current.resetAt <= now) {
    rutWindows.set(cartId, { count: 1, resetAt: now + 60_000 })
    return true
  }
  if (current.count >= maxPerMinute) return false
  current.count += 1
  return true
}

export async function getIaErpStatus(): Promise<IaErpStatus> {
  try {
    const res = await fetch(`${iaErpBackendBaseUrl()}/store/iaerp/estado`, {
      headers: {
        "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || "",
        Accept: "application/json",
      },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return { enabled: false, mode: null }
    const data = (await res.json()) as IaErpStatus
    return { enabled: Boolean(data.enabled), mode: data.mode ?? null }
  } catch {
    return { enabled: false, mode: null }
  }
}

export async function getOrderDteStatus(orderId: string): Promise<OrderDteStatus | null> {
  if (!/^order_[A-Za-z0-9]+$/.test(orderId)) return null

  const authHeaders = await getAuthHeaders()
  const recentEmail = await getRecentOrderEmail(orderId)
  const proof = recentEmail ? signIaErpOrderProof(orderId, recentEmail) : null

  if (!("authorization" in authHeaders) && !proof) return null

  try {
    const res = await fetch(`${iaErpBackendBaseUrl()}/store/iaerp/pedidos/${encodeURIComponent(orderId)}`, {
      headers: {
        "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || "",
        ...authHeaders,
        ...(proof ? { "x-iaerp-order-proof": proof } : {}),
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    })
    if (!res.ok) return null
    return (await res.json()) as OrderDteStatus
  } catch {
    return null
  }
}
