import { getCartId } from "@lib/data/cookies"
import { checkRutLookupRateLimit, iaErpBackendBaseUrl } from "@lib/data/iaerp"
import { NextRequest, NextResponse } from "next/server"

export async function GET(req: NextRequest) {
  const cartId = await getCartId()
  if (!cartId || !/^cart_[A-Za-z0-9]+$/.test(cartId)) {
    return NextResponse.json(
      { code: "cart_required", message: "Debes tener un carro activo para consultar el SII." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    )
  }

  if (!checkRutLookupRateLimit(cartId, 15)) {
    return NextResponse.json(
      { code: "rate_limited", message: "Demasiadas consultas de RUT. Intenta en un minuto." },
      { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "60" } }
    )
  }

  const rut = (req.nextUrl.searchParams.get("rut") ?? "").trim()
  if (!rut || rut.length > 16) {
    return NextResponse.json(
      { code: "rut_invalido", message: "Ingresa un RUT válido." },
      { status: 422, headers: { "Cache-Control": "no-store" } }
    )
  }

  try {
    const upstream = await fetch(
      `${iaErpBackendBaseUrl()}/store/iaerp/contribuyente/${encodeURIComponent(rut)}`,
      {
        headers: {
          "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || "",
          Accept: "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      }
    )
    const body = await upstream.text()
    return new NextResponse(body, {
      status: upstream.status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    })
  } catch {
    return NextResponse.json(
      { code: "iaerp_unavailable", message: "No se pudo consultar el SII en este momento." },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    )
  }
}
