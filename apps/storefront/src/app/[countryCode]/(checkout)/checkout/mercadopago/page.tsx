import { Metadata } from "next"
import Link from "next/link"

export const metadata: Metadata = {
  title: "Mercado Pago",
}

type Props = {
  params: Promise<{ countryCode: string }>
  searchParams: Promise<{ session?: string; intento?: string; estado?: string }>
}

// Shown while Mercado Pago confirms the payment. "procesando" retries automatically through
// /api/mercadopago-return; "pendiente" means the customer still has to pay (e.g. a cash voucher) or
// Mercado Pago is reviewing it: the webhook will place the order when it is approved.
export default async function MercadoPagoReturn({ params, searchParams }: Props) {
  const { countryCode } = await params
  const { session, intento, estado } = await searchParams
  const procesando = estado === "procesando" && !!session

  const reintento = procesando
    ? `/api/mercadopago-return?${new URLSearchParams({ session: session!, intento: intento ?? "1" })}`
    : null

  return (
    <div className="content-container flex flex-col items-center gap-y-4 py-24 text-center">
      {reintento && <meta httpEquiv="refresh" content={`4;url=${reintento}`} />}
      <h1 className="text-2xl-semi">
        {procesando
          ? "Confirming your payment…"
          : estado === "error-pedido"
            ? "We could not complete your order"
            : "Your payment is pending"}
      </h1>
      <p className="text-base-regular text-ui-fg-subtle max-w-md">
        {procesando
          ? "Mercado Pago is confirming your payment. This page updates on its own."
          : estado === "error-pedido"
            ? "Mercado Pago approved your payment, but the store could not create the order. Please contact the store with your Mercado Pago receipt."
            : estado === "sin-carro"
            ? "We received your payment from Mercado Pago. You will get the order confirmation by email as soon as it is approved."
            : "If you chose to pay in cash, complete the payment with the voucher from Mercado Pago. We will confirm your order by email as soon as Mercado Pago approves it."}
      </p>
      {reintento ? (
        <Link href={reintento} className="txt-medium text-ui-fg-interactive underline">
          Check now
        </Link>
      ) : (
        <Link href={`/${countryCode}`} className="txt-medium text-ui-fg-interactive underline">
          Back to the store
        </Link>
      )}
    </div>
  )
}
