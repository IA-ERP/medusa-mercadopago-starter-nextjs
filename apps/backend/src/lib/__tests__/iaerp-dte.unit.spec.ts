/// <reference types="jest" />
import { BigNumber } from "@medusajs/framework/utils"
import {
  IaErpError,
  construirPayloadDteOrden,
  construirPayloadNotaCreditoAnulacion,
  firmarPruebaPedido,
  normalizarRutChileno,
  numeroFinito,
  obtenerConfigIaErp,
  validarSolicitudDte,
  verificarPruebaPedido,
  verificarRateLimit,
  type OrdenParaDte,
  type RegistroDteOrden,
} from "../iaerp-dte"

describe("IA ERP DTE helpers", () => {
  const originalEnv = { ...process.env }

  afterEach(() => {
    process.env = { ...originalEnv }
  })

  it("validates and normalizes Chilean RUTs (6-8 digits, Modulo 11, rejects leading zeros)", () => {
    expect(normalizarRutChileno("76.123.456-0")).toBe("76123456-0")
    expect(normalizarRutChileno("11111111-1")).toBe("11111111-1")
    expect(normalizarRutChileno("66666666-6")).toBe("66666666-6")
    expect(normalizarRutChileno("521.456-4")).toBe("521456-4") // valid 6-digit historical RUT
    expect(normalizarRutChileno("0000000-0")).toBeNull()
    expect(normalizarRutChileno("76.123.456-9")).toBeNull()
    expect(normalizarRutChileno("abc")).toBeNull()
  })

  it("extracts finite numbers from Medusa v2 BigNumber instances, strings, and plain numbers", () => {
    expect(numeroFinito(new BigNumber(19990))).toBe(19990)
    expect(numeroFinito(new BigNumber("4990"))).toBe(4990)
    expect(numeroFinito("12500")).toBe(12500)
    expect(numeroFinito(0)).toBe(0)
    expect(numeroFinito(null)).toBe(0)
    expect(numeroFinito([])).toBe(0)
  })

  it("detects live vs test mode from IAERP_DTE_API_KEY prefix", () => {
    delete process.env.IAERP_DTE_API_KEY
    expect(obtenerConfigIaErp().enabled).toBe(false)

    process.env.IAERP_DTE_API_KEY = "sk_test_1234567890abcdef"
    expect(obtenerConfigIaErp()).toMatchObject({ enabled: true, mode: "test", baseUrl: "https://dte.ia-erp.cl" })

    process.env.IAERP_DTE_API_KEY = "sk_live_1234567890abcdef"
    expect(obtenerConfigIaErp()).toMatchObject({ enabled: true, mode: "live" })

    process.env.IAERP_DTE_API_KEY = "invalid_key"
    expect(obtenerConfigIaErp().enabled).toBe(false)
  })

  it("ignores non-CLP orders cleanly", () => {
    const arsOrder: OrdenParaDte = {
      id: "order_01ARS",
      currency_code: "ars",
      total: new BigNumber(25000),
      items: [{ title: "Polera", quantity: new BigNumber(1), total: new BigNumber(25000) }],
    }
    expect(construirPayloadDteOrden(arsOrder)).toBeNull()
  })

  it("builds Boleta 39 payload from Medusa BigNumber totals with shipping and IVA included", () => {
    const order: OrdenParaDte = {
      id: "order_01CL01",
      display_id: 42,
      currency_code: "clp",
      email: "comprador@ejemplo.cl",
      total: new BigNumber(24980),
      shipping_total: new BigNumber(4990),
      shipping_address: { first_name: "Ana", last_name: "Pérez", address_1: "Providencia 123", city: "Providencia" },
      items: [
        {
          product_title: "Polera Algodón",
          variant_sku: "POL-M",
          quantity: new BigNumber(1),
          total: new BigNumber(19990),
        },
      ],
    }

    const payload = construirPayloadDteOrden(order)
    expect(payload).toEqual({
      tipo_dte: 39,
      precios_incluyen_iva: true,
      forma_pago: 1,
      referencia_externa: "#42 (order_01CL01)",
      despacho: 4990,
      receptor: {
        razon_social: "Ana Pérez",
        email: "comprador@ejemplo.cl",
      },
      items: [{ nombre: "Polera Algodón", cantidad: 1, precio_unitario: 19990, sku: "POL-M" }],
    })
  })

  it("prioritizes order.metadata snapshot over cart.metadata and rejects incomplete Factura requests", () => {
    const order: OrdenParaDte = {
      id: "order_01CL02",
      display_id: 43,
      currency_code: "clp",
      email: "compras@empresa.cl",
      total: new BigNumber(119000),
      shipping_total: new BigNumber(0),
      metadata: {
        iaerp_dte_request: {
          tipo_dte: 33,
          rut: "76.123.456-0",
          razon_social: "Empresa Demo SpA",
          giro: "Comercio al por menor",
          direccion: "Av. Apoquindo 4500",
          comuna: "Las Condes",
        },
      },
      items: [{ title: "Taladro 18V", quantity: new BigNumber(1), total: new BigNumber(119000) }],
    }

    const payload = construirPayloadDteOrden(order, {
      iaerp_dte_request: { tipo_dte: 39 },
    })

    expect(payload?.tipo_dte).toBe(33)
    expect(payload?.receptor).toEqual({
      rut: "76123456-0",
      razon_social: "Empresa Demo SpA",
      giro: "Comercio al por menor",
      direccion: "Av. Apoquindo 4500",
      comuna: "Las Condes",
      email: "compras@empresa.cl",
    })

    expect(() =>
      validarSolicitudDte({ tipo_dte: 33, rut: "66666666-6", razon_social: "X", giro: "Y", direccion: "Z", comuna: "W" })
    ).toThrow(IaErpError)
    expect(() => validarSolicitudDte({ tipo_dte: 33, rut: "76123456-0", razon_social: "Sin giro" })).toThrow(IaErpError)
  })

  it("rejects >59 items when shipping is present instead of silently truncating", () => {
    const items = Array.from({ length: 60 }, (_, idx) => ({
      title: `Item ${idx + 1}`,
      quantity: new BigNumber(1),
      total: new BigNumber(1000),
    }))
    const order: OrdenParaDte = {
      id: "order_01TOO_MANY",
      currency_code: "clp",
      total: new BigNumber(64990),
      shipping_total: new BigNumber(4990),
      items,
    }
    expect(() => construirPayloadDteOrden(order)).toThrow(IaErpError)
  })

  it("builds Nota de Crédito 61 after full refund (even when Medusa post-refund order.total is 0) and requires real RUT", () => {
    const order: OrdenParaDte = {
      id: "order_01CL03",
      currency_code: "clp",
      email: "compras@empresa.cl",
      total: new BigNumber(0), // Medusa v2 subtracts refund credit line from order.total
      shipping_total: new BigNumber(0),
      metadata: {
        iaerp_dte_request: {
          tipo_dte: 33,
          rut: "76123456-0",
          razon_social: "Empresa Demo SpA",
          giro: "Comercio al por menor",
          direccion: "Alameda 100",
          comuna: "Santiago",
        },
      },
      items: [{ title: "Set Brocas", quantity: new BigNumber(1), total: new BigNumber(15000) }],
    }
    const originalFactura: RegistroDteOrden = {
      dte_id: "dte_abc12345",
      tipo_dte: 33,
      folio: 501,
      modo: "test",
      estado_sii: "sandbox_aceptado",
      fecha_emision: "2026-12-01",
      monto_total: 15000,
      receptor_rut: "76123456-0",
      receptor_nombre: "Empresa Demo SpA",
      emitido_en: "2026-12-01T12:00:00Z",
    }

    const nc = construirPayloadNotaCreditoAnulacion(order, originalFactura)
    expect(nc?.tipo_dte).toBe(61)
    expect(nc?.receptor?.rut).toBe("76123456-0")
    expect(nc?.referencias).toEqual([
      {
        tipo_documento_ref: "33",
        folio_ref: "501",
        fecha_ref: "2026-12-01",
        razon_ref: "Devolución total de compra ecommerce",
        codigo_ref: 1,
      },
    ])

    // Anonymous Boleta 39 without real RUT must throw rut_receptor_requerido_nc instead of sending 66666666-6
    const anonOrder: OrdenParaDte = {
      id: "order_01CL04",
      currency_code: "clp",
      total: new BigNumber(0),
      shipping_total: new BigNumber(0),
      items: [{ title: "Polera", quantity: new BigNumber(1), total: new BigNumber(15000) }],
    }
    const anonBoleta: RegistroDteOrden = { ...originalFactura, tipo_dte: 39, receptor_rut: "66666666-6" }
    expect(() => construirPayloadNotaCreditoAnulacion(anonOrder, anonBoleta)).toThrow(IaErpError)
  })

  it("verifies HMAC-SHA256 ephemeral order proof and enforces expiration + rate limit", () => {
    const secret = "test-shared-secret-at-least-32-chars"
    const now = 1_764_600_000
    const proof = firmarPruebaPedido("order_01ABC", "Cliente@Ejemplo.CL", secret, now)

    expect(verificarPruebaPedido(proof, "order_01ABC", "cliente@ejemplo.cl", secret, now + 30)).toBe(true)
    expect(verificarPruebaPedido(proof, "order_01OTHER", "cliente@ejemplo.cl", secret, now + 30)).toBe(false)
    expect(verificarPruebaPedido(proof, "order_01ABC", "otro@ejemplo.cl", secret, now + 30)).toBe(false)
    expect(verificarPruebaPedido(proof, "order_01ABC", "cliente@ejemplo.cl", secret, now + 300)).toBe(false)

    const key = `test-rl-${Date.now()}`
    expect(verificarRateLimit(key, 2)).toBe(true)
    expect(verificarRateLimit(key, 2)).toBe(true)
    expect(verificarRateLimit(key, 2)).toBe(false)
  })
})
