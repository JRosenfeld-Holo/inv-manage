interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center font-semibold rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-slate-deep disabled:opacity-50 disabled:cursor-not-allowed'

  const variants = {
    primary:   'bg-lime text-slate-deep hover:bg-lime-dark focus:ring-lime',
    secondary: 'bg-slate-mid text-white border border-slate-border hover:bg-slate-border focus:ring-slate-border',
    ghost:     'text-white-dim hover:text-white hover:bg-slate-mid focus:ring-slate-border',
    danger:    'bg-red-loss text-white hover:bg-red-600 focus:ring-red-loss',
  }

  const sizes = {
    sm: 'gap-1.5 px-3 py-1.5 text-xs',
    md: 'gap-2 px-4 py-2 text-sm',
    lg: 'gap-2 px-6 py-3 text-base',
  }

  return (
    <button
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}
