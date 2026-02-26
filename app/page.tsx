'use client'

import React, { useState, useRef, useEffect, useCallback } from 'react'
import { callAIAgent } from '@/lib/aiAgent'
import { copyToClipboard } from '@/lib/clipboard'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { VscDatabase, VscCode, VscSend, VscTrash, VscCopy, VscChevronDown, VscChevronUp } from 'react-icons/vsc'
import { HiOutlineLightBulb } from 'react-icons/hi'
import { FiInfo, FiCpu, FiMenu, FiX } from 'react-icons/fi'
import { BiData } from 'react-icons/bi'

const AGENT_ID = '69a002175c89478b3d07716a'

type Dialect = 'PostgreSQL' | 'MySQL' | 'SQL Server' | 'SQLite'

interface AgentResponse {
  query: string
  explanation: string
  dialect_notes: string
  optimization_tips: string
  summary: string
}

interface ChatMessage {
  id: string
  role: 'user' | 'agent'
  content: string
  response?: AgentResponse
  timestamp: string
  isLoading?: boolean
  error?: string
}

const DIALECTS: Dialect[] = ['PostgreSQL', 'MySQL', 'SQL Server', 'SQLite']

const SAMPLE_MESSAGES: ChatMessage[] = [
  {
    id: 'sample-1',
    role: 'user',
    content: 'Find all customers who placed more than 3 orders in the last month with their total spend',
    timestamp: new Date(Date.now() - 120000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  },
  {
    id: 'sample-2',
    role: 'agent',
    content: '',
    response: {
      query: `SELECT \n  c.customer_id,\n  c.first_name,\n  c.last_name,\n  c.email,\n  COUNT(o.order_id) AS order_count,\n  SUM(o.total_amount) AS total_spend\nFROM customers c\nINNER JOIN orders o\n  ON c.customer_id = o.customer_id\nWHERE o.order_date >= CURRENT_DATE - INTERVAL '30 days'\nGROUP BY \n  c.customer_id,\n  c.first_name,\n  c.last_name,\n  c.email\nHAVING COUNT(o.order_id) > 3\nORDER BY total_spend DESC;`,
      explanation: `1. **Join customers with orders** - We use an INNER JOIN to connect the customers table with the orders table on customer_id.\n2. **Filter by date range** - The WHERE clause limits results to orders placed within the last 30 days using CURRENT_DATE and INTERVAL.\n3. **Group by customer** - GROUP BY aggregates the results per customer so we can count orders and sum totals.\n4. **Apply the threshold** - HAVING COUNT(o.order_id) > 3 filters out customers with 3 or fewer orders.\n5. **Sort by spend** - ORDER BY total_spend DESC puts the highest spenders at the top.`,
      dialect_notes: `- PostgreSQL supports INTERVAL '30 days' syntax natively.\n- CURRENT_DATE returns the current date without time component.\n- For MySQL, use DATE_SUB(CURDATE(), INTERVAL 30 DAY) instead.\n- For SQL Server, use DATEADD(DAY, -30, GETDATE()).`,
      optimization_tips: `- **Add an index** on orders(order_date, customer_id) to speed up the date range filter and join.\n- **Consider a covering index** on orders(customer_id, order_date, total_amount) to avoid table lookups.\n- If the orders table is very large, partitioning by order_date can significantly improve performance.`,
      summary: 'Retrieves customers with more than 3 orders in the last 30 days, showing their order count and total spending, sorted by highest spend.',
    },
    timestamp: new Date(Date.now() - 115000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  },
  {
    id: 'sample-3',
    role: 'user',
    content: 'Can you optimize this query? It runs slowly on large tables.',
    timestamp: new Date(Date.now() - 60000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  },
  {
    id: 'sample-4',
    role: 'agent',
    content: '',
    response: {
      query: `WITH recent_orders AS (\n  SELECT \n    customer_id,\n    COUNT(*) AS order_count,\n    SUM(total_amount) AS total_spend\n  FROM orders\n  WHERE order_date >= CURRENT_DATE - INTERVAL '30 days'\n  GROUP BY customer_id\n  HAVING COUNT(*) > 3\n)\nSELECT \n  c.customer_id,\n  c.first_name,\n  c.last_name,\n  c.email,\n  ro.order_count,\n  ro.total_spend\nFROM recent_orders ro\nINNER JOIN customers c\n  ON ro.customer_id = c.customer_id\nORDER BY ro.total_spend DESC;`,
      explanation: `1. **Use a CTE for pre-aggregation** - The WITH clause first aggregates orders, reducing the number of rows before joining.\n2. **Filter early** - By filtering and grouping in the CTE, we minimize the data that needs to be joined.\n3. **Join only qualifying rows** - The INNER JOIN now connects only customers who meet the threshold, avoiding unnecessary lookups.\n4. **Reduced I/O** - This approach reads the customers table only for rows that match, instead of joining all rows first.`,
      dialect_notes: `- CTEs (WITH clause) are supported in PostgreSQL 8.4+, MySQL 8.0+, SQL Server 2005+, and SQLite 3.8.3+.\n- This is a non-recursive CTE, so performance is generally good across all dialects.`,
      optimization_tips: `- **Composite index** on orders(order_date, customer_id, total_amount) is critical for this pattern.\n- **Primary key index** on customers(customer_id) should already exist.\n- Expected improvement: 40-60% faster on tables with 1M+ rows due to reduced join size.\n- Consider adding EXPLAIN ANALYZE to verify the query plan.`,
      summary: 'Optimized version using a CTE to pre-aggregate orders before joining with customers, reducing I/O and improving performance on large datasets.',
    },
    timestamp: new Date(Date.now() - 55000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  },
]

// --- SQL Syntax Highlighter ---
function highlightSQL(sql: string): React.ReactNode[] {
  const lines = sql.split('\n')
  return lines.map((line, lineIndex) => {
    const tokens = tokenizeLine(line)
    return (
      <div key={lineIndex} className="flex">
        <span className="select-none w-10 text-right pr-4 shrink-0" style={{ color: 'hsl(50 6% 40%)' }}>
          {lineIndex + 1}
        </span>
        <span className="flex-1">
          {tokens.map((token, tokenIndex) => (
            <span key={tokenIndex} style={{ color: token.color }}>
              {token.text}
            </span>
          ))}
        </span>
      </div>
    )
  })
}

interface Token {
  text: string
  color: string
}

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER',
  'ON', 'AND', 'OR', 'NOT', 'IN', 'EXISTS', 'BETWEEN', 'LIKE', 'ILIKE',
  'IS', 'NULL', 'AS', 'ORDER', 'BY', 'GROUP', 'HAVING', 'LIMIT', 'OFFSET',
  'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE',
  'ALTER', 'DROP', 'INDEX', 'VIEW', 'WITH', 'RECURSIVE', 'UNION', 'ALL',
  'DISTINCT', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'ASC', 'DESC',
  'TOP', 'OVER', 'PARTITION', 'CROSS', 'NATURAL', 'FULL', 'USING',
  'EXCEPT', 'INTERSECT', 'FETCH', 'NEXT', 'ROWS', 'ONLY', 'FIRST',
  'LAST', 'NULLS', 'PRECEDING', 'FOLLOWING', 'UNBOUNDED', 'CURRENT',
  'ROW', 'RANGE', 'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'CONSTRAINT',
  'DEFAULT', 'CHECK', 'UNIQUE', 'AUTO_INCREMENT', 'SERIAL', 'IDENTITY',
  'BEGIN', 'DECLARE', 'VARCHAR', 'INT', 'INTEGER', 'BIGINT', 'FLOAT',
  'DECIMAL', 'BOOLEAN', 'DATE', 'TIMESTAMP', 'TEXT', 'CTE', 'WINDOW',
  'FUNCTION', 'IF',
])

const SQL_FUNCTIONS = new Set([
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'COALESCE', 'CAST', 'CONVERT',
  'ROW_NUMBER', 'RANK', 'DENSE_RANK', 'LAG', 'LEAD', 'CURRENT_DATE',
  'CURRENT_TIMESTAMP', 'NOW', 'DATE_SUB', 'DATEADD', 'GETDATE', 'CURDATE',
  'EXTRACT', 'DATE_TRUNC', 'SUBSTRING', 'TRIM', 'UPPER', 'LOWER',
  'LENGTH', 'CONCAT', 'REPLACE', 'ROUND', 'CEIL', 'FLOOR', 'ABS',
  'EXPLAIN', 'ANALYZE',
])

const COLOR_KEYWORD = 'hsl(338 95% 56%)'
const COLOR_FUNCTION = 'hsl(80 76% 53%)'
const COLOR_STRING = 'hsl(52 100% 62%)'
const COLOR_NUMBER = 'hsl(261 100% 75%)'
const COLOR_COMMENT = 'hsl(50 6% 58%)'
const COLOR_DEFAULT = 'hsl(60 30% 96%)'
const COLOR_OPERATOR = 'hsl(338 95% 56%)'

function tokenizeLine(line: string): Token[] {
  const tokens: Token[] = []
  let i = 0

  while (i < line.length) {
    // Skip whitespace
    if (line[i] === ' ' || line[i] === '\t') {
      let ws = ''
      while (i < line.length && (line[i] === ' ' || line[i] === '\t')) {
        ws += line[i]
        i++
      }
      tokens.push({ text: ws, color: COLOR_DEFAULT })
      continue
    }

    // Single-line comment --
    if (line[i] === '-' && i + 1 < line.length && line[i + 1] === '-') {
      tokens.push({ text: line.slice(i), color: COLOR_COMMENT })
      i = line.length
      continue
    }

    // String literal
    if (line[i] === "'") {
      let str = "'"
      i++
      while (i < line.length && line[i] !== "'") {
        str += line[i]
        i++
      }
      if (i < line.length) {
        str += "'"
        i++
      }
      tokens.push({ text: str, color: COLOR_STRING })
      continue
    }

    // Number
    if (/\d/.test(line[i]) && (i === 0 || /[\s,()=<>+\-*/]/.test(line[i - 1]))) {
      let num = ''
      while (i < line.length && /[\d.]/.test(line[i])) {
        num += line[i]
        i++
      }
      tokens.push({ text: num, color: COLOR_NUMBER })
      continue
    }

    // Operators and punctuation
    if (/[(),;=<>+\-*/%.]/.test(line[i])) {
      const ch = line[i]
      if (ch === '(' || ch === ')' || ch === ',' || ch === ';' || ch === '.') {
        tokens.push({ text: ch, color: COLOR_DEFAULT })
      } else {
        let op = ch
        if (i + 1 < line.length && (line[i + 1] === '=' || line[i + 1] === '>')) {
          op += line[i + 1]
          i++
        }
        tokens.push({ text: op, color: COLOR_OPERATOR })
      }
      i++
      continue
    }

    // Word (keyword, function, or identifier)
    if (/[a-zA-Z_]/.test(line[i])) {
      let word = ''
      while (i < line.length && /[a-zA-Z0-9_]/.test(line[i])) {
        word += line[i]
        i++
      }
      const upper = word.toUpperCase()
      if (SQL_KEYWORDS.has(upper)) {
        tokens.push({ text: word, color: COLOR_KEYWORD })
      } else if (SQL_FUNCTIONS.has(upper)) {
        tokens.push({ text: word, color: COLOR_FUNCTION })
      } else {
        tokens.push({ text: word, color: COLOR_DEFAULT })
      }
      continue
    }

    // Anything else
    tokens.push({ text: line[i], color: COLOR_DEFAULT })
    i++
  }

  return tokens
}

// --- Markdown Renderer ---
function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-2">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### '))
          return (
            <h4 key={i} className="font-semibold text-sm mt-3 mb-1">
              {line.slice(4)}
            </h4>
          )
        if (line.startsWith('## '))
          return (
            <h3 key={i} className="font-semibold text-base mt-3 mb-1">
              {line.slice(3)}
            </h3>
          )
        if (line.startsWith('# '))
          return (
            <h2 key={i} className="font-bold text-lg mt-4 mb-2">
              {line.slice(2)}
            </h2>
          )
        if (line.startsWith('- ') || line.startsWith('* '))
          return (
            <li key={i} className="ml-4 list-disc text-sm leading-relaxed">
              {formatInline(line.slice(2))}
            </li>
          )
        if (/^\d+\.\s/.test(line))
          return (
            <li key={i} className="ml-4 list-decimal text-sm leading-relaxed">
              {formatInline(line.replace(/^\d+\.\s/, ''))}
            </li>
          )
        if (!line.trim()) return <div key={i} className="h-1" />
        return (
          <p key={i} className="text-sm leading-relaxed">
            {formatInline(line)}
          </p>
        )
      })}
    </div>
  )
}

function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold text-foreground">
        {part}
      </strong>
    ) : (
      <span key={i}>{part}</span>
    )
  )
}

// --- ErrorBoundary ---
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, error: '' }
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
          <div className="text-center p-8 max-w-md">
            <h2 className="text-xl font-semibold mb-2">Something went wrong</h2>
            <p className="text-muted-foreground mb-4 text-sm">{this.state.error}</p>
            <button
              onClick={() => this.setState({ hasError: false, error: '' })}
              className="px-4 py-2 bg-primary text-primary-foreground text-sm"
            >
              Try again
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// --- Collapsible Section ---
function CollapsibleSection({
  title,
  icon,
  children,
  defaultOpen = false,
}: {
  title: string
  icon: React.ReactNode
  children: React.ReactNode
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <div className="border border-border">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2 px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-secondary/50 transition-colors"
      >
        {icon}
        <span className="flex-1 text-left">{title}</span>
        {open ? <VscChevronUp className="w-3.5 h-3.5" /> : <VscChevronDown className="w-3.5 h-3.5" />}
      </button>
      {open && (
        <div className="px-3 pb-3 text-muted-foreground">
          {children}
        </div>
      )}
    </div>
  )
}

// --- SQL Code Block ---
function SQLCodeBlock({ sql, messageId }: { sql: string; messageId: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = useCallback(async () => {
    const ok = await copyToClipboard(sql)
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }, [sql])

  if (!sql) return null

  return (
    <div className="border border-border bg-secondary">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-border bg-background/50">
        <Badge variant="outline" className="text-xs font-mono">SQL</Badge>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors px-2 py-1"
        >
          <VscCopy className="w-3.5 h-3.5" />
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <div className="p-3 overflow-x-auto font-mono text-sm leading-relaxed">
        {highlightSQL(sql)}
      </div>
    </div>
  )
}

// --- Agent Response Card ---
function AgentResponseCard({ message }: { message: ChatMessage }) {
  const response = message.response
  if (!response) return null

  return (
    <div className="space-y-3">
      {response.summary && (
        <div className="text-sm text-foreground leading-relaxed">
          {renderMarkdown(response.summary)}
        </div>
      )}

      {response.query && (
        <SQLCodeBlock sql={response.query} messageId={message.id} />
      )}

      {response.explanation && (
        <CollapsibleSection
          title="Explanation"
          icon={<FiInfo className="w-3.5 h-3.5" />}
          defaultOpen={true}
        >
          {renderMarkdown(response.explanation)}
        </CollapsibleSection>
      )}

      {response.dialect_notes && (
        <CollapsibleSection
          title="Dialect Notes"
          icon={<VscDatabase className="w-3.5 h-3.5" />}
        >
          {renderMarkdown(response.dialect_notes)}
        </CollapsibleSection>
      )}

      {response.optimization_tips && (
        <CollapsibleSection
          title="Optimization Tips"
          icon={<HiOutlineLightBulb className="w-3.5 h-3.5" />}
        >
          {renderMarkdown(response.optimization_tips)}
        </CollapsibleSection>
      )}
    </div>
  )
}

// --- Loading Skeleton ---
function LoadingSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  )
}

// --- Clear Confirm Dialog ---
function ClearConfirmDialog({
  open,
  onConfirm,
  onCancel,
}: {
  open: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="bg-card border border-border p-6 max-w-sm w-full mx-4 shadow-xl">
        <h3 className="text-lg font-semibold text-foreground mb-2">Clear conversation?</h3>
        <p className="text-sm text-muted-foreground mb-6">
          This will remove all messages from the current session. This action cannot be undone.
        </p>
        <div className="flex gap-3 justify-end">
          <button
            onClick={onCancel}
            className="px-4 py-2 text-sm border border-border text-foreground hover:bg-secondary transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="px-4 py-2 text-sm bg-destructive text-destructive-foreground hover:bg-destructive/90 transition-colors"
          >
            Clear All
          </button>
        </div>
      </div>
    </div>
  )
}

// --- Main Page ---
export default function Page() {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [dialect, setDialect] = useState<Dialect>('PostgreSQL')
  const [schema, setSchema] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [schemaExpanded, setSchemaExpanded] = useState(true)
  const [isLoading, setIsLoading] = useState(false)
  const [sessionId, setSessionId] = useState('')
  const [validationError, setValidationError] = useState('')
  const [showClearConfirm, setShowClearConfirm] = useState(false)
  const [sampleData, setSampleData] = useState(false)
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)
  const [dialectDropdownOpen, setDialectDropdownOpen] = useState(false)

  const chatEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)

  // Initialize session ID on mount
  useEffect(() => {
    setSessionId(`session_${Date.now()}_${Math.random().toString(36).slice(2)}`)
  }, [])

  // Auto-scroll to bottom
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sampleData])

  // Close dropdown on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDialectDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  const displayMessages = sampleData ? SAMPLE_MESSAGES : messages

  const handleSend = useCallback(async () => {
    const trimmed = input.trim()
    if (!trimmed) {
      setValidationError('Please enter a query or description.')
      return
    }
    setValidationError('')

    const userMsg: ChatMessage = {
      id: `msg_${Date.now()}_user`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }

    const loadingMsg: ChatMessage = {
      id: `msg_${Date.now()}_agent`,
      role: 'agent',
      content: '',
      timestamp: '',
      isLoading: true,
    }

    setMessages(prev => [...prev, userMsg, loadingMsg])
    setInput('')
    setIsLoading(true)
    setActiveAgentId(AGENT_ID)

    // Build context message
    let contextMessage = `[Database Dialect: ${dialect}]`
    if (schema.trim()) {
      contextMessage += `\n[Schema Context:\n${schema.trim()}\n]`
    }
    contextMessage += `\n\nUser Request: ${trimmed}`

    try {
      const result = await callAIAgent(contextMessage, AGENT_ID, {
        session_id: sessionId,
      })

      let parsedData: AgentResponse = {
        query: '',
        explanation: '',
        dialect_notes: '',
        optimization_tips: '',
        summary: '',
      }

      if (result.success) {
        const agentResult = result?.response?.result
        let data: Record<string, unknown> = {}

        if (typeof agentResult === 'string') {
          try {
            data = JSON.parse(agentResult)
          } catch {
            data = { summary: agentResult }
          }
        } else if (agentResult && typeof agentResult === 'object') {
          data = agentResult as Record<string, unknown>
        }

        parsedData = {
          query: (typeof data?.query === 'string' ? data.query : '') || '',
          explanation: (typeof data?.explanation === 'string' ? data.explanation : '') || '',
          dialect_notes: (typeof data?.dialect_notes === 'string' ? data.dialect_notes : '') || '',
          optimization_tips: (typeof data?.optimization_tips === 'string' ? data.optimization_tips : '') || '',
          summary: (typeof data?.summary === 'string' ? data.summary : '') || '',
        }

        // If no structured fields, try to extract from message
        if (!parsedData.query && !parsedData.summary && !parsedData.explanation) {
          const fallbackText = result?.response?.message || ''
          if (fallbackText) {
            parsedData.summary = fallbackText
          }
        }
      }

      setMessages(prev =>
        prev.map(m =>
          m.id === loadingMsg.id
            ? {
                ...m,
                isLoading: false,
                response: parsedData,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                error: result.success ? undefined : (result?.error || 'Failed to get response'),
              }
            : m
        )
      )
    } catch (err) {
      setMessages(prev =>
        prev.map(m =>
          m.id === loadingMsg.id
            ? {
                ...m,
                isLoading: false,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                error: 'Network error. Please try again.',
              }
            : m
        )
      )
    } finally {
      setIsLoading(false)
      setActiveAgentId(null)
    }
  }, [input, dialect, schema, sessionId])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        handleSend()
      }
    },
    [handleSend]
  )

  const handleClearChat = useCallback(() => {
    setMessages([])
    setShowClearConfirm(false)
  }, [])

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value)
    if (validationError) setValidationError('')
    // Auto-resize
    const textarea = e.target
    textarea.style.height = 'auto'
    const lineHeight = 24
    const maxLines = 6
    const maxHeight = lineHeight * maxLines
    textarea.style.height = Math.min(textarea.scrollHeight, maxHeight) + 'px'
  }, [validationError])

  return (
    <ErrorBoundary>
      <div className="min-h-screen h-screen flex flex-col bg-background text-foreground overflow-hidden">
        {/* Header */}
        <header className="h-12 shrink-0 flex items-center justify-between px-4 border-b border-border bg-card">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="p-1.5 text-muted-foreground hover:text-foreground transition-colors lg:hidden"
              aria-label="Toggle sidebar"
            >
              {sidebarOpen ? <FiX className="w-4 h-4" /> : <FiMenu className="w-4 h-4" />}
            </button>
            <div className="flex items-center gap-2">
              <VscCode className="w-5 h-5 text-primary" />
              <h1 className="text-sm font-bold tracking-tight">SQL Query Architect</h1>
            </div>
          </div>

          <Badge variant="outline" className="font-mono text-xs hidden sm:inline-flex">
            <VscDatabase className="w-3 h-3 mr-1" />
            {dialect}
          </Badge>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="sample-toggle" className="text-xs text-muted-foreground select-none">
                Sample Data
              </label>
              <Switch
                id="sample-toggle"
                checked={sampleData}
                onCheckedChange={setSampleData}
              />
            </div>
            <button
              onClick={() => {
                if (messages.length > 0) setShowClearConfirm(true)
              }}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-destructive transition-colors px-2 py-1.5"
              disabled={messages.length === 0 && !sampleData}
            >
              <VscTrash className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          </div>
        </header>

        <div className="flex flex-1 overflow-hidden">
          {/* Sidebar */}
          <aside
            className={`${sidebarOpen ? 'w-72' : 'w-0'} shrink-0 border-r border-border bg-sidebar flex flex-col transition-all duration-200 overflow-hidden`}
          >
            <div className="p-3 space-y-4 min-w-[288px]">
              {/* Dialect Selector */}
              <div>
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 block">
                  Database Dialect
                </label>
                <div className="relative" ref={dropdownRef}>
                  <button
                    onClick={() => setDialectDropdownOpen(!dialectDropdownOpen)}
                    className="w-full flex items-center justify-between px-3 py-2 text-sm bg-input border border-border hover:border-muted-foreground/50 transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <VscDatabase className="w-3.5 h-3.5 text-primary" />
                      {dialect}
                    </span>
                    <VscChevronDown className={`w-3.5 h-3.5 text-muted-foreground transition-transform ${dialectDropdownOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {dialectDropdownOpen && (
                    <div className="absolute z-50 mt-1 w-full bg-popover border border-border shadow-lg">
                      {DIALECTS.map(d => (
                        <button
                          key={d}
                          onClick={() => {
                            setDialect(d)
                            setDialectDropdownOpen(false)
                          }}
                          className={`w-full text-left px-3 py-2 text-sm hover:bg-secondary transition-colors flex items-center gap-2 ${d === dialect ? 'text-primary font-medium' : 'text-foreground'}`}
                        >
                          <VscDatabase className="w-3 h-3" />
                          {d}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Schema Context */}
              <div>
                <button
                  onClick={() => setSchemaExpanded(!schemaExpanded)}
                  className="w-full flex items-center justify-between text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2"
                >
                  <span className="flex items-center gap-1.5">
                    <BiData className="w-3.5 h-3.5" />
                    Schema Context
                  </span>
                  {schemaExpanded ? <VscChevronUp className="w-3 h-3" /> : <VscChevronDown className="w-3 h-3" />}
                </button>
                {schemaExpanded && (
                  <div className="space-y-2">
                    <textarea
                      value={schema}
                      onChange={e => setSchema(e.target.value)}
                      placeholder="Paste your CREATE TABLE statements here..."
                      className="w-full h-48 px-3 py-2 text-xs font-mono bg-input border border-border resize-y placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-ring text-foreground"
                    />
                    {schema.trim() && (
                      <button
                        onClick={() => setSchema('')}
                        className="text-xs text-muted-foreground hover:text-destructive transition-colors"
                      >
                        Clear Schema
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Agent Info */}
              <div className="border-t border-border pt-4">
                <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">
                  Agent Status
                </div>
                <div className="flex items-center gap-2 px-2 py-1.5 bg-secondary/50 border border-border">
                  <div className={`w-2 h-2 shrink-0 ${activeAgentId === AGENT_ID ? 'bg-accent animate-pulse' : 'bg-muted-foreground/40'}`} />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-foreground truncate">SQL Query Agent</div>
                    <div className="text-xs text-muted-foreground truncate font-mono">{AGENT_ID.slice(0, 12)}...</div>
                  </div>
                  {activeAgentId === AGENT_ID && (
                    <FiCpu className="w-3 h-3 text-accent ml-auto shrink-0 animate-spin" />
                  )}
                </div>
              </div>
            </div>
          </aside>

          {/* Main Chat Area */}
          <main className="flex-1 flex flex-col overflow-hidden">
            {/* Chat Messages */}
            <ScrollArea className="flex-1">
              <div className="max-w-3xl mx-auto px-4 py-6 space-y-6">
                {displayMessages.length === 0 && (
                  <div className="flex flex-col items-center justify-center py-24 text-center">
                    <div className="w-16 h-16 flex items-center justify-center bg-secondary border border-border mb-6">
                      <VscCode className="w-8 h-8 text-primary" />
                    </div>
                    <h2 className="text-lg font-semibold text-foreground mb-2">
                      SQL Query Architect
                    </h2>
                    <p className="text-sm text-muted-foreground max-w-md leading-relaxed">
                      Describe what data you need, paste a query to optimize, or ask any SQL question.
                      Select your database dialect and optionally provide schema context for more accurate results.
                    </p>
                    <div className="flex flex-wrap gap-2 mt-6 justify-center">
                      {[
                        'Find top 10 customers by revenue',
                        'Optimize a slow JOIN query',
                        'Explain window functions',
                      ].map(suggestion => (
                        <button
                          key={suggestion}
                          onClick={() => {
                            setInput(suggestion)
                            inputRef.current?.focus()
                          }}
                          className="text-xs px-3 py-1.5 border border-border text-muted-foreground hover:text-foreground hover:border-muted-foreground/50 transition-colors"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {displayMessages.map(msg => (
                  <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    {msg.role === 'agent' && (
                      <div className="w-7 h-7 shrink-0 flex items-center justify-center bg-secondary border border-border mr-3 mt-1">
                        <FiCpu className="w-3.5 h-3.5 text-accent" />
                      </div>
                    )}
                    <div
                      className={`max-w-[85%] ${msg.role === 'user' ? 'bg-primary text-primary-foreground px-4 py-2.5' : 'bg-card border border-border px-4 py-3 flex-1 max-w-2xl'}`}
                    >
                      {msg.role === 'user' && (
                        <p className="text-sm leading-relaxed font-mono">{msg.content}</p>
                      )}

                      {msg.role === 'agent' && msg.isLoading && (
                        <LoadingSkeleton />
                      )}

                      {msg.role === 'agent' && !msg.isLoading && msg.error && (
                        <div className="text-sm text-destructive">
                          <p className="font-medium mb-1">Error</p>
                          <p className="text-xs text-muted-foreground">{msg.error}</p>
                        </div>
                      )}

                      {msg.role === 'agent' && !msg.isLoading && !msg.error && msg.response && (
                        <AgentResponseCard message={msg} />
                      )}

                      {msg.timestamp && (
                        <div className={`text-xs mt-2 ${msg.role === 'user' ? 'text-primary-foreground/60' : 'text-muted-foreground/60'}`}>
                          {msg.timestamp}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>
            </ScrollArea>

            {/* Input Bar */}
            <div className="shrink-0 border-t border-border bg-card px-4 py-3">
              <div className="max-w-3xl mx-auto">
                {validationError && (
                  <p className="text-xs text-destructive mb-2">{validationError}</p>
                )}
                <div className="flex gap-2 items-end">
                  <div className="flex-1 relative">
                    <textarea
                      ref={inputRef}
                      value={input}
                      onChange={handleInputChange}
                      onKeyDown={handleKeyDown}
                      placeholder="Describe your query or paste SQL to debug..."
                      rows={1}
                      disabled={isLoading || sampleData}
                      className="w-full px-3 py-2.5 text-sm font-mono bg-input border border-border resize-none placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-ring text-foreground disabled:opacity-50"
                      style={{ minHeight: '40px', maxHeight: '144px' }}
                    />
                    <div className="absolute bottom-1 right-2 text-xs text-muted-foreground/40">
                      Ctrl+Enter
                    </div>
                  </div>
                  <button
                    onClick={handleSend}
                    disabled={isLoading || sampleData}
                    className="shrink-0 px-4 py-2.5 bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                  >
                    {isLoading ? (
                      <FiCpu className="w-4 h-4 animate-spin" />
                    ) : (
                      <VscSend className="w-4 h-4" />
                    )}
                    Send
                  </button>
                </div>
              </div>
            </div>
          </main>
        </div>

        {/* Clear Confirm Dialog */}
        <ClearConfirmDialog
          open={showClearConfirm}
          onConfirm={handleClearChat}
          onCancel={() => setShowClearConfirm(false)}
        />
      </div>
    </ErrorBoundary>
  )
}
