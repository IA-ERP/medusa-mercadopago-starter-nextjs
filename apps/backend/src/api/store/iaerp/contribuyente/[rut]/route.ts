import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  IaErpError,
  consultarContribuyente,
  iaerpDteHabilitado,
  verificarRateLimit,
} from "../../../../../lib/iaerp-dte"

/**
 * Proxy autenticado server-side hacia `GET /v1/contribuyente/{rut}` en https://dte.ia-erp.cl.
 * Usa `req.socket.remoteAddress` (sin confiar en `X-Forwarded-For` no verificado) + techo global defensivo.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")

  if (!iaerpDteHabilitado()) {
    return res.status(404).json({ code: "iaerp_no_configurado", message: "Facturación IA ERP no habilitada." })
  }

  const remoteAddr = req.socket?.remoteAddress || "unknown"
  const dentroDeLimite =
    verificarRateLimit(`contribuyente:addr:${remoteAddr}`, 40) &&
    verificarRateLimit("contribuyente:global", 90)
  if (!dentroDeLimite) {
    res.setHeader("Retry-After", "60")
    return res.status(429).json({ code: "rate_limited", message: "Demasiadas consultas de RUT. Intenta en un minuto." })
  }

  try {
    const data = await consultarContribuyente(req.params.rut ?? "")
    return res.json(data)
  } catch (err) {
    if (err instanceof IaErpError) {
      return res.status(err.status).json({ code: err.code, message: err.message })
    }
    return res.status(502).json({ code: "iaerp_unavailable", message: "No se pudo consultar el RUT en el SII." })
  }
}
