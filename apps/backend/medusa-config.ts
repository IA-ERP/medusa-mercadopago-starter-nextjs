import { loadEnv, defineConfig } from '@medusajs/framework/utils'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

// Mercado Pago (Checkout Pro) con @ia-erp/medusa-payment-mercadopago: un proveedor por país. El id del proveedor
// debe ser el código del país en minúsculas (pp_mercadopago_cl, pp_mercadopago_ar…). Las cuentas se conectan desde
// el admin: Configuración → Mercado Pago.
const STOREFRONT_URL = process.env.STOREFRONT_URL || 'http://localhost:8000'
const PAISES_MERCADOPAGO = ['AR', 'BR', 'CL', 'CO', 'MX', 'PE', 'UY']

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
  ],
})
