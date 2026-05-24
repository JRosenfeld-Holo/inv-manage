import { useRef, useState, useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, Upload, RefreshCw, ScanLine, CheckCircle } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { PageWrapper } from '../components/layout/PageWrapper'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { Spinner } from '../components/ui/Spinner'
import { PARALLEL_OPTIONS, GRADING_OPTIONS } from '../lib/constants'
import { usd } from '../lib/formatters'

type Step = 'idle' | 'analyzing' | 'review' | 'saving'
type InputMode = 'camera' | 'upload'

interface CardForm {
  player_name: string
  year: string
  brand: string
  product_name: string
  set_name: string
  card_number: string
  parallel: string
  serial_number: string
  print_run: string
  grading_company: string
  grade: string
  cert_number: string
  list_price: string
}

interface Comps {
  avg_price?: number
  median_price?: number
  low_price?: number
  high_price?: number
  sample_count?: number
  suggested_price?: number
  search_query?: string
  specificity?: string
  message?: string
}

const EMPTY_FORM: CardForm = {
  player_name: '', year: '', brand: '', product_name: '', set_name: '',
  card_number: '', parallel: 'base', serial_number: '', print_run: '',
  grading_company: 'raw', grade: '', cert_number: '', list_price: '',
}

// Compress any image to max 1024px JPEG — handles HEIC, PNG, large camera photos
async function compressImage(source: File | string): Promise<{ base64: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const MAX = 1024
      let { width, height } = img
      if (width > MAX || height > MAX) {
        if (width >= height) { height = Math.round(height * MAX / width); width = MAX }
        else { width = Math.round(width * MAX / height); height = MAX }
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      canvas.getContext('2d')!.drawImage(img, 0, 0, width, height)
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
      resolve({ base64: dataUrl.split(',')[1], previewUrl: dataUrl })
    }
    img.onerror = () => reject(new Error('Could not load image — try a different file'))
    img.src = typeof source === 'string' ? source : URL.createObjectURL(source)
  })
}

export function ScanPage() {
  const navigate = useNavigate()
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const [step, setStep] = useState<Step>('idle')
  const [inputMode, setInputMode] = useState<InputMode>('upload')
  const [capturedImage, setCapturedImage] = useState<string | null>(null)  // base64 for API
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)        // data URL for display
  const [costBasis, setCostBasis] = useState('')
  const [form, setForm] = useState<CardForm>(EMPTY_FORM)
  const [comps, setComps] = useState<Comps | null>(null)
  const [storageUrl, setStorageUrl] = useState<string | null>(null)
  const [confidence, setConfidence] = useState(1)
  const [confidenceNotes, setConfidenceNotes] = useState('')
  const [aiRawResponse, setAiRawResponse] = useState<unknown>(null)
  const [error, setError] = useState<string | null>(null)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [compressing, setCompressing] = useState(false)

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null
  }, [])

  const startCamera = useCallback(async () => {
    setCameraError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      })
      streamRef.current = stream
      if (videoRef.current) videoRef.current.srcObject = stream
    } catch {
      setCameraError('Camera access denied. Use file upload instead.')
      setInputMode('upload')
    }
  }, [])

  useEffect(() => {
    if (inputMode === 'camera' && step === 'idle') startCamera()
    else stopCamera()
    return stopCamera
  }, [inputMode, step, startCamera, stopCamera])

  async function capturePhoto() {
    const video = videoRef.current
    if (!video) return
    stopCamera()
    setCompressing(true)
    try {
      // Draw current frame to an offscreen canvas, compress, then send
      const tmp = document.createElement('canvas')
      tmp.width = video.videoWidth
      tmp.height = video.videoHeight
      tmp.getContext('2d')!.drawImage(video, 0, 0)
      const { base64, previewUrl: pv } = await compressImage(tmp.toDataURL('image/jpeg', 1))
      setCapturedImage(base64)
      setPreviewUrl(pv)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Capture failed')
    } finally {
      setCompressing(false)
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    // Reset input so same file can be re-selected
    e.target.value = ''
    setCompressing(true)
    setError(null)
    try {
      const { base64, previewUrl: pv } = await compressImage(file)
      setCapturedImage(base64)
      setPreviewUrl(pv)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read image')
    } finally {
      setCompressing(false)
    }
  }

  async function analyze() {
    if (!capturedImage) return
    const basis = parseFloat(costBasis)
    if (isNaN(basis) || basis < 0) { setError('Enter a valid cost basis'); return }
    setError(null)
    setStep('analyzing')
    try {
      const { data, error: fnErr } = await supabase.functions.invoke('scan-card', {
        body: { image_base64: capturedImage, cost_basis: basis },
      })
      if (fnErr) throw fnErr
      if (data.error) throw new Error(data.error)

      const card = data.card ?? {}
      setForm({
        player_name:     card.player_name ?? '',
        year:            card.year != null ? String(card.year) : '',
        brand:           card.brand ?? '',
        product_name:    card.product_name ?? '',
        set_name:        card.set_name ?? '',
        card_number:     card.card_number ?? '',
        parallel:        card.parallel ?? 'base',
        serial_number:   card.serial_number ?? '',
        print_run:       card.print_run != null ? String(card.print_run) : '',
        grading_company: card.grading_company ?? 'raw',
        grade:           card.grade != null ? String(card.grade) : '',
        cert_number:     card.cert_number ?? '',
        list_price:      data.comps?.suggested_price != null ? String(data.comps.suggested_price) : '',
      })
      setConfidence(card.confidence ?? 1)
      setConfidenceNotes(card.confidence_notes ?? '')
      setAiRawResponse(card)
      setComps(data.comps ?? null)
      setStorageUrl(data.storage_url ?? null)
      setStep('review')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Analysis failed')
      setStep('idle')
    }
  }

  async function saveCard() {
    setStep('saving')
    try {
      const { error: insertErr } = await supabase.from('cards').insert({
        player_name:      form.player_name,
        year:             form.year ? parseInt(form.year) : null,
        brand:            form.brand || null,
        product_name:     form.product_name || null,
        set_name:         form.set_name || null,
        card_number:      form.card_number || null,
        parallel:         form.parallel,
        serial_number:    form.serial_number || null,
        print_run:        form.print_run ? parseInt(form.print_run) : null,
        grading_company:  form.grading_company,
        grade:            form.grade ? parseFloat(form.grade) : null,
        cert_number:      form.cert_number || null,
        cost_basis:       parseFloat(costBasis),
        ebay_comp_avg:    comps?.avg_price ?? null,
        suggested_price:  comps?.suggested_price ?? null,
        list_price:       form.list_price ? parseFloat(form.list_price) : null,
        primary_photo_url: storageUrl,
        photo_urls:       storageUrl ? [storageUrl] : [],
        ai_confidence:    confidence,
        ai_raw_response:  aiRawResponse,
      })
      if (insertErr) throw insertErr
      navigate('/inventory')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
      setStep('review')
    }
  }

  function reset() {
    setStep('idle')
    setCapturedImage(null)
    setPreviewUrl(null)
    setForm(EMPTY_FORM)
    setComps(null)
    setStorageUrl(null)
    setError(null)
  }

  const lowConfidence = confidence < 0.6

  return (
    <PageWrapper>
      <div>
        <h1 className="text-2xl font-bold text-white">Scan Card</h1>
        <p className="text-white-dim text-sm mt-0.5">
          Photograph a card — Gemini AI identifies it and fetches eBay comps automatically.
        </p>
      </div>

      {step === 'idle' && (
        <div className="space-y-4">
          {/* Mode toggle */}
          <div className="flex gap-2">
            {(['upload', 'camera'] as InputMode[]).map(mode => (
              <button
                key={mode}
                onClick={() => setInputMode(mode)}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  inputMode === mode
                    ? 'bg-lime text-slate-deep'
                    : 'bg-slate-mid text-white-dim border border-slate-border hover:text-white'
                }`}
              >
                {mode === 'camera' ? <Camera size={16} /> : <Upload size={16} />}
                {mode === 'camera' ? 'Camera' : 'Upload'}
              </button>
            ))}
          </div>

          {/* Camera viewfinder */}
          {inputMode === 'camera' && (
            <div className="space-y-3">
              {cameraError ? (
                <div className="bg-red-loss/10 border border-red-loss/30 rounded-xl p-4 text-red-400 text-sm">
                  {cameraError}
                </div>
              ) : (
                <div className="relative bg-black rounded-xl overflow-hidden aspect-video">
                  <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                  <div className="absolute inset-0 border-2 border-lime/20 rounded-xl pointer-events-none" />
                </div>
              )}
              {!cameraError && (
                <Button onClick={capturePhoto} disabled={compressing} size="lg" className="w-full">
                  {compressing ? <Spinner size="sm" /> : <Camera size={18} />}
                  {compressing ? 'Processing...' : 'Capture Photo'}
                </Button>
              )}
            </div>
          )}

          {/* File upload — label-based so it works reliably on iOS/Android */}
          {inputMode === 'upload' && (
            <>
              <input
                id="card-upload"
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="sr-only"
              />
              <label
                htmlFor="card-upload"
                className={`block border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-colors ${
                  compressing
                    ? 'border-lime/30 bg-lime/5'
                    : capturedImage
                    ? 'border-lime/50 bg-lime/5'
                    : 'border-slate-border hover:border-lime/40 hover:bg-lime/5'
                }`}
              >
                {compressing ? (
                  <div className="flex flex-col items-center gap-3">
                    <Spinner size="md" />
                    <p className="text-white-dim text-sm">Compressing image...</p>
                  </div>
                ) : capturedImage && previewUrl ? (
                  <div className="space-y-3">
                    <img
                      src={previewUrl}
                      alt="Selected card"
                      className="max-h-48 mx-auto rounded-lg object-contain"
                    />
                    <p className="text-lime text-sm font-medium">Image ready — tap to change</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="w-12 h-12 bg-slate-deep border border-slate-border rounded-xl flex items-center justify-center mx-auto">
                      <Upload size={24} className="text-white-dim" />
                    </div>
                    <div>
                      <p className="text-white font-medium">Tap to upload a photo</p>
                      <p className="text-white-dim text-sm mt-1">JPG, PNG, HEIC — any orientation</p>
                    </div>
                  </div>
                )}
              </label>
            </>
          )}

          {/* Cost basis */}
          <div className="max-w-xs">
            <Input
              label="Cost Basis (what you paid)"
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={costBasis}
              onChange={e => setCostBasis(e.target.value)}
            />
          </div>

          {error && <p className="text-red-loss text-sm">{error}</p>}

          <Button
            onClick={analyze}
            disabled={!capturedImage || !costBasis || compressing}
            size="lg"
            className="w-full sm:w-auto"
          >
            <ScanLine size={18} />
            Analyze with Gemini
          </Button>
        </div>
      )}

      {step === 'analyzing' && (
        <div className="bg-slate-mid border border-slate-border rounded-xl p-16 text-center space-y-4">
          <Spinner size="lg" />
          <div>
            <p className="text-white font-semibold">Analyzing card...</p>
            <p className="text-white-dim text-sm mt-1">Gemini Vision AI + eBay comp lookup</p>
          </div>
          {previewUrl && (
            <img
              src={previewUrl}
              alt="Analyzing"
              className="max-h-40 mx-auto rounded-lg object-contain opacity-60"
            />
          )}
        </div>
      )}

      {(step === 'review' || step === 'saving') && (
        <div className="space-y-6">
          {/* Card header */}
          <div className="flex items-start gap-3">
            {previewUrl && (
              <img
                src={previewUrl}
                alt="Card"
                className="w-20 h-28 object-contain rounded-lg border border-slate-border bg-black shrink-0"
              />
            )}
            <div className="flex-1 min-w-0">
              <h2 className="text-white font-bold text-lg leading-tight">{form.player_name || 'Unknown Player'}</h2>
              <p className="text-white-dim text-sm mt-0.5">
                {[form.year, form.brand, form.product_name].filter(Boolean).join(' ')}
              </p>
              <div className={`inline-flex items-center gap-1.5 mt-2 px-2.5 py-1 rounded-full text-xs font-medium ${
                lowConfidence
                  ? 'bg-amber-warn/15 text-amber-warn border border-amber-warn/30'
                  : 'bg-lime/10 text-lime border border-lime/20'
              }`}>
                {lowConfidence ? '⚠ Low Confidence — Review All Fields' : '✓ High Confidence'}
              </div>
            </div>
            <button onClick={reset} className="text-white-dim hover:text-white transition-colors shrink-0 mt-1">
              <RefreshCw size={18} />
            </button>
          </div>

          {confidenceNotes && (
            <div className="bg-amber-warn/10 border border-amber-warn/20 rounded-lg px-4 py-3 text-amber-warn text-sm">
              <span className="font-medium">AI notes: </span>{confidenceNotes}
            </div>
          )}

          {/* Edit form */}
          <div className={`bg-slate-mid border rounded-xl p-5 space-y-4 ${
            lowConfidence ? 'border-amber-warn/40' : 'border-slate-border'
          }`}>
            <h3 className="text-white font-semibold text-sm">Card Details</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Input
                  label="Player / Character"
                  value={form.player_name}
                  onChange={e => setForm(f => ({ ...f, player_name: e.target.value }))}
                />
              </div>
              <Input
                label="Year"
                type="number"
                value={form.year}
                onChange={e => setForm(f => ({ ...f, year: e.target.value }))}
                placeholder="2024"
              />
              <Input
                label="Card #"
                value={form.card_number}
                onChange={e => setForm(f => ({ ...f, card_number: e.target.value }))}
                placeholder="247"
              />
              <Input
                label="Brand"
                value={form.brand}
                onChange={e => setForm(f => ({ ...f, brand: e.target.value }))}
                placeholder="Panini"
              />
              <Input
                label="Product"
                value={form.product_name}
                onChange={e => setForm(f => ({ ...f, product_name: e.target.value }))}
                placeholder="Prizm"
              />
              <div className="col-span-2">
                <Input
                  label="Set Name"
                  value={form.set_name}
                  onChange={e => setForm(f => ({ ...f, set_name: e.target.value }))}
                  placeholder="Basketball"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <label className="block text-white-dim text-xs font-medium">Parallel</label>
                <select
                  value={form.parallel}
                  onChange={e => setForm(f => ({ ...f, parallel: e.target.value }))}
                  className="w-full bg-slate-deep border border-slate-border rounded-lg px-3 py-2 text-white text-sm outline-none focus:ring-1 focus:ring-lime focus:border-lime"
                >
                  {PARALLEL_OPTIONS.map(o => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
              <Input
                label="Serial Number"
                value={form.serial_number}
                onChange={e => setForm(f => ({ ...f, serial_number: e.target.value }))}
                placeholder="23/49"
              />
              <Input
                label="Print Run"
                type="number"
                value={form.print_run}
                onChange={e => setForm(f => ({ ...f, print_run: e.target.value }))}
                placeholder="49"
              />
              <div className="space-y-1">
                <label className="block text-white-dim text-xs font-medium">Grading Company</label>
                <select
                  value={form.grading_company}
                  onChange={e => setForm(f => ({ ...f, grading_company: e.target.value }))}
                  className="w-full bg-slate-deep border border-slate-border rounded-lg px-3 py-2 text-white text-sm outline-none focus:ring-1 focus:ring-lime focus:border-lime"
                >
                  {GRADING_OPTIONS.map(o => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
              {form.grading_company !== 'raw' && (
                <>
                  <Input
                    label="Grade"
                    type="number"
                    step="0.5"
                    value={form.grade}
                    onChange={e => setForm(f => ({ ...f, grade: e.target.value }))}
                    placeholder="9.5"
                  />
                  <div className="col-span-2">
                    <Input
                      label="Cert Number"
                      value={form.cert_number}
                      onChange={e => setForm(f => ({ ...f, cert_number: e.target.value }))}
                      placeholder="12345678"
                    />
                  </div>
                </>
              )}
            </div>
          </div>

          {/* eBay comps */}
          <CompsPanel
            comps={comps}
            listPrice={form.list_price}
            onListPriceChange={v => setForm(f => ({ ...f, list_price: v }))}
          />

          {error && <p className="text-red-loss text-sm">{error}</p>}

          <Button
            onClick={saveCard}
            disabled={!form.player_name || step === 'saving'}
            size="lg"
            className="w-full"
          >
            {step === 'saving' ? <Spinner size="sm" /> : <CheckCircle size={18} />}
            {step === 'saving' ? 'Saving...' : 'Save to Inventory'}
          </Button>
        </div>
      )}
    </PageWrapper>
  )
}

interface CompsPanelProps {
  comps: Comps | null
  listPrice: string
  onListPriceChange: (v: string) => void
}

function CompsPanel({ comps, listPrice, onListPriceChange }: CompsPanelProps) {
  const priceInput = (
    <div className="mt-3 max-w-xs">
      <Input
        label="List Price"
        type="number"
        min="0"
        step="0.01"
        value={listPrice}
        onChange={e => onListPriceChange(e.target.value)}
        placeholder="0.00"
      />
    </div>
  )

  if (!comps || (comps.message && !comps.avg_price)) {
    return (
      <div className="bg-slate-mid border border-slate-border rounded-xl p-5">
        <h3 className="text-white font-semibold text-sm mb-2">eBay Comps</h3>
        <p className="text-white-dim text-sm">{comps?.message ?? 'No comps available — set a list price manually.'}</p>
        {priceInput}
      </div>
    )
  }

  const sampleCount = comps.sample_count ?? 0

  return (
    <div className="bg-slate-mid border border-slate-border rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-white font-semibold text-sm">eBay Comps</h3>
        <div className="flex items-center gap-2">
          {sampleCount < 5 && (
            <span className="text-amber-warn text-xs font-medium bg-amber-warn/10 px-2 py-0.5 rounded-full border border-amber-warn/20">
              Thin market
            </span>
          )}
          <span className="text-white-dim text-xs">{sampleCount} sold · 90d</span>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Average',  value: comps.avg_price },
          { label: 'Median',   value: comps.median_price },
          { label: 'Low',      value: comps.low_price },
          { label: 'High',     value: comps.high_price },
        ].map(({ label, value }) => (
          <div key={label} className="bg-slate-deep rounded-lg p-3">
            <p className="text-white-dim text-xs mb-1">{label}</p>
            <p className="text-white font-semibold">{usd(value)}</p>
          </div>
        ))}
      </div>

      {comps.search_query && (
        <p className="text-white-dim text-xs">
          Query: <span className="text-white font-mono">{comps.search_query}</span>
          {comps.specificity && comps.specificity !== 'precise' && (
            <span className="ml-2 text-amber-warn">({comps.specificity})</span>
          )}
        </p>
      )}

      <div className="pt-2 border-t border-slate-border">
        <div className="flex items-end gap-4 flex-wrap">
          <div>
            <p className="text-white-dim text-xs mb-1">Suggested (median −5%)</p>
            <p className="text-lime text-2xl font-bold">{usd(comps.suggested_price)}</p>
          </div>
          <div className="flex-1 min-w-[140px] max-w-xs">
            <Input
              label="List Price Override"
              type="number"
              min="0"
              step="0.01"
              value={listPrice}
              onChange={e => onListPriceChange(e.target.value)}
              placeholder={comps.suggested_price?.toString()}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
