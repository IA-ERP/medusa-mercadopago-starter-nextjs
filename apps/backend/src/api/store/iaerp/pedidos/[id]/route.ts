import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  extraerResumenDte,
  iaerpDteHabilitado,
  obtenerConfigIaErp,
  verificarPruebaPedido,
  verificarRateLimit,
} from "../../../../../lib/iaerp-dte"

/**
 * Devuelve el estado del documento tributario emitido para un pedido.
 * Requiere autorización: sesión del cliente dueño de la orden O prueba HMAC efímera (`x-iaerp-order-proof`)
 * firmada por el servidor del storefront con `IAERP_STOREFRONT_SECRET`.
 * Nunca expone detalles internos de error ni datos sensibles del receptor.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")

  if (!iaerpDteHabilitado()) {
    return res.json({ enabled: false, dte: null, nc: null })
  }

  const remoteAddr = req.socket?.remoteAddress || "unknown"
  if (!verificarRateLimit(`pedido:estado:${remoteAddr}`, 60)) {
    res.setHeader("Retry-After", "60")
    return res.status(429).json({ code: "rate_limited", message: "Demasiadas consultas." })
  }

  const orderId = req.params.id ?? ""
  if (!/^order_[A-Za-z0-9]+$/.test(orderId)) {
    return res.status(400).json({ code: "order_id_invalido", message: "Identificador de pedido inválido." })
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "customer_id", "email", "currency_code", "metadata"],
    filters: { id: orderId },
  })
  const order = data[0] as
    | {
        id: string
        customer_id?: string | null
        email?: string | null
        currency_code?: string
        metadata?: Record<string, unknown> | null
      }
    | undefined
  if (!order) {
    return res.status(404).json({ code: "order_not_found", message: "Pedido no encontrado." })
  }

  const actorId = req.auth_context?.actor_id
  const proofHeader = typeof req.headers["x-iaerp-order-proof"] === "string" ? req.headers["x-iaerp-order-proof"] : undefined
  const cfg = obtenerConfigIaErp()
  const autorizadoPorCliente = Boolean(actorId && order.customer_id && actorId === order.customer_id)
  const autorizadoPorPrueba = verificarPruebaPedido(proofHeader, order.id, order.email, cfg.storefrontSecret)

  if (!autorizadoPorCliente && !autorizadoPorPrueba) {
    return res.status(403).json({ code: "forbidden", message: "No autorizado para consultar este documento." })
  }

  const dte = extraerResumenDte(order.metadata, "iaerp_dte")
  const nc = extraerResumenDte(order.metadata, "iaerp_dte_nc")

  return res.json({
    enabled: (order.currency_code ?? "").toLowerCase() === "clp",
    dte:
      dte && "dte_id" in dte
        ? {
            tipo_dte: dte.tipo_dte,
            folio: dte.folio,
            modo: dte.modo,
            estado_sii: dte.estado_sii,
            fecha_emision: dte.fecha_emision,
            monto_total: dte.monto_total,
          }
        : dte
          ? { estado: dte.estado, codigo: dte.codigo }
          : null,
    nc:
      nc && "dte_id" in nc
        ? {
            tipo_dte: nc.tipo_dte,
            folio: nc.folio,
            modo: nc.modo,
            estado_sii: nc.estado_sii,
            fecha_emision: nc.fecha_emision,
          }
        : null,
  })
}
