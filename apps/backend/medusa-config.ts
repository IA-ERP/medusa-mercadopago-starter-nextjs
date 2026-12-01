import { loadEnv, defineConfig } from '@medusajs/framework/utils'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

// Mercado Pago (Checkout Pro) con @ia-erp/medusa-payment-mercadopago: un proveedor por país. El id del proveedor
// debe ser el código del país en minúsculas (pp_mercadopago_cl, pp_mercadopago_ar…). Las cuentas se conectan desde
// el admin: Configuración → Mercado Pago.
const STOREFRONT_URL = process.env.STOREFRONT_URL || 'http://localhost:8000'
const PAISES_MERCADOPAGO = ['AR', 'BR', 'CL', 'CO', 'MX', 'PE', 'UY']

// Envíos opcionales con Zipnova (@ia-erp/medusa-fulfillment-zipnova) para AR, CL o MX.
// Sólo se activa al definir ZIPNOVA_ACCOUNT_ID, ZIPNOVA_ORIGIN_ID y credenciales (OAuth2 o Basic Auth);
// conserva fulfillment-manual para no alterar el seed ni las opciones manuales.
const ZIPNOVA_COUNTRY = (process.env.ZIPNOVA_COUNTRY || 'CL').trim().toUpperCase()
const ZIPNOVA_ACCOUNT_ID = Number(process.env.ZIPNOVA_ACCOUNT_ID)
const ZIPNOVA_ORIGIN_ID = Number(process.env.ZIPNOVA_ORIGIN_ID)
const ZIPNOVA_HAS_AUTH = Boolean(
  process.env.ZIPNOVA_ACCESS_TOKEN?.trim() ||
    (process.env.ZIPNOVA_API_TOKEN?.trim() && process.env.ZIPNOVA_API_SECRET?.trim())
)
const ZIPNOVA_ACTIVO =
  ['AR', 'CL', 'MX'].includes(ZIPNOVA_COUNTRY) &&
  Number.isInteger(ZIPNOVA_ACCOUNT_ID) &&
  ZIPNOVA_ACCOUNT_ID > 0 &&
  Number.isInteger(ZIPNOVA_ORIGIN_ID) &&
  ZIPNOVA_ORIGIN_ID > 0 &&
  ZIPNOVA_HAS_AUTH

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET,
      cookieSecret: process.env.COOKIE_SECRET,
    }
  },
  plugins: [{ resolve: '@ia-erp/medusa-payment-mercadopago', options: {} }],
  modules: [
    // Guarda las cuentas conectadas, cifradas con MP_CONEXION_CLAVE.
    { resolve: '@ia-erp/medusa-payment-mercadopago/modules/mercadopago-conexion' },
    {
      resolve: '@medusajs/medusa/payment',
      options: {
        providers: PAISES_MERCADOPAGO.map((pais) => ({
          resolve: '@ia-erp/medusa-payment-mercadopago/providers/mercadopago',
          id: pais.toLowerCase(),
          options: {
            country: pais,
            // El storefront completa el pedido en esta ruta al volver de Mercado Pago.
            return_url: `${STOREFRONT_URL}/api/mercadopago-return?session={session_id}`,
          },
        })),
      },
    },
    ...(ZIPNOVA_ACTIVO
      ? [
          {
            resolve: '@medusajs/medusa/fulfillment',
            options: {
              providers: [
                { resolve: '@medusajs/medusa/fulfillment-manual', id: 'manual' },
                {
                  resolve: '@ia-erp/medusa-fulfillment-zipnova/providers/zipnova',
                  id: ZIPNOVA_COUNTRY.toLowerCase(),
                  options: {
                    country: ZIPNOVA_COUNTRY,
                    accountId: ZIPNOVA_ACCOUNT_ID,
                    originId: ZIPNOVA_ORIGIN_ID,
                    ...(process.env.ZIPNOVA_ACCESS_TOKEN?.trim()
                      ? { accessToken: process.env.ZIPNOVA_ACCESS_TOKEN.trim() }
                      : {
                          apiToken: process.env.ZIPNOVA_API_TOKEN?.trim(),
                          apiSecret: process.env.ZIPNOVA_API_SECRET?.trim(),
                        }),
                    ...(process.env.ZIPNOVA_DEFAULT_DOCUMENT?.trim()
                      ? { defaultDocument: process.env.ZIPNOVA_DEFAULT_DOCUMENT.trim() }
                      : {}),
                  },
                },
              ],
            },
          },
        ]
      : []),
  ],
})
