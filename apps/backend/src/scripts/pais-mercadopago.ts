/**
 * Deja la tienda de ejemplo lista para vender en un país de Mercado Pago:
 *
 *   pnpm --filter @dtc/backend exec medusa exec ./src/scripts/pais-mercadopago.ts cl
 *
 * Crea la región del país con su moneda y el proveedor pp_mercadopago_<país>, agrega la moneda a la tienda y el
 * país a la zona de despacho, y pone precios de ejemplo en esa moneda a los productos y envíos que no los tengan.
 * Se puede repetir: no duplica nada ni cambia precios que ya existan.
 *
 * Los precios son de ejemplo (el precio en euros por un factor redondo), no un tipo de cambio: ajústelos en el admin.
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createRegionsWorkflow, updateStoresWorkflow } from "@medusajs/medusa/core-flows"

const PAISES: Record<string, { nombre: string; moneda: string; factor: number }> = {
  ar: { nombre: "Argentina", moneda: "ars", factor: 1500 },
  br: { nombre: "Brasil", moneda: "brl", factor: 6 },
  cl: { nombre: "Chile", moneda: "clp", factor: 1000 },
  co: { nombre: "Colombia", moneda: "cop", factor: 4500 },
  mx: { nombre: "México", moneda: "mxn", factor: 20 },
  pe: { nombre: "Perú", moneda: "pen", factor: 4 },
  uy: { nombre: "Uruguay", moneda: "uyu", factor: 45 },
}

type Precio = { currency_code?: string | null; amount?: number | null }
type ConPrecios = { id: string; prices?: Precio[] | null }

export default async function paisMercadoPago({ container, args }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const pricing = container.resolve(Modules.PRICING)
  const fulfillment = container.resolve(Modules.FULFILLMENT)

  const pais = (args?.[0] ?? "").toLowerCase()
  const datos = PAISES[pais]
  if (!datos) throw new Error(`Indique el país: ${Object.keys(PAISES).join(", ")}`)
  const { nombre, moneda, factor } = datos

  // Moneda de la tienda.
  const { data: [store] } = await query.graph({ entity: "store", fields: ["id", "supported_currencies.*"] })
  const monedas = ((store.supported_currencies ?? []) as Array<{ currency_code: string; is_default?: boolean } | null | undefined>)
    .filter((m): m is { currency_code: string; is_default?: boolean } => !!m)
  if (!monedas.some((m) => m.currency_code === moneda)) {
    await updateStoresWorkflow(container).run({
      input: {
        selector: { id: store.id },
        update: {
          supported_currencies: [
            ...monedas.map((m) => ({ currency_code: m.currency_code, is_default: m.is_default })),
            { currency_code: moneda, is_default: false },
          ],
        },
      },
    })
    logger.info(`Moneda ${moneda.toUpperCase()} agregada a la tienda.`)
  }

  // Región del país, con Mercado Pago como medio de pago.
  const { data: regiones } = await query.graph({ entity: "region", fields: ["id", "name", "countries.iso_2"] })
  const existente = regiones.find((r) =>
    ((r.countries ?? []) as Array<{ iso_2?: string } | null | undefined>).some((c) => c?.iso_2 === pais)
  )
  if (existente) {
    logger.info(`La región «${existente.name}» ya incluye ${nombre}: habilite Mercado Pago en ella desde el admin si falta.`)
  } else {
    await createRegionsWorkflow(container).run({
      input: {
        regions: [{ name: nombre, currency_code: moneda, countries: [pais], payment_providers: [`pp_mercadopago_${pais}`] }],
      },
    })
    logger.info(`Región ${nombre} creada (${moneda.toUpperCase()}, pp_mercadopago_${pais}).`)
  }

  // Despacho al país: se agrega a las zonas de servicio que existan.
  const zonas = await fulfillment.listServiceZones({}, { relations: ["geo_zones"] })
  for (const zona of zonas) {
    if (zona.geo_zones.some((g) => g.country_code === pais)) continue
    await fulfillment.createGeoZones({ service_zone_id: zona.id, type: "country", country_code: pais })
    logger.info(`${nombre} agregado a la zona de despacho «${zona.name}».`)
  }

  // Precios de ejemplo en la moneda del país, a partir del precio en euros.
  const agregar = async (conjuntos: ConPrecios[]) => {
    let n = 0
    for (const { id, prices } of conjuntos) {
      if (!prices || prices.some((p) => p.currency_code === moneda)) continue
      const eur = prices.find((p) => p.currency_code === "eur") ?? prices[0]
      if (typeof eur?.amount !== "number") continue
      await pricing.addPrices({ priceSetId: id, prices: [{ currency_code: moneda, amount: Math.round(eur.amount * factor) }] })
      n++
    }
    return n
  }
  const { data: variantes } = await query.graph({
    entity: "product_variant",
    fields: ["id", "price_set.id", "price_set.prices.currency_code", "price_set.prices.amount"],
  })
  const { data: envios } = await query.graph({
    entity: "shipping_option",
    fields: ["id", "price_set_link.price_set_id"],
  })
  const idsEnvio = envios
    .map((e) => (e as { price_set_link?: { price_set_id?: string } }).price_set_link?.price_set_id)
    .filter((id): id is string => !!id)
  const conjuntosEnvio = idsEnvio.length ? await pricing.listPriceSets({ id: idsEnvio }, { relations: ["prices"] }) : []

  const productos = await agregar(variantes.map((v) => v.price_set).filter((p): p is NonNullable<typeof p> => !!p) as ConPrecios[])
  const despachos = await agregar(conjuntosEnvio as ConPrecios[])
  logger.info(`Precios de ejemplo en ${moneda.toUpperCase()}: ${productos} variantes y ${despachos} opciones de envío.`)
  logger.info(`Listo. En la tienda use NEXT_PUBLIC_DEFAULT_REGION=${pais} y conecte la cuenta en el admin: Configuración → Mercado Pago.`)
}
