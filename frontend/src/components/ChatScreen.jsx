import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import './ChatScreen.css'
import './HistoryPanel.css'
import HistoryPanel from './HistoryPanel'

import API_URL from '../config'

const DRAFT_STORAGE_KEY = 'anchored_patient_chat_draft_v1'

const STARTER_PROMPTS = [
  'I’ve been feeling overwhelmed lately',
  'I had a hard time sleeping last night',
  'I want to talk through something on my mind',
  'Just doing a quick check-in today',
]

function formatMessageTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  })
}

function ChatScreen({ onLogout }) {
  const [message, setMessage] = useState(() => {
    try {
      return localStorage.getItem(DRAFT_STORAGE_KEY) || ''
    } catch {
      return ''
    }
  })
  const [showHistory, setShowHistory] = useState(false)
  const [messages, setMessages] = useState([])
  const [chatId, setChatId] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadingConversation, setLoadingConversation] = useState(false)
  const [error, setError] = useState('')
  const [showScrollToLatest, setShowScrollToLatest] = useState(false)
  const [copiedMessageId, setCopiedMessageId] = useState(null)
  const messageListRef = useRef(null)
  const composerTextareaRef = useRef(null)

  const hasConversation = messages.length > 0

  useEffect(() => {
    try {
      if (message.trim()) {
        localStorage.setItem(DRAFT_STORAGE_KEY, message)
      } else {
        localStorage.removeItem(DRAFT_STORAGE_KEY)
      }
    } catch {
      // Ignore storage quota/access errors
    }
  }, [message])

  useEffect(() => {
    if (!showHistory) return
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setShowHistory(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showHistory])

  function handleMessageListScroll() {
    const el = messageListRef.current
    if (!el) return
    const distanceFromBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight
    setShowScrollToLatest(distanceFromBottom > 90)
  }

  function scrollToLatestMessage() {
    const el = messageListRef.current
    if (!el) return
    el.scrollTo({
      top: el.scrollHeight,
      behavior: 'smooth',
    })
    setShowScrollToLatest(false)
  }

  useEffect(() => {
    const el = messageListRef.current
    if (!el) return
    const distanceFromBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight
    if (distanceFromBottom <= 140 || loading) {
      el.scrollTop = el.scrollHeight
      setShowScrollToLatest(false)
    }
  }, [messages, loading])

  async function handleSend(event) {
    if (event) {
      event.preventDefault()
    }

    const trimmedMessage = message.trim()

    if (!trimmedMessage || loading || loadingConversation) return

    const token = sessionStorage.getItem('access_token')

    if (!token) {
      setError('Your session has expired. Please log in again.')
      return
    }

    setError('')
    setLoading(true)

    const userMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: trimmedMessage,
      createdAt: new Date().toISOString(),
    }

    setMessages((current) => [...current, userMessage])
    setMessage('')
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY)
    } catch {
      // Ignore storage errors
    }

    try {
      let activeChatId = chatId

      if (activeChatId === null) {
        const createResponse = await fetch(`${API_URL}/chat`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        })

        const createData = await createResponse.json()

        if (!createResponse.ok) {
          throw new Error(
            typeof createData.detail === 'string'
              ? createData.detail
              : 'Unable to start a conversation.',
          )
        }

        activeChatId = createData.id
        setChatId(activeChatId)
      }

      const response = await fetch(
        `${API_URL}/chat/${activeChatId}/messages`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            content: trimmedMessage,
          }),
        },
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(
          typeof data.detail === 'string'
            ? data.detail
            : 'Unable to send your message. Please try again.',
        )
      }

      const fullReply = data.assistant_message || ''
      setMessages((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          sender: 'ai',
          text: fullReply,
          createdAt: data.created_at || new Date().toISOString(),
          isStreaming: Boolean(fullReply),
          revealedLength: 0,
        },
      ])
    } catch (err) {
      setError(
        err instanceof TypeError
          ? 'Could not connect to the backend. Check that FastAPI is running on port 8000.'
          : err.message || 'Something went wrong. Please try again.',
      )
    } finally {
      setLoading(false)
    }
  }

  async function handleCopyMessage(msgId, text) {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopiedMessageId(msgId)
      window.setTimeout(() => {
        setCopiedMessageId((current) => (current === msgId ? null : current))
      }, 1800)
    } catch {
      // Ignore clipboard permission errors
    }
  }

  function handleSelectStarterPrompt(promptText) {
    if (loading || loadingConversation) return
    setMessage(promptText)
    composerTextareaRef.current?.focus()
  }

  useEffect(() => {
    const lastIdx = messages.length - 1
    if (lastIdx < 0) return

    const target = messages[lastIdx]
    if (target.sender !== 'ai' || !target.isStreaming) return

    const fullText = target.text || ''
    let nextLen = target.revealedLength || 0

    const intervalId = window.setInterval(() => {
      nextLen = Math.min(fullText.length, nextLen + 3)
      const finished = nextLen >= fullText.length

      setMessages((current) =>
        current.map((item, idx) =>
          idx === lastIdx
            ? {
                ...item,
                revealedLength: nextLen,
                isStreaming: !finished,
              }
            : item,
        ),
      )

      if (!showScrollToLatest && messageListRef.current) {
        messageListRef.current.scrollTop = messageListRef.current.scrollHeight
      }

      if (finished) {
        window.clearInterval(intervalId)
      }
    }, 22)

    return () => window.clearInterval(intervalId)
  }, [messages, showScrollToLatest])

  function handleComposerKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      handleSend()
    }
  }

  async function handleSelectConversation(selectedChatId) {
    if (loadingConversation) return

    const token = sessionStorage.getItem('access_token')

    if (!token) {
      setError('Your session has expired. Please log in again.')
      return
    }

    setError('')
    setLoadingConversation(true)

    try {
      const response = await fetch(
        `${API_URL}/chat/${selectedChatId}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(
          typeof data.detail === 'string'
            ? data.detail
            : 'Unable to load this conversation.',
        )
      }

      const loadedMessages = (data.messages ?? []).map(
        (savedMessage) => ({
          id: `saved-${savedMessage.id}`,
          sender: savedMessage.sender,
          text: savedMessage.content,
          createdAt:
            savedMessage.created_at || savedMessage.timestamp || '',
        }),
      )

      setChatId(data.id)
      setMessages(loadedMessages)
      setMessage('')
      setError('')
      setShowHistory(false)
    } catch (err) {
      setError(
        err instanceof TypeError
          ? 'Could not connect to the backend. Check that FastAPI is running on port 8000.'
          : err.message || 'Unable to load this conversation.',
      )
    } finally {
      setLoadingConversation(false)
    }
  }

  function handleNewConversation() {
    setMessages([])
    setMessage('')
    setChatId(null)
    setError('')
    setShowHistory(false)
  }

  return (
    <main className="chat-page">
      <header className="chat-header">
        <div className="chat-brand">
          <div className="chat-logo-frame">
            <img
              src="/anchored-support-services-logo.png"
              alt="Anchored Support Services"
              className="chat-logo"
            />
          </div>

          <div>
            <p className="chat-brand-name">
              Anchored Support Services
            </p>

            <p className="chat-brand-subtitle">
              Clinician-Connected AI Support
            </p>
          </div>
        </div>

        <div className="chat-header-actions">
          {hasConversation && (
            <button
              type="button"
              className="chat-secondary-button"
              onClick={handleNewConversation}
              disabled={loading || loadingConversation}
            >
              New Chat
            </button>
          )}

          <button
            type="button"
            className="chat-secondary-button"
            onClick={() => setShowHistory((prev) => !prev)}
            disabled={loadingConversation}
          >
            {showHistory ? 'Hide History' : 'History'}
          </button>

          <button
            type="button"
            className="chat-secondary-button"
            onClick={onLogout}
          >
            Sign Out
          </button>
        </div>
      </header>

      <div className="chat-layout">
        <section
          className={
            hasConversation
              ? 'support-shell conversation-mode'
              : 'support-shell'
          }
        >
          {!hasConversation && (
            <div className="support-shell-heading">
              <p className="chat-eyebrow">
                YOUR SPACE
              </p>

              <h1>How are you feeling today?</h1>

              <p className="support-shell-subcopy">
                Share what is on your mind in a calm, private space connected with your care team.
              </p>

              <div
                className="starter-prompts"
                aria-label="Suggested check-in prompts"
              >
                {STARTER_PROMPTS.map((promptText) => (
                  <button
                    key={promptText}
                    type="button"
                    className="starter-prompt-chip"
                    onClick={() => handleSelectStarterPrompt(promptText)}
                    disabled={loading || loadingConversation}
                  >
                    {promptText}
                  </button>
                ))}
              </div>
            </div>
          )}

          {hasConversation && (
            <div className="message-list-wrapper">
              <div
                className="message-list"
                ref={messageListRef}
                onScroll={handleMessageListScroll}
              >
              {messages.map((chatMessage) => {
                const timeLabel = formatMessageTime(chatMessage.createdAt)
                return (
                  <div
                    key={chatMessage.id}
                    className={
                      chatMessage.sender === 'user'
                        ? 'message-row user-message-row'
                        : 'message-row ai-message-row'
                    }
                  >
                    {chatMessage.sender === 'ai' && (
                      <div className="ai-avatar-frame">
                        <img
                          src="/anchored-support-services-logo.png"
                          alt="Anchored Support Services AI"
                          className="ai-avatar"
                        />
                      </div>
                    )}

                    <div
                      className={
                        chatMessage.sender === 'user'
                          ? 'message-bubble user-message'
                          : 'message-bubble ai-message'
                      }
                    >
                      <div className="message-meta">
                        <span className="message-label">
                          {chatMessage.sender === 'user'
                            ? 'You'
                            : 'Anchored AI'}
                        </span>
                        <div className="message-meta-right">
                          {timeLabel && (
                            <span className="message-time">
                              {timeLabel}
                            </span>
                          )}
                          {chatMessage.sender === 'ai' && (
                            <button
                              type="button"
                              className="message-copy-button"
                              onClick={() => handleCopyMessage(chatMessage.id, chatMessage.text)}
                            >
                              {copiedMessageId === chatMessage.id ? 'Copied' : 'Copy'}
                            </button>
                          )}
                        </div>
                      </div>

                      {chatMessage.sender === 'user' ? (
                        <p>{chatMessage.text}</p>
                      ) : (
                        <div className="ai-message-content">
                          <ReactMarkdown>
                            {chatMessage.isStreaming
                              ? (chatMessage.text || '').slice(0, chatMessage.revealedLength || 0)
                              : chatMessage.text}
                          </ReactMarkdown>
                          {chatMessage.isStreaming && (
                            <span className="ai-stream-caret" aria-hidden="true" />
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}

              {loading && (
                <div className="message-row ai-message-row">
                  <div className="ai-avatar-frame">
                    <img
                      src="/anchored-support-services-logo.png"
                      alt=""
                      aria-hidden="true"
                      className="ai-avatar"
                    />
                  </div>

                  <div
                    className="ai-thinking"
                    role="status"
                    aria-live="polite"
                  >
                    Anchored AI is preparing a response...
                  </div>
                </div>
              )}
              </div>

              {showScrollToLatest && (
                <button
                  type="button"
                  className="jump-to-latest-button"
                  onClick={scrollToLatestMessage}
                >
                  Jump to latest
                </button>
              )}
            </div>
          )}

          {error && (
            <p
              className="chat-error"
              role="alert"
            >
              {error}
            </p>
          )}

          <form
            className={
              hasConversation
                ? 'chat-composer active-composer'
                : 'chat-composer welcome-composer'
            }
            onSubmit={handleSend}
          >
            <div className="chat-composer-main">
              <textarea
                ref={composerTextareaRef}
                value={message}
                onChange={(event) =>
                  setMessage(event.target.value)
                }
                onKeyDown={handleComposerKeyDown}
                placeholder={
                  hasConversation
                    ? 'Continue the conversation...'
                    : 'Share what’s on your mind...'
                }
                rows={hasConversation ? 2 : 3}
                disabled={loading || loadingConversation}
              />
              <span className="composer-hint">
                Press <strong>Enter</strong> to send · <strong>Shift + Enter</strong> for a new line
              </span>
            </div>

            <button
              type="submit"
              className="chat-send-button"
              disabled={
                !message.trim() ||
                loading ||
                loadingConversation
              }
            >
              {loading ? 'Sending...' : 'Send'}
            </button>
          </form>

          <div className="support-safety">
            <strong>Need immediate help?</strong>{' '}
            <span>
              This AI tool is not an emergency service. Call or text{' '}
              <a
                href="https://988lifeline.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="support-safety-link"
              >
                988 Lifeline
              </a>{' '}
              for free, confidential 24/7 crisis support, browse{' '}
              <a
                href="https://findahelpline.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="support-safety-link"
              >
                Find a Helpline
              </a>
              , or call <strong>911</strong> in an emergency.
            </span>
          </div>
        </section>

        {showHistory && (
          <HistoryPanel
            activeChatId={chatId}
            onClose={() => setShowHistory(false)}
            onSelectConversation={handleSelectConversation}
          />
        )}
      </div>
    </main>
  )
}

export default ChatScreen
