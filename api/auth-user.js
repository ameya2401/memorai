import { applyCors, createAnonSupabaseClient } from './_lib/supabase.js';

export default async function handler(req, res) {
  applyCors(req, res, 'POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  try {
    const supabase = createAnonSupabaseClient();
    if (!supabase) {
      res.status(500).json({ error: 'Server configuration error' });
      return;
    }

    const { email, password, refreshToken } = req.body || {};

    if (typeof refreshToken === 'string' && refreshToken.trim()) {
      const { data, error } = await supabase.auth.refreshSession({
        refresh_token: refreshToken.trim(),
      });
      if (error || !data?.user || !data?.session) {
        res.status(401).json({ error: error?.message || 'Session refresh failed' });
        return;
      }

      res.status(200).json({
        success: true,
        user: {
          id: data.user.id,
          email: data.user.email,
        },
        session: {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
          expires_at: data.session.expires_at,
        },
      });
      return;
    }

    if (!email || !password) {
      res.status(400).json({ error: 'Missing email or password' });
      return;
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      res.status(401).json({ error: error.message });
      return;
    }

    if (!data?.user) {
      res.status(401).json({ error: 'User not found' });
      return;
    }

    res.status(200).json({
      success: true,
      user: {
        id: data.user.id,
        email: data.user.email,
      },
      session: data.session
        ? {
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
            expires_at: data.session.expires_at,
          }
        : null,
    });
  } catch (err) {
    console.error('auth-user error:', err);
    res.status(500).json({ error: err?.message || 'Internal Server Error' });
  }
}
