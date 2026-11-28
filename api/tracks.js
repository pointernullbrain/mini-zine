export default async function handler(req, res) {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  const playlistId = process.env.SPOTIFY_PLAYLIST_ID;
  const refreshToken = process.env.SPOTIFY_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !playlistId) {
    return res.status(500).json({
      error:
        "Missing SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, or SPOTIFY_PLAYLIST_ID.",
    });
  }

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString(
    "base64",
  );
  const redirectUri = `https://${req.headers.host}/callback`;

  // One-time helper: exchange ?code=... from Spotify login for a Refresh Token
  if (req.query.code) {
    try {
      const exchangeRes = await fetch(
        "https://accounts.spotify.com/api/token",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization: `Basic ${basicAuth}`,
          },
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code: req.query.code,
            redirect_uri: redirectUri,
          }),
        },
      );

      const exchangeData = await exchangeRes.json();
      if (!exchangeRes.ok || !exchangeData.refresh_token) {
        return res.status(400).json({
          error: "Failed to exchange authorization code.",
          details: exchangeData,
        });
      }

      return res.status(200).json({
        message:
          "Copy this token into Vercel as SPOTIFY_REFRESH_TOKEN, then redeploy:",
        SPOTIFY_REFRESH_TOKEN: exchangeData.refresh_token,
      });
    } catch (err) {
      return res
        .status(500)
        .json({ error: "Error exchanging code for refresh token." });
    }
  }

  if (!refreshToken) {
    return res.status(500).json({
      error: "Missing SPOTIFY_REFRESH_TOKEN in Vercel Environment Variables.",
    });
  }

  try {
    // 1. Get a fresh user access token using your saved Refresh Token
    const tokenResponse = await fetch(
      "https://accounts.spotify.com/api/token",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${basicAuth}`,
        },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        }),
      },
    );

    const tokenData = await tokenResponse.json();

    if (!tokenResponse.ok || !tokenData.access_token) {
      return res.status(502).json({
        error: "Failed to refresh Spotify access token.",
        details: tokenData,
      });
    }

    // 2. Fetch items from your playlist (up to 100 tracks)
    const playlistResponse = await fetch(
      `https://api.spotify.com/v1/playlists/${playlistId}/items?fields=items(item(id,is_local),track(id,is_local))&limit=100`,
      {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
        },
      },
    );

    const playlistData = await playlistResponse.json();

    if (!playlistResponse.ok) {
      return res.status(502).json({
        error: "Failed to fetch playlist from Spotify.",
        details: playlistData,
      });
    }

    // 3. Extract valid, non-local Spotify Track IDs
    const allTrackIds = (playlistData.items || [])
      .map((entry) => entry?.item || entry?.track)
      .filter((track) => track && track.id && !track.is_local)
      .map((track) => track.id);

    if (allTrackIds.length === 0) {
      return res
        .status(404)
        .json({ error: "No playable tracks found in playlist." });
    }

    // 4. Fisher-Yates shuffle and select 5 random tracks
    for (let i = allTrackIds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [allTrackIds[i], allTrackIds[j]] = [allTrackIds[j], allTrackIds[i]];
    }

    const randomFive = allTrackIds.slice(0, 5);

    res.setHeader(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, proxy-revalidate",
    );
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    return res.status(200).json({
      playlistUrl: `https://open.spotify.com/playlist/${playlistId}`,
      totalTracks: allTrackIds.length,
      trackIds: randomFive,
    });
  } catch (err) {
    return res
      .status(500)
      .json({ error: "Unexpected server error fetching tracks." });
  }
}
