interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

export function Spinner({ size = 'md', className = '' }: SpinnerProps) {
  const sizes = { sm: 'w-4 h-4 border', md: 'w-8 h-8 border-2', lg: 'w-12 h-12 border-2' }
  return (
    <div
      className={`${sizes[size]} border-lime border-t-transparent rounded-full animate-spin ${className}`}
    />
  )
}
