import { getAuthHeaders, getRecentOrderEmail } from "@lib/data/cookies"
import { iaErpBackendBaseUrl, signIaErpOrderProof } from "@lib/data/iaerp"
import { NextRequest, NextResponse } from "next/server"

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  if (!/^order_[A-Za-z0-9]+$/.test(id)) {
    return new NextResponse("Pedido inválido", { status: 400 })
  }

  const authHeaders = await getAuthHeaders()
  const recentEmail = await getRecentOrderEmail(id)
  const proof = recentEmail ? signIaErpOrderProof(id, recentEmail) : null

  if (!("authorization" in authHeaders) && !proof) {
    return new NextResponse("No autorizado para descargar este documento.", {
      status: 403,
      headers: { "Cache-Control": "private, no-store" },
    })
  }

  try {
    const upstream = await fetch(`${iaErpBackendBaseUrl()}/store/iaerp/pedidos/${encodeURIComponent(id)}/pdf`, {
      headers: {
        "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || "",
        ...authHeaders,
        ...(proof ? { "x-iaerp-order-proof": proof } : {}),
        Accept: "application/pdf",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    })

    if (!upstream.ok) {
      return new NextResponse("Documento tributario no disponible todavía.", {
        status: upstream.status,
        headers: { "Cache-Control": "private, no-store" },
      })
    }

    const bytes = await upstream.arrayBuffer()
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": upstream.headers.get("content-disposition") || `inline; filename="${id}.pdf"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch {
    return new NextResponse("No se pudo obtener el PDF tributario.", { status: 502 })
  }
}
