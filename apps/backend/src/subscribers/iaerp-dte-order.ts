import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  IaErpError,
  construirPayloadDteOrden,
  emitirDte,
  extraerResumenDte,
  iaerpDteHabilitado,
  numeroFinito,
  obtenerConfigIaErp,
  type OrdenParaDte,
  type RegistroDteOrden,
  type RegistroErrorDteOrden,
} from "../lib/iaerp-dte"

type PagoResumen = {
  amount?: unknown
  captured_at?: string | Date | null
  canceled_at?: string | Date | null
  captures?: Array<{ amount?: unknown }> | null
}

type OrdenCompleta = OrdenParaDte & {
  payment_collections?: Array<{
    payments?: PagoResumen[] | null
  }> | null
  cart?: { id?: string; metadata?: Record<string, unknown> | null } | null
}

function montoCapturado(order: OrdenCompleta): number {
  let total = 0
  for (const pc of order.payment_collections ?? []) {
    for (const p of pc.payments ?? []) {
      if (p.canceled_at) continue
      if (Array.isArray(p.captures) && p.captures.length > 0) {
        for (const c of p.captures) total += numeroFinito(c.amount)
      } else if (p.captured_at) {
        total += numeroFinito(p.amount)
      }
    }
  }
  return Math.round(total)
}

async function resolverOrderId(
  eventName: string,
  id: string,
  query: {
    graph: (args: {
      entity: string
      fields: string[]
      filters?: Record<string, unknown>
    }) => Promise<{ data: unknown[] }>
  }
): Promise<string | null> {
  if (eventName === "order.placed") return id

  // payment.captured trae el payment_id: resolvemos payment -> payment_collection -> order.
  const { data } = await query.graph({
    entity: "payment",
    fields: ["id", "payment_collection.order.id"],
    filters: { id },
  })
  const first = data[0] as { payment_collection?: { order?: { id?: string } } } | undefined
  return first?.payment_collection?.order?.id ?? null
}

export default async function iaerpDteOrderSubscriber({
  event: { name, data },
  container,
}: SubscriberArgs<{ id: string }>) {
  if (!iaerpDteHabilitado()) return
  if (!data?.id) return

  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const orderModule = container.resolve(Modules.ORDER)

  let resolvedOrderId: string | null = null
  try {
    resolvedOrderId = await resolverOrderId(name, data.id, query)
    if (!resolvedOrderId) return

    const { data: orders } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "display_id",
        "currency_code",
        "email",
        "total",
        "shipping_total",
        "metadata",
        "shipping_address.*",
        "billing_address.*",
        "items.*",
        "items.total",
        "payment_collections.payments.*",
        "payment_collections.payments.captures.*",
        "cart.id",
        "cart.metadata",
      ],
      filters: { id: resolvedOrderId },
    })

    const order = orders[0] as OrdenCompleta | undefined
    if (!order) return

    // Solo Chile (CLP). Las tiendas en otros países siguen sin emitir DTE.
    if ((order.currency_code ?? "").toLowerCase() !== "clp") return

    // Ya emitido previamente.
    const existente = extraerResumenDte(order.metadata, "iaerp_dte")
    if (existente && "dte_id" in existente) return

    // Solo emitimos cuando el pago está efectivamente capturado.
    const totalOrden = Math.round(numeroFinito(order.total))
    if (totalOrden <= 0 || montoCapturado(order) < totalOrden) return

    const cfg = obtenerConfigIaErp()
    const payload = construirPayloadDteOrden(order, order.cart?.metadata, cfg.perfilEmisionId)
    if (!payload) return

    const doc = await emitirDte(payload, `medusa_order_${order.id}`)
    const registro: RegistroDteOrden = {
      dte_id: doc.id,
      tipo_dte: doc.tipo_dte,
      folio: doc.folio,
      modo: doc.modo,
      estado_sii: doc.estado_sii,
      fecha_emision: doc.fecha_emision,
      monto_total: doc.monto_total,
      ...(doc.receptor_rut ? { receptor_rut: doc.receptor_rut } : {}),
      ...(doc.receptor_nombre ? { receptor_nombre: doc.receptor_nombre } : {}),
      emitido_en: doc.creado_en || new Date().toISOString(),
    }

    await orderModule.updateOrders(order.id, {
      metadata: {
        ...(order.metadata ?? {}),
        iaerp_dte: registro,
      },
    })

    logger.info(
      `[iaerp-dte] Orden ${order.id}: emitido DTE ${doc.tipo_dte} folio ${doc.folio} (${doc.modo}, ${doc.estado_sii}).`
    )
  } catch (err) {
    // Si otro evento simultáneo (order.placed + payment.captured) ya está emitiendo el mismo Idempotency-Key,
    // no sobreescribimos metadata con estado de error.
    if (err instanceof IaErpError && err.code === "idempotency_in_progress") {
      logger.info(`[iaerp-dte] Emisión concurrente en curso para ${resolvedOrderId ?? data.id}; se omite duplicado.`)
      return
    }

    const isIaErp = err instanceof IaErpError
    const codigo = isIaErp ? err.code : "error_inesperado"
    const detalle = err instanceof Error ? err.message : String(err)
    logger.error(`[iaerp-dte] Error emitiendo DTE en ${name} (${data.id}): ${codigo} — ${detalle}`)

    try {
      const orderId = resolvedOrderId ?? (await resolverOrderId(name, data.id, query))
      if (!orderId) return
      const { data: orders } = await query.graph({
        entity: "order",
        fields: ["id", "metadata"],
        filters: { id: orderId },
      })
      const current = orders[0] as { id: string; metadata?: Record<string, unknown> | null } | undefined
      if (!current) return
      const existente = extraerResumenDte(current.metadata, "iaerp_dte")
      if (existente && "dte_id" in existente) return

      const registroError: RegistroErrorDteOrden = {
        estado: codigo === "datos_factura_incompletos" || codigo === "rut_invalido" ? "pendiente_datos" : "error",
        codigo,
        detalle: detalle.slice(0, 240),
        actualizado_en: new Date().toISOString(),
      }
      await orderModule.updateOrders(current.id, {
        metadata: {
          ...(current.metadata ?? {}),
          iaerp_dte: registroError,
        },
      })
    } catch {
      // evitar cascada si falla la actualización de metadata
    }
  }
}

export const config: SubscriberConfig = {
  event: ["payment.captured", "order.placed"],
}
