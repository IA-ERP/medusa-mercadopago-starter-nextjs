import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { IaErpError, iaerpDteHabilitado, validarSolicitudDte } from "../../../../../../lib/iaerp-dte"

/**
 * Valida y guarda la preferencia tributaria del comprador (Boleta 39 o Factura 33 con RUT verificado)
 * en `cart.metadata.iaerp_dte_request`. Bloquea carros completados y carros pertenecientes a otro cliente.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")

  if (!iaerpDteHabilitado()) {
    return res.status(404).json({ code: "iaerp_no_configurado", message: "Facturación IA ERP no habilitada." })
  }

  const cartId = req.params.id ?? ""
  if (!/^cart_[A-Za-z0-9]+$/.test(cartId)) {
    return res.status(400).json({ code: "cart_id_invalido", message: "Identificador de carro inválido." })
  }

  try {
    const solicitud = validarSolicitudDte(req.body)
    const cartModule = req.scope.resolve(Modules.CART)
    const cart = await cartModule
      .retrieveCart(cartId, { select: ["id", "metadata", "completed_at", "customer_id"] })
      .catch(() => null)
    if (!cart) {
      return res.status(404).json({ code: "cart_not_found", message: "Carro no encontrado." })
    }
    if (cart.completed_at) {
      return res.status(409).json({
        code: "cart_completed",
        message: "El carro ya fue completado y no se puede modificar su documento tributario.",
      })
    }
    if (cart.customer_id && req.auth_context?.actor_id !== cart.customer_id) {
      return res.status(403).json({ code: "forbidden", message: "No autorizado para modificar este carro." })
    }

    await cartModule.updateCarts(cartId, {
      metadata: {
        ...(cart.metadata ?? {}),
        iaerp_dte_request: solicitud,
      },
    })

    return res.json({ ok: true, solicitud })
  } catch (err) {
    if (err instanceof IaErpError) {
      return res.status(err.status).json({ code: err.code, message: err.message })
    }
    return res.status(500).json({ code: "error_interno", message: "No se pudo guardar la solicitud tributaria." })
  }
}
