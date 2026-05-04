import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

let _sql: NeonQueryFunction<false, false> | null = null;
function getSql() {
  if (!_sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    _sql = neon(url);
  }
  return _sql;
}

// Proxy pour utiliser `sql\`...\`` comme avant — initialise la connection à la 1re query
export const sql: NeonQueryFunction<false, false> = ((...args: Parameters<NeonQueryFunction<false, false>>) => {
  return getSql()(...args);
}) as NeonQueryFunction<false, false>;

/**
 * Bootstrap des tables chatbot (idempotent).
 * À appeler une fois au démarrage d'une API route qui touche le chatbot.
 */
let bootstrapped = false;
export async function ensureChatbotSchema() {
  if (bootstrapped) return;
  await sql`
    CREATE TABLE IF NOT EXISTS chatbot_conversations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      visitor_id TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      name TEXT,
      user_agent TEXT,
      referrer TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS chatbot_messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      conversation_id UUID NOT NULL REFERENCES chatbot_conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
      content TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_chatbot_messages_conv ON chatbot_messages(conversation_id, created_at)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_chatbot_conversations_visitor ON chatbot_conversations(visitor_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_chatbot_conversations_updated ON chatbot_conversations(updated_at DESC)`;
  bootstrapped = true;
}
