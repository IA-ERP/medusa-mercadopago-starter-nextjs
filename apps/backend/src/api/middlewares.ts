import { authenticate, configureStoreSearch, defineMiddlewares } from '@medusajs/framework/http'

const optionalCustomerAuth = authenticate('customer', ['session', 'bearer'], {
  allowUnauthenticated: true,
})

// The product index declares filterable `status` and `sales_channel_ids`, so
// the route narrows it to published products in the key's sales channels.
export default defineMiddlewares({
  routes: [
    {
      method: ['POST'],
      matcher: '/store/search',
      middlewares: [
        configureStoreSearch({
          allowed_indexes: {
            product: true,
          },
        }),
      ],
    },
    {
      method: ['POST'],
      matcher: '/store/iaerp/carritos/:id/solicitud',
      middlewares: [optionalCustomerAuth],
    },
    {
      method: ['GET'],
      matcher: '/store/iaerp/pedidos/:id',
      middlewares: [optionalCustomerAuth],
    },
    {
      method: ['GET'],
      matcher: '/store/iaerp/pedidos/:id/pdf',
      middlewares: [optionalCustomerAuth],
    },
  ],
})
