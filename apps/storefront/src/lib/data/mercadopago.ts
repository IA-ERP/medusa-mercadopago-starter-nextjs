"use server"

import { HttpTypes } from "@medusajs/types"
import {
  getApprovalUrl,
  getMercadoPagoSession,
} from "@ia-erp/medusa-mercadopago-storefront/core"
import { initiatePaymentSession, retrieveCart } from "./cart"

const CAMPOS =
  "id,total,currency_code,*payment_collection,*payment_collection.payment_sessions"

/**
 * Returns the Mercado Pago Checkout Pro URL for the current cart. If the cart total changed since the
 * payment session was created, the session is refreshed first so the customer pays the right amount.
 */
export async function getMercadoPagoCheckoutUrl(): Promise<string> {
  const cart = await retrieveCart(undefined, CAMPOS)

  if (!cart) {
    throw new Error("No cart found")
  }

  const session = getMercadoPagoSession(cart)

  if (!session) {
    throw new Error("Select Mercado Pago as the payment method again")
  }

  let url = getApprovalUrl(cart)

  if (!url || Number(session.amount) !== Number(cart.total)) {
    const { payment_collection } = await initiatePaymentSession(
      cart as HttpTypes.StoreCart,
      { provider_id: session.provider_id }
    )
    url = getApprovalUrl({ ...cart, payment_collection })
  }

  if (!url) {
    throw new Error("Mercado Pago did not return a checkout URL")
  }

  return url
}
