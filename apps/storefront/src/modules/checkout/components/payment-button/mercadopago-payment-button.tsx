"use client"

import { getMercadoPagoCheckoutUrl } from "@lib/data/mercadopago"
import { Button } from "@modules/common/components/ui"
import { useEffect, useState } from "react"
import ErrorMessage from "../error-message"

type MercadoPagoPaymentButtonProps = {
  notReady: boolean
  "data-testid"?: string
}

// Sends the customer to Mercado Pago Checkout Pro. They come back to /api/mercadopago-return, which
// places the order (or shows that the payment is pending, e.g. cash vouchers).
const MercadoPagoPaymentButton = ({
  notReady,
  "data-testid": dataTestId,
}: MercadoPagoPaymentButtonProps) => {
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Coming back with the browser's back button restores the page from cache: release the button.
  useEffect(() => {
    const reset = () => setSubmitting(false)
    window.addEventListener("pageshow", reset)
    return () => window.removeEventListener("pageshow", reset)
  }, [])

  const handlePayment = async () => {
    setSubmitting(true)
    setErrorMessage(null)

    try {
      const url = await getMercadoPagoCheckoutUrl()
      window.location.assign(url)
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err))
      setSubmitting(false)
    }
  }

  return (
    <>
      <Button
        disabled={notReady}
        isLoading={submitting}
        onClick={handlePayment}
        size="large"
        data-testid={dataTestId}
      >
        Pay with Mercado Pago
      </Button>
      <ErrorMessage
        error={errorMessage}
        data-testid="mercadopago-payment-error-message"
      />
    </>
  )
}

export default MercadoPagoPaymentButton
