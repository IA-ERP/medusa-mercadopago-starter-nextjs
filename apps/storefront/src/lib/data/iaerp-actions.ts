"use server"

import { revalidateTag } from "next/cache"
import { getAuthHeaders, getCacheTag, getCartId } from "./cookies"
import { iaErpBackendBaseUrl, type TaxDocumentRequest } from "./iaerp"

export async function saveTaxDocumentRequest(
  solicitud: TaxDocumentRequest
): Promise<{ ok: true; solicitud: TaxDocumentRequest } | { ok: false; message: string }> {
  const cartId = await getCartId()
  if (!cartId) {
    return { ok: false, message: "No se encontró un carro activo." }
  }

  try {
    const res = await fetch(
      `${iaErpBackendBaseUrl()}/store/iaerp/carritos/${encodeURIComponent(cartId)}/solicitud`,
      {
        method: "POST",
        headers: {
          "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || "",
          ...(await getAuthHeaders()),
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(solicitud),
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      }
    )

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean
      solicitud?: TaxDocumentRequest
      message?: string
    }

    if (!res.ok) {
      return { ok: false, message: data.message || "Revisa los datos tributarios ingresados." }
    }

    const cartCacheTag = await getCacheTag("carts")
    if (cartCacheTag) {
      revalidateTag(cartCacheTag, { expire: 0 })
    }

    return { ok: true, solicitud: data.solicitud ?? solicitud }
  } catch {
    return { ok: false, message: "No pudimos guardar los datos de facturación. Inténtalo nuevamente." }
  }
}
