'use client'

import { useEffect, useState, useTransition } from 'react'
import { Command } from 'cmdk'
import { useRouter } from 'next/navigation'
import { Search, User, CheckSquare, Loader2 } from 'lucide-react'
import { globalSearch, type SearchResultItem } from '@/app/actions/search'

// Simple debounce hook
function useDebounce<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value)
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value)
    }, delay)
    return () => clearTimeout(handler)
  }, [value, delay])
  return debouncedValue
}

export default function CommandPaletteClient() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResultItem[]>([])
  const [isPending, startTransition] = useTransition()
  const router = useRouter()

  const debouncedQuery = useDebounce(query, 300)

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((open) => !open)
      }
    }
    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  }, [])

  useEffect(() => {
    if (!debouncedQuery) {
      setResults([])
      return
    }

    startTransition(async () => {
      const res = await globalSearch(debouncedQuery)
      setResults(res)
    })
  }, [debouncedQuery])

  const handleSelect = (id: string) => {
    setOpen(false)
    setQuery('')
    router.push(`/leads/${id}`)
  }

  // To allow opening from Topbar via a custom event
  useEffect(() => {
    const handleOpen = () => setOpen(true)
    window.addEventListener('open-command-palette', handleOpen)
    return () => window.removeEventListener('open-command-palette', handleOpen)
  }, [])

  if (!open) return null

  const leads = results.filter((r) => r.type === 'lead')
  const tasks = results.filter((r) => r.type === 'task')

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center pt-[15vh] sm:pt-[20vh]" dir="rtl">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-canvas/80 backdrop-blur-sm transition-opacity" 
        onClick={() => setOpen(false)}
      />

      {/* Modal */}
      <Command 
        className="relative z-[101] w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl animate-in fade-in zoom-in-95"
        label="Global Command Menu"
        shouldFilter={false} // We filter on the server
      >
        <div className="flex items-center border-b border-line px-4" cmdk-input-wrapper="">
          <Search className="h-5 w-5 text-primary-ink" />
          <Command.Input
            autoFocus
            value={query}
            onValueChange={setQuery}
            placeholder="ابحث عن عميل، رقم هاتف، أو مهمة..."
            className="flex h-14 w-full rounded-md bg-transparent px-3 py-3 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-0"
          />
          {isPending && <Loader2 className="h-5 w-5 animate-spin text-muted" />}
        </div>

        <Command.List className="max-h-[300px] overflow-y-auto p-2 scrollbar-hide">
          <Command.Empty className="py-6 text-center text-sm text-muted">
            {isPending ? 'جاري البحث...' : 'لا توجد نتائج مطابقة.'}
          </Command.Empty>

          {leads.length > 0 && (
            <Command.Group heading="العملاء" className="px-2 py-1.5 text-xs font-semibold text-muted [&_[cmdk-group-heading]]:mb-2 [&_[cmdk-group-heading]]:px-2">
              {leads.map((lead) => (
                <Command.Item
                  key={`lead-${lead.id}`}
                  value={`lead-${lead.id}`}
                  onSelect={() => handleSelect(lead.id)}
                  className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-ink aria-selected:bg-primary-soft aria-selected:text-primary-ink data-[selected=true]:bg-primary-soft data-[selected=true]:text-primary-ink transition"
                >
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-50">
                    <User size={16} />
                  </div>
                  <div className="flex flex-col">
                    <span className="font-semibold">{lead.title}</span>
                    <span className="text-[11px] text-zinc-500">{lead.subtitle}</span>
                  </div>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {tasks.length > 0 && (
            <Command.Group heading="المهام" className="px-2 py-1.5 text-xs font-semibold text-muted [&_[cmdk-group-heading]]:mb-2 [&_[cmdk-group-heading]]:px-2">
              {tasks.map((task) => (
                <Command.Item
                  key={`task-${task.id}`}
                  value={`task-${task.id}`}
                  onSelect={() => handleSelect(task.id)}
                  className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-ink aria-selected:bg-primary-soft aria-selected:text-primary-ink data-[selected=true]:bg-primary-soft data-[selected=true]:text-primary-ink transition"
                >
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-50">
                    <CheckSquare size={16} />
                  </div>
                  <div className="flex flex-col">
                    <span className="font-semibold">{task.title}</span>
                    <span className="text-[11px] text-zinc-500">{task.subtitle}</span>
                  </div>
                </Command.Item>
              ))}
            </Command.Group>
          )}
        </Command.List>
      </Command>
    </div>
  )
}
