import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  IaErpError,
  construirPayloadNotaCreditoAnulacion,
  emitirDte,
  extraerResumenDte,
  iaerpDteHabilitado,
  numeroFinito,
  obtenerConfigIaErp,
  type OrdenParaDte,
  type RegistroDteOrden,
  type RegistroErrorDteOrden,
} from "../lib/iaerp-dte"

type OrdenConReembolsos = OrdenParaDte & {
  cart?: { id?: string; metadata?: Record<string, unknown> | null } | null
  payment_collections?: Array<{
    payments?: Array<{
      refunds?: Array<{ amount?: unknown }> | null
    }> | null
  }> | null
}

function totalReembolsado(order: OrdenConReembolsos): number {
  let total = 0
  for (const pc of order.payment_collections ?? []) {
    for (const p of pc.payments ?? []) {
      for (const r of p.refunds ?? []) {
        total += numeroFinito(r.amount)
      }
    }
  }
  return Math.round(total)
}

export default async function iaerpDteRefundSubscriber({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  if (!iaerpDteHabilitado() || !data?.id) return

  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const orderModule = container.resolve(Modules.ORDER)

  let orderId: string | undefined
  try {
    const { data: payments } = await query.graph({
      entity: "payment",
      fields: ["id", "payment_collection.order.id"],
      filters: { id: data.id },
    })
    orderId = (payments[0] as { payment_collection?: { order?: { id?: string } } } | undefined)
      ?.payment_collection?.order?.id
    if (!orderId) return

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
        "cart.id",
        "cart.metadata",
        "payment_collections.payments.refunds.*",
      ],
      filters: { id: orderId },
    })

    const order = orders[0] as OrdenConReembolsos | undefined
    if (!order || (order.currency_code ?? "").toLowerCase() !== "clp") return

    const dteOriginal = extraerResumenDte(order.metadata, "iaerp_dte")
    if (!dteOriginal || !("dte_id" in dteOriginal)) return

    const ncExistente = extraerResumenDte(order.metadata, "iaerp_dte_nc")
    if (ncExistente && "dte_id" in ncExistente) return

    // Emite Nota de Crédito 61 automática sólo en reembolso total (anulación completa del documento).
    if (totalReembolsado(order) < dteOriginal.monto_total) return

    const cfg = obtenerConfigIaErp()
    const payload = construirPayloadNotaCreditoAnulacion(
      order,
      dteOriginal,
      order.cart?.metadata,
      cfg.perfilEmisionId
    )
    if (!payload) return

    const nc = await emitirDte(payload, `medusa_nc_${order.id}`)
    const registroNc: RegistroDteOrden = {
      dte_id: nc.id,
      tipo_dte: nc.tipo_dte,
      folio: nc.folio,
      modo: nc.modo,
      estado_sii: nc.estado_sii,
      fecha_emision: nc.fecha_emision,
      monto_total: nc.monto_total,
      ...(nc.receptor_rut ? { receptor_rut: nc.receptor_rut } : {}),
      ...(nc.receptor_nombre ? { receptor_nombre: nc.receptor_nombre } : {}),
      emitido_en: nc.creado_en || new Date().toISOString(),
    }

    await orderModule.updateOrders(order.id, {
      metadata: {
        ...(order.metadata ?? {}),
        iaerp_dte_nc: registroNc,
      },
    })

    logger.info(
      `[iaerp-dte] Orden ${order.id}: emitida Nota de Crédito 61 folio ${nc.folio} anulando DTE ${dteOriginal.tipo_dte} #${dteOriginal.folio}.`
    )
  } catch (err) {
    if (err instanceof IaErpError && err.code === "idempotency_in_progress") return

    const codigo = err instanceof IaErpError ? err.code : "error_inesperado"
    const detalle = err instanceof Error ? err.message : String(err)
    logger.warn(`[iaerp-dte] Nota de Crédito pendiente/error en payment.refunded (${data.id}): ${codigo} — ${detalle}`)

    if (orderId) {
      try {
        const { data: orders } = await query.graph({
          entity: "order",
          fields: ["id", "metadata"],
          filters: { id: orderId },
        })
        const current = orders[0] as { id: string; metadata?: Record<string, unknown> | null } | undefined
        if (!current) return
        const ncExistente = extraerResumenDte(current.metadata, "iaerp_dte_nc")
        if (ncExistente && "dte_id" in ncExistente) return

        const registroError: RegistroErrorDteOrden = {
          estado: codigo === "rut_receptor_requerido_nc" ? "pendiente_datos" : "error",
          codigo,
          detalle: detalle.slice(0, 240),
          actualizado_en: new Date().toISOString(),
        }
        await orderModule.updateOrders(current.id, {
          metadata: {
            ...(current.metadata ?? {}),
            iaerp_dte_nc: registroError,
          },
        })
      } catch {
        // evitar cascada
      }
    }
  }
}

export const config: SubscriberConfig = {
  event: "payment.refunded",
}
