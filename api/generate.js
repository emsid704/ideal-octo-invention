// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Visiona — Vercel Serverless Function
// Yeh function browser se request leta hai aur
// Cloudflare Tunnel ke zariye Draw Things ko bhejta hai
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export const config = {
  maxDuration: 300, // 5 minutes max (Vercel Pro allows this, free mein 60s)
};

export default async function handler(req, res) {

  // ── CORS headers ──────────────────────────────────
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // ── Health check ──────────────────────────────────
  if (req.method === 'GET') {
    const dtUrl = process.env.DRAW_THINGS_URL;
    if (!dtUrl) {
      return res.status(200).json({
        status: 'error',
        message: 'DRAW_THINGS_URL environment variable not set in Vercel'
      });
    }
    // Try to ping Draw Things
    try {
      const ping = await fetch(`${dtUrl}/sdapi/v1/options`, {
        signal: AbortSignal.timeout(5000)
      });
      return res.status(200).json({
        status: 'connected',
        message: 'Draw Things is reachable',
        url: dtUrl.replace(/\/+$/, '')
      });
    } catch(e) {
      return res.status(200).json({
        status: 'offline',
        message: `Cannot reach Draw Things: ${e.message}. Is cloudflared running on your Mac?`
      });
    }
  }

  // ── POST: Generate image ──────────────────────────
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Check env variable
  const dtUrl = process.env.DRAW_THINGS_URL;
  if (!dtUrl) {
    return res.status(500).json({
      error: 'DRAW_THINGS_URL is not set. Go to Vercel Dashboard → Settings → Environment Variables and add it.'
    });
  }

  const cleanUrl = dtUrl.replace(/\/+$/, ''); // trailing slash remove karo

  try {
    console.log(`[Visiona] Forwarding to Draw Things: ${cleanUrl}`);
    console.log(`[Visiona] Prompt: ${req.body?.prompt?.slice(0, 60)}...`);

    const response = await fetch(`${cleanUrl}/sdapi/v1/txt2img`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'ngrok-skip-browser-warning': 'true', // cloudflare/ngrok warning skip
      },
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout(280000) // 280 seconds
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error(`[Visiona] Draw Things error: ${response.status} — ${errText}`);
      return res.status(502).json({
        error: `Draw Things returned error ${response.status}`,
        detail: errText
      });
    }

    const data = await response.json();

    if (!data.images || !data.images.length) {
      return res.status(502).json({ error: 'Draw Things did not return any images' });
    }

    console.log(`[Visiona] ✅ Image generated successfully`);
    return res.status(200).json(data);

  } catch (err) {
    console.error(`[Visiona] Fetch error:`, err);

    if (err.name === 'AbortError' || err.name === 'TimeoutError') {
      return res.status(504).json({
        error: 'Timeout — image took too long. Try fewer steps or smaller size.'
      });
    }

    return res.status(502).json({
      error: `Cannot reach Draw Things via tunnel: ${err.message}. Make sure cloudflared is running on your Mac.`
    });
  }
}
