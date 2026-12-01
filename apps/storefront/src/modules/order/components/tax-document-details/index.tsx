import { getOrderDteStatus, signIaErpOrderProof } from "@lib/data/iaerp"
import { getAuthHeaders, getRecentOrderEmail } from "@lib/data/cookies"
import { Heading, Text } from "@modules/common/components/ui"
import Divider from "@modules/common/components/divider"

type Props = {
  orderId: string
}

export default async function TaxDocumentDetails({ orderId }: Props) {
  const status = await getOrderDteStatus(orderId)
  if (!status?.enabled) return null

  const authHeaders = await getAuthHeaders()
  const recentEmail = await getRecentOrderEmail(orderId)
  const canDownloadPdf = Boolean(
    "authorization" in authHeaders || (recentEmail && signIaErpOrderProof(orderId, recentEmail))
  )

  const emitted = status.dte && "folio" in status.dte ? status.dte : null
  const err = status.dte && "estado" in status.dte ? status.dte : null
  const label = (tipo: number) => (tipo === 33 ? "Factura electrónica" : "Boleta electrónica")

  return (
    <div>
      <Heading level="h2" className="flex flex-row items-center gap-x-2 text-2xl-regular my-4">
        Documento tributario (SII)
        {emitted?.modo === "test" && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
            Sandbox
          </span>
        )}
      </Heading>
      {emitted ? (
        <div className="flex flex-col gap-y-2">
          <Text className="txt-medium-plus text-ui-fg-base">
            {label(emitted.tipo_dte)} N° {emitted.folio}
          </Text>
          <Text className="txt-medium text-ui-fg-subtle">
            Emitido el {emitted.fecha_emision} · Estado: {emitted.estado_sii}
          </Text>
          {canDownloadPdf && (
            <div className="mt-2">
              <a
                href={`/api/iaerp/orders/${encodeURIComponent(orderId)}/pdf`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center rounded-md bg-ui-bg-interactive px-4 py-2 text-small-semi text-white hover:opacity-90"
              >
                Descargar PDF tributario
              </a>
            </div>
          )}
        </div>
      ) : err ? (
        <Text className="txt-medium text-ui-fg-subtle">
          Tu documento tributario está en revisión ({err.codigo}). Te lo enviaremos por correo en cuanto quede emitido.
        </Text>
      ) : (
        <Text className="txt-medium text-ui-fg-subtle">
          Estamos emitiendo tu documento tributario electrónico. Recarga esta página en unos segundos para ver el folio.
        </Text>
      )}
      <Divider className="mt-8" />
    </div>
  )
}
