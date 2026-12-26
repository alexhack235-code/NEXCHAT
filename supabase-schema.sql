-- ==============================================================================
-- NEXCHAT SUPABASE REALTIME CHAT ENGINE SCHEMA
-- Run this in your Supabase project's SQL Editor (Dashboard -> SQL Editor -> New query)
-- ==============================================================================

-- 1. Create Messages Table
CREATE TABLE IF NOT EXISTS public.messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    recipient_id TEXT,
    group_id TEXT,
    text TEXT,
    attachment JSONB,
    reply_to JSONB,
    status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sending', 'sent', 'delivered', 'read')),
    read BOOLEAN NOT NULL DEFAULT FALSE,
    reactions JSONB DEFAULT '[]'::jsonb,
    edited BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Indexes for Blazing Fast Queries (Sub-5ms response)
CREATE INDEX IF NOT EXISTS idx_messages_room_created ON public.messages(room_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON public.messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_messages_recipient ON public.messages(recipient_id);
CREATE INDEX IF NOT EXISTS idx_messages_group ON public.messages(group_id);

-- Full-Text Search GIN Index (Instant in-chat search)
CREATE INDEX IF NOT EXISTS idx_messages_fts ON public.messages USING gin(to_tsvector('english', coalesce(text, '')));

-- 3. Enable Supabase Realtime (CDC WebSocket replication)
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;

-- 4. Row Level Security (RLS)
-- NOTE: Never deploy unbounded `TO anon USING (true)` policies in production.
-- Clients must present a Supabase-authenticated JWT (or Firebase-minted custom JWT
-- setting `auth.uid()` / `request.jwt.claims`) so every query is scoped to a participant.
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public select on messages" ON public.messages;
DROP POLICY IF EXISTS "Allow authenticated participant select on messages" ON public.messages;
CREATE POLICY "Allow authenticated participant select on messages"
    ON public.messages
    FOR SELECT
    TO authenticated
    USING (
        auth.uid()::text = sender_id
        OR auth.uid()::text = recipient_id
        OR room_id LIKE '%' || auth.uid()::text || '%'
    );

DROP POLICY IF EXISTS "Allow public insert on messages" ON public.messages;
DROP POLICY IF EXISTS "Allow authenticated sender insert on messages" ON public.messages;
CREATE POLICY "Allow authenticated sender insert on messages"
    ON public.messages
    FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid()::text = sender_id);

DROP POLICY IF EXISTS "Allow public update on messages" ON public.messages;
DROP POLICY IF EXISTS "Allow authenticated participant update on messages" ON public.messages;
CREATE POLICY "Allow authenticated participant update on messages"
    ON public.messages
    FOR UPDATE
    TO authenticated
    USING (auth.uid()::text = sender_id OR auth.uid()::text = recipient_id)
    WITH CHECK (auth.uid()::text = sender_id OR auth.uid()::text = recipient_id);

-- 5. Auto-update updated_at timestamp trigger
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_messages_updated_at ON public.messages;
CREATE TRIGGER trigger_messages_updated_at
    BEFORE UPDATE ON public.messages
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

-- Output Confirmation
COMMENT ON TABLE public.messages IS 'NEXCHAT Realtime messaging table powered by Supabase WebSockets';
