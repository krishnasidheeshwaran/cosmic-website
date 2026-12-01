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

- EC2 host is cosmic-compute, currently 34.231.145.179.
- carla_worldengine is the dedicated Docker container on RPC port 2100.
- cosmic-worldengine-renderer.service runs the renderer on loopback port 5001.
- cosmic-camera-gateway.service runs the existing camera bridge on port 5000 and forwards only the bounded worldengine render route to port 5001.
- api/worldengine-render.js proxies requests from the HTTPS website to the camera gateway. The current upstream hop uses HTTP and carries public replay requests and images.
- Both services are enabled for EC2 startup and restart on process failure. Their ExecStartPre commands start their corresponding CARLA containers.
- tools/native-worldengine-renderer.py, both service files and tools/install-worldengine-proxy.py preserve the deployed setup.

A separate CARLA world prevents replay requests from changing the old internal dashboard's actor state. Up to three WebRTC viewers share one camera and playback state, matching the older internal bridge behavior. Concurrent control by multiple viewers can move the shared scene. This bridge does not provide isolated per-visitor sessions. EC2 must remain running. If its public IP changes, update the API proxy destination and redeploy.

Check services with:
ssh cosmic-compute 'systemctl is-active cosmic-worldengine-renderer cosmic-camera-gateway'

## Verification

Local browser checks confirmed native 1280×720 camera output, playback across successive source frames, seeking to source frame 10200 (90 seconds into this excerpt), and camera requests from both panes. Desktop and mobile layouts have no horizontal overflow. No JavaScript errors occurred. Browser tests mocked visit notifications to avoid sending test alerts.

## Visitor alerts

SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD and SMTP_FROM are configured through Vercel environment variables. DATABASE_URL supplies notification rate limiting. Recipient remains alerts@cosmicperception.com. The page remains absent from site navigation with noindex metadata. The visible visit notice was removed at the owner’s request; notification behavior is unchanged.

## WebRTC verification

A local Chrome test measured approximately 14.4 decoded video frames per second while dragging the camera. Only one HTTP signaling request was made. Subsequent navigation used the persistent data channel. Frame metadata matched the video RTP timestamps. The renderer now uses the existing rtc-venv environment with numpy added.

## Navigation walkthrough

The compact page omits the recorded-environment banner, explanatory footer, elapsed-time label, visible connection status and Controls button. Four first-visit coach marks explain orbit, zoom, pan and manual Play. Desktop users can drag either pane, scroll, right-drag or hold WASD to pan the shared camera along the ground plane. Keyboard movement clears on blur or visibility change and ignores form controls. Touch instructions use one-finger orbit, pinch zoom and two-finger pan. Dismissal is remembered in localStorage (navigation-v2). The header reads AWS EC2 Live with a green pulse that respects reduced motion. The source remains a recorded replay streamed live from EC2. Hints sit to the right of the tracking legend on desktop and wrap on mobile. Desktop scene dimensions preserve the shared 16:9 projection while fitting available viewport height; mobile retains a naturally scrolling stacked layout.

Verification: live WebRTC keyboard movement, all four guide steps, three desktop viewport sizes with no page overflow, and isolated mobile layout/touch-copy checks passed.

## Full ten-minute replay (2026-12-01)

`tools/build-full-worldengine-replay.py` builds the versioned `rf-600-v1.json.gz` and `reference-600-v1.json.gz` assets from the existing RF grid and frozen model. It reuses 1,122 archived probability frames and computes the 78 split-gap frames on CPU. It applies the existing selected settings (vehicle baseline; human association/support 0.3) causally across the entire sequence, without resetting at training/validation/development boundaries. No model fitting or RF simulation is performed. The RF artifact is sealed before loading actor truth for the separate evaluation overlay. At t=0 no RF measurement is available, so the inferred view starts empty and first updates at 0.5 s.

Remote output: `/home/ubuntu/cosmic-data/FSD/worldengine-full-600-v1`. Source hashes and numerical guard provenance are in `tools/worldengine-600-provenance.json`. The original three-minute assets remain available. Full replay includes intervals used during model training and selection and is presentation data, not an independent test. Existing three-minute benchmark scores do not describe this new continuous stream.

WebRTC offers identify the new replay as `600-v1`. The renderer maps legacy client indices to the original 420–600 s interval during deployment, avoiding silent frame mismatches. Camera and playback remain shared across simultaneous visitors. Native startup verifies all requested actor records and horizontal positions against the capture audit before serving.
