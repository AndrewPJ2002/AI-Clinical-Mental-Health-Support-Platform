
import { useEffect, useMemo, useState } from 'react'
import './AdminDashboard.css'
//import { useNavigate } from 'react-router-dom'
import API_URL from '../config'

function formatUsdCost(value) {
  const amount = Number(value)

  if (!Number.isFinite(amount)) {
    return '$0.00'
  }

  if (amount === 0) {
    return '$0.00'
  }

  const absoluteAmount = Math.abs(amount)
  const fractionDigits =
    absoluteAmount >= 0.1 ? 2 :
    absoluteAmount >= 0.01 ? 3 :
    absoluteAmount >= 0.0001 ? 4 :
    absoluteAmount >= 0.000001 ? 6 : 8

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(amount)
}

function AdminDashboard({ onLogout }) {
  const [summary, setSummary] = useState(null)
  const [users, setUsers] = useState([])
  const [therapists, setTherapists] = useState([])
  const [assignments, setAssignments] = useState([])
  const [safetyActivity, setSafetyActivity] = useState([])
  const [adminConversations, setAdminConversations] = useState([])
  const [conversationSearch, setConversationSearch] = useState('')
  const [selectedAdminConversation, setSelectedAdminConversation] = useState(null)
  const [conversationsLoading, setConversationsLoading] = useState(false)
  const [transcriptLoading, setTranscriptLoading] = useState(false)
  const [conversationError, setConversationError] = useState('')
  const [systemMetadata, setSystemMetadata] = useState(null)
  const [newDocumentName, setNewDocumentName] = useState('')

  const [moderationRules, setModerationRules] = useState([])
  const [savingRule, setSavingRule] = useState(null)
  const [aiSettings, setAiSettings] = useState({
    model: 'gpt-6-luna',
    is_enabled: true,
    api_key_configured: false,
    api_key_source: 'environment',
    api_key_editable: false,
  })
  const [aiModel, setAiModel] = useState('gpt-6-luna')
  const [aiEnabled, setAiEnabled] = useState(true)
  const [aiApiKey, setAiApiKey] = useState('')
  const [clearAiApiKey, setClearAiApiKey] = useState(false)
  const [savingAiSettings, setSavingAiSettings] = useState(false)

  const [selectedTherapists, setSelectedTherapists] = useState({})
  const [activeTab, setActiveTab] = useState('dashboard')
  const [userRoleFilter, setUserRoleFilter] = useState('all')
  const [adminSearchQuery, setAdminSearchQuery] = useState('')
  const [lastRefreshedAt, setLastRefreshedAt] = useState(null)
  const [showBackToDashboard, setShowBackToDashboard] = useState(false)
  const [originalDocumentContent, setOriginalDocumentContent] = useState('')
  const [loading, setLoading] = useState(true)
  const [savingPatientId, setSavingPatientId] = useState(null)
  const [error, setError] = useState('')
  const [showKnowledgeSources, setShowKnowledgeSources] = useState(false)
  const [selectedSource, setSelectedSource] = useState('')
  const [documentContent, setDocumentContent] = useState('')
  const [savingKnowledge] = useState(false)
  const [knowledgeSaving, setKnowledgeSaving] = useState(false)
  const [selectedCategory,setSelectedCategory] = useState('')
  const [selectedUploadFile, setSelectedUploadFile] = useState(null)
  const [isUploading, setIsUploading] = useState(false)
  const [showAddDocumentModal, setShowAddDocumentModal] = useState(false)
  const [newDocumentCategory, setNewDocumentCategory] = useState('')
  const [knowledgeDocuments, setKnowledgeDocuments] = useState({})
  // Initial dashboard load is intentionally performed once on mount.
  useEffect(() => {
    loadAdminData()
    // Intentionally load admin data once when the dashboard mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  //navigate(`/knowledge-base/${source}`)
  async function apiRequest(path, options = {}) {
    const token = sessionStorage.getItem('access_token')

    if (!token) {
      onLogout()
      throw new Error('Your session has ended.')
    }

    const response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    })

    if (response.status === 401) {
      onLogout()
      throw new Error('Your session has ended.')
    }

    if (!response.ok) {
      let message = 'Something went wrong.'

      try {
        const data = await response.json()
        message = data.detail || message
      } catch {
        // Keep the default message.
      }

      throw new Error(message)
    }

    if (response.status === 204) {
      return null
    }

    return response.json()
  }

  async function loadAdminData() {
    setLoading(true)
    setError('')
    const documentsData =
      await apiRequest(
        '/knowledge-base/documents'
      )

    setKnowledgeDocuments(
      documentsData.documents || {}
    )

    try {
      const [
        summaryData,
        usersData,
        therapistsData,
        assignmentsData,
        safetyData,
        systemData,
        rulesData,
      ] = await Promise.all([
        apiRequest('/admin/summary'),
        apiRequest('/admin/users'),
        apiRequest('/admin/therapists'),
        apiRequest('/admin/assignments'),
        apiRequest('/admin/safety'),
        apiRequest('/admin/system'),
        apiRequest('/admin/red-flag-rules'),
      ])

      setSummary(summaryData)
      setUsers(usersData.users || [])
      setTherapists(therapistsData.therapists || [])
      setAssignments(assignmentsData.assignments || [])
      setSafetyActivity(safetyData.activity || [])
      setSystemMetadata(systemData)
      setLastRefreshedAt(new Date())
      setModerationRules(rulesData.rules || [])

      try {
        const aiData = await apiRequest('/admin/ai-settings')
        setAiSettings(aiData)
        setAiModel(aiData.model)
        setAiEnabled(aiData.is_enabled)
      } catch (err) {
        const fallbackModel = systemData?.system?.ai_model || 'gpt-6-luna'
        setAiModel(fallbackModel)
        setAiEnabled(systemData?.system?.ai_enabled ?? true)
        setAiSettings((current) => ({
          ...current,
          model: fallbackModel,
          is_enabled: systemData?.system?.ai_enabled ?? true,
        }))
        setError(err.message)
      }

      const initialSelections = {}

      ;(assignmentsData.assignments || []).forEach((assignment) => {
        initialSelections[assignment.patient_id] =
          assignment.therapist_id?.toString() || ''
      })

      setSelectedTherapists(initialSelections)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  /*async function loadKnowledgeDocument(filename) {
    try {
      const data = await apiRequest(
        `/knowledge-base/document/${filename}`
      )

      setSelectedSource(filename)
      setDocumentContent(data.content)
    } catch (err) {
      setError(err.message)
    }
  }*/

  async function loadAdminConversations() {
    setConversationsLoading(true)
    setConversationError('')

    try {
      const data = await apiRequest('/admin/conversations')
      setAdminConversations(data.conversations || [])
    } catch (err) {
      setConversationError(err.message)
    } finally {
      setConversationsLoading(false)
    }
  }

  async function openAdminConversation(conversationId) {
    // Clear the previous transcript immediately so it cannot remain visible
    // while a different patient's transcript is loading.
    setSelectedAdminConversation(null)
    setTranscriptLoading(true)
    setConversationError('')

    try {
      const data = await apiRequest(
        `/admin/conversations/${encodeURIComponent(conversationId)}`
      )
      setSelectedAdminConversation(data)
    } catch (err) {
      setConversationError(err.message)
    } finally {
      setTranscriptLoading(false)
    }
  }

  function closeAdminConversation() {
    setSelectedAdminConversation(null)
    setConversationError('')
  }

  async function refreshAssignmentsAndSummary() {
    const [summaryData, assignmentsData] = await Promise.all([
      apiRequest('/admin/summary'),
      apiRequest('/admin/assignments'),
    ])

    setSummary(summaryData)
    setAssignments(assignmentsData.assignments || [])

    const refreshedSelections = {}

    ;(assignmentsData.assignments || []).forEach((assignment) => {
      refreshedSelections[assignment.patient_id] =
        assignment.therapist_id?.toString() || ''
    })

    setSelectedTherapists(refreshedSelections)
  }

  async function handleSaveAssignment(patientId) {
    const therapistId = selectedTherapists[patientId]

    if (!therapistId) {
      return
    }

    setSavingPatientId(patientId)
    setError('')

    try {
      await apiRequest(`/admin/assignments/${patientId}`, {
        method: 'PUT',
        body: JSON.stringify({
          therapist_id: Number(therapistId),
        }),
      })

      await refreshAssignmentsAndSummary()
    } catch (err) {
      setError(err.message)
    } finally {
      setSavingPatientId(null)
    }
  }

  async function handleRemoveAssignment(patientId) {
    const confirmed = window.confirm(
      "Unassign Therapist?\n\nThis will remove the patient's current therapist assignment. The patient account and conversation history will not be deleted."
    )

    if (!confirmed) {
      return
    }

    setSavingPatientId(patientId)
    setError('')

    try {
      await apiRequest(`/admin/assignments/${patientId}`, {
        method: 'DELETE',
      })

      await refreshAssignmentsAndSummary()
    } catch (err) {
      setError(err.message)
    } finally {
      setSavingPatientId(null)
    }
  }

  async function loadKnowledgeDocument(category, filename) {
    try {
      const data = await apiRequest(
        `/knowledge-base/document/${category}/${filename}`
      )
      setSelectedCategory(category)
      setSelectedSource(filename)
      setDocumentContent(data.content)
      setOriginalDocumentContent(data.content)
    } catch (err) {
      setError(err.message)
    }
  }

  /*async function createKnowledgeDocument() {
    try {
      await apiRequest(
        '/knowledge-base/document',
        {
          method: 'POST',
          body: JSON.stringify({
            category:
              newDocumentCategory,

            filename:
              newDocumentName,

            content:
              newDocumentContent,
          }),
        }
      )
      setShowAddDocumentModal(false)
      setNewDocumentCategory('')
      setNewDocumentName('')
      setNewDocumentContent('')
      await loadAdminData()
    } catch (err) {
      setError(
        err.message
      )
    }
  }*/

  async function uploadKnowledgeDocument() {
    if (isUploading) return

    const filename = newDocumentName.trim()

    if (!selectedUploadFile) {
      setError('Please select a Markdown (.md) or text (.txt) file.')
      return
    }

    if (!newDocumentCategory) {
      setError('Please select a knowledge area.')
      return
    }

    if (!/\.(?:md|txt)$/i.test(selectedUploadFile.name)) {
      setError('Only Markdown (.md) and text (.txt) files are supported.')
      return
    }

    if (!filename) {
      setError('Please enter a name for the document.')
      return
    }

    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.(?:md|txt)$/i.test(filename)) {
      setError('Use a valid filename ending in .md or .txt. Avoid spaces and special characters.')
      return
    }

    setError('')
    setIsUploading(true)

    try {
      const token = sessionStorage.getItem('access_token')
      if (!token) {
        onLogout()
        throw new Error('Your session has ended.')
      }

      const uploadFile = new File(
        [selectedUploadFile],
        filename,
        {
          type: selectedUploadFile.type,
          lastModified: selectedUploadFile.lastModified,
        }
      )

      const formData = new FormData()
      formData.append('file', uploadFile, filename)
      formData.append('category', newDocumentCategory)

      const response = await fetch(
        `${API_URL}/knowledge-base/upload`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        }
      )

      if (response.status === 401 || response.status === 403) {
        if (response.status === 401) onLogout()
        throw new Error(
          response.status === 401
            ? 'Your session has ended.'
            : 'You do not have permission to upload knowledge-base documents.'
        )
      }

      if (!response.ok) {
        let message = 'The knowledge-base document could not be uploaded.'
        try {
          const data = await response.json()
          message = data.detail || message
        } catch {
          // Keep the default message.
        }
        throw new Error(message)
      }

      setSelectedUploadFile(null)
      setNewDocumentName('')
      setNewDocumentCategory('')
      setShowAddDocumentModal(false)
      await loadAdminData()
    } catch (err) {
      setError(err.message || 'The knowledge-base document could not be uploaded.')
    } finally {
      setIsUploading(false)
    }
  }

  async function saveKnowledgeDocument() {
    if (!selectedSource) {
      return
    }

    setKnowledgeSaving(true)

    try {
      await apiRequest(
        `/knowledge-base/document/${selectedCategory}/${selectedSource}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            content: documentContent,
          }),
        }
      )

      alert('Knowledge base updated successfully.')
      setSelectedSource('')
      setDocumentContent('')
      setOriginalDocumentContent('')
    } catch (err) {
      setError(err.message)
    } finally {
      setKnowledgeSaving(false)
    }
  }
  async function deleteKnowledgeDocument() {
    const confirmed = window.confirm(
      `Are you sure you want to delete ${selectedSource}?`
    )
    if (!confirmed) {
      return
    }
    try {
      await apiRequest(
        `/knowledge-base/document/${selectedCategory}/${selectedSource}`,
        {
          method: 'DELETE',
        }
      )
      setSelectedSource('')
      setSelectedCategory('')
      setDocumentContent('')
      await loadAdminData()
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleSaveRule(rule) {
    setSavingRule(rule.category)
    setError('')
    try {
      const updated = await apiRequest(`/admin/red-flag-rules/${rule.category}`, {
        method: 'PUT',
        body: JSON.stringify({ severity: rule.severity, is_enabled: rule.is_enabled }),
      })
      setModerationRules((current) => current.map((item) =>
        item.category === updated.category ? updated : item
      ))
    } catch (err) {
      setError(err.message)
    } finally {
      setSavingRule(null)
    }
  }

  async function handleSaveAiSettings(event) {
    event.preventDefault()
    setSavingAiSettings(true)
    setError('')
    try {
      const updated = await apiRequest('/admin/ai-settings', {
        method: 'PUT',
        body: JSON.stringify({
          model: aiModel.trim(),
          is_enabled: aiEnabled,
          api_key: aiApiKey || null,
          clear_api_key: clearAiApiKey,
        }),
      })
      setAiSettings(updated)
      setAiModel(updated.model)
      setAiEnabled(updated.is_enabled)
      setAiApiKey('')
      setClearAiApiKey(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setSavingAiSettings(false)
    }
  }

  function handleTopLevelTab(tab) {
    setShowBackToDashboard(false)

    if (tab === 'users') {
      setUserRoleFilter('all')
    }

    if (tab === 'conversations') {
      setSelectedAdminConversation(null)
      setConversationError('')
      loadAdminConversations()
    }

    setActiveTab(tab)
  }

  function openDashboardSection(tab) {
    setShowBackToDashboard(true)
    setActiveTab(tab)
  }

  function openUsers(role, fromDashboard = false) {
    setUserRoleFilter(role)
    setShowBackToDashboard(fromDashboard)
    setActiveTab('users')
  }

  function cancelKnowledgeEdit() {

    const hasChanges =
      documentContent !== originalDocumentContent

    if (
      hasChanges &&
      !window.confirm(
        'Discard your unsaved changes?'
      )
    ) {
      return
    }

    setSelectedSource('')
    setDocumentContent('')
    setOriginalDocumentContent('')
  }

  function handleBackToDashboard() {
    setUserRoleFilter('all')
    setShowBackToDashboard(false)
    setActiveTab('dashboard')
  }

  function formatDate(value) {
    if (!value) {
      return 'Not available'
    }

    return new Date(value).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  function formatDateTime(value) {
    if (!value) {
      return 'Not available'
    }

    return new Date(value).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
  }

  function roleLabel(role) {
    if (role === 'patient') return 'Patient'
    if (role === 'therapist') return 'Therapist'
    if (role === 'admin') return 'Administrator'

    return role
  }

  function sourceLabel(filename) {
    const withoutExtension = filename.replace(/\.[^/.]+$/, '')

    return withoutExtension
      .split('_')
      .map((word) => {
        return word.charAt(0).toUpperCase() + word.slice(1)
      })
      .join(' ')
  }

  const filteredUsers = useMemo(() => {
    const q = adminSearchQuery.trim().toLowerCase()
    return users.filter((user) => {
      if (userRoleFilter !== 'all' && user.role !== userRoleFilter) {
        return false
      }
      if (!q) return true
      const name = `${user.first_name || ''} ${user.last_name || ''}`.toLowerCase()
      const email = (user.email || '').toLowerCase()
      const role = (user.role || '').toLowerCase()
      return name.includes(q) || email.includes(q) || role.includes(q)
    })
  }, [users, userRoleFilter, adminSearchQuery])
  const sourceDocumentCount =
    Object.values(knowledgeDocuments).reduce(
      (total, documents) =>
        total + documents.length,
      0
    )
  if (loading) {
    return (
      <div className="admin-page">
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
              <div className="chat-brand-name">
                Anchored Support Services
              </div>

              <div className="chat-brand-subtitle">
                Administration Portal
              </div>
            </div>
          </div>

          <div className="admin-refresh-meta">
              {lastRefreshedAt && (
                <span className="admin-last-refreshed">
                  Updated {lastRefreshedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                </span>
              )}
              <button
                type="button"
                className="admin-refresh-button"
                onClick={() => loadAdminData()}
                disabled={loading}
              >
                Save Changes
              </button>
            </div>
            <button
            type="button"
            className="chat-secondary-button"
            onClick={onLogout}
          >
            Sign Out
          </button>
        </header>

        <main className="admin-main">
          <div className="admin-loading">
            Loading administration tools...
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="admin-page">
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
            <div className="chat-brand-name">
              Anchored Support Services
            </div>

            <div className="chat-brand-subtitle">
              Administration Portal
            </div>
          </div>
        </div>



        <button
          type="button"
          className="chat-secondary-button"
          onClick={onLogout}
        >
          Sign Out
        </button>
      </header>

      <main className="admin-main">
        <section className="admin-panel">
          <div className="admin-page-intro admin-page-intro-row">
            <div className="admin-page-intro-copy">
            <h1>
              Operations Center
            </h1>

            <p>
              Manage users, therapist assignments, and safety activity.
            </p>
            </div>
        <div className="admin-refresh-meta">
          {lastRefreshedAt && (
            <span className="admin-last-refreshed">
              Updated {lastRefreshedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
            </span>
          )}
          <button
            type="button"
            className="admin-refresh-button"
            onClick={() => loadAdminData()}
            disabled={loading}
          >
            Save Changes
          </button>
        </div>
          </div>

          <nav
            className="admin-tabs"
            aria-label="Administration sections"
          >
            <button
              type="button"
              className={`admin-tab ${
                activeTab === 'dashboard' ? 'active' : ''
              }`}
              onClick={() => handleTopLevelTab('dashboard')}
            >
              Dashboard
            </button>

            <button
              type="button"
              className={`admin-tab ${
                activeTab === 'assignments' ? 'active' : ''
              }`}
              onClick={() => handleTopLevelTab('assignments')}
            >
              Assignments
            </button>

            <button
              type="button"
              className={`admin-tab ${
                activeTab === 'users' ? 'active' : ''
              }`}
              onClick={() => handleTopLevelTab('users')}
            >
              Users
            </button>

            <button
              type="button"
              className={`admin-tab ${
                activeTab === 'conversations' ? 'active' : ''
              }`}
              onClick={() => handleTopLevelTab('conversations')}
            >
              Conversations
            </button>

            <button
              type="button"
              className={`admin-tab ${
                activeTab === 'safety' ? 'active' : ''
              }`}
              onClick={() => handleTopLevelTab('safety')}
            >
              Safety
            </button>

            <button
              type="button"
              className={`admin-tab ${activeTab === 'safety-rules' ? 'active' : ''}`}
              onClick={() => handleTopLevelTab('safety-rules')}
            >
              Safety Rules
            </button>

            <button
              type="button"
              className={`admin-tab ${
                activeTab === 'system' ? 'active' : ''
              }`}
              onClick={() => handleTopLevelTab('system')}
            >
              System Status
            </button>
          </nav>

          {error && !showAddDocumentModal && (
            <div
              className="admin-error"
              role="alert"
            >
              {error}
            </div>
          )}

          {activeTab !== 'dashboard' && showBackToDashboard && (
            <div className="admin-back-row">
              <button
                type="button"
                className="admin-secondary-button admin-back-button"
                onClick={handleBackToDashboard}
              >
                <svg
                  className="admin-back-icon"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M19 12H5" />
                  <path d="M12 19l-7-7 7-7" />
                </svg>

                <span>Back to Admin Dashboard</span>
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (() => {
            const aiUsage = systemMetadata?.system?.ai_usage || {}
            const totalTokens = Number(aiUsage.total_tokens ?? 0)
            const inputTokens = Number(aiUsage.input_tokens ?? 0)
            const outputTokens = Number(aiUsage.output_tokens ?? 0)
            const tokenSum = inputTokens + outputTokens
            const inputShare = tokenSum > 0 ? Math.round((inputTokens / tokenSum) * 100) : 0
            const outputShare = tokenSum > 0 ? 100 - inputShare : 0
            const activeModelName = aiSettings?.model || systemMetadata?.system?.ai_model || 'Configured Model'
            const unreviewedFlags = Number(summary?.unreviewed_flags ?? 0)

            return (
              <div className="admin-dashboard-content">
                <section className="admin-usage-spotlight" aria-label="API Spend and Usage Overview">
                  <div className="admin-usage-primary">
                    <div className="admin-usage-header-row">
                      <span className="admin-eyebrow-pill">AI Operations &amp; Spend</span>
                      <span className={`admin-status-pill ${aiSettings?.is_enabled ? 'is-live' : 'is-paused'}`}>
                        <span className="admin-status-dot" />
                        {aiSettings?.is_enabled ? 'AI Active' : 'AI Paused'} · {activeModelName}
                      </span>
                    </div>

                    <div className="admin-cost-hero">
                      <div>
                        <span className="admin-cost-caption">Cumulative API Spend (USD)</span>
                        <div className="admin-cost-value tabular-nums">
                          {formatUsdCost(aiUsage.cost_usd ?? 0)}
                        </div>
                        {aiUsage.cost_uses_fallback_rates && (
                          <p className="admin-cost-footnote">
                            Estimated using {aiUsage.fallback_model} fallback rates
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        className="admin-ghost-pill-button"
                        onClick={() => openDashboardSection('system')}
                      >
                        Configure Provider ›
                      </button>
                    </div>
                  </div>

                  <div className="admin-usage-secondary">
                    <div className="admin-token-header">
                      <span className="admin-token-title">Token Volume Breakdown</span>
                      <span className="admin-token-total tabular-nums">
                        {totalTokens.toLocaleString()} total tokens
                      </span>
                    </div>

                    <div className="admin-token-bar" role="img" aria-label={`Input tokens ${inputShare}%, Output tokens ${outputShare}%`}>
                      <span
                        className="admin-token-bar-input"
                        style={{ width: `${tokenSum > 0 ? Math.max(inputShare, 4) : 0}%` }}
                      />
                      <span
                        className="admin-token-bar-output"
                        style={{ width: `${tokenSum > 0 ? Math.max(outputShare, 4) : 0}%` }}
                      />
                    </div>

                    <div className="admin-token-legend">
                      <div className="admin-token-stat">
                        <span className="admin-token-label-row">
                          <span className="admin-legend-dot is-input" />
                          <span>Input</span>
                        </span>
                        <strong className="tabular-nums">
                          {inputTokens.toLocaleString()} ({inputShare}%)
                        </strong>
                      </div>
                      <div className="admin-token-stat">
                        <span className="admin-token-label-row">
                          <span className="admin-legend-dot is-output" />
                          <span>Output</span>
                        </span>
                        <strong className="tabular-nums">
                          {outputTokens.toLocaleString()} ({outputShare}%)
                        </strong>
                      </div>
                    </div>
                  </div>
                </section>

                <div className="admin-metric-grid">
                  <button
                    type="button"
                    className="admin-metric-card"
                    onClick={() => openUsers('patient', true)}
                  >
                    <div className="admin-metric-top">
                      <span className="admin-metric-label">Active Patients</span>
                      <span className="admin-card-chevron">›</span>
                    </div>
                    <span className="admin-metric-number tabular-nums">
                      {summary?.active_patients ?? 0}
                    </span>
                    <span className="admin-metric-hint">Enrolled client accounts</span>
                  </button>

                  <button
                    type="button"
                    className="admin-metric-card"
                    onClick={() => openUsers('therapist', true)}
                  >
                    <div className="admin-metric-top">
                      <span className="admin-metric-label">Active Therapists</span>
                      <span className="admin-card-chevron">›</span>
                    </div>
                    <span className="admin-metric-number tabular-nums">
                      {summary?.active_therapists ?? 0}
                    </span>
                    <span className="admin-metric-hint">Verified clinical reviewers</span>
                  </button>

                  <button
                    type="button"
                    className="admin-metric-card"
                    onClick={() => openDashboardSection('assignments')}
                  >
                    <div className="admin-metric-top">
                      <span className="admin-metric-label">Current Assignments</span>
                      <span className="admin-card-chevron">›</span>
                    </div>
                    <span className="admin-metric-number tabular-nums">
                      {summary?.assignments ?? 0}
                    </span>
                    <span className="admin-metric-hint">Active care pairings</span>
                  </button>

                  <button
                    type="button"
                    className={`admin-metric-card ${unreviewedFlags > 0 ? 'has-alert' : ''}`}
                    onClick={() => openDashboardSection('safety')}
                  >
                    <div className="admin-metric-top">
                      <span className="admin-metric-label">Unreviewed Safety Flags</span>
                      <span className="admin-card-chevron">›</span>
                    </div>
                    <span className="admin-metric-number tabular-nums">
                      {unreviewedFlags}
                    </span>
                    <span className="admin-metric-hint">
                      {unreviewedFlags > 0 ? 'Requires clinical attention' : 'All alerts reviewed'}
                    </span>
                  </button>
                </div>

                <section className="admin-section">
                  <h2>Quick Actions</h2>

                  <div className="admin-action-grid">
                    <button
                      type="button"
                      className="admin-action-card"
                      onClick={() => openDashboardSection('assignments')}
                    >
                      <span className="admin-action-chevron">›</span>
                      <span className="admin-action-title">Patient Assignments</span>
                      <span className="admin-action-description">
                        Assign and reassign patients to therapists.
                      </span>
                    </button>

                    <button
                      type="button"
                      className="admin-action-card"
                      onClick={() => openUsers('all', true)}
                    >
                      <span className="admin-action-chevron">›</span>
                      <span className="admin-action-title">User Directory</span>
                      <span className="admin-action-description">
                        Review patient, therapist, and administrator accounts.
                      </span>
                    </button>

                    <button
                      type="button"
                      className="admin-action-card"
                      onClick={() => openDashboardSection('safety')}
                    >
                      <span className="admin-action-chevron">›</span>
                      <span className="admin-action-title">Safety &amp; Moderation</span>
                      <span className="admin-action-description">
                        Audit flagged messages and manage red-flag detection categories.
                      </span>
                    </button>
                  </div>
                </section>
              </div>
            )
          })()}

          {activeTab === 'assignments' && (
            <section className="admin-content-section">
              <div className="admin-section-heading">
                <div>
                  <h2>
                    Patient Assignments
                  </h2>

                  <p>
                    Assign each active patient to the appropriate therapist.
                  </p>
                </div>
              </div>

              <div className="admin-assignment-grid">
                {assignments.map((assignment) => {
                  const currentTherapistId =
                    assignment.therapist_id?.toString() || ''

                  const selectedTherapistId =
                    selectedTherapists[assignment.patient_id] || ''

                  const selectionChanged =
                    selectedTherapistId !== currentTherapistId

                  return (
                    <article
                      className="admin-assignment-card"
                      key={assignment.patient_id}
                    >
                      <div className="admin-assignment-patient">
                        <h3>
                          {assignment.patient_first_name}{' '}
                          {assignment.patient_last_name}
                        </h3>

                        <p>
                          {assignment.patient_email}
                        </p>
                      </div>

                      <div className="admin-current-assignment">
                        <span className="admin-field-label">
                          Current Therapist
                        </span>

                        <span
                          className={
                            assignment.therapist_id
                              ? 'admin-current-value'
                              : 'admin-current-value unassigned'
                          }
                        >
                          {assignment.therapist_id
                            ? `${assignment.therapist_first_name} ${assignment.therapist_last_name}`
                            : 'Unassigned'}
                        </span>
                      </div>

                      <label className="admin-select-label">
                        Therapist

                        <select
                          value={selectedTherapistId}
                          onChange={(event) => {
                            setSelectedTherapists((current) => ({
                              ...current,
                              [assignment.patient_id]:
                                event.target.value,
                            }))
                          }}
                        >
                          <option value="">
                            Select a therapist
                          </option>

                          {therapists.map((therapist) => (
                            <option
                              key={therapist.id}
                              value={therapist.id}
                            >
                              {therapist.first_name}{' '}
                              {therapist.last_name}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="admin-assignment-actions">
                        <button
                          type="button"
                          className="admin-primary-button"
                          disabled={
                            !selectedTherapistId ||
                            !selectionChanged ||
                            savingPatientId ===
                              assignment.patient_id
                          }
                          onClick={() =>
                            handleSaveAssignment(
                              assignment.patient_id,
                            )
                          }
                        >
                          {savingPatientId === assignment.patient_id
                            ? 'Saving...'
                            : assignment.therapist_id
                              ? 'Update Assignment'
                              : 'Assign Therapist'}
                        </button>

                        {assignment.therapist_id && (
                          <button
                            type="button"
                            className="admin-secondary-button"
                            disabled={
                              savingPatientId ===
                              assignment.patient_id
                            }
                            onClick={() =>
                              handleRemoveAssignment(
                                assignment.patient_id,
                              )
                            }
                          >
                            Unassign Therapist
                          </button>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>
          )}

          {activeTab === 'users' && (
            <section className="admin-content-section">
              <div className="admin-section-heading">
                <div>
                  <h2>
                    User Directory
                  </h2>

                  <p>
                    Review patient, therapist, and administrator accounts.
                  </p>
                </div>
              </div>

              <div className="admin-filter-row">
                <input
                  type="search"
                  className="admin-search-input"
                  value={adminSearchQuery}
                  onChange={(e) => setAdminSearchQuery(e.target.value)}
                  placeholder="Search name, email, or role..."
                  aria-label="Search users"
                />
                <button
                  type="button"
                  className={`admin-filter-button ${
                    userRoleFilter === 'all' ? 'active' : ''
                  }`}
                  onClick={() => setUserRoleFilter('all')}
                >
                  All Users
                </button>

                <button
                  type="button"
                  className={`admin-filter-button ${
                    userRoleFilter === 'patient' ? 'active' : ''
                  }`}
                  onClick={() => setUserRoleFilter('patient')}
                >
                  Patients
                </button>

                <button
                  type="button"
                  className={`admin-filter-button ${
                    userRoleFilter === 'therapist'
                      ? 'active'
                      : ''
                  }`}
                  onClick={() => setUserRoleFilter('therapist')}
                >
                  Therapists
                </button>

                <button
                  type="button"
                  className={`admin-filter-button ${
                    userRoleFilter === 'admin' ? 'active' : ''
                  }`}
                  onClick={() => setUserRoleFilter('admin')}
                >
                  Administrators
                </button>
              </div>

              <div className="admin-table-wrapper">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Created</th>
                    </tr>
                  </thead>

                  <tbody>
                    {filteredUsers.map((user) => (
                      <tr key={user.id}>
                        <td>
                          {user.first_name}{' '}
                          {user.last_name}
                        </td>

                        <td>
                          {user.email}
                        </td>

                        <td>
                          {roleLabel(user.role)}
                        </td>

                        <td>
                          <span
                            className={`admin-status ${
                              user.is_active
                                ? 'active'
                                : 'inactive'
                            }`}
                          >
                            {user.is_active
                              ? 'Active'
                              : 'Inactive'}
                          </span>
                        </td>

                        <td>
                          {formatDate(user.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeTab === 'conversations' && (
            <section className="admin-content-section admin-conversations-section">
              <div className="admin-section-heading">
                <div>
                  <h2>Patient Conversations</h2>
                  <p>
                    Search conversations across the platform and open a
                    read-only transcript for authorized supervisory review.
                  </p>
                </div>

                <button
                  type="button"
                  className="admin-secondary-button"
                  onClick={loadAdminConversations}
                  disabled={conversationsLoading}
                >
                  {conversationsLoading ? 'Refreshing...' : 'Refresh'}
                </button>
              </div>

              <div className="admin-conversation-notice" role="note">
                Authorized supervisory access only. Opening a transcript is
                recorded in the audit log. Review only when permitted by
                organizational policy and applicable privacy requirements.
              </div>

              {conversationError && (
                <div className="admin-error" role="alert">
                  {conversationError}
                </div>
              )}

              {selectedAdminConversation ? (
                <div className="admin-transcript-panel">
                  <div className="admin-transcript-header">
                    <div>
                      <h3>
                        {[
                          selectedAdminConversation.patient_first_name,
                          selectedAdminConversation.patient_last_name,
                        ].filter(Boolean).join(' ') || 'Patient'}
                      </h3>
                      <p>{selectedAdminConversation.patient_email}</p>
                      <p>
                        Started {formatDateTime(selectedAdminConversation.started_at)}
                      </p>
                    </div>

                    <button
                      type="button"
                      className="admin-secondary-button"
                      onClick={closeAdminConversation}
                    >
                      Back to conversations
                    </button>
                  </div>

                  <div className="admin-transcript-readonly">
                    <span className="admin-transcript-readonly-label">
                      Read-only transcript · Access recorded
                    </span>

                    {selectedAdminConversation.messages?.length ? (
                      selectedAdminConversation.messages.map((message) => (
                        <article
                          className={`admin-transcript-message ${
                            message.sender === 'patient'
                              ? 'patient-message'
                              : 'assistant-message'
                          }`}
                          key={message.id}
                        >
                          <div className="admin-transcript-message-meta">
                            <strong>
                              {message.sender === 'patient' ? 'Patient' : 'Assistant'}
                            </strong>
                            <time>{formatDateTime(message.created_at)}</time>
                          </div>
                          <p>{message.content}</p>
                        </article>
                      ))
                    ) : (
                      <div className="admin-empty-state">
                        This conversation has no messages.
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="admin-conversation-search">
                    <label htmlFor="admin-conversation-search">
                      Search by patient name, email, or conversation ID
                    </label>
                    <input
                      id="admin-conversation-search"
                      type="search"
                      value={conversationSearch}
                      onChange={(event) => setConversationSearch(event.target.value)}
                      placeholder="Search conversations..."
                    />
                  </div>

                  {transcriptLoading && (
                    <div className="admin-empty-state" role="status">
                      Loading transcript...
                    </div>
                  )}

                  {conversationsLoading ? (
                    <div className="admin-empty-state" role="status">
                      Loading conversations...
                    </div>
                  ) : adminConversations.length === 0 ? (
                    <div className="admin-empty-state">
                      No conversations were found.
                    </div>
                  ) : (
                    <div className="admin-table-wrapper">
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th>Patient</th>
                            <th>Email</th>
                            <th>Started</th>
                            <th>Messages</th>
                            <th>Last Activity</th>
                            <th>Transcript</th>
                          </tr>
                        </thead>
                        <tbody>
                          {adminConversations
                            .filter((conversation) => {
                              const query = conversationSearch.trim().toLowerCase()
                              if (!query) return true

                              const patientName = [
                                conversation.patient_first_name,
                                conversation.patient_last_name,
                              ].filter(Boolean).join(' ')

                              return (
                                patientName.toLowerCase().includes(query) ||
                                (conversation.patient_email || '').toLowerCase().includes(query) ||
                                String(conversation.id).includes(query)
                              )
                            })
                            .map((conversation) => (
                              <tr key={conversation.id}>
                                <td>
                                  {[
                                    conversation.patient_first_name,
                                    conversation.patient_last_name,
                                  ].filter(Boolean).join(' ') || 'Patient'}
                                </td>
                                <td>{conversation.patient_email}</td>
                                <td>{formatDateTime(conversation.started_at)}</td>
                                <td>{conversation.message_count}</td>
                                <td>{formatDateTime(conversation.last_message_at)}</td>
                                <td>
                                  <button
                                    type="button"
                                    className="admin-secondary-button"
                                    onClick={() => openAdminConversation(conversation.id)}
                                    disabled={transcriptLoading}
                                  >
                                    Review
                                  </button>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {activeTab === 'safety' && (
            <section className="admin-content-section">
              <div className="admin-section-heading">
                <div>
                  <h2>
                    Safety Activity
                  </h2>

                  <p>
                    Monitor safety event status and follow up on flagged activity.
                  </p>
                </div>
              </div>

              {safetyActivity.length === 0 ? (
                <div className="admin-empty-state">
                  No safety activity has been recorded.
                </div>
              ) : (
                <div className="admin-table-wrapper">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Patient</th>
                        <th>Severity</th>
                        <th>Category</th>
                        <th>Status</th>
                        <th>Detected</th>
                        <th>Assigned Therapist</th>
                      </tr>
                    </thead>

                    <tbody>
                      {safetyActivity.map((event) => (
                        <tr key={event.id}>
                          <td>
                            {event.patient_first_name}{' '}
                            {event.patient_last_name}
                          </td>

                          <td>{event.rule_name || 'Safety screening'}</td>

                          <td>
                            <span
                              className={`admin-safety-severity ${
                                event.severity || ''
                              }`}
                            >
                              {event.severity
                                ? event.severity
                                    .charAt(0)
                                    .toUpperCase() +
                                  event.severity.slice(1)
                                : 'Unknown'}
                            </span>
                          </td>

                          <td>
                            <span
                              className={`admin-safety-status ${
                                event.status || ''
                              }`}
                            >
                              {event.status
                                ? event.status
                                    .charAt(0)
                                    .toUpperCase() +
                                  event.status.slice(1)
                                : 'Unknown'}
                            </span>
                          </td>

                          <td>
                            {formatDateTime(event.detected_at)}
                          </td>

                          <td>
                            {event.therapist_id
                              ? `${event.therapist_first_name} ${event.therapist_last_name}`
                              : 'Unassigned'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {activeTab === 'safety-rules' && (
            <section className="admin-content-section">
              <div className="admin-section-heading">
                <div>
                  <h2>Red Flag Settings</h2>
                  <p>Choose which returned categories contribute to risk level and set their severity. Medium and high results create safety activity and therapist notifications; low results do not. Category names are provided by your model provider.</p>
                </div>
              </div>
              <div className="admin-table-wrapper admin-rules-wrapper">
                <table className="admin-table admin-rules-table">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Enabled</th>
                      <th>Severity</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {moderationRules.map((rule) => (
                      <tr
                        key={rule.category}
                        className={`admin-rule-row ${rule.is_enabled ? 'is-enabled' : 'is-disabled'}`}
                      >
                        <td className="admin-rule-category-cell">
                          <div className="admin-rule-title-line">
                            <strong className="admin-rule-label">{rule.label}</strong>
                            <code className="admin-rule-key">{rule.category}</code>
                          </div>
                        </td>
                        <td className="admin-rule-toggle-cell">
                          <input
                            aria-label={`Enable ${rule.label}`}
                            type="checkbox"
                            className="admin-apple-switch"
                            checked={rule.is_enabled}
                            onChange={(event) =>
                              setModerationRules((current) =>
                                current.map((item) =>
                                  item.category === rule.category
                                    ? { ...item, is_enabled: event.target.checked }
                                    : item
                                )
                              )
                            }
                          />
                        </td>
                        <td className="admin-rule-severity-cell">
                          <select
                            aria-label={`${rule.label} severity`}
                            className="admin-rule-select"
                            value={rule.severity}
                            onChange={(event) =>
                              setModerationRules((current) =>
                                current.map((item) =>
                                  item.category === rule.category
                                    ? { ...item, severity: event.target.value }
                                    : item
                                )
                              )
                            }
                          >
                            <option value="low">Low</option>
                            <option value="medium">Medium</option>
                            <option value="high">High</option>
                          </select>
                        </td>
                        <td className="admin-rule-action-cell">
                          <button
                            type="button"
                            className="admin-primary-button admin-rule-save-btn"
                            disabled={savingRule === rule.category}
                            onClick={() => handleSaveRule(rule)}
                          >
                            {savingRule === rule.category ? 'Saving…' : 'Save'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeTab === 'system' && (
            <section className="admin-content-section">
              <div className="admin-section-heading">
                <div>
                  <h2>
                    System Status
                  </h2>

                  <p>
                    Review the current knowledge base and platform configuration.
                  </p>
                </div>

                <span className="admin-system-label">AI Configuration Editable</span>
              </div>

              <div className="admin-system-section">
                <h3>
                  Knowledge Base
                </h3>

                <div className="admin-config-list">
                  <div className="admin-config-row">
                    <span>
                      Status
                    </span>

                    <strong>
                      {systemMetadata?.knowledge_base?.configured
                        ? 'Active'
                        : 'Not Configured'}
                    </strong>
                  </div>

                  <button
                    type="button"
                    aria-expanded={showKnowledgeSources}
                    className={`admin-config-row admin-dropdown-row ${showKnowledgeSources ? 'is-open' : ''}`}
                    onClick={() =>
                      setShowKnowledgeSources(
                        !showKnowledgeSources
                      )
                    }
                  >
                    <span className="admin-kb-trigger-label">
                      <span>Source Documents</span>
                      <small className="admin-kb-trigger-hint">
                        {showKnowledgeSources ? 'Click to collapse' : 'Browse & edit files'}
                      </small>
                    </span>

                    <span className="admin-kb-trigger-meta">
                      <span className="admin-kb-count-pill">
                        {sourceDocumentCount}
                      </span>
                      <span className="admin-kb-chevron" aria-hidden="true">
                        {showKnowledgeSources ? '▴' : '▾'}
                      </span>
                    </span>
                  </button>
                  {showKnowledgeSources && (
                    <div className="admin-knowledge-sources-list">
                      {Object.entries(
                        knowledgeDocuments
                      ).map(
                        ([category, files]) => (
                          <div
                            key={category}
                            className="admin-kb-category"
                          >
                            <div className="admin-kb-category-header">
                              <h4>
                                {sourceLabel(category)}
                              </h4>
                              <span className="admin-kb-category-count">
                                {files.length}
                              </span>
                            </div>
                            <div className="admin-kb-category-items">
                              {files.map((file) => (
                                <button
                                  type="button"
                                  key={file}
                                  className={
                                    selectedSource === file
                                      ? "admin-knowledge-source-item selected"
                                      : "admin-knowledge-source-item"
                                  }
                                  onClick={() =>
                                    loadKnowledgeDocument(
                                      category,
                                      file
                                    )
                                  }
                                >
                                  <span>{sourceLabel(file)}</span>
                                  <span className="admin-kb-item-action">
                                    {selectedSource === file ? 'Editing' : 'Edit →'}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )
                      )}
                    </div>
                  )}

                  <div className="admin-config-row">
                    <span>
                      Knowledge Chunks
                    </span>

                    <strong>
                      {systemMetadata?.knowledge_base
                        ?.chunk_count ?? 0}
                    </strong>
                  </div>
                </div>

                <div className="admin-kb-actions-bar">
                  <span className="admin-kb-flow-note">
                    Upload a new reference file (.md or .txt) or expand Source Documents above to edit existing guides.
                  </span>
                  <button
                    type="button"
                    className="admin-primary-button"
                    onClick={() => {
                      setError('')
                      setShowAddDocumentModal(true)
                    }}
                  >
                    + Add Document
                  </button>
                </div>
                {showAddDocumentModal && (
                  <div className="admin-modal-overlay">

                    <div className="admin-modal">

                      <div className="admin-modal-header">
                        <h3>
                          Add Knowledge Base Document
                        </h3>
                        <p className="admin-modal-subtitle">
                          1. Choose a topic area · 2. Name the document · 3. Attach a .md or .txt file.
                        </p>
                      </div>

                      {error && (
                        <div className="admin-error" role="alert">
                          {error}
                        </div>
                      )}

                      <label>
                        Knowledge Area

                        <select
                          value={newDocumentCategory}
                          disabled={isUploading}
                          onChange={(event) =>
                            setNewDocumentCategory(
                              event.target.value
                            )
                          }
                        >
                          <option value="">
                            Select Area
                          </option>

                          <option value="stress">
                            Stress Management
                          </option>

                          <option value="sleep">
                            Sleep Wellness
                          </option>

                          <option value="anxiety">
                            Anxiety & Coping
                          </option>

                          <option value="relationships">
                            Healthy Relationships
                          </option>

                          <option value="crisis">
                            Crisis Resources
                          </option>

                        </select>

                      </label>

                      <label>
                        Document Name

                        <input
                          type="text"
                          placeholder="burnout_recovery.md"
                          value={newDocumentName}
                          disabled={isUploading}
                          onChange={(event) =>
                            setNewDocumentName(
                              event.target.value
                            )
                          }
                        />

                      </label>

                      <label>
                        Content

                        {/*<textarea
                          rows={12}
                          value={newDocumentContent}
                          onChange={(event) =>
                            setNewDocumentContent(
                              event.target.value
                            )
                          }
                        />*/}
                        <input
                          type="file"
                          accept=".md,.txt"
                          disabled={isUploading}
                          onChange={(event) => {
                            const file = event.target.files?.[0] || null
                            setSelectedUploadFile(file)
                            setNewDocumentName((currentName) =>
                              currentName.trim() ? currentName : file?.name || ''
                            )
                          }}
                        />
                      </label>

                      <div className="admin-modal-actions">

                        <button
                          type="button"
                          className="admin-primary-button"
                          onClick={uploadKnowledgeDocument}
                          disabled={isUploading}
                        >
                          {isUploading ? (
                            <>
                              <span className="admin-upload-spinner" aria-hidden="true" />
                              Uploading document…
                            </>
                          ) : (
                            'Add New Document'
                          )}
                        </button>

                        <button
                          type="button"
                          className="admin-secondary-button"
                          onClick={() => {
                            setShowAddDocumentModal(false)
                            setSelectedUploadFile(null)
                            setNewDocumentName('')
                            setNewDocumentCategory('')
                            setError('')
                          }}
                          disabled={isUploading}
                        >
                          Cancel
                        </button>

                      </div>

                    </div>

                  </div>
                )}
                  {selectedSource && (
                    <div className="admin-kb-editor">

                      <h4>
                        Editing {sourceLabel(selectedSource)}
                      </h4>

                      <textarea
                        value={documentContent}
                        onChange={(event) =>
                          setDocumentContent(
                            event.target.value
                          )
                        }
                        rows={18}
                        className="admin-kb-textarea"
                      />

                      <div className="admin-kb-editor-actions">
                        <div className="admin-kb-editor-primary-group">
                          <button
                            type="button"
                            className="admin-primary-button"
                            onClick={saveKnowledgeDocument}
                            disabled={savingKnowledge}
                          >
                            {savingKnowledge
                              ? 'Saving...'
                              : 'Save Knowledge Base'}
                          </button>
                          <button
                            type="button"
                            className="admin-secondary-button"
                            onClick={cancelKnowledgeEdit}
                            disabled={knowledgeSaving}
                          >
                            Cancel
                          </button>
                        </div>
                        <button
                          type="button"
                          className="admin-secondary-button admin-kb-delete-btn"
                          onClick={deleteKnowledgeDocument}
                        >
                          Delete Document
                        </button>
                      </div>
                    </div>
                  )}
                {/* </div> */}
              </div>

              <div className="admin-system-section">
                <h3>
                  Platform Status
                </h3>

                <div className="admin-config-list">
                  <div className="admin-config-row">
                    <span>
                      Authentication
                    </span>

                    <strong>
                      {systemMetadata?.system
                        ?.authentication_enabled
                        ? 'Enabled'
                        : 'Disabled'}
                    </strong>
                  </div>

                  <div className="admin-config-row">
                    <span>
                      Supported Roles
                    </span>

                    <strong>
                      {(
                        systemMetadata?.system
                          ?.supported_roles || []
                      )
                        .map(roleLabel)
                        .join(', ')}
                    </strong>
                  </div>

                  <div className="admin-config-row">
                    <span>
                      Therapist Assignment Enforcement
                    </span>

                    <strong>
                      {systemMetadata?.system
                        ?.assignment_enforcement_enabled
                        ? 'Enabled'
                        : 'Disabled'}
                    </strong>
                  </div>

                  <div className="admin-config-row">
                    <span>
                      Safety Monitoring
                    </span>

                    <strong>
                      {systemMetadata?.system
                        ?.safety_monitoring_enabled
                        ? 'Enabled'
                        : 'Disabled'}
                    </strong>
                  </div>

                  <div className="admin-config-row">
                    <span>
                      Administrator Transcript Access
                    </span>

                    <strong>
                      {systemMetadata?.system
                        ?.admin_transcript_access ===
                      'restricted'
                        ? 'Restricted'
                        : 'Available'}
                    </strong>
                  </div>

                  <div className="admin-config-row">
                    <span>
                      Session Duration
                    </span>

                    <strong>
                      {systemMetadata?.system
                        ?.access_token_expire_minutes ?? 0}{' '}
                      minutes
                    </strong>
                  </div>

                  <div className="admin-config-row">
                    <span>AI API Key</span>
                    <strong>{aiSettings?.api_key_configured ? `Configured (${aiSettings.api_key_source})` : 'Not configured'}</strong>
                  </div>
                </div>

              </div>

              <div className="admin-system-section">
                <form className="admin-ai-settings-form" onSubmit={handleSaveAiSettings}>
                  <h3>Configure AI Provider</h3>
                  <label className="admin-select-label">
                        Model
                        <input value={aiModel} onChange={(event) => setAiModel(event.target.value)} required maxLength={150} />
                  </label>
                  <label className="admin-ai-toggle">
                        <input type="checkbox" checked={aiEnabled} onChange={(event) => setAiEnabled(event.target.checked)} />
                        Enable AI responses
                  </label>
                  <label className="admin-select-label">
                        Replace API key
                        <input type="password" autoComplete="new-password" value={aiApiKey}
                          onChange={(event) => { setAiApiKey(event.target.value); setClearAiApiKey(false) }}
                          placeholder={aiSettings.api_key_configured ? 'Saved key is hidden; enter a new key to replace it' : 'Enter an AI API key'}
                        />
                  </label>
                  {!aiSettings.api_key_editable && <p className="admin-ai-helper-note">Saving an API key requires AI_SETTINGS_ENCRYPTION_KEY to be configured in the backend secret store.</p>}
                  {aiSettings.api_key_source === 'admin' && (
                    <label className="admin-ai-toggle">
                          <input type="checkbox" checked={clearAiApiKey} onChange={(event) => { setClearAiApiKey(event.target.checked); if (event.target.checked) setAiApiKey('') }} />
                          Remove saved key and use the backend environment key
                    </label>
                  )}
                  <div className="admin-ai-form-actions">
                    <button className="admin-primary-button" type="submit" disabled={savingAiSettings || !aiModel.trim() || Boolean(aiApiKey && clearAiApiKey)}>
                          {savingAiSettings ? 'Saving...' : 'Save AI Settings'}
                    </button>
                  </div>
                </form>
              </div>
            </section>
          )}
        </section>
      </main>
    </div>
  )
}

export default AdminDashboard
