import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { obtenerConfigIaErp } from "../../../../lib/iaerp-dte"

/**
 * Informa al storefront si la facturación electrónica con IA ERP está habilitada en el backend.
 * Nunca expone la llave `IAERP_DTE_API_KEY`.
 */
export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  const cfg = obtenerConfigIaErp()
  res.setHeader("Cache-Control", "no-store")
  return res.json({
    enabled: cfg.enabled,
    mode: cfg.mode,
  })
}
