"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function AdminLoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    setLoading(false);
    if (!res.ok) {
      setError("Mot de passe incorrect");
      return;
    }
    router.push("/admin/chatbot");
    router.refresh();
  }

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-6">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-sm flex flex-col gap-4 border border-border-subtle rounded-xl p-6 bg-bg-base shadow-sm"
      >
        <h1 className="font-serif text-2xl">Admin — connexion</h1>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-fg-secondary">Mot de passe</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            className="px-3 py-2 rounded-md border border-border-subtle bg-white focus:outline-none focus:ring-2 focus:ring-accent-brand/40"
          />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button
          type="submit"
          disabled={loading}
          className="bg-accent-brand text-white rounded-md py-2 text-sm font-medium hover:brightness-110 transition disabled:opacity-50"
        >
          {loading ? "…" : "Se connecter"}
        </button>
      </form>
    </div>
  );
}
