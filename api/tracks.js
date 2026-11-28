export default async function handler(req, res) {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  const playlistId = process.env.SPOTIFY_PLAYLIST_ID;

  if (!clientId || !clientSecret || !playlistId) {
    return res.status(500).json({
      error:
        "Missing SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, or SPOTIFY_PLAYLIST_ID.",
    });
  }

  try {
    // 1. Request access token from Spotify
    const tokenResponse = await fetch(
      "https://accounts.spotify.com/api/token",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization:
            "Basic " +
            Buffer.from(`${clientId}:${clientSecret}`).toString("base64"),
        },
        body: "grant_type=client_credentials",
      },
    );

    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token) {
      return res.status(502).json({
        error: "Failed to authenticate with Spotify.",
        details: tokenData,
      });
    }

    // 2. Fetch tracks from your public Spotify playlist (up to 100 tracks)
    const playlistResponse = await fetch(
      `https://api.spotify.com/v1/playlists/${playlistId}/tracks?fields=items(track(id,is_local))&limit=100`,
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
      .map((item) => item?.track)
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

    // Disable caching so every refresh or shuffle button click returns a fresh 5 songs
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
