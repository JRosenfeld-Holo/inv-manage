interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  hint?: string
}

export function Input({ label, error, hint, className = '', ...props }: InputProps) {
  const base =
    'w-full bg-slate-deep border rounded-lg px-3 py-2 text-white text-sm outline-none transition-colors placeholder:text-white-dim/50'
  const borderClass = error
    ? 'border-red-loss focus:ring-1 focus:ring-red-loss focus:border-red-loss'
    : 'border-slate-border focus:ring-1 focus:ring-lime focus:border-lime'

  return (
    <div className="space-y-1">
      {label && (
        <label className="block text-white-dim text-xs font-medium">{label}</label>
      )}
      <input className={`${base} ${borderClass} ${className}`} {...props} />
      {error && <p className="text-red-loss text-xs">{error}</p>}
      {hint && !error && <p className="text-white-dim text-xs">{hint}</p>}
    </div>
  )
}
