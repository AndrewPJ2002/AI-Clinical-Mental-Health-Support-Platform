import { useEffect, useState } from 'react'

import API_URL from '../config'

function HistoryPanel({ activeChatId = null, onClose, onSelectConversation }) {
  const [conversations, setConversations] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    async function loadConversations() {
      const token = sessionStorage.getItem('access_token')

      if (!token) {
        setError('Your session has expired. Please sign in again.')
        setLoading(false)
        return
      }

      try {
        const response = await fetch(`${API_URL}/chat`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        })

        const data = await response.json()

        if (!response.ok) {
          throw new Error(
            typeof data.detail === 'string'
              ? data.detail
              : 'Unable to load conversation history.',
          )
        }

        setConversations(data.conversations ?? [])
      } catch (err) {
        setError(
          err instanceof TypeError
            ? 'Could not connect to the backend.'
            : err.message || 'Unable to load conversation history.',
        )
      } finally {
        setLoading(false)
      }
    }

    loadConversations()
  }, [])

  function formatDate(dateValue) {
    if (!dateValue) {
      return ''
    }

    const date = new Date(dateValue)

    if (Number.isNaN(date.getTime())) {
      return ''
    }

    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const filteredConversations = conversations.filter((conversation) => {
    if (!normalizedQuery) return true
    const title = (conversation.title || '').toLowerCase()
    const preview = (conversation.preview || '').toLowerCase()
    const dateLabel = formatDate(conversation.started_at).toLowerCase()
    return (
      title.includes(normalizedQuery) ||
      preview.includes(normalizedQuery) ||
      dateLabel.includes(normalizedQuery)
    )
  })

  return (
    <aside className="history-panel" aria-label="Conversation history">
      <div className="history-header">
        <div>
          <p className="history-eyebrow">
            CONVERSATION HISTORY
          </p>

          <h2>Your Conversations</h2>
        </div>

        <button
          type="button"
          className="history-close-button"
          onClick={onClose}
          aria-label="Close conversation history"
        >
          ×
        </button>
      </div>

      <p className="history-description">
        Select a previous check-in to reopen it in your chat view.
      </p>

      {!loading && !error && conversations.length > 0 && (
        <div className="history-search-wrap">
          <input
            type="search"
            className="history-search-input"
            placeholder="Search past chats..."
            aria-label="Search past conversations"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <p className="history-count">
            {normalizedQuery
              ? `Showing ${filteredConversations.length} of ${conversations.length} chats`
              : `${conversations.length} ${conversations.length === 1 ? 'saved chat' : 'saved chats'}`}
          </p>
        </div>
      )}

      {loading && (
        <p className="history-status">
          Loading conversations...
        </p>
      )}

      {!loading && error && (
        <p className="history-status is-error" role="alert">
          {error}
        </p>
      )}

      {!loading && !error && conversations.length === 0 && (
        <p className="history-status">
          You do not have any previous conversations yet.
        </p>
      )}

      {!loading &&
        !error &&
        conversations.length > 0 &&
        filteredConversations.length === 0 && (
          <p className="history-status">
            No conversations match &ldquo;{searchQuery.trim()}&rdquo;.
          </p>
        )}

      {!loading && !error && filteredConversations.length > 0 && (
        <div className="history-list">
          {filteredConversations.map((conversation) => {
            const isActive =
              activeChatId != null &&
              String(conversation.id) === String(activeChatId)

            return (
              <button
                key={conversation.id}
                type="button"
                className={isActive ? 'history-item is-active' : 'history-item'}
                onClick={() =>
                  onSelectConversation?.(conversation.id)
                }
              >
                <div className="history-item-top">
                  <span className="history-date">
                    {formatDate(conversation.started_at)}
                  </span>
                  {isActive && (
                    <span className="history-active-pill">Active</span>
                  )}
                </div>

                <strong>
                  {conversation.title}
                </strong>

                <span className="history-preview">
                  {conversation.preview}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </aside>
  )
}

export default HistoryPanel
