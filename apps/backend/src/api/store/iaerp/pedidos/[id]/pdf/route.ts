import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  IaErpError,
  descargarPdfDte,
  extraerResumenDte,
  iaerpDteHabilitado,
  obtenerConfigIaErp,
  verificarPruebaPedido,
  verificarRateLimit,
} from "../../../../../../lib/iaerp-dte"

/**
 * Descarga el PDF timbrado del DTE asociado a una orden.
 * Exige sesión autenticada del cliente dueño de la orden O cabecera HMAC efímera `x-iaerp-order-proof`
 * firmada server-side por el storefront con `IAERP_STOREFRONT_SECRET`.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")

  if (!iaerpDteHabilitado()) {
    return res.status(404).json({ code: "iaerp_no_configurado", message: "Facturación IA ERP no habilitada." })
  }

  const remoteAddr = req.socket?.remoteAddress || "unknown"
  if (!verificarRateLimit(`pedido:pdf:${remoteAddr}`, 30)) {
    res.setHeader("Retry-After", "60")
    return res.status(429).json({ code: "rate_limited", message: "Demasiadas descargas. Intenta en un minuto." })
  }

  const orderId = req.params.id ?? ""
  if (!/^order_[A-Za-z0-9]+$/.test(orderId)) {
    return res.status(400).json({ code: "order_id_invalido", message: "Identificador de pedido inválido." })
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "customer_id", "email", "metadata"],
    filters: { id: orderId },
  })
  const order = data[0] as
    | { id: string; customer_id?: string | null; email?: string | null; metadata?: Record<string, unknown> | null }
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
    return res.status(403).json({ code: "forbidden", message: "No autorizado para descargar este documento." })
  }

  const dte = extraerResumenDte(order.metadata, "iaerp_dte")
  if (!dte || !("dte_id" in dte)) {
    return res.status(404).json({ code: "dte_no_emitido", message: "El documento tributario aún no está disponible." })
  }

  try {
    const { bytes } = await descargarPdfDte(dte.dte_id)
    const nombreArchivo = `dte-${dte.tipo_dte}-folio-${dte.folio}.pdf`
    res.setHeader("Content-Type", "application/pdf")
    res.setHeader("Content-Disposition", `inline; filename="${nombreArchivo}"`)
    res.setHeader("X-Content-Type-Options", "nosniff")
    return res.status(200).send(bytes)
  } catch (err) {
    if (err instanceof IaErpError) {
      return res.status(err.status).json({ code: err.code, message: err.message })
    }
    return res.status(502).json({ code: "pdf_unavailable", message: "No se pudo descargar el PDF desde IA ERP." })
  }
}
