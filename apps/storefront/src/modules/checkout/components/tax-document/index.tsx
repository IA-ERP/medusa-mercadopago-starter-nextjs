"use client"

import { saveTaxDocumentRequest } from "@lib/data/iaerp-actions"
import type { TaxDocumentRequest } from "@lib/data/iaerp"
import { HttpTypes } from "@medusajs/types"
import { Button, Heading, Text } from "@modules/common/components/ui"
import Divider from "@modules/common/components/divider"
import { useEffect, useRef, useState } from "react"
import { useTaxDocumentBlocker } from "./context"

type TaxDocumentProps = {
  cart: HttpTypes.StoreCart
  mode: "live" | "test" | null
}

const TaxDocument = ({ cart, mode }: TaxDocumentProps) => {
  const saved = (cart.metadata as Record<string, unknown> | null)?.iaerp_dte_request as
    | TaxDocumentRequest
    | undefined

  const { setBlocked } = useTaxDocumentBlocker()
  const [tipoDte, setTipoDte] = useState<39 | 33>(saved?.tipo_dte === 33 ? 33 : 39)
  const [rut, setRut] = useState(saved?.rut ?? "")
  const [razonSocial, setRazonSocial] = useState(saved?.razon_social ?? "")
  const [giro, setGiro] = useState(saved?.giro ?? "")
  const [direccion, setDireccion] = useState(saved?.direccion ?? cart.shipping_address?.address_1 ?? "")
  const [comuna, setComuna] = useState(saved?.comuna ?? cart.shipping_address?.city ?? "")
  const [savedSnapshot, setSavedSnapshot] = useState<TaxDocumentRequest>(saved ?? { tipo_dte: 39 })
  const [lookupMsg, setLookupMsg] = useState<string | null>(null)
  const [lookingUp, setLookingUp] = useState(false)
  const [saving, setSaving] = useState(false)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const editedDir = useRef(Boolean(saved?.direccion))
  const editedComuna = useRef(Boolean(saved?.comuna))

  // Sincroniza dirección y comuna desde el paso de envío si el usuario aún no las editó manualmente.
  useEffect(() => {
    if (!editedDir.current && cart.shipping_address?.address_1) {
      setDireccion(cart.shipping_address.address_1)
    }
    if (!editedComuna.current && cart.shipping_address?.city) {
      setComuna(cart.shipping_address.city)
    }
  }, [cart.shipping_address?.address_1, cart.shipping_address?.city])

  // Bloquea el botón de pago en Review si se eligió Factura 33 pero no se ha guardado (o se editaron campos).
  useEffect(() => {
    if (tipoDte === 39) {
      setBlocked(false)
      return
    }
    const matchesSaved =
      savedSnapshot.tipo_dte === 33 &&
      Boolean(savedSnapshot.rut) &&
      (savedSnapshot.rut ?? "").toUpperCase() === rut.trim().replace(/[\s.]/g, "").toUpperCase() &&
      (savedSnapshot.razon_social ?? "") === razonSocial.trim() &&
      (savedSnapshot.giro ?? "") === giro.trim() &&
      (savedSnapshot.direccion ?? "") === direccion.trim() &&
      (savedSnapshot.comuna ?? "") === comuna.trim()
    setBlocked(!matchesSaved)
    return () => setBlocked(false)
  }, [tipoDte, rut, razonSocial, giro, direccion, comuna, savedSnapshot, setBlocked])

  const handleLookup = async () => {
    const clean = rut.trim()
    if (!clean) {
      setLookupMsg("Ingresa el RUT primero.")
      return
    }
    setLookingUp(true)
    setLookupMsg("Consultando datos SII…")
    setErrorMsg(null)
    try {
      const res = await fetch(`/api/iaerp/contribuyente?rut=${encodeURIComponent(clean)}`)
      const data = (await res.json()) as {
        rut?: string
        razon_social?: string
        giro?: string
        direccion?: string
        comuna?: string
        message?: string
      }
      if (!res.ok) {
        setLookupMsg(data.message || "No se encontró el RUT en el SII.")
        return
      }
      if (data.rut) setRut(data.rut)
      if (data.razon_social) setRazonSocial(data.razon_social)
      if (data.giro) setGiro(data.giro)
      if (data.direccion) {
        editedDir.current = true
        setDireccion(data.direccion)
      }
      if (data.comuna) {
        editedComuna.current = true
        setComuna(data.comuna)
      }
      setLookupMsg("Datos precargados desde el SII. Pulsa «Guardar datos de Factura» para confirmar.")
    } catch {
      setLookupMsg("No se pudo consultar el SII en este momento.")
    } finally {
      setLookingUp(false)
    }
  }

  const handleSave = async (nextTipo: 39 | 33 = tipoDte) => {
    setSaving(true)
    setErrorMsg(null)
    setStatusMsg(null)
    const payload: TaxDocumentRequest =
      nextTipo === 33
        ? {
            tipo_dte: 33,
            rut: rut.trim(),
            razon_social: razonSocial.trim(),
            giro: giro.trim(),
            direccion: direccion.trim() || (cart.shipping_address?.address_1 ?? ""),
            comuna: comuna.trim() || (cart.shipping_address?.city ?? ""),
            email: cart.email ?? undefined,
          }
        : {
            tipo_dte: 39,
            email: cart.email ?? undefined,
          }

    const res = await saveTaxDocumentRequest(payload)
    setSaving(false)
    if (!res.ok) {
      setErrorMsg(res.message)
      return
    }
    setSavedSnapshot(res.solicitud)
    if (res.solicitud.tipo_dte === 33) {
      if (res.solicitud.rut) setRut(res.solicitud.rut)
      if (res.solicitud.razon_social) setRazonSocial(res.solicitud.razon_social)
      if (res.solicitud.giro) setGiro(res.solicitud.giro)
      if (res.solicitud.direccion) setDireccion(res.solicitud.direccion)
      if (res.solicitud.comuna) setComuna(res.solicitud.comuna)
    }
    setStatusMsg(
      nextTipo === 33
        ? `Factura electrónica guardada para RUT ${res.solicitud.rut}.`
        : "Boleta electrónica seleccionada."
    )
  }

  return (
    <div className="bg-white">
      <div className="flex flex-row items-center justify-between mb-4">
        <Heading level="h2" className="flex flex-row items-center gap-x-2 text-2xl-regular">
          Documento tributario (SII)
          {mode === "test" && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
              Sandbox
            </span>
          )}
        </Heading>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
        <label className="flex items-center gap-x-3 rounded-lg border border-ui-border-base p-3 cursor-pointer">
          <input
            type="radio"
            name="iaerp_tipo_dte"
            value="39"
            checked={tipoDte === 39}
            onChange={() => {
              setTipoDte(39)
              void handleSave(39)
            }}
          />
          <span className="text-small-semi">Boleta electrónica (39)</span>
        </label>
        <label className="flex items-center gap-x-3 rounded-lg border border-ui-border-base p-3 cursor-pointer">
          <input
            type="radio"
            name="iaerp_tipo_dte"
            value="33"
            checked={tipoDte === 33}
            onChange={() => {
              setTipoDte(33)
              setStatusMsg(null)
              setErrorMsg(null)
            }}
          />
          <span className="text-small-semi">Factura electrónica (33)</span>
        </label>
      </div>

      {tipoDte === 33 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
          <div className="sm:col-span-2 flex flex-col gap-1">
            <label htmlFor="iaerp-rut" className="text-small-regular text-ui-fg-subtle">
              RUT empresa
            </label>
            <div className="flex gap-2">
              <input
                id="iaerp-rut"
                value={rut}
                onChange={(e) => setRut(e.target.value)}
                placeholder="76.123.456-0"
                maxLength={16}
                className="flex-1 rounded-md border border-ui-border-base px-3 py-2 text-small-regular"
              />
              <Button
                type="button"
                variant="secondary"
                disabled={lookingUp}
                onClick={handleLookup}
              >
                {lookingUp ? "Buscando…" : "Buscar en SII"}
              </Button>
            </div>
            {lookupMsg && <Text className="text-xs text-ui-fg-subtle">{lookupMsg}</Text>}
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="iaerp-rs" className="text-small-regular text-ui-fg-subtle">
              Razón social
            </label>
            <input
              id="iaerp-rs"
              value={razonSocial}
              onChange={(e) => setRazonSocial(e.target.value)}
              maxLength={100}
              className="rounded-md border border-ui-border-base px-3 py-2 text-small-regular"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="iaerp-giro" className="text-small-regular text-ui-fg-subtle">
              Giro
            </label>
            <input
              id="iaerp-giro"
              value={giro}
              onChange={(e) => setGiro(e.target.value)}
              maxLength={40}
              className="rounded-md border border-ui-border-base px-3 py-2 text-small-regular"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="iaerp-dir" className="text-small-regular text-ui-fg-subtle">
              Dirección tributaria
            </label>
            <input
              id="iaerp-dir"
              value={direccion}
              onChange={(e) => {
                editedDir.current = true
                setDireccion(e.target.value)
              }}
              maxLength={70}
              className="rounded-md border border-ui-border-base px-3 py-2 text-small-regular"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="iaerp-comuna" className="text-small-regular text-ui-fg-subtle">
              Comuna tributaria
            </label>
            <input
              id="iaerp-comuna"
              value={comuna}
              onChange={(e) => {
                editedComuna.current = true
                setComuna(e.target.value)
              }}
              maxLength={20}
              className="rounded-md border border-ui-border-base px-3 py-2 text-small-regular"
            />
          </div>

          <div className="sm:col-span-2">
            <Button type="button" isLoading={saving} onClick={() => void handleSave(33)}>
              Guardar datos de Factura
            </Button>
          </div>
        </div>
      )}

      {statusMsg && <Text className="text-small-regular text-emerald-700 mb-2">{statusMsg}</Text>}
      {errorMsg && <Text className="text-small-regular text-rose-600 mb-2">{errorMsg}</Text>}

      <Divider className="mt-6" />
    </div>
  )
}

export default TaxDocument
