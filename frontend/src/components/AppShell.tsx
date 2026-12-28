import type { ReactNode } from 'react'
import { SidebarProvider } from '@/components/ui/sidebar'

/**
 * Casca das páginas com menu. A primeira coluna acompanha a largura animada da barra lateral;
 * o AppHeader usa `display: contents` para ocupar as duas colunas.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <SidebarProvider className="grid min-h-screen grid-cols-[auto_minmax(0,1fr)] content-start bg-background *:col-start-2">
      {children}
    </SidebarProvider>
  )
}
