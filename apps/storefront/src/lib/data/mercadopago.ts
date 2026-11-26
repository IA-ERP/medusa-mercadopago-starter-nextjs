"use server"

import { sdk } from "@lib/config"
import { HttpTypes } from "@medusajs/types"
import { ensureMercadoPagoSession } from "@ia-erp/medusa-mercadopago-storefront/core"
import { initiatePaymentSession } from "./cart"
import { getAuthHeaders, getCartId } from "./cookies"

/**
 * Returns the Mercado Pago Checkout Pro URL for the current cart. The cart is read fresh (no cache) and
 * the payment session is reused only if it still matches the cart's total and currency; otherwise it is
 * created again so the customer always pays the current amount.
 */
export async function getMercadoPagoCheckoutUrl(): Promise<string> {
  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("No cart found")
  }

  const { cart } = await sdk.client.fetch<HttpTypes.StoreCartResponse>(
    `/store/carts/${cartId}`,
    {
      method: "GET",
      query: {
        fields:
          "id,total,currency_code,completed_at,*payment_collection,*payment_collection.payment_sessions",
      },
      headers: { ...(await getAuthHeaders()) },
      cache: "no-store",
    }
  )

  const { approvalUrl } = await ensureMercadoPagoSession({
    cart,
    sdk: {
      store: {
        payment: {
          initiatePaymentSession: (c, body) =>
            initiatePaymentSession(c as HttpTypes.StoreCart, body),
        },
      },
    },
  })

  return approvalUrl
}
