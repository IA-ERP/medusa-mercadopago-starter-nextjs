import { listCartShippingMethods } from "@lib/data/fulfillment"
import { getIaErpStatus } from "@lib/data/iaerp"
import { listCartPaymentMethods } from "@lib/data/payment"
import { HttpTypes } from "@medusajs/types"
import Addresses from "@modules/checkout/components/addresses"
import Payment from "@modules/checkout/components/payment"
import Review from "@modules/checkout/components/review"
import Shipping from "@modules/checkout/components/shipping"
import TaxDocument from "@modules/checkout/components/tax-document"
import { TaxDocumentProvider } from "@modules/checkout/components/tax-document/context"

export default async function CheckoutForm({
  cart,
  customer,
}: {
  cart: HttpTypes.StoreCart | null
  customer: HttpTypes.StoreCustomer | null
}) {
  if (!cart) {
    return null
  }

  const [shippingMethods, paymentMethods, iaErpStatus] = await Promise.all([
    listCartShippingMethods(cart.id),
    listCartPaymentMethods(cart.region?.id ?? ""),
    getIaErpStatus(),
  ])

  if (!shippingMethods || !paymentMethods) {
    return null
  }

  const isChileClp = cart.currency_code?.toLowerCase() === "clp"

  return (
    <TaxDocumentProvider>
      <div className="w-full grid grid-cols-1 gap-y-8">
        <Addresses cart={cart} customer={customer} />

        {iaErpStatus.enabled && isChileClp && (
          <TaxDocument cart={cart} mode={iaErpStatus.mode} />
        )}

        <Shipping cart={cart} availableShippingMethods={shippingMethods} />

        <Payment cart={cart} availablePaymentMethods={paymentMethods} />

        <Review cart={cart} />
      </div>
    </TaxDocumentProvider>
  )
}
