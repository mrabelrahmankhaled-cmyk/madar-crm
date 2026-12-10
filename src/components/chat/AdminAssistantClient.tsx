// @ts-nocheck
'use client'

import { useState, useRef, useEffect } from 'react'
import { useChat } from 'ai/react'
import { Bot, X, Send, Loader2, Check } from 'lucide-react'
import type { AppRole } from '@/types/database'
import { ConfirmationCard } from './ConfirmationCard'
import { updateLeadStatus } from '@/app/actions/leads'

export default function AdminAssistantClient({ userRole }: { userRole: AppRole }) {
  const [isOpen, setIsOpen] = useState(false)
  const [localInput, setLocalInput] = useState('')
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const [executingToolId, setExecutingToolId] = useState<string | null>(null)

  const { messages = [], append, isLoading, error, addToolResult } = useChat({
    api: '/api/chat',
    maxSteps: 5,
  })

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!localInput.trim() || isLoading) return
    append({ role: 'user', content: localInput })
    setLocalInput('')
  }

  const handleConfirm = async (toolCallId: string, args: { leadId: string, newStatus: string }) => {
    setExecutingToolId(toolCallId)
    try {
      const res = await updateLeadStatus(args.leadId, args.newStatus)
      if (res.success) {
        addToolResult({ toolCallId, result: { success: true, message: 'تم التحديث بنجاح' } })
      } else {
        addToolResult({ toolCallId, result: { success: false, error_code: 'PERMISSION_DENIED', error_context: res.error || 'ليس لديك صلاحية لتعديل هذا العميل' } })
      }
    } catch (err: any) {
      addToolResult({ toolCallId, result: { success: false, error_code: 'SERVER_ERROR', error_context: err.message } })
    } finally {
      setExecutingToolId(null)
    }
  }

  const handleCancel = (toolCallId: string) => {
    addToolResult({ toolCallId, result: { success: false, cancelled_by_user: true } })
  }

  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages])

  // Only render for ADMINs (Temporarily Hidden)
  return null;
}
