# Medusa + Mercado Pago — Starter Next.js

> **English.** Medusa v2 storefront + backend starter with **Mercado Pago Checkout Pro** for Argentina, Brazil,
> Chile, Colombia, Mexico, Peru and Uruguay. Based on the official [Medusa DTC Starter](https://github.com/medusajs/dtc-starter)
> (Next.js 16, Medusa 2.23) plus [`@ia-erp/medusa-payment-mercadopago`](https://www.npmjs.com/package/@ia-erp/medusa-payment-mercadopago)
> and [`@ia-erp/medusa-mercadopago-storefront`](https://www.npmjs.com/package/@ia-erp/medusa-mercadopago-storefront).
> Built by IA ERP, a certified Mercado Pago Partners developer.

Tienda (Next.js) y backend (Medusa) listos para cobrar con **Mercado Pago Checkout Pro**: tarjetas con cuotas,
débito, efectivo, saldo de Mercado Pago y PIX en Brasil. Es el [DTC Starter oficial de Medusa](https://github.com/medusajs/dtc-starter)
con Mercado Pago integrado; el resto de la tienda (catálogo, carrito, cuentas, pedidos) queda igual.

## Qué agrega

- **Backend** (`apps/backend`): el plugin [`@ia-erp/medusa-payment-mercadopago`](https://www.npmjs.com/package/@ia-erp/medusa-payment-mercadopago)
  con un proveedor por país (`pp_mercadopago_cl`, `pp_mercadopago_ar`, …), la pantalla **Configuración → Mercado Pago**
  del admin, el script `pais-mercadopago.ts` para dejar un país listo en un comando, envíos opcionales con
  [`@ia-erp/medusa-fulfillment-zipnova`](https://www.npmjs.com/package/@ia-erp/medusa-fulfillment-zipnova) (`AR`, `CL`, `MX`)
  e integración opcional de **Facturación Electrónica SII Chile con IA ERP** ([`docs.ia-erp.cl`](https://docs.ia-erp.cl)).
- **Storefront** (`apps/storefront`):
  - «Mercado Pago» en el paso de pago y el botón **Pay with Mercado Pago**, que lleva al comprador a Checkout Pro
    (si el total del carro cambió, actualiza el cobro antes de redirigir).
  - `/api/mercadopago-return`: al volver de Mercado Pago completa el pedido y muestra la confirmación. Si el pago fue
    rechazado vuelve al paso de pago con un aviso; si está pendiente (por ejemplo un pago en efectivo) muestra
    `/checkout/mercadopago`, que reintenta solo.
  - Selector opcional **Boleta electrónica (39) vs Factura electrónica (33)** en checkout Chile con autocompletado de
    razón social y giro desde el SII (`GET /api/iaerp/contribuyente`), más descarga protegida del PDF timbrado en la
    confirmación del pedido.

Archivos del storefront: `src/lib/constants.tsx`, `src/lib/data/mercadopago.ts`,
`src/modules/checkout/components/payment-button/` (`index.tsx` y `mercadopago-payment-button.tsx`),
`src/modules/checkout/components/payment/index.tsx`, `src/app/api/mercadopago-return/route.ts` y
`src/app/[countryCode]/(checkout)/checkout/mercadopago/page.tsx`.

## Puesta en marcha

Requisitos: Node 22+, pnpm, PostgreSQL y Redis (igual que el DTC Starter).

```bash
pnpm install
cp apps/backend/.env.template apps/backend/.env       # completar DATABASE_URL, secretos y Mercado Pago (abajo)
cp apps/storefront/.env.template apps/storefront/.env.local
pnpm --filter @dtc/backend exec medusa db:migrate
pnpm --filter @dtc/backend seed                                                    # datos de ejemplo
pnpm --filter @dtc/backend exec medusa exec ./src/scripts/pais-mercadopago.ts cl   # ar, br, cl, co, mx, pe o uy
pnpm dev                                                                           # backend en :9000, tienda en :8000
```

### Variables de Mercado Pago (`apps/backend/.env`)

| Variable | Para qué |
|---|---|
| `MP_CONEXION_CLAVE` | Clave aleatoria (≥ 24 caracteres) para cifrar las llaves de las cuentas conectadas. `openssl rand -base64 32` |
| `MEDUSA_BACKEND_URL` | URL pública del backend: Mercado Pago avisa ahí de cada pago (`/hooks/payment/mercadopago_<país>`). |
| `STOREFRONT_URL` | URL pública de la tienda: Mercado Pago devuelve al comprador a `/api/mercadopago-return`. |
| `IAERP_DTE_API_KEY` | *(Opcional, Chile)* API key de [IA ERP DTE](https://docs.ia-erp.cl): `sk_test_…` para Sandbox (sin tocar SII) o `sk_live_…` para emisión real. |
| `IAERP_DTE_BASE_URL` | *(Opcional)* Por defecto `https://dte.ia-erp.cl`. |
| `IAERP_STOREFRONT_SECRET` | *(Opcional, Chile)* Secreto compartido (≥ 24 chars, mismo valor en `apps/backend/.env` y `apps/storefront/.env.local`) para firmar la consulta y descarga del PDF tributario en compras de invitados. |

`STORE_CORS` y `AUTH_CORS` deben incluir la URL de la tienda.

### Facturación electrónica Chile con IA ERP (opcional)

Si vendes en Chile (CLP) y defines `IAERP_DTE_API_KEY` en `apps/backend/.env`, el starter habilita automáticamente:

- **Selector Boleta (39) vs Factura (33)** en el checkout, con validación de RUT chileno y botón **Buscar en SII** (`GET /v1/contribuyente/{rut}` vía proxy server-side en Medusa; la llave nunca se expone al navegador).
- **Emisión automática e idempotente** (`POST https://dte.ia-erp.cl/v1/dte` con `Idempotency-Key: medusa_order_<id>`) al capturarse el pago en CLP.
- **Nota de Crédito electrónica (61)** automática al reembolsar el total de un pedido.
- **Descarga protegida del PDF timbrado** desde la confirmación del pedido (`/api/iaerp/orders/<id>/pdf`, restringida al comprador).

Para probar sin tocar el SII ni consumir folios CAF, usa una llave Sandbox (`sk_test_…`). Documentación completa: [docs.ia-erp.cl](https://docs.ia-erp.cl) · Estado del servicio: [status.ia-erp.cl](https://status.ia-erp.cl).

### Envíos con Zipnova — AR, CL y MX (opcional)

El starter incluye [`@ia-erp/medusa-fulfillment-zipnova`](https://www.npmjs.com/package/@ia-erp/medusa-fulfillment-zipnova) (cotización en vivo, multicourier, flota propia, creación y cancelación de envíos). Para activarlo, define en `apps/backend/.env`:

- `ZIPNOVA_COUNTRY` (`AR`, `CL` o `MX`), `ZIPNOVA_ACCOUNT_ID`, `ZIPNOVA_ORIGIN_ID`
- `ZIPNOVA_API_TOKEN` + `ZIPNOVA_API_SECRET` (o `ZIPNOVA_ACCESS_TOKEN` para OAuth2)

Luego agrega `fp_zipnova_<país>` en las opciones de envío desde el admin de Medusa. Si no defines esas variables, el starter sigue operando con el proveedor manual sin cambios.

### Conectar la cuenta de Mercado Pago

En el admin (`http://localhost:9000/app`) → **Configuración → Mercado Pago**:

- **Chile: «Conectar con Mercado Pago».** Se inicia sesión en Mercado Pago, se autoriza y listo.
- **Todos los países: «Usar mi aplicación».** El admin muestra los pasos para crear una aplicación en Mercado Pago
  Developers (Checkout Pro, API «Preferences»), la URL de webhook para pegar y dos campos: Access Token de producción y
  clave secreta de webhooks.

Luego, en **Configuración → Regiones**, habilite «Mercado Pago (`pp_mercadopago_<país>`)» en la región del país. Cada
región debe cobrar en la moneda de su país (CLP, ARS, BRL, COP, MXN, PEN, UYU) y tener una opción de envío.

En la tienda, agregue el país a `NEXT_PUBLIC_DEFAULT_REGION` (por ejemplo `cl`) o deje que la detección por país lo elija.

## Probar sin dinero real

1. En Mercado Pago Developers → **Cuentas de prueba**, cree un vendedor y un comprador del mismo país.
2. Conecte el vendedor de prueba con «Usar mi aplicación» (sus credenciales de producción son de prueba).
3. Compre en la tienda con el correo del comprador (`test_user_<número>@testuser.com`) y pague en Checkout Pro con su
   sesión iniciada.

Mercado Pago sólo devuelve solo al comprador a la tienda si la URL es **https**. En local (`http://localhost`) abra
`http://localhost:8000/api/mercadopago-return?session=<id de la sesión de pago>` después de pagar, o use un túnel https.

Probado de punta a punta en noviembre de 2026: compra en Chile (CLP 19.980, tarjeta), pedido creado con el pago
capturado.

## Créditos

- Base: [Medusa DTC Starter](https://github.com/medusajs/dtc-starter) (MIT, Medusa). Su README original está en
  [`README.dtc-starter.md`](./README.dtc-starter.md).
- Mercado Pago y Facturación DTE: [IA ERP](https://ia-erp.cl) · [Docs API DTE](https://docs.ia-erp.cl) · [`medusa-payment-mercadopago`](https://github.com/IA-ERP/medusa-payment-mercadopago).

Licencia MIT.
