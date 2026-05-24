interface PageWrapperProps {
  children: React.ReactNode
  className?: string
}

export function PageWrapper({ children, className = '' }: PageWrapperProps) {
  return (
    <div className={`max-w-6xl mx-auto space-y-6 ${className}`}>
      {children}
    </div>
  )
}
