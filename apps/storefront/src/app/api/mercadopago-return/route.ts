import { sdk } from "@lib/config"
import { placeOrder } from "@lib/data/cart"
import { getAuthHeaders, getCartId } from "@lib/data/cookies"
import { isMercadoPago } from "@lib/constants"
import { HttpTypes } from "@medusajs/types"
import { unstable_rethrow } from "next/navigation"
import { NextRequest, NextResponse } from "next/server"

// Mercado Pago sends the customer back here (return_url of the backend provider:
// `${STOREFRONT_URL}/api/mercadopago-return?session={session_id}`). The cart cookie is SameSite=Lax, so
// it arrives with this top-level redirect. Placing the order redirects to the confirmation page; if
// Mercado Pago has not approved the payment yet (cash vouchers, or the webhook is still on its way),
// the customer waits on /checkout/mercadopago, which retries here.
const MAX_INTENTOS = 12

export async function GET(req: NextRequest) {
  const { origin, searchParams } = req.nextUrl
  const sessionId = searchParams.get("session") ?? ""
  const intento = Math.max(0, Number(searchParams.get("intento") ?? 0) || 0)
  const cartId = await getCartId()

  const esperar = (cc: string, estado: string) => {
    const pref = cc ? `/${cc}` : ""
    const params = new URLSearchParams({ session: sessionId, intento: String(intento + 1), estado })
    return NextResponse.redirect(`${origin}${pref}/checkout/mercadopago?${params}`)
  }

  if (!cartId) {
    // Another browser (e.g. the Mercado Pago app): the webhook will still place the order.
    return NextResponse.redirect(`${origin}/checkout/mercadopago?estado=sin-carro`)
  }

  if (!/^payses_[A-Za-z0-9]+$/.test(sessionId)) {
    return NextResponse.redirect(`${origin}/cart`)
  }

  const leerCarro = async () =>
    sdk.client
      .fetch<HttpTypes.StoreCartResponse>(`/store/carts/${cartId}`, {
        method: "GET",
        query: {
          fields:
            "id,completed_at,*shipping_address,*region.countries,*payment_collection.payment_sessions",
        },
        headers: { ...(await getAuthHeaders()) },
        cache: "no-store",
      })
      .then(({ cart }) => cart)
      .catch(() => null)

  const cart = await leerCarro()
  const sesion = cart?.payment_collection?.payment_sessions?.find(
    (s) => isMercadoPago(s.provider_id) && s.data?.session_id === sessionId
  )
  const cc = (
    cart?.shipping_address?.country_code ??
    cart?.region?.countries?.[0]?.iso_2 ??
    ""
  ).toLowerCase()
  const prefijo = cc ? `/${cc}` : ""

  if (!cart || !sesion) {
    return NextResponse.redirect(`${origin}${prefijo}/cart`)
  }

  try {
    // Redirects to /[countryCode]/order/[id]/confirmed when the payment is approved.
    await placeOrder(cart.id)
  } catch (error) {
    unstable_rethrow(error)
  }

  // Not placed: read what Mercado Pago reported for the session.
  const despues = await leerCarro()
  const actual = despues?.payment_collection?.payment_sessions?.find(
    (s) => isMercadoPago(s.provider_id) && s.data?.session_id === sessionId
  )
  const estado = String(actual?.data?.status ?? "")

  // Lost payment: back to the payment step to try again.
  if (
    ["rejected", "cancelled", "refunded", "charged_back"].includes(estado) ||
    actual?.status === "error" ||
    actual?.status === "canceled"
  ) {
    return NextResponse.redirect(`${origin}${prefijo}/checkout?step=payment&mp_error=1`)
  }

  // Approved by Mercado Pago but Medusa could not place the order (stock, shipping, amount…): after a
  // few tries for the webhook race, say so instead of waiting.
  if ((estado === "approved" || estado === "authorized") && intento >= 3) {
    return esperar(cc, "error-pedido")
  }

  if (intento >= MAX_INTENTOS) {
    return esperar(cc, "pendiente")
  }

  return esperar(cc, actual?.data?.status_detail === "pending_waiting_payment" ? "pendiente" : "procesando")
}
