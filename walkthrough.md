# Security Summary

**Reviewed Files**: 9
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Arbitary File Path Overwrite / Read | `server/songVault.ts` | 79, 156, 258 | Client payloads sent to `POST /api/songs` could supply `audioFileName` directly, allowing stored paths outside the intended audio folder to be read or unlinked. | High | Fixed | Removed client control over `audioFileName` inside `upsertSavedSong` and enforced `confineAudioPath` (`path.basename` + prefix check) on all disk read, write, and delete operations. |
| Unsafe Audio Content-Type Header | `server/songVault.ts` | 87 | User-supplied `mimeType` strings were stored verbatim and re-emitted as HTTP `Content-Type` headers when streaming audio files. | Medium | Fixed | Added `sanitizeAudioMimeType` allowlist permitting only validated `audio/*`, `video/mp4`, or `video/webm` types, defaulting otherwise to `audio/mpeg`. |
| Unverified WebSocket Upgrade Origin & Unbounded Frames | `server.ts` | 400, 410, 517 | The `/ws/live` WebSocket endpoint accepted upgrades from any browser origin and forwarded arbitrary frame sizes to the upstream session. | Medium | Fixed | Restricted upgrades to matching `Host`/`X-Forwarded-Host` origins, capped WebSocket payloads at `2 MB`, and bounded inbound audio (`<= 700,000` chars) and text (`<= 4,000` chars) messages. |
| Missing Security Response Headers & Loose Payload Checks | `server.ts` | 45, 215, 259, 343 | Responses lacked defensive headers (`nosniff`, `Referrer-Policy`, `Permissions-Policy`), and AI audio endpoints lacked payload length and numeric range bounds. | Medium | Fixed | Added baseline security response headers (keeping iFrame preview compatibility) and enforced explicit length, count, and numeric clamps across audio/video routes. |
| Unvalidated External Grounding URLs | `server/gemini.ts` | 1411, 1443 | External URLs returned from web search metadata could contain non-HTTP schemes such as `javascript:` or `data:` before reaching UI links. | Medium | Fixed | Added `sanitizeHttpUrl` on the backend and `safeExternalUrl` in `src/components/TrendBriefView.tsx` (line 15) so only `http:` and `https:` URLs are emitted or rendered. |
| Unsafe Storage URL Hydration | `src/utils/storage.ts` | 285, 309 | Restored custom media entries loaded fallback `url` values directly from `localStorage` without protocol allowlist verification. | Low | Fixed | Added `isSafeMediaAssetUrl` permitting only `blob:`, `/src/`, `/api/`, `procedural://`, or base64 image URLs on startup hydration. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server/gemini.ts` | The Gemini API key is loaded exclusively server-side via `process.env.GEMINI_API_KEY` and never exposed to browser code. |
| Song & Starter ID Validation | `server/songVault.ts` | `isValidSongId` restricts identifiers to `^[a-zA-Z0-9_-]{1,80}$` on all song and starter endpoints. |
| Safe React Rendering | `src/components/*` | Dynamic copy, transcripts, and lyric cues use standard React text bindings without raw HTML injection. |

## PoC Verification

### Path Traversal via Song Record `audioFileName`
#### Summary
| Field | Value |
|---|---|
| Issue Type | Stored File Path Traversal |
| Impact | High |
| Affected File | `server/songVault.ts:156` |
| Test Scenario | `POST /api/songs` with `{"id":"song-test","name":"Demo","audioFileName":"../../../etc/passwd"}` followed by `GET /api/songs/song-test/audio` |

#### How It Was Fixed
The backend now ignores client-supplied `audioFileName` values inside `upsertSavedSong` and confines every audio read, write, and deletion to `.cutpulse-data/audio/` via `confineAudioPath`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malicious payload arrives at `POST /api/songs` (`server.ts:102`) | Passes ID syntax check (`isValidSongId`) and enters `upsertSavedSong` |
| 2 | `upsertSavedSong` (`server/songVault.ts:164`) sets `audioFileName: existing?.audioFileName` | Client-supplied `audioFileName` is discarded completely |
| 3 | Subsequent read at `resolveSongAudioPath` (`server/songVault.ts:265`) invokes `confineAudioPath` (`server/songVault.ts:79`) | `path.basename` strips directory separators and verifies prefix `AUDIO_ROOT_PREFIX` |
| 4 | File read completes | **Handled Safely** — only files strictly inside `.cutpulse-data/audio/` can ever be served |

#### Conclusion
**Fix Verified** - Untrusted song metadata payloads can no longer redirect server filesystem reads or deletions outside `.cutpulse-data/audio/`.

### Unsafe Grounding URI Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe Link Protocol Rendering |
| Impact | Medium |
| Affected File | `server/gemini.ts:1443`, `src/components/TrendBriefView.tsx:15` |
| Test Scenario | Grounding source containing `uri: "javascript:alert(1)"` returned to Trend Brief view |

#### How It Was Fixed
Both the backend aggregator and the frontend Trend Brief component parse link targets with `new URL(...)` and reject anything whose protocol is not `http:` or `https:`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Grounding chunk enters loop in `researchReelTrends` (`server/gemini.ts:1443`) | `sanitizeHttpUrl("javascript:alert(1)")` checks `parsed.protocol` |
| 2 | Protocol is `'javascript:'`, failing the `https:` / `http:` check (`server/gemini.ts:1415`) | Returns `null`; source entry is dropped from response array |
| 3 | Even if passed into React props, `safeExternalUrl` (`src/components/TrendBriefView.tsx:15`) rejects the link (`href` is skipped) | **Handled Safely** — non-HTTP script URLs are never rendered |

#### Conclusion
**Fix Verified** - External trend links are strictly constrained to `http:` and `https:` schemes on both server and client.

### Cross-Origin WebSocket Hijacking on Voice Director Bridge
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Origin WebSocket Upgrade |
| Impact | Medium |
| Affected File | `server.ts:410` |
| Test Scenario | Upgrade request to `GET /ws/live` with header `Origin: https://evil.example` targeting host `localhost:3000` |

#### How It Was Fixed
The HTTP `upgrade` handler extracts the URL host from `request.headers.origin` and compares it against `request.headers.host` and `x-forwarded-host`, immediately returning `403 Forbidden` on mismatch.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | WebSocket upgrade request enters `server.on('upgrade')` (`server.ts:402`) | Route matches `/ws/live` |
| 2 | Origin check at `server.ts:413-419` parses `evil.example` and compares to `localhost:3000` | Mismatch detected |
| 3 | Socket writes `HTTP/1.1 403 Forbidden` and calls `socket.destroy()` (`server.ts:420-421`) | **Handled Safely** — cross-origin WebSocket session is terminated before opening an upstream Live API connection |

#### Conclusion
**Fix Verified** - Third-party origins cannot open unauthorized WebSocket streams to the live voice session.
