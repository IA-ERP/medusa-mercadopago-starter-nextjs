"use client"

import { createContext, useContext, useState } from "react"

type TaxDocumentContextValue = {
  blocked: boolean
  setBlocked: (value: boolean) => void
}

const TaxDocumentContext = createContext<TaxDocumentContextValue>({
  blocked: false,
  setBlocked: () => {},
})

export function TaxDocumentProvider({ children }: { children: React.ReactNode }) {
  const [blocked, setBlocked] = useState(false)
  return (
    <TaxDocumentContext.Provider value={{ blocked, setBlocked }}>
      {children}
    </TaxDocumentContext.Provider>
  )
}

export function useTaxDocumentBlocker() {
  return useContext(TaxDocumentContext)
}
