CREATE TABLE IF NOT EXISTS admin_conversation_access_logs (
    id BIGSERIAL PRIMARY KEY,
    admin_user_id BIGINT NOT NULL,
    conversation_id BIGINT NOT NULL,
    action VARCHAR(40) NOT NULL,
    accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_conversation_access_logs_admin
    ON admin_conversation_access_logs (admin_user_id, accessed_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_conversation_access_logs_conversation
    ON admin_conversation_access_logs (conversation_id, accessed_at DESC);
