import crypto from "node:crypto"

export type TipoDteSoportado = 39 | 33 | 61
export type ModoIaErp = "live" | "test"

export interface SolicitudDteCheckout {
  tipo_dte: 39 | 33
  rut?: string
  razon_social?: string
  giro?: string
  direccion?: string
  comuna?: string
  ciudad?: string
  email?: string
}

export interface ReceptorDteInput {
  rut?: string
  razon_social?: string
  giro?: string
  direccion?: string
  comuna?: string
  ciudad?: string
  email?: string
}

export interface ItemDteInput {
  nombre: string
  cantidad: number
  precio_unitario: number
  sku?: string
}

export interface ReferenciaDteInput {
  tipo_documento_ref: "33" | "39"
  folio_ref: string
  fecha_ref: string
  razon_ref: string
  codigo_ref: 1 | 2 | 3
}

export interface EmitirDteBody {
  tipo_dte: TipoDteSoportado
  precios_incluyen_iva: boolean
  forma_pago: 1 | 2 | 3
  referencia_externa?: string
  despacho?: number
  observaciones?: string
  perfil_emision_id?: string
  receptor?: ReceptorDteInput
  items: ItemDteInput[]
  referencias?: ReferenciaDteInput[]
}

export interface DocumentoDteRespuesta {
  id: string
  modo: ModoIaErp
  rut_emisor: string
  tipo_dte: number
  folio: number
  fecha_emision: string
  monto_neto: number
  monto_iva: number
  monto_exento: number
  monto_total: number
  estado_sii: string
  track_id?: string
  receptor_rut?: string
  receptor_nombre?: string
  referencia_externa?: string
  pdf_url: string
  xml_url: string
  creado_en: string
}

export interface RegistroDteOrden {
  dte_id: string
  tipo_dte: number
  folio: number
  modo: ModoIaErp
  estado_sii: string
  fecha_emision: string
  monto_total: number
  receptor_rut?: string
  receptor_nombre?: string
  emitido_en: string
}

export interface RegistroErrorDteOrden {
  estado: "error" | "pendiente_datos"
  codigo: string
  detalle: string
  actualizado_en: string
}

export interface ContribuyenteNormalizado {
  rut: string
  razon_social: string
  giro: string
  giros: string[]
  direccion?: string
  comuna?: string
}

export interface OrdenParaDte {
  id: string
  display_id?: number | string | null
  currency_code?: string | null
  email?: string | null
  total?: unknown
  shipping_total?: unknown
  metadata?: Record<string, unknown> | null
  shipping_address?: {
    first_name?: string | null
    last_name?: string | null
    address_1?: string | null
    city?: string | null
    province?: string | null
  } | null
  billing_address?: {
    first_name?: string | null
    last_name?: string | null
    address_1?: string | null
    city?: string | null
    province?: string | null
  } | null
  items?: Array<{
    title?: string | null
    product_title?: string | null
    variant_sku?: string | null
    quantity?: unknown
    unit_price?: unknown
    total?: unknown
    subtotal?: unknown
  }> | null
}

export class IaErpError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status = 500, code = "iaerp_error") {
    super(message)
    this.name = "IaErpError"
    this.status = status
    this.code = code
  }
}

const DEFAULT_BASE_URL = "https://dte.ia-erp.cl"
const RUT_CONSUMIDOR_FINAL = "66666666-6"
const PROOF_MAX_AGE_SECONDS = 120

export function obtenerConfigIaErp() {
  const apiKey = (process.env.IAERP_DTE_API_KEY ?? "").trim()
  const rawBase = (process.env.IAERP_DTE_BASE_URL ?? DEFAULT_BASE_URL).trim().replace(/\/+$/, "")
  const perfilEmisionId = (process.env.IAERP_DTE_PERFIL_EMISION_ID ?? "").trim() || undefined
  const storefrontSecret = (process.env.IAERP_STOREFRONT_SECRET ?? "").trim() || undefined

  if (!apiKey) {
    return {
      enabled: false as const,
      mode: null,
      apiKey: "",
      baseUrl: DEFAULT_BASE_URL,
      perfilEmisionId,
      storefrontSecret,
    }
  }

  let baseUrl = DEFAULT_BASE_URL
  try {
    const parsed = new URL(rawBase)
    const isHttps = parsed.protocol === "https:"
    const isLocal =
      parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    if (isHttps || isLocal) baseUrl = parsed.origin + parsed.pathname.replace(/\/+$/, "")
  } catch {
    baseUrl = DEFAULT_BASE_URL
  }

  const mode: ModoIaErp | null = apiKey.startsWith("sk_live_")
    ? "live"
    : apiKey.startsWith("sk_test_")
      ? "test"
      : null

  return {
    enabled: mode !== null,
    mode,
    apiKey,
    baseUrl,
    perfilEmisionId,
    storefrontSecret,
  }
}

export function iaerpDteHabilitado(): boolean {
  return obtenerConfigIaErp().enabled
}

/**
 * Normaliza y valida un RUT chileno (módulo 11, 6 a 8 dígitos de cuerpo sin ceros a la izquierda).
 * Devuelve `12345678-9` o `null` si es inválido.
 */
export function normalizarRutChileno(raw: string | null | undefined): string | null {
  if (!raw) return null
  const clean = raw.replace(/[\s.]/g, "").toUpperCase()
  const match = clean.match(/^([1-9]\d{5,7})-?([0-9K])$/)
  if (!match) return null

  const cuerpo = match[1]
  const dvIngresado = match[2]

  let suma = 0
  let multiplicador = 2
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * multiplicador
    multiplicador = multiplicador === 7 ? 2 : multiplicador + 1
  }
  const resto = 11 - (suma % 11)
  const dvEsperado = resto === 11 ? "0" : resto === 10 ? "K" : String(resto)

  if (dvIngresado !== dvEsperado) return null
  return `${Number(cuerpo)}-${dvEsperado}`
}

export function esRutConsumidorFinal(rutNormalizado: string): boolean {
  return rutNormalizado === RUT_CONSUMIDOR_FINAL
}

function textoLimpio(v: unknown, maxLen: number): string | undefined {
  if (typeof v !== "string") return undefined
  const clean = v.replace(/\s+/g, " ").trim()
  if (!clean) return undefined
  return clean.slice(0, maxLen)
}

/**
 * Extrae un número finito desde `number`, `string` numérico o instancias `BigNumber` de Medusa v2.
 */
export function numeroFinito(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0
  if (typeof v === "string") {
    const trimmed = v.trim()
    if (!trimmed) return 0
    const n = Number(trimmed)
    return Number.isFinite(n) ? n : 0
  }
  if (v !== null && typeof v === "object" && !Array.isArray(v)) {
    const rec = v as { numeric?: unknown; valueOf?: () => unknown }
    if (typeof rec.numeric === "number" && Number.isFinite(rec.numeric)) {
      return rec.numeric
    }
    const coerced = Number(v)
    if (Number.isFinite(coerced)) return coerced
  }
  return 0
}

/**
 * Valida y normaliza una solicitud de boleta (39) o factura (33) desde el checkout.
 * Lanza `IaErpError(422)` si el cliente pide Factura 33 con datos incompletos o RUT inválido.
 */
export function validarSolicitudDte(raw: unknown): SolicitudDteCheckout {
  if (!raw || typeof raw !== "object") {
    return { tipo_dte: 39 }
  }
  const obj = raw as Record<string, unknown>
  const tipoRaw = Number(obj.tipo_dte ?? 39)
  const tipo_dte: 39 | 33 = tipoRaw === 33 ? 33 : 39

  if (tipo_dte === 39) {
    const rutRaw = textoLimpio(obj.rut, 16)
    const rutNorm = rutRaw ? normalizarRutChileno(rutRaw) : undefined
    if (rutRaw && !rutNorm) {
      throw new IaErpError("El RUT ingresado no es válido.", 422, "rut_invalido")
    }
    return {
      tipo_dte: 39,
      ...(rutNorm ? { rut: rutNorm } : {}),
      ...(textoLimpio(obj.razon_social, 100) ? { razon_social: textoLimpio(obj.razon_social, 100) } : {}),
      ...(textoLimpio(obj.email, 80) ? { email: textoLimpio(obj.email, 80) } : {}),
    }
  }

  const rutNorm = normalizarRutChileno(typeof obj.rut === "string" ? obj.rut : "")
  if (!rutNorm || esRutConsumidorFinal(rutNorm)) {
    throw new IaErpError(
      "Para Factura electrónica debes ingresar un RUT válido de empresa o contribuyente.",
      422,
      "rut_invalido"
    )
  }
  const razon_social = textoLimpio(obj.razon_social, 100)
  const giro = textoLimpio(obj.giro, 40)
  const direccion = textoLimpio(obj.direccion, 70)
  const comuna = textoLimpio(obj.comuna, 20)
  const ciudad = textoLimpio(obj.ciudad, 20)
  const email = textoLimpio(obj.email, 80)

  if (!razon_social || !giro || !direccion || !comuna) {
    throw new IaErpError(
      "Para Factura electrónica completa RUT, razón social, giro, dirección y comuna.",
      422,
      "datos_factura_incompletos"
    )
  }

  return {
    tipo_dte: 33,
    rut: rutNorm,
    razon_social,
    giro,
    direccion,
    comuna,
    ...(ciudad ? { ciudad } : {}),
    ...(email ? { email } : {}),
  }
}

function construirItemsYDespacho(
  order: OrdenParaDte,
  totalEsperado: number
): { items: ItemDteInput[]; despacho: number } {
  const items: ItemDteInput[] = []
  let sumaItems = 0

  for (const linea of order.items ?? []) {
    const qtyRaw = numeroFinito(linea.quantity)
    const cantidad = Math.round(qtyRaw)
    if (cantidad < 1 || Math.abs(qtyRaw - cantidad) > 0.001) {
      throw new IaErpError("Las cantidades deben ser enteros positivos para emitir DTE.", 422, "cantidad_invalida")
    }

    const totalLinea = Math.round(numeroFinito(linea.total))
    const unitFallback = Math.round(numeroFinito(linea.unit_price))
    const nombre = textoLimpio(linea.product_title ?? linea.title, 80) ?? "Producto"
    const sku = textoLimpio(linea.variant_sku, 80)

    if (totalLinea > 0 && totalLinea % cantidad === 0) {
      const precioUnitario = totalLinea / cantidad
      items.push({ nombre, cantidad, precio_unitario: precioUnitario, ...(sku ? { sku } : {}) })
      sumaItems += totalLinea
    } else if (totalLinea > 0) {
      const nombreConQty = cantidad > 1 ? textoLimpio(`${cantidad}x ${nombre}`, 80) ?? nombre : nombre
      items.push({ nombre: nombreConQty, cantidad: 1, precio_unitario: totalLinea, ...(sku ? { sku } : {}) })
      sumaItems += totalLinea
    } else if (unitFallback > 0) {
      items.push({ nombre, cantidad, precio_unitario: unitFallback, ...(sku ? { sku } : {}) })
      sumaItems += unitFallback * cantidad
    }
  }

  if (items.length === 0) {
    throw new IaErpError("La orden no contiene ítems facturables con monto positivo.", 422, "sin_items")
  }

  const despacho = Math.max(0, Math.round(numeroFinito(order.shipping_total)))

  // Límite SII/API: máximo 60 líneas totales (incluyendo la línea de despacho cuando despacho > 0).
  const maxItems = despacho > 0 ? 59 : 60
  if (items.length > maxItems) {
    throw new IaErpError(
      `La orden supera el máximo de ${maxItems} líneas permitidas por documento tributario.`,
      422,
      "demasiados_items"
    )
  }

  if (sumaItems + despacho !== totalEsperado) {
    throw new IaErpError(
      `Los montos de ítems (${sumaItems}) + despacho (${despacho}) no cuadran con el total (${totalEsperado}).`,
      422,
      "totales_no_cuadran"
    )
  }

  return { items, despacho }
}

/**
 * Construye el payload `POST /v1/dte` desde una orden Medusa en CLP.
 * Devuelve `null` si la moneda no es CLP o el monto total no es positivo.
 */
export function construirPayloadDteOrden(
  order: OrdenParaDte,
  cartMetadata?: Record<string, unknown> | null,
  perfilEmisionId?: string
): EmitirDteBody | null {
  if ((order.currency_code ?? "").toLowerCase() !== "clp") {
    return null
  }

  const totalOrden = Math.round(numeroFinito(order.total))
  if (totalOrden <= 0) {
    return null
  }

  // order.metadata es el snapshot inmutable creado al completar el carro; cartMetadata sirve solo como fallback.
  const solicitudRaw = order.metadata?.iaerp_dte_request ?? cartMetadata?.iaerp_dte_request ?? null
  const solicitud = validarSolicitudDte(solicitudRaw)
  const { items, despacho } = construirItemsYDespacho(order, totalOrden)

  const addr = order.billing_address ?? order.shipping_address
  const nombreCliente = textoLimpio([addr?.first_name, addr?.last_name].filter(Boolean).join(" "), 100)
  const emailCliente = textoLimpio(solicitud.email ?? order.email, 80)

  let receptor: ReceptorDteInput | undefined
  if (solicitud.tipo_dte === 33) {
    receptor = {
      rut: solicitud.rut,
      razon_social: solicitud.razon_social,
      giro: solicitud.giro,
      direccion: solicitud.direccion,
      comuna: solicitud.comuna,
      ...(solicitud.ciudad ? { ciudad: solicitud.ciudad } : {}),
      ...(emailCliente ? { email: emailCliente } : {}),
    }
  } else if (solicitud.rut || nombreCliente || emailCliente) {
    receptor = {
      ...(solicitud.rut ? { rut: solicitud.rut } : {}),
      ...(solicitud.razon_social || nombreCliente ? { razon_social: solicitud.razon_social ?? nombreCliente } : {}),
      ...(emailCliente ? { email: emailCliente } : {}),
    }
  }

  const ref = order.display_id ? `#${order.display_id} (${order.id})` : order.id

  return {
    tipo_dte: solicitud.tipo_dte,
    precios_incluyen_iva: true,
    forma_pago: 1,
    referencia_externa: ref.slice(0, 120),
    ...(despacho > 0 ? { despacho } : {}),
    ...(perfilEmisionId ? { perfil_emision_id: perfilEmisionId.slice(0, 50) } : {}),
    ...(receptor ? { receptor } : {}),
    items,
  }
}

/**
 * Construye una Nota de Crédito electrónica (61) de anulación total referenciando el DTE original.
 * Nota: en Medusa v2, `order.total` baja a 0 tras crear el credit line del reembolso, por eso los ítems
 * y el despacho se cuadran contra `dteOriginal.monto_total`.
 * Además, `dte.ia-erp.cl` exige un RUT real distinto de `66666666-6` en NC 61; si el DTE original fue
 * Boleta 39 sin RUT del comprador, lanza `IaErpError(422, "rut_receptor_requerido_nc")` para dejar
 * registro en `order.metadata.iaerp_dte_nc` en vez de enviar un payload inválido.
 */
export function construirPayloadNotaCreditoAnulacion(
  order: OrdenParaDte,
  dteOriginal: RegistroDteOrden,
  cartMetadata?: Record<string, unknown> | null,
  perfilEmisionId?: string,
  razon = "Devolución total de compra ecommerce"
): EmitirDteBody | null {
  if ((order.currency_code ?? "").toLowerCase() !== "clp") return null
  if (dteOriginal.tipo_dte !== 33 && dteOriginal.tipo_dte !== 39) return null
  if (dteOriginal.monto_total <= 0) return null

  const solicitudRaw = order.metadata?.iaerp_dte_request ?? cartMetadata?.iaerp_dte_request ?? null
  const solicitud = solicitudRaw ? validarSolicitudDte(solicitudRaw) : null

  const rutCandidato = normalizarRutChileno(dteOriginal.receptor_rut ?? solicitud?.rut ?? "")
  if (!rutCandidato || esRutConsumidorFinal(rutCandidato)) {
    throw new IaErpError(
      "Para emitir Nota de Crédito 61 se requiere el RUT real del receptor (no 66666666-6).",
      422,
      "rut_receptor_requerido_nc"
    )
  }

  const { items, despacho } = construirItemsYDespacho(order, dteOriginal.monto_total)

  const addr = order.billing_address ?? order.shipping_address
  const nombreCliente = textoLimpio([addr?.first_name, addr?.last_name].filter(Boolean).join(" "), 100)
  const emailCliente = textoLimpio(solicitud?.email ?? order.email, 80)

  const receptor: ReceptorDteInput = {
    rut: rutCandidato,
    razon_social:
      textoLimpio(solicitud?.razon_social ?? dteOriginal.receptor_nombre ?? nombreCliente, 100) ?? "Cliente",
    giro: textoLimpio(solicitud?.giro, 40) ?? "Particular",
    direccion: textoLimpio(solicitud?.direccion ?? addr?.address_1, 70) ?? "Sin dirección",
    comuna: textoLimpio(solicitud?.comuna ?? addr?.city, 20) ?? "Santiago",
    ...(solicitud?.ciudad ? { ciudad: solicitud.ciudad } : {}),
    ...(emailCliente ? { email: emailCliente } : {}),
  }

  const ref = order.display_id ? `#${order.display_id} (${order.id})` : order.id

  return {
    tipo_dte: 61,
    precios_incluyen_iva: true,
    forma_pago: 1,
    referencia_externa: ref.slice(0, 120),
    ...(despacho > 0 ? { despacho } : {}),
    ...(perfilEmisionId ? { perfil_emision_id: perfilEmisionId.slice(0, 50) } : {}),
    receptor,
    items,
    referencias: [
      {
        tipo_documento_ref: String(dteOriginal.tipo_dte) as "33" | "39",
        folio_ref: String(dteOriginal.folio),
        fecha_ref: dteOriginal.fecha_emision.slice(0, 10),
        razon_ref: razon.slice(0, 90),
        codigo_ref: 1,
      },
    ],
  }
}

async function parseErrorResponse(res: Response): Promise<IaErpError> {
  let code = `http_${res.status}`
  let message = `IA ERP respondió ${res.status}`
  try {
    const body = (await res.json()) as Record<string, unknown>
    if (typeof body.code === "string" && body.code) code = body.code
    if (typeof body.detail === "string" && body.detail) message = body.detail
    else if (typeof body.title === "string" && body.title) message = body.title
  } catch {
    // mantener fallback
  }
  return new IaErpError(message, res.status, code)
}

export async function emitirDte(
  payload: EmitirDteBody,
  idempotencyKey: string
): Promise<DocumentoDteRespuesta> {
  const cfg = obtenerConfigIaErp()
  if (!cfg.enabled) {
    throw new IaErpError("IAERP_DTE_API_KEY no está configurada.", 503, "iaerp_no_configurado")
  }

  const res = await fetch(`${cfg.baseUrl}/v1/dte`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      "Idempotency-Key": idempotencyKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45_000),
  })

  if (!res.ok) throw await parseErrorResponse(res)
  return (await res.json()) as DocumentoDteRespuesta
}

export async function consultarContribuyente(rutRaw: string): Promise<ContribuyenteNormalizado> {
  const cfg = obtenerConfigIaErp()
  if (!cfg.enabled) {
    throw new IaErpError("IAERP_DTE_API_KEY no está configurada.", 503, "iaerp_no_configurado")
  }
  const rutNorm = normalizarRutChileno(rutRaw)
  if (!rutNorm || esRutConsumidorFinal(rutNorm)) {
    throw new IaErpError("El RUT ingresado no es válido.", 422, "rut_invalido")
  }

  const res = await fetch(`${cfg.baseUrl}/v1/contribuyente/${encodeURIComponent(rutNorm)}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15_000),
  })

  if (!res.ok) throw await parseErrorResponse(res)
  const raw = (await res.json()) as Record<string, unknown>

  const giros: string[] = []
  if (Array.isArray(raw.giros)) {
    for (const g of raw.giros) {
      const s =
        typeof g === "string"
          ? g
          : typeof (g as Record<string, unknown>)?.descripcion === "string"
            ? String((g as Record<string, unknown>).descripcion)
            : ""
      if (s.trim()) giros.push(s.trim())
    }
  }
  if (Array.isArray(raw.actividades)) {
    for (const a of raw.actividades) {
      const rec = a as Record<string, unknown>
      const s =
        typeof rec?.descripcion === "string"
          ? rec.descripcion
          : typeof rec?.glosa === "string"
            ? rec.glosa
            : ""
      if (s.trim() && !giros.includes(s.trim())) giros.push(s.trim())
    }
  }
  if (typeof raw.giro === "string" && raw.giro.trim() && !giros.includes(raw.giro.trim())) {
    giros.unshift(raw.giro.trim())
  }

  return {
    rut: normalizarRutChileno(typeof raw.rut === "string" ? raw.rut : rutNorm) ?? rutNorm,
    razon_social: textoLimpio(raw.razon_social ?? raw.nombre, 100) ?? "",
    giro: textoLimpio(giros[0], 40) ?? "",
    giros: giros.slice(0, 10),
    ...(textoLimpio(raw.direccion, 70) ? { direccion: textoLimpio(raw.direccion, 70) } : {}),
    ...(textoLimpio(raw.comuna, 20) ? { comuna: textoLimpio(raw.comuna, 20) } : {}),
  }
}

export async function descargarPdfDte(dteId: string): Promise<{ bytes: Buffer }> {
  const cfg = obtenerConfigIaErp()
  if (!cfg.enabled) {
    throw new IaErpError("IAERP_DTE_API_KEY no está configurada.", 503, "iaerp_no_configurado")
  }
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(dteId)) {
    throw new IaErpError("Identificador de DTE inválido.", 400, "dte_id_invalido")
  }

  const res = await fetch(`${cfg.baseUrl}/v1/dte/${encodeURIComponent(dteId)}/pdf`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      Accept: "application/pdf",
    },
    signal: AbortSignal.timeout(25_000),
  })

  if (!res.ok) throw await parseErrorResponse(res)
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length < 5 || buf.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new IaErpError("La respuesta de IA ERP no corresponde a un PDF válido.", 502, "pdf_invalido")
  }
  return { bytes: buf }
}

/** Rate limiter en memoria por ventana de 60s. */
const ventanasRateLimit = new Map<string, { count: number; resetAt: number }>()

export function verificarRateLimit(key: string, maxPerMinute = 20): boolean {
  const now = Date.now()
  if (ventanasRateLimit.size > 5000) {
    for (const [k, v] of ventanasRateLimit) {
      if (v.resetAt <= now) ventanasRateLimit.delete(k)
    }
  }
  const actual = ventanasRateLimit.get(key)
  if (!actual || actual.resetAt <= now) {
    ventanasRateLimit.set(key, { count: 1, resetAt: now + 60_000 })
    return true
  }
  if (actual.count >= maxPerMinute) return false
  actual.count += 1
  return true
}

export function extraerResumenDte(
  metadata: Record<string, unknown> | null | undefined,
  clave: "iaerp_dte" | "iaerp_dte_nc" = "iaerp_dte"
): RegistroDteOrden | RegistroErrorDteOrden | null {
  const raw = metadata?.[clave]
  if (!raw || typeof raw !== "object") return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.dte_id === "string" && typeof obj.folio === "number") {
    return obj as unknown as RegistroDteOrden
  }
  if (obj.estado === "error" || obj.estado === "pendiente_datos") {
    return obj as unknown as RegistroErrorDteOrden
  }
  return null
}

/**
 * Firma una prueba efímera HMAC-SHA256 (`<unixTs>.<hex>`) para autenticar solicitudes server-to-server
 * del storefront hacia `/store/iaerp/pedidos/:id` y `/pdf` en compras de invitados.
 */
export function firmarPruebaPedido(orderId: string, email: string, secret: string, nowSec = Math.floor(Date.now() / 1000)): string {
  const payload = `${nowSec}.${orderId}.${email.trim().toLowerCase()}`
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex")
  return `${nowSec}.${sig}`
}

export function verificarPruebaPedido(
  proofHeader: string | undefined,
  orderId: string,
  expectedEmail: string | null | undefined,
  secret: string | undefined,
  nowSec = Math.floor(Date.now() / 1000)
): boolean {
  if (!proofHeader || !expectedEmail || !secret || secret.length < 16) return false
  const parts = proofHeader.trim().split(".")
  if (parts.length !== 2) return false
  const ts = Number(parts[0])
  const sigHex = parts[1]
  if (!Number.isInteger(ts) || !/^[0-9a-f]{64}$/i.test(sigHex)) return false
  if (Math.abs(nowSec - ts) > PROOF_MAX_AGE_SECONDS) return false

  const expectedPayload = `${ts}.${orderId}.${expectedEmail.trim().toLowerCase()}`
  const expectedHex = crypto.createHmac("sha256", secret).update(expectedPayload).digest("hex")
  return crypto.timingSafeEqual(Buffer.from(sigHex, "hex"), Buffer.from(expectedHex, "hex"))
}
