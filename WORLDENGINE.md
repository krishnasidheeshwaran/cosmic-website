# Native CARLA world-engine dashboard

The public /worldengine route uses the old Perception Engine world-view design. The left pane receives native CARLA RGB images, with native vehicle and pedestrian blueprints. The right pane renders the infrastructure pencil geometry and saved RF tracks. The previous textured browser renderer remains archived in the repository but is no longer used by this route.

## Synchronization

The recorded comparison covers 600 seconds with 1,200 saved RF frames at 2 Hz plus an empty t=0 initialization frame. The native renderer reads the corresponding full poses.jsonl.gz records and restores all 46 recorded actors in a dedicated CARLA world. It checks the 27 evaluated actors' horizontal positions against audit.npz before serving requests. The audit uses elevated RF sensing points, so native actor height and rotation come from the original CARLA poses.

Video now uses a persistent WebRTC connection at a target 15 FPS. HTTPS is used once for SDP negotiation through api/worldengine-render?action=offer. Camera and replay-index updates use an unordered data channel with absolute poses and monotonically increasing sequence numbers, so obsolete controls do not queue behind newer ones.

The renderer associates each CARLA camera frame with the exact actor index and camera pose used for its simulation tick. It sends metadata keyed by the encoded video RTP timestamp. The browser's requestVideoFrameCallback applies the matching pencil pose and actor frame when that video frame is presented. Missing metadata retains the previous pencil frame until a matching update arrives.

This timestamp mapping uses aiortc sender internals (_next_encoded_frame and the last RTP timestamp). A future aiortc upgrade requires rerunning the synchronization checks. Connections retry after failure. Direct WebRTC media requires a usable network path; TURN relay support is still pending.

Blue circles are a labelled, toggleable ground-truth evaluation overlay for the evaluated actor cohort. Teal meshes show RF detections and brown meshes show predicted tracks. Ground truth never changes the saved RF inference. RF meshes, elevations and motion-derived headings remain visual approximations.

CARLA uses the recorded actor blueprints, positions and rotations. ClearNoon lighting is selected for presentation. Exact original vehicle paint, pedestrian skeletal animation, traffic-light history and weather are not reconstructed by this replay. The left pane contains parked and standing actors that the compact RF evaluation cohort excludes.

## Runtime

- EC2 host is web-server, currently 100.26.136.120 (g4dn.xlarge, us-east-1a, instance i-05d043e84a811e5f6).
- carla_worldengine is the dedicated Docker container on RPC port 2100.
- cosmic-worldengine-renderer.service runs the renderer on loopback port 5001.
- cosmic-camera-gateway.service runs the website-only tools/worldengine-gateway.py on port 5000, forwarding bounded offer/render requests to port 5001. It no longer starts the old internal CARLA or capture process.
- api/worldengine-render.js proxies requests from the HTTPS website to the camera gateway. The current upstream hop uses HTTP and carries public replay requests and images.
- Both services are enabled for EC2 startup and restart on process failure. Their ExecStartPre commands start their corresponding CARLA containers.
- tools/native-worldengine-renderer.py, both service files and tools/install-worldengine-proxy.py preserve the deployed setup.

A separate CARLA world prevents replay requests from changing the old internal dashboard's actor state. Up to three WebRTC visitors now have independent camera, timeline and control state. A single CARLA world serializes render requests; exact simulation-frame ownership routes each camera image to its requesting session only. This is isolated recorded presentation playback, not three independently simulated worlds. EC2 must remain running. If its public IP changes, update the API proxy destination and redeploy.

Check services with:
ssh web-server 'systemctl is-active cosmic-worldengine-renderer cosmic-camera-gateway'

## Verification

Local browser checks confirmed native 1280×720 camera output, playback across successive source frames, seeking to source frame 10200 (90 seconds into this excerpt), and camera requests from both panes. Desktop and mobile layouts have no horizontal overflow. No JavaScript errors occurred. Browser tests mocked visit notifications to avoid sending test alerts.

## Visitor alerts

SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD and SMTP_FROM are configured through Vercel environment variables. DATABASE_URL supplies notification rate limiting. Recipient remains alerts@cosmicperception.com. The page remains absent from site navigation with noindex metadata. The visible visit notice was removed at the owner’s request; notification behavior is unchanged.

## WebRTC verification

A local Chrome test measured approximately 14.4 decoded video frames per second while dragging the camera. Only one HTTP signaling request was made. Subsequent navigation used the persistent data channel. Frame metadata matched the video RTP timestamps. The renderer now uses the existing rtc-venv environment with numpy added.

## Navigation walkthrough

The compact page omits the recorded-environment banner, explanatory footer, elapsed-time label, visible connection status and Controls button. Four every-visit coach marks explain orbit, zoom, pan and manual Play. Desktop users can drag either pane, scroll, right-drag or hold WASD to pan the shared camera along the ground plane. Keyboard movement clears on blur or visibility change and ignores form controls. Touch instructions use one-finger orbit, pinch zoom and two-finger pan. The guide opens on every visit after the first synchronized video frame and RF view are ready, regardless of previous dismissal; returning through the browser back/forward cache also reopens it. Illustrated steps, clickable progress, Back/Skip, and gesture practice feedback guide visitors without blocking either panel. Footer hints reopen the guide. The guide stays hidden while connecting and hides temporarily during connection loss. Next and future progress steps remain disabled until the visitor practices each preceding gesture in a live panel. Back and Skip remain available. Final Done closes the guide without starting motion, and pulses the main Play button until clicked. Skip tour and Escape only dismiss it. Touch guidance adapts to mobile input; illustrations respect reduced motion. The header reads AWS EC2 Live with a green pulse that respects reduced motion. The source remains a recorded replay streamed live from EC2. Hints sit to the right of the tracking legend on desktop and wrap on mobile. Desktop scene dimensions preserve the shared 16:9 projection while fitting available viewport height; mobile retains a naturally scrolling stacked layout.

Verification: live WebRTC keyboard movement, all four guide steps, three desktop viewport sizes with no page overflow, and isolated mobile layout/touch-copy checks passed.

## Full ten-minute replay (2026-12-01)

`tools/build-full-worldengine-replay.py` builds the versioned `rf-600-v1.json.gz` and `reference-600-v1.json.gz` assets from the existing RF grid and frozen model. It reuses 1,122 archived probability frames and computes the 78 split-gap frames on CPU. It applies the existing selected settings (vehicle baseline; human association/support 0.3) causally across the entire sequence, without resetting at training/validation/development boundaries. No model fitting or RF simulation is performed. The RF artifact is sealed before loading actor truth for the separate evaluation overlay. At t=0 no RF measurement is available, so the inferred view starts empty and first updates at 0.5 s.

Remote output: `/home/ubuntu/cosmic-data/FSD/worldengine-full-600-v1`. Source hashes and numerical guard provenance are in `tools/worldengine-600-provenance.json`. The original three-minute assets remain available. Full replay includes intervals used during model training and selection and is presentation data, not an independent test. Existing three-minute benchmark scores do not describe this new continuous stream.

WebRTC offers identify the new replay as `600-v1`. The renderer maps legacy client indices to the original 420–600 s interval during deployment, avoiding silent frame mismatches. Legacy and full-replay clients each use private session state. Native startup verifies all requested actor records and horizontal positions against the capture audit before serving.

## Isolated hosting measurement — 2026-12-01

Stopped the unrelated carla_server, dynamic_rf_stream.py, the gateway-owned old capture process, and both browser-export editor containers. Only carla_worldengine, the native replay renderer, and website-only signaling gateway remain active (in addition to ordinary OS services). The old gateway service definition is backed up at `/home/ubuntu/cosmic-demo-bridge/cosmic-camera-gateway.before-website-only.service`. No captured data was removed. Old carla_server has restart policy no.

A 65.5-second, 30-sample measurement on g6.2xlarge restricted all website services to logical CPUs 0,1,4,5 (two physical cores with SMT). Two WebRTC peers were connected during the measurement. The combined process CPU averaged 2.923 logical CPU equivalents, with a 3.118 peak. Combined proportional resident memory peaked at 5,413 MiB; host MemTotal minus MemAvailable peaked at 8,776 MiB. Public CARLA GPU allocation stayed at 5,719 MiB; sampled L4 SM activity averaged 23.7%, peaking at 25%. SM percentage is not a portable whole-GPU performance requirement.

Browser checks at 1280x720 native video: four-CPU restriction gave 14.87 FPS paused, 12.87 FPS playback (45 additional decoded-frame drops), and 14.87 FPS navigation. Removing restrictions gave approximately 14.87 FPS playback and 14.85 FPS navigation with no additional decoded-frame drops. Browser/network and the other connected viewer remain potential confounders; this is a short sizing experiment, not a sustained multi-user benchmark or a test on a different GPU. No GPU-memory or host-RAM limit was imposed.

Practical trial envelope: 4 vCPUs, 16 GiB RAM and GPU memory comfortably above 6 GiB. g4dn.xlarge (T4 16 GiB) is a lower-tier candidate requiring an actual performance test; g6.xlarge preserves L4 hardware but may show the four-vCPU playback reduction. Two vCPUs/8 GiB RAM and 3 GiB fractional GPUs are not supported by these measurements for the unchanged scene. Keep g6.2xlarge if preserving the currently observed 15 FPS is required before another-instance testing.

CPU restrictions were restored to all eight CPUs. Docker retains an explicit CPU list; renderer startup now refreshes it from `/sys/devices/system/cpu/online` before starting the container, so a later resize does not retain an invalid CPU affinity. Both website services remain enabled. Recheck memory and performance on the replacement instance before continuous hosting.

## Independent concurrent sessions — 2026-12-01

The renderer owns one Session per RTCPeerConnection, with private desired pose/index, sequence validation, image cache, encoded-frame metadata and outgoing video track. Simulation ticks are mapped to the requesting session and a deep copy of its state. Delayed sensor frames are dispatched by their exact CARLA frame ID, never to a global latest-video buffer. Actor transforms and camera pose are applied in one CARLA command batch. The shared world uses recorded transforms with physics disabled; a viewer cannot influence another viewer’s recorded positions or camera.

Unchanged views reuse their own captured image at the transport frame rate, freeing CARLA render capacity for changing views. Camera/index changes require a fresh matching native capture before the RF view updates. This preserves source sampling at 2 Hz; 15 FPS transport does not mean 15 fresh RF samples or guarantee 15 unique rendered frames under simultaneous navigation. Each session uses monotonic video timestamps and matching RTP metadata.

Default capacity is three. A fourth visitor receives a busy response and retries, with a compact visible message rather than an unexplained blank pane. Disconnected/failed connections and closed data channels release their slots. New clients send idle heartbeats; an abandoned or background-throttled session expires after 30 seconds without controls and reconnects when active. Old clients retain compatibility without heartbeat expiry. A failed offer also releases its reserved slot.

Validation: `python tools/test-worldengine-sessions.py` exercises delayed-image ownership across three different actor/camera states and checks that heartbeat sequences do not invalidate the image cache. Browser integration verified three controlled sessions at distinct replay indices, changing only the first camera/timeline and Play state, ignoring stale control sequences, and freeing/reusing a slot. An already-connected visitor required a temporary fourth test slot for that run; the override was removed. Follow-up with the normal three-session limit verified independent controlled sessions alongside that existing visitor, rejection of another offer, and slot reuse. Continuous rendering before caching measured approximately 9 FPS per stream with three sessions (7 FPS with four). Those figures are aggregate rendering limits, not evidence that a smaller GPU can support the same concurrency. Reassess the earlier single-view sizing recommendation for this workload.

After private-image caching, the normal-capacity check delivered ~14.8 decoded FPS per controlled idle stream while maintaining independent replay state. Cached frames are repetitions, not new GPU captures. The tests also verified successful Play progression in one session while the others stayed paused.

## G4dn migration and two-viewer test — 2026-12-01

The existing 1,000 GiB root EBS was moved to web-server, so both enabled website services and the CARLA container started automatically. Startup logs show approximately 63 seconds between renderer service start and HTTP readiness. Only carla_worldengine is running; the old carla_server is stopped and no RF inference/editor process is active. Both previous EC2 compute/power instances were verified stopped.

The API proxy defaults to http://100.26.136.120:5000 and supports the server-side WORLDENGINE_RENDER_ORIGIN environment override. The new public IP is an associated Elastic IP (eipalloc-0185ac0258a06dab2), so ordinary stop/start can retain it while the association remains intact. If the address is deliberately changed, update SSH and the proxy endpoint. The SSH alias is web-server. Local AWS CLI aliases live in C:/Users/sidhu/.aws/cli/alias; web-start, web-stop and web-status target i-05d043e84a811e5f6. Status was exercised; start/stop were validated with --dry-run only, leaving the instance running. Previous aliases are preserved and backed up as alias.before-web-server.

Two independently controlled live WebRTC sessions on the T4 achieved ~14.87 FPS paused, 14.49/14.54 FPS with both playing, and 13.06/13.41 FPS while both navigated. No decoded-frame drops; each viewer registered one brief freeze during the navigation phase. Control-to-matching-metadata response medians were approximately 457–524 ms, p95 up to 850 ms from this test location. This is not a full latency-to-display measurement. Camera isolation, independent timeline positions and playback advancement passed. Native resolution remains 1280x720 and visual quality settings are unchanged.

A 131-second resource sample covering idle and active periods peaked at 3.02 logical CPU equivalents, 5.8 GiB GPU allocation, 6.0 GiB combined proportional process memory and 6.7 GiB host memory (MemTotal minus MemAvailable). This supports the two-viewer demo on this instance; it is a short acceptance test, not a long-duration availability guarantee or a new three-viewer performance claim. Details are preserved in tools/worldengine-g4dn-20261201.json.

The header connection indicator is now stateful: amber while initially connecting, green only after matching native video frames arrive, and red with "AWS EC2 connection failed" on signaling/peer failure or an eight-second connected-video stall. Retries remain red until video recovers. A watchdog reconnects stalled streams; hidden tabs do not trigger a stall alarm. The pulse respects reduced-motion preferences. Failure/recovery tests mock the browser's signaling endpoint, not the actual production server.


## Engagement alert summaries
The initial visit alert and cumulative engagement summaries share a random per-page session ID. Summaries report guide practice/completion, Play/Pause, Reset/Top view, ground-truth toggles, speed changes, elapsed time, and visible-tab time. Tab hiding or page exit sends a beacon; a visible page also sends a five-minute checkpoint. Hidden time is excluded from visible time. Duplicate visibility/pagehide sends are suppressed; repeated summaries are cumulative, not additive. No persistent visitor identifier is stored. Existing SMTP settings, fixed alerts recipient and database-backed IP rate limit apply. Browser termination and network loss can prevent exit delivery, so times are best-effort observations, not guaranteed attention or exact departure times.

The walkthrough now has five steps. The fourth explains Reset view and Top view and requires trying both buttons. The fifth finishes with Done without starting playback; engagement completion is reported as 5/5.

## Background-tab connection grace

Protocol 3 retains the WebRTC session for 60 seconds while hidden. The client sends a heartbeat on hide and closes after that grace period. A 65-second server lease provides fallback cleanup when browser timers are suspended; legacy protocol 2 retains its 30-second lease. Returning within the grace period reuses the connection and allows video callbacks to resume before stall detection. Returning after expiry reconnects with the existing local camera and timeline. Playback pauses while hidden; visible viewers are not expired merely for watching without input. Closing the page releases the peer immediately. Network failure or device suspension can still interrupt a session.


## Consolidated session reports
Visit alerts now use the database-backed worldengine_visit_sessions table. Each random page-session ID receives one initial visit alert and one final consolidated report. Thirty-second visible checkpoints, tab-hidden and tab-returned updates only save cumulative data. Page exit marks the session ready to finalize; otherwise five minutes without a checkpoint expires it. Brief tab changes remain in the same analytics session, independently of the 60-second WebRTC timeout. Returning after analytics expiry or restoring a page from back/forward cache starts a new analytics session.

The cosmic-report-finalizer systemd timer on web-server calls the authenticated /api/worldengine-finalize endpoint every minute. WORLDENGINE_REPORT_SECRET is a production Vercel secret; its matching curl configuration lives outside Git at /home/ubuntu/.config/cosmic-report-finalizer.conf with mode 600. No SMTP or database credentials are installed on EC2. Final delivery normally follows page exit within about one minute, or within about six minutes of the last checkpoint when an exit is missed. If EC2 is stopped, pending reports remain in the database until the timer returns.

Atomic database claims prevent duplicate sends across concurrent requests/workers. Monotonic sequence numbers reject stale snapshots; finalized sessions cannot be reopened by late beacons. SMTP send attempts have stable Message-IDs and are not automatically retried after ambiguous failures, to avoid duplicate mail. Failed/sending rows require review if SMTP delivery or a worker crashes mid-send. Browser-crash reports contain the latest saved checkpoint rather than an exact departure timestamp. tools/test-worldengine-alerts.mjs exercises concurrency, duplicate messages, stale snapshots, explicit exits and expiry in an isolated database table with SMTP mocked.


## Mobile playback and gesture recovery (December 3)
Mobile autoplay rejection is surfaced with a tappable CARLA video-start button instead of silently swallowing play() failures. Muted/defaultMuted/inline properties are set explicitly; the button stops OrbitControls pointer capture and starts video directly from a user gesture. It does not start actor motion. A paused video disables replay readiness, changes the connection label, and suppresses false stall reconnects. First synchronized video frames still gate the walkthrough. Loading and connection messages remain visible while preparing the scene.

Pinch updates may pan and zoom simultaneously. Camera change events now report both changes so the walkthrough recognizes the zoom component rather than misclassifying it exclusively as pan. Touch instructions show two-finger diagrams. Live Chromium testing covers a phone with forced autoplay rejection, portrait and landscape tablets, and desktop; actual CDP two-finger gestures complete the tour. Firefox live video and actor playback also passed. Windows Playwright WebKit has no WebRTC support, so these checks do not replace testing on physical Safari/iPhone hardware.

Engagement summaries now include RF loaded, CARLA frame displayed, first-frame latency, blocked/paused video, last connection state and failure count. Older reports cannot retrospectively establish whether the video loaded. No retained EC2 log entries were available for the reported December 2, 20:31-20:32 UTC visit.
